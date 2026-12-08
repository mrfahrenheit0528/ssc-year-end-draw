import {
  $, h, api, toast, setBusy, showError, fmtDate, countdown, requireMember, logout, startSnow,
} from './ui.js';
import { deriveAuthKey, randomSalt } from './crypto-core.js';
import { wishlistForm } from './wishlist-form.js';

startSnow();

const state = await requireMember();
const me = state.me;
const S = state.settings;

$('#event-title').textContent = S.title;
document.title = S.title;
$('#party-date').textContent = fmtDate(S.partyAt);
countdown($('#party-countdown'), S.partyAt, state.serverOffset);
$('#logout').addEventListener('click', () => logout());

// Your monito/monita is remembered only on this device, never sent to the server.
const pinKey = `monito:${me.id}`;
const getPin = () => Number(localStorage.getItem(pinKey)) || null;
const setPin = (id) => (id ? localStorage.setItem(pinKey, String(id)) : localStorage.removeItem(pinKey));

let people = [];
async function loadPeople() {
  people = (await api('/wishlists')).people;
}
await loadPeople();

// ---------- tabs ----------
const renderers = { wishlists: renderWishlists, mine: renderMine, account: renderAccount };

function route() {
  const name = location.hash.slice(1);
  const tab = renderers[name] ? name : 'wishlists';
  for (const t of Object.keys(renderers)) $('#tab-' + t).hidden = t !== tab;
  for (const a of document.querySelectorAll('.tabs a')) {
    if (a.dataset.tab === tab) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  renderers[tab]($('#tab-' + tab));
}
addEventListener('hashchange', route);
$('#loading').remove();
route();

// ---------- Everyone's wishlists ----------
function wishBody(p) {
  return [
    p.done
      ? h('ol', { class: 'wish-items' }, p.items.map((i) => h('li', {}, i)))
      : h('p', { class: 'muted' }, 'No wishlist yet. Check back later!'),
    p.notes ? h('p', { class: 'wish-notes' }, '📌 ', p.notes) : null,
  ];
}

function renderWishlists(el) {
  const others = people.filter((p) => p.id !== me.id);
  const ready = others.filter((p) => p.done).length;
  const search = h('input', {
    type: 'search', placeholder: 'Search by name or nickname…', 'aria-label': 'Search wishlists',
    autocomplete: 'off', class: 'search',
  });
  const grid = h('div', { class: 'wish-grid' });
  const empty = h('p', { class: 'card center muted', hidden: true }, 'No one matches that name.');

  const pinned = others.find((p) => p.id === getPin());
  let pinCard = null;
  if (pinned) {
    const body = h('div', { hidden: true }, h('h3', { class: 'match-name' }, pinned.nickname),
      h('p', { class: 'muted' }, pinned.name), h('div', { class: 'wish-view' }, ...wishBody(pinned)));
    const toggle = h('button', { class: 'btn btn-small', type: 'button' }, 'Show');
    toggle.addEventListener('click', () => {
      body.hidden = !body.hidden;
      toggle.textContent = body.hidden ? 'Show' : 'Hide';
    });
    const unpin = h('button', { class: 'btn btn-small btn-danger', type: 'button' }, 'Unpin');
    unpin.addEventListener('click', () => { setPin(null); renderWishlists(el); });
    pinCard = h('div', { class: 'card pin-card' },
      h('div', { class: 'section-head' },
        h('h2', {}, '🎁 My monito/monita'),
        h('div', { class: 'row' }, toggle, unpin)),
      h('p', { class: 'small muted' }, 'Hidden so nobody peeks. Only saved on this device.'),
      body,
    );
  }

  const cards = others.map((p) => {
    const pin = h('button', { class: 'btn btn-small', type: 'button' },
      p.id === getPin() ? '⭐ My monito/monita' : 'This is my monito/monita');
    pin.disabled = p.id === getPin();
    pin.addEventListener('click', () => {
      setPin(p.id);
      toast(`Saved ${p.nickname} as your monito/monita (on this device only).`, 'ok');
      renderWishlists(el);
      scrollTo({ top: 0, behavior: 'smooth' });
    });
    const card = h('article', { class: 'wish-card' + (p.done ? '' : ' wish-empty') },
      h('h3', {}, p.nickname), h('p', { class: 'wish-name' }, p.name),
      ...wishBody(p), h('div', { class: 'wish-actions' }, pin));
    card.dataset.search = `${p.nickname} ${p.name}`.toLowerCase();
    return card;
  });
  grid.replaceChildren(...cards);

  search.addEventListener('input', () => {
    const q = search.value.trim().toLowerCase();
    let shown = 0;
    for (const c of cards) {
      c.hidden = q && !c.dataset.search.includes(q);
      if (!c.hidden) shown++;
    }
    empty.hidden = shown > 0;
  });

  const refresh = h('button', { class: 'btn btn-small', type: 'button' }, '↻ Refresh');
  refresh.addEventListener('click', async () => {
    setBusy(refresh, true, 'Loading…');
    try { await loadPeople(); renderWishlists(el); } catch (e) { toast(e.message, 'error'); setBusy(refresh, false); }
  });

  el.replaceChildren(...[
    pinCard,
    h('div', { class: 'card' },
      h('div', { class: 'section-head' }, h('h2', {}, 'Everyone’s wishlists'), refresh),
      h('p', { class: 'muted' }, `Drew your monito/monita at the face-to-face draw? Find them here. ${ready} of ${others.length} have a wishlist so far.`),
      S.budget ? h('p', { class: 'note' }, `Gift budget: ${S.budget}`) : null,
      search,
    ),
    empty,
    grid,
  ].filter(Boolean));
}

// ---------- My wishlist ----------
async function renderMine(el) {
  const initial = await api('/wishlist');
  el.replaceChildren(h('div', { class: 'card' }, ...[
    h('h2', {}, 'My wishlist 📝'),
    h('p', { class: 'muted' }, 'Every council member can see this, so don’t put anything private here.'),
    S.budget ? h('p', { class: 'note' }, `Gift budget: ${S.budget}`) : null,
    wishlistForm({
      initial,
      onSaved: async () => {
        toast('Wishlist saved! 🎄', 'ok');
        try { await loadPeople(); } catch { /* shows on next refresh */ }
      },
    }),
  ].filter(Boolean)));
}

// ---------- Account ----------
function renderAccount(el) {
  const cur = h('input', { type: 'password', autocomplete: 'current-password', required: true });
  const n1 = h('input', { type: 'password', autocomplete: 'new-password', minlength: '8', required: true });
  const n2 = h('input', { type: 'password', autocomplete: 'new-password', minlength: '8', required: true });
  const err = h('p', { class: 'error', role: 'alert', hidden: true });
  const btn = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Change password');

  const form = h('form', {},
    h('label', {}, 'Current password', cur),
    h('label', {}, 'New password (at least 8 characters)', n1),
    h('label', {}, 'Type the new password again', n2),
    err, btn,
  );
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    showError(err, null);
    if (n1.value.length < 8) return showError(err, new Error('New password must be at least 8 characters'));
    if (n1.value !== n2.value) return showError(err, new Error('The new passwords do not match'));
    setBusy(btn, true, 'Updating…');
    try {
      const fresh = (await api('/state')).me;
      const currentAuthKey = await deriveAuthKey(cur.value, fresh.kdfSalt);
      const newSalt = randomSalt();
      const newAuthKey = await deriveAuthKey(n1.value, newSalt);
      await api('/password', { method: 'POST', body: { currentAuthKey, newSalt, newAuthKey } });
      form.reset();
      toast('Password changed!', 'ok');
    } catch (e) {
      showError(err, e);
    } finally {
      setBusy(btn, false);
    }
  });

  el.replaceChildren(
    h('div', { class: 'card' },
      h('h2', {}, 'My account'),
      h('dl', { class: 'facts' },
        h('dt', {}, 'Name'), h('dd', {}, me.name),
        h('dt', {}, 'Nickname'), h('dd', {}, me.nickname),
        h('dt', {}, 'Student ID'), h('dd', {}, me.studentId),
      ),
    ),
    h('div', { class: 'card' }, h('h2', {}, 'Change password'), form,
      h('p', { class: 'small muted' }, 'Forgot your password? Ask the admin to reset your account. Your wishlist stays.')),
  );
}
