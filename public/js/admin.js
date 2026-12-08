import { $, h, api, toast, setBusy, showError, fmtDate, requireAdmin, logout, startSnow } from './ui.js';
import { deriveFromSecret, randomSalt } from './crypto-core.js';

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
  renderDraw();
  renderMembers();
  renderAdmins();
  renderSettings();
}

function renderStats() {
  const u = data.users;
  const active = u.filter((x) => x.status === 'active').length;
  const stat = (n, label) => h('div', { class: 'stat' }, h('b', {}, String(n)), h('span', {}, label));
  $('#stats').replaceChildren(
    stat(u.length, 'members'),
    stat(active, 'have set up'),
    stat(u.filter((x) => x.wishlistDone).length, 'have a wishlist'),
    stat(data.stats.letters, 'letters sent'),
    stat(data.stats.sealed, 'sealed for party day'),
  );
}

function renderDraw() {
  const s = data.settings;
  const ready = data.users.filter((x) => x.status === 'active').length;
  const pending = data.users.filter((x) => x.status === 'new');
  const inDraw = data.users.filter((x) => x.inDraw);
  const drawn = inDraw.filter((x) => x.drawn);
  const panel = $('#draw-panel');

  const start = async (btn, redo) => {
    const q = redo
      ? 'Restart the drawing period?\n\nEVERYONE gets a NEW monito/monita and must draw again, even those who already drew. Only do this if something went wrong (e.g. someone joined late).'
      : `Open the drawing period for ${ready} members?\n\nThe matches are sealed the moment you press OK. After that, members can draw whenever they like.`;
    if (!confirm(q)) return;
    setBusy(btn, true, 'Sealing the matches…');
    try {
      const r = await api('/admin/draw', { method: 'POST', body: { redo } });
      toast(`The drawing period is open! ${r.drawn} members can now draw. 🎉`, 'ok');
      await load();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(btn, false);
    }
  };

  // Everyone must have set up their account before matches can be made.
  const waitingNote = pending.length
    ? h('p', { class: 'note' }, `Waiting for ${pending.length} member(s) to set up their account: `,
      h('b', {}, pending.map((p) => p.nickname).join(', ')),
      '. The drawing period can only start once everyone has set up. (If someone is no longer joining, remove them from the member list.)')
    : null;
  const lock = (btn) => {
    if (!pending.length) return btn;
    btn.disabled = true;
    btn.classList.add('btn-locked');
    btn.title = 'Everyone must set up their account first';
    return btn;
  };

  if (!s.drawOpen) {
    const btn = lock(h('button', { class: 'btn btn-primary', type: 'button' },
      pending.length ? `Open the drawing period (${ready} of ${data.users.length} ready)` : `Open the drawing period (${ready} ready)`));
    btn.addEventListener('click', () => start(btn, false));
    panel.replaceChildren(
      h('p', {}, 'When you open the drawing period, everyone can press “Draw” on their own page to get their monito/monita. Nobody, including you, can see the matches.'),
      waitingNote || h('p', { class: 'note ok' }, 'Everyone has set up their account. ✅'),
      btn,
    );
    return;
  }

  const redo = lock(h('button', { class: 'btn btn-danger', type: 'button' }, 'Restart the drawing period'));
  redo.addEventListener('click', () => start(redo, true));
  const close = h('button', { class: 'btn', type: 'button' }, 'Cancel the drawing period');
  close.addEventListener('click', async () => {
    if (!confirm('Cancel the drawing period? Everyone loses their match (even those who already drew) until you open it again.')) return;
    await api('/admin/draw-clear', { method: 'POST', body: {} });
    toast('Drawing period cancelled');
    load();
  });
  const notDrawn = inDraw.filter((x) => !x.drawn);
  const missing = data.users.filter((x) => x.status === 'active' && !x.inDraw);
  const pct = inDraw.length ? Math.round((drawn.length / inDraw.length) * 100) : 0;
  const bar = h('div', { class: 'progress-fill' });
  bar.style.width = pct + '%';
  panel.replaceChildren(...[
    h('p', { class: 'note ok' }, 'The drawing period is open. 🎉'),
    h('p', { class: 'progress-label' }, h('b', {}, `${drawn.length} of ${inDraw.length}`), ' members have drawn'),
    h('div', { class: 'progress' }, bar),
    notDrawn.length
      ? h('p', { class: 'small muted' }, 'Haven’t drawn yet: ', notDrawn.map((x) => x.nickname).join(', '))
      : h('p', { class: 'small' }, 'Everyone has drawn! ✅'),
    missing.length
      ? h('p', { class: 'note' }, `Not in the draw (set up late or were reset): ${missing.map((x) => x.nickname).join(', ')}. Restart the drawing period to include them.`)
      : null,
    waitingNote,
    h('div', { class: 'row' }, redo, close),
  ].filter(Boolean));
}

function renderMembers() {
  $('#member-count').textContent = data.users.length;
  $('#members').replaceChildren(...data.users.map((u) => {
    const reset = h('button', { class: 'btn btn-small', type: 'button' }, 'Reset');
    reset.addEventListener('click', async () => {
      if (!confirm(
        `Reset ${u.name}'s account?\n\n` +
        '• They log in again with the shared password and make a new password.\n' +
        '• Letters sent to them are deleted (they can never be opened without the old password).\n' +
        '• They lose their draw result. You will need to restart the drawing period.\n\n' +
        'Only do this if they lost BOTH their password and recovery code.')) return;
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
      h('td', {}, u.status === 'active' ? '✅ Set up' : '⏳ Waiting'),
      h('td', {}, u.wishlistDone ? '✅' : '—'),
      h('td', {}, u.drawn ? '✅' : u.inDraw ? '⏳' : '—'),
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
    const old = await deriveFromSecret(cur, fresh.kdfSalt);
    const salt = randomSalt();
    const next = await deriveFromSecret(n1, salt);
    await api('/password', { method: 'POST', body: { currentAuthKey: old.authKey, newSalt: salt, newAuthKey: next.authKey } });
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
  $('#s-unlock').value = toLocalInput(s.unlockAt);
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
        unlockAt: fromLocalInput($('#s-unlock').value),
      },
    });
    toast(`Saved. Sealed letters open ${fmtDate(fromLocalInput($('#s-unlock').value))}.`, 'ok');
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
