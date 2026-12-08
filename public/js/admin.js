import { $, h, api, toast, setBusy, showError, getMe, logout, startSnow } from './ui.js';
import { deriveAuthKey, randomSalt } from './crypto-core.js';

startSnow();

const show = (view) => {
  for (const v of ['login', 'setup', 'panel']) $('#view-' + v).hidden = v !== view;
};

let me = await getMe();
if (me?.role === 'admin' && me.status === 'active') startPanel();
else if (me?.role === 'admin') show('setup');
else show('login');

// ---------- login ----------
$('#login-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const err = $('#l-err');
  showError(err, null);
  const btn = ev.submitter || ev.target.querySelector('[type=submit]');
  const studentId = $('#l-sid').value.trim().toUpperCase();
  const password = $('#l-pw').value;
  setBusy(btn, true, 'Checking…');
  try {
    const pre = await api('/admin/prelogin?id=' + encodeURIComponent(studentId));
    const body = pre.setup
      ? { studentId, authKey: await deriveAuthKey(password, pre.salt) }
      : { studentId, password }; // first time: the shared first-time password
    me = (await api('/admin/login', { method: 'POST', body })).me;
    ev.target.reset();
    if (me.status === 'active') startPanel();
    else show('setup');
  } catch (e) {
    showError(err, e);
  } finally {
    setBusy(btn, false);
  }
});

// ---------- first-time password ----------
$('#setup-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const err = $('#s-err');
  showError(err, null);
  const pw1 = $('#s-pw1').value, pw2 = $('#s-pw2').value;
  if (pw1.length < 10) return showError(err, new Error('Password must be at least 10 characters'));
  if (pw1 !== pw2) return showError(err, new Error('The two passwords do not match'));
  const btn = ev.submitter || ev.target.querySelector('[type=submit]');
  setBusy(btn, true, 'Saving…');
  try {
    const salt = randomSalt();
    me = (await api('/admin/setup', { method: 'POST', body: { salt, authKey: await deriveAuthKey(pw1, salt) } })).me;
    ev.target.reset();
    startPanel();
  } catch (e) {
    showError(err, e);
  } finally {
    setBusy(btn, false);
  }
});

// ---------- panel ----------
let data;

function startPanel() {
  show('panel');
  $('#admin-id').textContent = me.studentId;
  load().catch((e) => toast(e.message, 'error'));
}

async function load() {
  data = await api('/admin/overview');
  data.admins = data.users.filter((u) => u.role === 'admin');
  data.users = data.users.filter((u) => u.role !== 'admin');
  renderStats();
  renderMembers();
  renderAdmins();
}

function renderStats() {
  const u = data.users;
  const done = u.filter((x) => x.wishlistDone);
  const stat = (n, label) => h('div', { class: 'stat' }, h('b', {}, String(n)), h('span', {}, label));
  $('#stats').replaceChildren(
    stat(u.length, 'members'),
    stat(u.filter((x) => x.status === 'active').length, 'have logged in'),
    stat(done.length, 'have a wishlist'),
  );
  const bar = h('div', { class: 'progress-fill' });
  bar.style.width = (u.length ? Math.round((done.length / u.length) * 100) : 0) + '%';
  const missing = u.filter((x) => !x.wishlistDone);
  $('#progress-panel').replaceChildren(
    h('div', { class: 'progress' }, bar),
    missing.length
      ? h('p', { class: 'small muted' }, `No wishlist yet (${missing.length}): `, missing.map((x) => x.nickname).join(', '))
      : h('p', { class: 'note ok' }, 'Everyone has a wishlist! ✅'),
  );
}

const action = (label, cls, onClick) => {
  const b = h('button', { class: 'btn btn-small ' + cls, type: 'button' }, label);
  b.addEventListener('click', async () => {
    try { await onClick(); } catch (e) { toast(e.message, 'error'); }
  });
  return b;
};

function renderMembers() {
  $('#member-count').textContent = data.users.length;
  $('#members').replaceChildren(...data.users.map((u) => h('tr', {},
    h('td', {}, u.name),
    h('td', {}, u.nickname),
    h('td', {}, u.studentId),
    h('td', {}, u.status === 'active' ? '✅' : '—'),
    h('td', {}, u.wishlistDone ? '✅' : '—'),
    h('td', { class: 'actions' },
      u.wishlistDone ? action('Clear wishlist', '', async () => {
        if (!confirm(`Clear ${u.name}'s wishlist? They will need to write it again.`)) return;
        await api('/admin/wishlist-clear', { method: 'POST', body: { id: u.id } });
        toast(`${u.nickname}'s wishlist was cleared`);
        load();
      }) : null,
      action('Remove', 'btn-danger', async () => {
        if (!confirm(`Remove ${u.name} completely? Their wishlist is deleted too.`)) return;
        await api('/admin/user-delete', { method: 'POST', body: { id: u.id } });
        toast(`${u.nickname} was removed`);
        load();
      }),
    ),
  )));
}

function renderAdmins() {
  $('#admins').replaceChildren(...data.admins.map((u) => {
    const self = u.id === me.id;
    const reset = action('Reset password', '', async () => {
      if (!confirm(`Reset the admin account ${u.studentId}? It will use the first-time password again until a new one is set.`)) return;
      await api('/admin/user-reset', { method: 'POST', body: { id: u.id } });
      toast(`${u.studentId} was reset`);
      load();
    });
    const del = action('Remove', 'btn-danger', async () => {
      if (!confirm(`Remove the admin account ${u.studentId}?`)) return;
      await api('/admin/user-delete', { method: 'POST', body: { id: u.id } });
      toast(`${u.studentId} was removed`);
      load();
    });
    reset.disabled = del.disabled = self;
    return h('tr', {},
      h('td', {}, u.studentId, self ? h('span', { class: 'tag' }, 'you') : null),
      h('td', {}, u.name),
      h('td', {}, u.status === 'active' ? '✅ Set up' : '⏳ Waiting'),
      h('td', { class: 'actions' }, reset, del),
    );
  }));
}

$('#logout').addEventListener('click', () => logout('/admin'));

$('#pw-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const err = $('#pw-err');
  showError(err, null);
  const [cur, n1, n2] = ['#pw-cur', '#pw-new1', '#pw-new2'].map((s) => $(s).value);
  if (n1.length < 10) return showError(err, new Error('Admin password must be at least 10 characters'));
  if (n1 !== n2) return showError(err, new Error('The new passwords do not match'));
  const btn = ev.submitter || ev.target.querySelector('[type=submit]');
  setBusy(btn, true, 'Updating…');
  try {
    const pre = await api('/admin/prelogin?id=' + encodeURIComponent(me.studentId));
    const currentAuthKey = await deriveAuthKey(cur, pre.salt);
    const newSalt = randomSalt();
    const newAuthKey = await deriveAuthKey(n1, newSalt);
    await api('/admin/password', { method: 'POST', body: { currentAuthKey, newSalt, newAuthKey } });
    ev.target.reset();
    toast('Admin password changed', 'ok');
  } catch (e) {
    showError(err, e);
  } finally {
    setBusy(btn, false);
  }
});

$('#add-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const err = $('#a-err');
  showError(err, null);
  try {
    await api('/admin/users', {
      method: 'POST',
      body: { studentId: $('#a-sid').value, name: $('#a-name').value, nickname: $('#a-nick').value, role: $('#a-role').value },
    });
    ev.target.reset();
    toast('Member added', 'ok');
    load();
  } catch (e) {
    showError(err, e);
  }
});

$('#import-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const out = $('#i-out');
  try {
    const r = await api('/admin/import', { method: 'POST', body: { csv: $('#csv').value } });
    out.textContent = `Added ${r.added} member(s).` + (r.errors.length ? ' Problems: ' + r.errors.join('; ') : '');
    out.hidden = false;
    if (r.added) $('#csv').value = '';
    load();
  } catch (e) {
    out.textContent = e.message;
    out.hidden = false;
  }
});
