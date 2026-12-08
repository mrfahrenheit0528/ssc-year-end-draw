import { $, h, api, toast, fmtDate, countdown, getMe, logout, startSnow, icon, brand, signInUrl } from './ui.js';
import { renderCard, renderTile } from './cardview.js';
import { DEFAULT_DESIGN } from './designs.js';

startSnow();

const [data, me] = await Promise.all([api('/wishlists'), getMe()]);
const member = me?.role === 'member' ? me : null;

// ---------- header ----------
const actions = h('div', { class: 'nav-actions' });
if (member) {
  actions.append(
    h('a', { class: 'pill', href: '/decorate' }, icon('edit'), member.cardDone ? 'My card' : 'Decorate my card'),
    h('button', { class: 'pill pill-icon', type: 'button', title: 'Sign out', 'aria-label': 'Sign out', onclick: () => logout() }, icon('logout')),
  );
} else if (me?.role === 'admin') {
  actions.append(h('a', { class: 'pill', href: '/admin' }, 'Admin panel'));
} else {
  actions.append(h('a', { class: 'pill', href: signInUrl('/') }, 'Sign in'));
}
$('#nav').replaceChildren(brand(), actions);

// ---------- hero ----------
countdown($('#countdown'), data.partyAt);
$('#party-date').textContent = `Party · ${fmtDate(data.partyAt)}`;

const done = data.people.filter((p) => p.done);
const samples = [
  { nickname: 'Merry', items: ['Hot cocoa', 'Fuzzy socks'], design: { ...DEFAULT_DESIGN, card: 'snowfall', envelope: 'pine', seal: 'snowflake', color: 'navy', font: 'script' } },
  { nickname: 'Your card', items: ['Your wishes'], design: DEFAULT_DESIGN },
  { nickname: 'Joy', items: ['A good book'], design: { ...DEFAULT_DESIGN, card: 'midnight', envelope: 'gold', seal: 'bell', color: 'gold', font: 'elegant' } },
];
const fanCards = [...done].sort(() => Math.random() - 0.5).slice(0, 3);
while (fanCards.length < 3) fanCards.push(samples[fanCards.length]);
$('#fan').replaceChildren(...fanCards.map((p) => renderTile(p)));

const cta = $('#cta');
if (member?.cardDone) {
  cta.append(h('a', { class: 'btn btn-primary btn-wide', href: '/decorate' }, 'Edit my card', icon('arrowRight')));
} else {
  cta.append(h('a', { class: 'btn btn-primary btn-wide', href: '/decorate' }, 'Decorate my card', icon('arrowRight')));
  if (!member) cta.append(h('a', { class: 'cta-link', href: signInUrl('/') }, 'Already made yours? Sign in'));
}

// ---------- pin: the officer you drew (saved only on this device) ----------
const PIN = 'pinned-officer';
const getPin = () => Number(localStorage.getItem(PIN)) || null;
const setPin = (id) => (id ? localStorage.setItem(PIN, String(id)) : localStorage.removeItem(PIN));
function togglePin(p) {
  if (getPin() === p.id) {
    setPin(null);
    toast(`Unpinned ${p.nickname}`);
  } else {
    setPin(p.id);
    toast(`Pinned ${p.nickname}. Only this device remembers it.`, 'ok');
  }
  renderWall();
}

// ---------- the wall of cards ----------
let query = '';
function tileFor(p) {
  const isMe = p.id === member?.id;
  const pinned = getPin() === p.id;
  const tile = renderTile(p, { button: true });
  tile.setAttribute('aria-label', `Open ${p.nickname}’s wishlist`);
  tile.addEventListener('click', () => openViewer(p));
  const wrap = h('div', { class: 'tile-wrap' + (pinned ? ' is-pinned' : '') }, tile);
  wrap.dataset.search = p.nickname.toLowerCase();
  if (isMe) wrap.append(h('span', { class: 'chip-you' }, 'You'));
  else {
    wrap.append(h('button', {
      class: 'pin' + (pinned ? ' on' : ''), type: 'button',
      title: pinned ? 'Unpin' : 'Pin as the officer I drew',
      'aria-label': pinned ? `Unpin ${p.nickname}` : `Pin ${p.nickname} as the officer I drew`,
      'aria-pressed': String(pinned),
      onclick: () => togglePin(p),
    }, icon('pin')));
  }
  return wrap;
}

function renderWall() {
  const wall = $('#wall');
  const pinnedP = done.find((p) => p.id === getPin() && p.id !== member?.id);
  const rest = done.filter((p) => p !== pinnedP);
  // Your own card first, then everyone else.
  rest.sort((a, b) => (b.id === member?.id) - (a.id === member?.id));
  const waiting = data.people.filter((p) => !p.done);

  const search = h('label', { class: 'search' }, icon('search'),
    h('input', { type: 'search', placeholder: 'Find an officer by nickname', value: query, 'aria-label': 'Find an officer by nickname' }));
  const grid = h('div', { class: 'grid' }, rest.map(tileFor));
  const none = h('p', { class: 'wall-empty', hidden: true }, 'No one with that nickname.');
  const filter = () => {
    let shown = 0;
    for (const w of grid.children) { w.hidden = query && !w.dataset.search.includes(query); if (!w.hidden) shown++; }
    none.hidden = shown > 0 || !rest.length;
  };
  search.querySelector('input').addEventListener('input', (e) => { query = e.target.value.trim().toLowerCase(); filter(); });

  wall.replaceChildren(...[
    h('div', { class: 'wall-head' },
      h('div', {},
        h('h2', {}, 'The officers’ cards'),
        h('p', { class: 'wall-count' }, `${done.length} of ${data.people.length} officers have shared their wishlist`)),
      search),
    pinnedP ? h('div', { class: 'pinned-row' },
      h('p', { class: 'pinned-label' }, icon('pin'), 'The officer you drew'),
      h('div', { class: 'grid grid-pinned' }, tileFor(pinnedP))) : null,
    rest.length ? grid : h('div', { class: 'wall-empty' }, 'No cards yet. Be the first to decorate yours!'),
    none,
    waiting.length ? h('p', { class: 'waiting' }, h('b', {}, 'Still decorating: '), waiting.map((p) => p.nickname).join(', ')) : null,
  ].filter(Boolean));
  filter();
}
renderWall();

// ---------- open a card ----------
function openViewer(p) {
  const dlg = $('#viewer');
  const isMe = p.id === member?.id;
  const pinned = getPin() === p.id;
  dlg.replaceChildren(
    h('button', { class: 'dlg-close', type: 'button', 'aria-label': 'Close', onclick: () => dlg.close() }, icon('close')),
    renderCard(p),
    h('div', { class: 'viewer-actions' },
      isMe
        ? h('a', { class: 'pill pill-light', href: '/decorate' }, icon('edit'), 'Edit my card')
        : h('button', {
          class: 'pill pill-light' + (pinned ? ' on' : ''), type: 'button',
          onclick: () => { togglePin(p); dlg.close(); },
        }, icon('pin'), pinned ? 'Unpin' : 'Pin as the officer I drew'),
    ),
  );
  dlg.showModal();
}
for (const dlg of document.querySelectorAll('dialog')) {
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
}

if (new URLSearchParams(location.search).has('saved')) {
  history.replaceState(null, '', '/');
  toast('Your card is saved! Everyone can see it now.', 'ok');
}

// ---------- sign-in problems (sent back here by the server) ----------
const reason = new URLSearchParams(location.search).get('signin_error');
if (reason) {
  history.replaceState(null, '', '/');
  const text = {
    notlisted: 'That Google account isn’t on the SSC officer list. Sign in with your @my.cspc.edu.ph account. If it still doesn’t work, message the admin.',
    domain: 'Please use your CSPC Google account (@my.cspc.edu.ph), not a personal Gmail.',
    notconfigured: 'Sign-in isn’t set up on this server yet. Please tell the admin.',
  }[reason] || 'Sign-in didn’t work. Please try again.';
  const dlg = $('#notice');
  dlg.replaceChildren(
    h('button', { class: 'dlg-close', type: 'button', 'aria-label': 'Close', onclick: () => dlg.close() }, icon('close')),
    h('h2', {}, 'Couldn’t sign you in'),
    h('p', { class: 'muted' }, text),
    reason === 'notconfigured' ? null
      : h('a', { class: 'btn btn-google', href: signInUrl(localStorage.getItem('card-draft') ? '/decorate#save' : '/') }, 'Try another account'),
  );
  dlg.showModal();
}
