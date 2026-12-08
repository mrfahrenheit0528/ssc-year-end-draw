import { $, h, api, toast, setBusy, showError, getMe, confirmLogout, ask, startSnow, icon, brand } from './ui.js';
import { deriveAuthKey, randomSalt } from './crypto-core.js';
import { startMusic } from './music.js';

startSnow();
startMusic(); // the same music as the other pages, carried on from where it was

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
  const adminId = $('#l-id').value.trim().toUpperCase();
  const password = $('#l-pw').value;
  setBusy(btn, true, 'Checking…');
  try {
    const pre = await api('/admin/prelogin?id=' + encodeURIComponent(adminId));
    const body = pre.setup
      ? { adminId, authKey: await deriveAuthKey(password, pre.salt) }
      : { adminId, password }; // first time: the shared first-time password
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
  const lights = h('ol', { class: 'lights', 'aria-hidden': 'true' }, ...Array.from({ length: 6 }, () => h('li', { class: 'on' })));
  $('#nav').replaceChildren(brand(), lights, h('div', { class: 'nav-actions' },
    h('a', { class: 'pill', href: '/' }, 'View the cards'),
    h('button', { class: 'icon-btn', type: 'button', title: 'Sign out', 'aria-label': 'Sign out', onclick: () => confirmLogout('/admin') }, icon('logout'))));
  $('#admin-id').textContent = me.adminId;
  load().catch((e) => toast(e.message, 'error'));
}

async function load() {
  data = await api('/admin/overview');
  data.admins = data.users.filter((u) => u.role === 'admin');
  data.users = data.users.filter((u) => u.role !== 'admin');
  $('#google-warning').hidden = data.googleReady;
  renderStats();
  renderMembers();
  renderAdmins();
}

function renderStats() {
  const u = data.users;
  const done = u.filter((x) => x.cardDone);
  const stat = (n, label) => h('div', { class: 'stat' }, h('b', {}, String(n)), h('span', {}, label));
  $('#stats').replaceChildren(
    stat(u.length, 'officers'),
    stat(u.filter((x) => x.status === 'active').length, 'have signed in'),
    stat(done.length, 'have a card'),
  );
  $('#bar-fill').style.width = (u.length ? Math.round((done.length / u.length) * 100) : 0) + '%';
  const missing = u.filter((x) => !x.cardDone);
  $('#missing').textContent = missing.length
    ? `No card yet (${missing.length}): ${missing.map((x) => x.name).join(', ')}`
    : 'Everyone has a card!';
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
    h('td', {}, u.cardDone ? u.nickname : h('span', { class: 'no' }, '—')), // chosen when they make their card
    h('td', { class: 'mono' }, u.email),
    h('td', {}, u.status === 'active' ? h('span', { class: 'yes' }, 'Yes') : h('span', { class: 'no' }, 'Not yet')),
    h('td', {}, u.cardDone ? h('span', { class: 'yes' }, 'Done') : h('span', { class: 'no' }, '—')),
    h('td', { class: 'actions' },
      u.cardDone ? action('Clear card', '', async () => {
        if (!await ask({ title: `Clear ${u.name}’s card?`, text: 'They will need to decorate it again.', yes: 'Clear card', icon: 'eraser', danger: true })) return;
        await api('/admin/card-clear', { method: 'POST', body: { id: u.id } });
        toast(`${u.name}’s card was cleared`);
        load();
      }) : null,
      action('Remove', 'btn-danger', async () => {
        if (!await ask({ title: `Remove ${u.name}?`, text: 'They are removed completely, and their card is deleted too.', yes: 'Remove', icon: 'trash', danger: true })) return;
        await api('/admin/user-delete', { method: 'POST', body: { id: u.id } });
        toast(`${u.name} was removed`);
        load();
      }),
    ),
  )));
}

function renderAdmins() {
  $('#admins').replaceChildren(...data.admins.map((u) => {
    const self = u.id === me.id;
    const reset = action('Reset password', '', async () => {
      if (!await ask({ title: `Reset ${u.adminId}?`, text: 'This admin account goes back to the first-time password until a new one is set.', yes: 'Reset password', icon: 'key', danger: true })) return;
      await api('/admin/user-reset', { method: 'POST', body: { id: u.id } });
      toast(`${u.adminId} was reset`);
      load();
    });
    const del = action('Remove', 'btn-danger', async () => {
      if (!await ask({ title: `Remove ${u.adminId}?`, text: 'This admin account will no longer be able to sign in.', yes: 'Remove', icon: 'trash', danger: true })) return;
      await api('/admin/user-delete', { method: 'POST', body: { id: u.id } });
      toast(`${u.adminId} was removed`);
      load();
    });
    reset.disabled = del.disabled = self;
    return h('tr', {},
      h('td', { class: 'mono' }, u.adminId, self ? h('span', { class: 'tag' }, 'you') : null),
      h('td', {}, u.name),
      h('td', {}, u.status === 'active' ? h('span', { class: 'yes' }, 'Set up') : h('span', { class: 'no' }, 'Waiting')),
      h('td', { class: 'actions' }, reset, del),
    );
  }));
}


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
    const pre = await api('/admin/prelogin?id=' + encodeURIComponent(me.adminId));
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
    const role = $('#a-role').value;
    const id = $('#a-id').value;
    await api('/admin/users', {
      method: 'POST',
      body: { email: id, adminId: id, name: $('#a-name').value, role },
    });
    ev.target.reset();
    syncRole();
    toast(role === 'admin' ? 'Admin account added' : 'Officer added', 'ok');
    load();
  } catch (e) {
    showError(err, e);
  }
});

// The first field is a CSPC email for officers, or a login ID for admins.
function syncRole() {
  const admin = $('#a-role').value === 'admin';
  $('#a-id-text').textContent = admin ? 'Admin ID' : 'CSPC email';
  $('#a-id').placeholder = admin ? 'e.g. ADMIN2' : 'name@my.cspc.edu.ph';
  $('#a-id').type = admin ? 'text' : 'email';
}
$('#a-role').addEventListener('change', syncRole);
syncRole();

$('#import-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const out = $('#i-out');
  try {
    const r = await api('/admin/import', { method: 'POST', body: { csv: $('#csv').value } });
    out.textContent = `Added ${r.added}.` + (r.errors.length ? ' Problems: ' + r.errors.join('; ') : '');
    out.hidden = false;
    if (r.added) $('#csv').value = '';
    load();
  } catch (e) {
    out.textContent = e.message;
    out.hidden = false;
  }
});
