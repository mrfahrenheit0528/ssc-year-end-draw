import { $, h, api, toast, fmtDate, countdown, getMe, logout, startSnow, icon, brand, signInUrl } from './ui.js';
import { renderTile, renderEnvelope } from './cardview.js';
import { DEFAULT_DESIGN } from './designs.js';

startSnow();

const [data, me] = await Promise.all([api('/wishlists'), getMe()]);
const member = me?.role === 'member' ? me : null;

// ---------- header ----------
const actions = h('div', { class: 'nav-actions' });
if (member) {
  actions.append(
    h('a', { class: 'pill', href: '/decorate' }, icon('edit'), member.cardDone ? 'My wishlist' : 'Write my wishlist'),
    h('button', { class: 'pill pill-icon', type: 'button', title: 'Sign out', 'aria-label': 'Sign out', onclick: () => logout() }, icon('logout')),
  );
} else if (me?.role === 'admin') {
  actions.append(h('a', { class: 'pill', href: '/admin' }, 'Admin panel'));
} else {
  actions.append(h('a', { class: 'pill pill-icon', href: signInUrl('/'), title: 'Sign in', 'aria-label': 'Sign in' }, icon('user')));
}
$('#nav').replaceChildren(brand(), actions);

// ---------- hero ----------
countdown($('#countdown'), data.partyAt);
$('#party-date').textContent = fmtDate(data.partyAt);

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
  cta.append(h('a', { class: 'btn btn-primary btn-wide', href: '/decorate' }, 'Edit my wishlist', icon('arrowRight')));
} else {
  cta.append(h('a', { class: 'btn btn-primary btn-wide', href: '/decorate' }, 'Write my wishlist', icon('arrowRight')));
  if (!member) cta.append(h('a', { class: 'cta-link', href: signInUrl('/') }, 'Already wrote yours? Sign in'));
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
function tileFor(p, i = 0) {
  const isMe = p.id === member?.id;
  const pinned = getPin() === p.id;
  const tile = renderEnvelope(p, { button: true });
  tile.setAttribute('aria-label', `Open ${p.nickname}’s envelope`);
  tile.style.setProperty('--i', Math.min(i, 12));
  tile.addEventListener('click', () => openViewer(p, tile));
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
  const grid = h('div', { class: 'grid' }, rest.map((p, i) => tileFor(p, i)));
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
    rest.length ? grid : h('div', { class: 'wall-empty' }, 'No wishlists yet. Be the first to write yours!'),
    none,
    waiting.length ? h('p', { class: 'waiting' }, h('b', {}, 'Still writing: '), waiting.map((p) => p.nickname).join(', ')) : null,
  ].filter(Boolean));
  filter();
}
renderWall();

// ---------- open an envelope ----------
// The envelope flies from the wall to the middle, the seal pops, the flap opens, the card
// slides out and the envelope falls away. Without motion (reduced-motion setting) the card
// just appears.
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

function openViewer(p, fromTile) {
  const dlg = $('#viewer');
  const isMe = p.id === member?.id;
  const pinned = getPin() === p.id;
  const env = renderEnvelope(p, { card: true, className: 'opener' });
  const stage = h('div', { class: 'viewer-stage' }, env);
  const closeBtn = h('button', { class: 'dlg-close', type: 'button', 'aria-label': 'Close', onclick: () => dlg.close() }, icon('close'));
  const actions = h('div', { class: 'viewer-actions' },
    isMe
      ? h('a', { class: 'pill pill-light', href: '/decorate' }, icon('edit'), 'Edit my wishlist')
      : h('button', {
        class: 'pill pill-light' + (pinned ? ' on' : ''), type: 'button',
        onclick: () => { togglePin(p); dlg.close(); },
      }, icon('pin'), pinned ? 'Unpin' : 'Pin as the officer I drew'));
  dlg.replaceChildren(closeBtn, stage, actions);
  dlg.showModal();

  if (reduceMotion) { env.classList.add('opened'); return; }
  if (fromTile) {
    fromTile.style.visibility = 'hidden';
    dlg.addEventListener('close', () => { fromTile.style.visibility = ''; }, { once: true });
  }
  playOpening(stage, env, fromTile, [closeBtn, actions]);
}

function playOpening(stage, env, fromTile, extras) {
  const card = env.querySelector('.xcard-box');
  const flap = env.querySelector('.envl-flap');
  const seal = env.querySelector('.envl-seal');
  const parts = [...env.children].filter((el) => el !== card && el !== seal); // the seal has already popped off
  // Positions inside the stage, in px. The card's resting place is the top of the stage.
  const envTop = env.offsetTop, envH = env.offsetHeight, cardH = card.offsetHeight;
  const tyIn = envTop + envH * 0.07;          // tucked inside the envelope
  const tyOut = tyIn - cardH * 0.46;          // half way out
  const clip = (ty) => `inset(0 0 ${Math.max(0, ty + cardH - envTop - envH)}px 0)`; // hide what's below the envelope
  const ease = 'cubic-bezier(.3, .7, .2, 1)';
  const at = (delay, duration, easing = ease, fill = 'forwards') => ({ delay, duration, easing, fill });

  let t = 0;
  if (fromTile) {
    const a = fromTile.getBoundingClientRect(), b = env.getBoundingClientRect();
    const s = a.width / b.width;
    const dx = a.left + a.width / 2 - (b.left + b.width / 2);
    const dy = a.top + a.height / 2 - (b.top + b.height / 2);
    stage.animate([{ transform: `translate(${dx}px, ${dy}px) scale(${s})` }, { transform: 'none' }], at(0, 520, ease, 'both'));
    t = 560;
  }
  const sealBase = 'translate(-50%, -50%) rotate(-8deg)';
  seal.animate([{ transform: sealBase, opacity: 1 }, { transform: `${sealBase} scale(1.25)`, opacity: 0 }], at(t, 260, 'ease-in'));
  // The flap: the outside folds up to edge-on, then the liner unfolds above the envelope,
  // behind the card.
  flap.animate([{ zIndex: 4 }, { offset: 0.5, zIndex: 4 }, { offset: 0.5, zIndex: 1 }, { zIndex: 1 }], at(t + 180, 620, 'linear'));
  flap.querySelector('.flap-out').animate([{ transform: 'rotateX(0deg)' }, { transform: 'rotateX(90deg)', opacity: 0 }], at(t + 180, 310, 'ease-in'));
  flap.querySelector('.flap-in').animate([{ transform: 'rotateX(-90deg)', opacity: 1 }, { transform: 'rotateX(0deg)', opacity: 1 }], at(t + 490, 330, 'ease-out'));
  card.animate([
    { transform: `translateY(${tyIn}px)`, clipPath: clip(tyIn) },
    { transform: `translateY(${tyOut}px)`, clipPath: clip(tyOut) },
  ], at(t + 760, 700, ease, 'both'));
  card.animate([
    { transform: `translateY(${tyOut}px)`, clipPath: clip(tyOut) },
    { transform: 'none', clipPath: 'inset(0 0 0 0)' },
  ], at(t + 1500, 750));
  for (const el of parts) {
    el.animate([{ translate: '0 0', opacity: 1 }, { translate: `0 ${envH * 0.6}px`, opacity: 0 }], at(t + 1500, 650, 'ease-in'));
  }
  for (const el of extras) el.animate([{ opacity: 0, translate: '0 8px' }, { opacity: 1, translate: '0 0' }], at(t + 1900, 450, ease, 'both'));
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
