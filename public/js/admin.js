import { $, h, api, toast, setBusy, showError, fmtDate, requireAdmin, logout, startSnow } from './ui.js';
import { deriveAuthKey, randomSalt } from './crypto-core.js';

startSnow();

const state = await requireAdmin();
const me = state.me;
$('#logout').addEventListener('click', () => logout());
$('#admin-id').textContent = me.studentId;

// Philippine time has no daylight saving: always UTC+8.
const toLocalInput = (iso) => new Date(Date.parse(iso) + 8 * 3600e3).toISOString().slice(0, 16);
const fromLocalInput = (v) => `${v}:00+08:00`;

let data;

async function load() {
  data = await api('/admin/overview');
  data.admins = data.users.filter((u) => u.role === 'admin');
  data.users = data.users.filter((u) => u.role !== 'admin'); // participants only
  renderStats();
  renderMembers();
  renderAdmins();
  renderSettings();
}

function renderStats() {
  const u = data.users;
  const active = u.filter((x) => x.status === 'active').length;
  const done = u.filter((x) => x.wishlistDone);
  const stat = (n, label) => h('div', { class: 'stat' }, h('b', {}, String(n)), h('span', {}, label));
  $('#stats').replaceChildren(
    stat(u.length, 'members'),
    stat(active, 'have logged in'),
    stat(done.length, 'have a wishlist'),
  );
  const pct = u.length ? Math.round((done.length / u.length) * 100) : 0;
  const bar = h('div', { class: 'progress-fill' });
  bar.style.width = pct + '%';
  const missing = u.filter((x) => !x.wishlistDone);
  $('#progress-panel').replaceChildren(
    h('div', { class: 'progress' }, bar),
    missing.length
      ? h('p', { class: 'small muted' }, `No wishlist yet (${missing.length}): `, missing.map((x) => x.nickname).join(', '))
      : h('p', { class: 'note ok' }, 'Everyone has a wishlist! ✅'),
  );
}

function renderMembers() {
  $('#member-count').textContent = data.users.length;
  $('#members').replaceChildren(...data.users.map((u) => {
    const reset = h('button', { class: 'btn btn-small', type: 'button' }, 'Reset password');
    reset.addEventListener('click', async () => {
      if (!confirm(
        `Reset ${u.name}'s password?\n\n` +
        '• They log in again with the shared password and make a new password.\n' +
        '• Their wishlist is kept.')) return;
      await api('/admin/user-reset', { method: 'POST', body: { id: u.id } });
      toast(`${u.nickname} was reset`);
      load();
    });
    const del = h('button', { class: 'btn btn-small btn-danger', type: 'button', disabled: u.id === me.id }, 'Remove');
    del.addEventListener('click', async () => {
      if (!confirm(`Remove ${u.name} completely?`)) return;
      await api('/admin/user-delete', { method: 'POST', body: { id: u.id } });
      toast(`${u.nickname} was removed`);
      load();
    });
    return h('tr', {},
      h('td', {}, u.name),
      h('td', {}, u.nickname),
      h('td', {}, u.studentId),
      h('td', {}, u.status === 'active' ? '✅ Logged in' : '⏳ Not yet'),
      h('td', {}, u.wishlistDone ? '✅' : '—'),
      h('td', { class: 'actions' }, reset, del),
    );
  }));
}

function renderAdmins() {
  $('#admins').replaceChildren(...data.admins.map((u) => {
    const self = u.id === me.id;
    const reset = h('button', { class: 'btn btn-small', type: 'button', disabled: self }, 'Reset password');
    reset.addEventListener('click', async () => {
      if (!confirm(`Reset the admin account ${u.studentId}? It will use the shared password again until a new one is set.`)) return;
      await api('/admin/user-reset', { method: 'POST', body: { id: u.id } });
      toast(`${u.studentId} was reset`);
      load();
    });
    const del = h('button', { class: 'btn btn-small btn-danger', type: 'button', disabled: self }, 'Remove');
    del.addEventListener('click', async () => {
      if (!confirm(`Remove the admin account ${u.studentId}?`)) return;
      await api('/admin/user-delete', { method: 'POST', body: { id: u.id } });
      toast(`${u.studentId} was removed`);
      load();
    });
    return h('tr', {},
      h('td', {}, u.studentId, self ? h('span', { class: 'tag' }, 'you') : null),
      h('td', {}, u.name),
      h('td', {}, u.status === 'active' ? '✅ Set up' : '⏳ Waiting'),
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
    const fresh = (await api('/state')).me;
    const currentAuthKey = await deriveAuthKey(cur, fresh.kdfSalt);
    const newSalt = randomSalt();
    const newAuthKey = await deriveAuthKey(n1, newSalt);
    await api('/password', { method: 'POST', body: { currentAuthKey, newSalt, newAuthKey } });
    ev.target.reset();
    toast('Admin password changed', 'ok');
  } catch (e) {
    showError(err, e);
  } finally {
    setBusy(btn, false);
  }
});

function renderSettings() {
  const s = data.settings;
  $('#s-title').value = s.title;
  $('#s-budget').value = s.budget;
  $('#s-party').value = toLocalInput(s.partyAt);
}

$('#settings-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const err = $('#s-err');
  showError(err, null);
  try {
    await api('/admin/settings', {
      method: 'PUT',
      body: {
        title: $('#s-title').value,
        budget: $('#s-budget').value,
        partyAt: fromLocalInput($('#s-party').value),
      },
    });
    toast(`Saved. Party: ${fmtDate(fromLocalInput($('#s-party').value))}.`, 'ok');
    load();
  } catch (e) {
    showError(err, e);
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

load().catch((e) => toast(e.message, 'error'));
