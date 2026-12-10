import { $, h, api, toast, fmtDate, countdown, getMe, confirmLogout, startSnow, icon, brand } from './ui.js';
import { startMusic } from './music.js';
import { renderTile, renderEnvelope, fitCards } from './cardview.js';
import { DEFAULT_DESIGN } from './designs.js';
import { openComments } from './comments.js';
import { onLive } from './live.js';

startSnow();

const [data, me] = await Promise.all([api('/wishlists'), getMe()]);
startMusic(data.music);
const member = me?.role === 'member' ? me : null;

// ---------- header ----------
// Guests sign in from the link under the big button; signed-in officers edit from the button,
// and a signed-in admin gets the admin panel there instead.
const admin = me?.role === 'admin' ? me : null;
const actions = h('div', { class: 'nav-actions' });
if (member || admin) {
  actions.append(h('button', { class: 'icon-btn', type: 'button', title: 'Sign out', 'aria-label': 'Sign out', onclick: () => confirmLogout() }, icon('logout')));
}
$('#nav').replaceChildren(brand(), actions);

// ---------- hero ----------
countdown($('#countdown'), data.partyAt);
$('#party-date').textContent = fmtDate(data.partyAt);

const done = data.people.filter((p) => p.done);
// Decorative sample cards behind the button: made-up names, blank lines instead of wishes.
const samples = [
  { nickname: 'Merry', design: { ...DEFAULT_DESIGN, card: 'snowfall', font: 'script', color: 'navy', envelope: 'airmail', seal: 'snowflake' } },
  { nickname: 'Noel', design: { ...DEFAULT_DESIGN, card: 'kraft', font: 'typewriter', color: 'cocoa', envelope: 'kraft', seal: 'st-reindeer' } },
  { nickname: 'Joy', design: { ...DEFAULT_DESIGN, card: 'midnight', font: 'elegant', color: 'gold', envelope: 'starry', seal: 'bell' } },
];
$('#fan').replaceChildren(...samples.map((p) => renderTile(p, { skeleton: true })));

const cta = $('#cta');
cta.append(h('a', { class: 'btn-festive', href: admin ? '/admin' : '/decorate' },
  h('span', { class: 'btn-festive-label' }, admin ? 'Admin Panel' : member?.cardDone ? 'Edit my wishlist' : 'Write my wishlist', icon('arrowRight'))));
if (!member && !admin) cta.append(h('a', { class: 'cta-link', href: '/signin' }, 'Already wrote yours? Sign in'));

// ---------- scrolling: the heading stays put and fades; the button fades near the top ----------
{
  const hero = $('#hero');
  const text = $('#hero-text');
  const nav = $('#nav');
  const place = () => {
    // Stick exactly where it starts, so it doesn't move while the scene scrolls over it.
    const start = hero.getBoundingClientRect().top + scrollY + parseFloat(getComputedStyle(hero).paddingTop);
    text.style.top = `${start}px`;
  };
  let queued = false;
  const update = () => {
    queued = false;
    const fade = 1 - Math.min(1, scrollY / (text.offsetHeight * 1.1));
    text.style.opacity = nav.style.opacity = String(fade);
    nav.style.visibility = fade < 0.05 ? 'hidden' : '';   // no invisible buttons left to click
    const top = cta.getBoundingClientRect().top;
    cta.style.opacity = String(Math.max(0, Math.min(1, (top - 10) / 170)));
  };
  addEventListener('scroll', () => { if (!queued) { queued = true; requestAnimationFrame(update); } }, { passive: true });
  addEventListener('resize', () => { place(); update(); });
  place();
  update();
}

// ---------- pin: the officer you drew (saved only on this device) ----------
// Admins don't draw anyone, so they get no pins.
const PIN = 'pinned-officer';
const canPin = !admin;
const getPin = () => (canPin && Number(localStorage.getItem(PIN))) || null;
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

// Mouse hover: the envelope tilts toward the pointer.
function tilt(el) {
  el.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
    el.style.setProperty('--ry', `${(x * 16).toFixed(2)}deg`);
    el.style.setProperty('--rx', `${(-y * 14).toFixed(2)}deg`);
  });
  el.addEventListener('pointerleave', () => { el.style.removeProperty('--rx'); el.style.removeProperty('--ry'); });
}

const pinImg = (cls = 'pin-img') => h('img', { class: cls, src: '/img/pin.svg', alt: '', draggable: 'false' });

// ---------- the wall of cards ----------
let query = '';
function tileFor(p, i = 0) {
  const isMe = p.id === member?.id;
  const pinned = getPin() === p.id;
  const tile = renderEnvelope(p, { button: true });
  tile.setAttribute('aria-label', `Open ${p.nickname}’s envelope`);
  tile.style.setProperty('--i', Math.min(i, 12));
  tile.addEventListener('click', () => openViewer(p, tile));
  tilt(tile);
  const wrap = h('div', { class: 'tile-wrap' + (pinned ? ' is-pinned' : '') }, tile);
  wrap.dataset.search = p.nickname.toLowerCase();
  wrap.dataset.id = p.id;
  wrap.append(badges(p));
  if (isMe) wrap.append(h('span', { class: 'chip-you' }, 'You'));
  else if (canPin) {
    wrap.append(h('button', {
      class: 'pin' + (pinned ? ' on' : ''), type: 'button',
      title: pinned ? 'Unpin' : 'Pin as the officer I drew',
      'aria-label': pinned ? `Unpin ${p.nickname}` : `Pin ${p.nickname} as the officer I drew`,
      'aria-pressed': String(pinned),
      onclick: () => togglePin(p),
    }, pinImg()));
  }
  return wrap;
}

// little markers on an envelope: it has shop links, photos (with how many), comments (how many)
function badges(p) {
  const hasLinks = (p.links || []).some(Boolean);
  const nPhotos = (p.photos || []).length;
  const parts = [
    hasLinks ? h('span', { class: 'chip-badge', title: 'Has shop links' }, icon('link')) : null,
    nPhotos ? h('span', { class: 'chip-badge', title: `${nPhotos} photo${nPhotos === 1 ? '' : 's'}` }, icon('camera'), String(nPhotos)) : null,
    p.comments ? h('span', { class: 'chip-badge', title: `${p.comments} comment${p.comments === 1 ? '' : 's'}` }, icon('comment'), String(p.comments)) : null,
  ].filter(Boolean);
  return h('span', { class: 'chip-badges', hidden: !parts.length }, parts);
}
function updateBadge(p) {
  for (const wrap of document.querySelectorAll(`.tile-wrap[data-id="${p.id}"]`)) {
    wrap.querySelector('.chip-badges')?.replaceWith(badges(p));
  }
}

// ---------- a photo from the back of a card, full screen ----------
function openPhoto({ photos, index }) {
  const dlg = $('#photo-view');
  let i = index;
  const img = h('img', { alt: '' });
  const caption = h('p', { class: 'pv-caption' });
  const count = h('span', { class: 'pv-count' });
  const show = () => {
    img.src = photos[i].url || photos[i].data;
    caption.textContent = photos[i].caption || '';
    count.textContent = photos.length > 1 ? `${i + 1} / ${photos.length}` : '';
  };
  const step = (d) => { i = (i + d + photos.length) % photos.length; show(); };
  const many = photos.length > 1;
  dlg.replaceChildren(
    h('button', { class: 'dlg-close', type: 'button', 'aria-label': 'Close photo', onclick: () => dlg.close() }, icon('close')),
    h('figure', { class: 'pv-figure' }, img, caption),
    many ? h('button', { class: 'arrow pv-prev', type: 'button', 'aria-label': 'Previous photo', onclick: () => step(-1) }, icon('chevronLeft')) : null,
    many ? h('button', { class: 'arrow pv-next', type: 'button', 'aria-label': 'Next photo', onclick: () => step(1) }, icon('chevronRight')) : null,
    count);
  dlg.onkeydown = (e) => { if (many && e.key === 'ArrowLeft') step(-1); if (many && e.key === 'ArrowRight') step(1); };
  show();
  dlg.showModal();
}
$('#photo-view').addEventListener('click', (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });
$('#viewer').addEventListener('photo-open', (e) => openPhoto(e.detail));

let applyFilter = () => {};
// people in the order the wall shows them: your own card first, then everyone else
const ordered = (list) => [...list].sort((a, b) => (b.id === member?.id) - (a.id === member?.id));
function renderWall() {
  const wall = $('#wall');
  const pinnedP = done.find((p) => p.id === getPin() && p.id !== member?.id);
  const rest = ordered(done.filter((p) => p !== pinnedP));

  const search = h('label', { class: 'search' }, icon('search'),
    h('input', { type: 'search', placeholder: 'Find an officer by nickname', value: query, 'aria-label': 'Find an officer by nickname' }));
  const grid = h('div', { class: 'grid' }, rest.map((p, i) => tileFor(p, i)));
  const none = h('p', { class: 'wall-empty', hidden: true }, 'No one with that nickname.');
  const filter = applyFilter = () => {
    let shown = 0;
    for (const w of grid.children) { w.hidden = query && !w.dataset.search.includes(query); if (!w.hidden) shown++; }
    none.hidden = shown > 0 || !grid.children.length;
  };
  search.querySelector('input').addEventListener('input', (e) => { query = e.target.value.trim().toLowerCase(); filter(); });

  wall.replaceChildren(...[
    h('div', { class: 'wall-head' },
      h('div', {},
        h('h2', {}, 'The officers’ cards'),
        h('p', { class: 'wall-count' }, done.length === 1 ? '1 wishlist so far' : `${done.length} wishlists so far`)),
      search),
    pinnedP ? h('div', { class: 'pinned-row' },
      h('p', { class: 'pinned-label' }, pinImg('pin-small'), 'The officer you drew'),
      h('div', { class: 'grid grid-pinned' }, tileFor(pinnedP))) : null,
    rest.length ? grid : h('div', { class: 'wall-empty' }, 'No wishlists yet. Be the first to write yours!'),
    none,
  ].filter(Boolean));
  filter();
}
renderWall();

// ---------- live: new envelopes, changed cards and comment counts appear without a reload ----------
const countText = (n) => (n === 1 ? '1 wishlist so far' : `${n} wishlists so far`);
async function refreshWall() {
  let fresh;
  try { fresh = (await api('/wishlists')).people.filter((p) => p.done); } catch { return; }
  const old = new Map(done.map((p) => [p.id, p]));
  const sig = (p) => JSON.stringify({ ...p, comments: 0 }); // everything the envelope and card show
  const added = [], changed = [];
  // keep the same objects, so open viewers and click handlers see the new data
  const next = fresh.map((p) => {
    const o = old.get(p.id);
    if (!o) { added.push(p); return p; }
    if (sig(o) !== sig(p)) changed.push(o);
    return Object.assign(o, p);
  });
  const removed = done.filter((p) => !next.includes(p));
  done.splice(0, done.length, ...next);

  const grid = $('#wall .grid:not(.grid-pinned)');
  const pin = getPin();
  if (!grid || !next.length || [...added, ...removed].some((p) => p.id === pin)) {
    // the wall's layout changes (first card, last card, the pinned one): draw it again, keeping the search
    const typing = document.activeElement?.matches('#wall .search input');
    renderWall();
    if (typing) $('#wall .search input').focus();
    return;
  }
  const wrapsOf = (p) => document.querySelectorAll(`.tile-wrap[data-id="${p.id}"]`);
  for (const p of removed) wrapsOf(p).forEach((w) => w.remove());
  for (const p of changed) {
    wrapsOf(p).forEach((w) => {
      const tile = tileFor(p);
      tile.classList.add('no-rise'); // it was already there: no entrance
      w.replaceWith(tile);
    });
  }
  const order = ordered(next.filter((p) => p.id !== pin || p.id === member?.id));
  for (const p of added) {
    const after = order.slice(order.indexOf(p) + 1).map((x) => grid.querySelector(`:scope > .tile-wrap[data-id="${x.id}"]`)).find(Boolean);
    grid.insertBefore(tileFor(p), after || null);
  }
  for (const p of next) updateBadge(p);
  const count = $('#wall .wall-count');
  if (count) count.textContent = countText(next.length);
  applyFilter();
}
// several notes in a row (someone saving, then commenting) make one fetch
let refreshTimer = 0;
const queueRefresh = () => { clearTimeout(refreshTimer); refreshTimer = setTimeout(refreshWall, 350); };
onLive('cards', queueRefresh);
onLive('comments', queueRefresh); // the comment counts on the envelopes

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
      : canPin && h('button', {
        class: 'pill pill-light' + (pinned ? ' on' : ''), type: 'button',
        onclick: () => { togglePin(p); dlg.close(); },
      }, pinImg('pin-small'), pinned ? 'Unpin' : 'Pin as the officer I drew'));
  // the comment thread opens in a panel beside the card
  const label = h('span', {});
  const showCount = (n) => { label.textContent = n ? `Comments · ${n}` : 'Comments'; };
  showCount(p.comments);
  actions.append(h('button', {
    class: 'pill pill-light', type: 'button',
    onclick: () => openComments(p, me, (n) => { p.comments = n; showCount(n); updateBadge(p); }),
  }, icon('comment'), label));
  dlg.replaceChildren(closeBtn, stage, actions);
  dlg.showModal();
  fitCards(stage);
  document.fonts.ready.then(() => fitCards(stage)); // the nickname font may arrive a moment later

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
  const tyOut = tyIn - cardH * 0.5;           // half way out
  const clip = (ty) => `inset(0 0 ${Math.max(0, ty + cardH - envTop - envH)}px 0)`; // hide what's below the envelope
  const ease = 'cubic-bezier(.25, .8, .25, 1)';
  const at = (delay, duration, easing = ease, fill = 'forwards') => ({ delay, duration, easing, fill });

  // a warm glow behind the envelope, and a burst of sparkles where the seal pops
  const glow = h('span', { class: 'opener-glow' });
  const sparks = Array.from({ length: 10 }, () => h('span', { class: 'opener-spark' }));
  stage.prepend(glow);
  stage.append(...sparks);
  const sealX = env.offsetLeft + env.offsetWidth / 2, sealY = envTop + envH * 0.56;

  let t = 0;
  if (fromTile) {
    const a = fromTile.getBoundingClientRect(), b = env.getBoundingClientRect();
    const s = a.width / b.width;
    const dx = a.left + a.width / 2 - (b.left + b.width / 2);
    const dy = a.top + a.height / 2 - (b.top + b.height / 2);
    stage.animate([
      { transform: `translate(${dx}px, ${dy}px) scale(${s})` },
      { offset: 0.78, transform: 'scale(1.04) rotate(1deg)' },
      { transform: 'none' },
    ], at(0, 440, 'cubic-bezier(.3, .6, .3, 1)', 'both'));
    t = 400;
  }
  const sealBase = 'translate(-50%, -50%) rotate(-8deg)';
  seal.animate([
    { transform: sealBase, opacity: 1 },
    { offset: 0.35, transform: `${sealBase} scale(1.18)`, opacity: 1 },
    { transform: `translate(-50%, -80%) rotate(25deg) scale(1.4)`, opacity: 0 },
  ], at(t, 230, 'ease-out'));
  sparks.forEach((el, i) => {
    const a = (i / sparks.length) * Math.PI * 2 + Math.random() * 0.5, d = envH * (0.35 + Math.random() * 0.3);
    el.style.left = sealX + 'px'; el.style.top = sealY + 'px';
    el.animate([
      { transform: 'translate(-50%, -50%) scale(.4)', opacity: 1 },
      { offset: 0.55, opacity: 1 },
      { transform: `translate(calc(-50% + ${Math.cos(a) * d}px), calc(-50% + ${Math.sin(a) * d}px)) scale(.8)`, opacity: 0 },
    ], at(t + 60, 520 + Math.random() * 200, 'cubic-bezier(.1, .7, .3, 1)', 'both')).onfinish = () => el.remove();
  });
  glow.animate([{ opacity: 0, transform: 'scale(.6)' }, { offset: 0.4, opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(1.15)' }],
    at(t + 80, 1300, 'ease-out', 'both')).onfinish = () => glow.remove();
  // The flap: the outside folds up to edge-on, then the liner unfolds above the envelope,
  // behind the card.
  const f0 = t + 90;
  flap.animate([{ zIndex: 4 }, { offset: 0.47, zIndex: 4 }, { offset: 0.47, zIndex: 1 }, { zIndex: 1 }], at(f0, 380, 'linear'));
  flap.querySelector('.flap-out').animate([{ transform: 'rotateX(0deg)' }, { transform: 'rotateX(90deg)', opacity: 0 }], at(f0, 180, 'ease-in'));
  flap.querySelector('.flap-in').animate([{ transform: 'rotateX(-90deg)', opacity: 1 }, { offset: 0.75, transform: 'rotateX(8deg)', opacity: 1 }, { transform: 'rotateX(0deg)', opacity: 1 }], at(f0 + 180, 260, 'ease-out'));
  // the card slides up out of the envelope...
  const c0 = t + 380;
  card.animate([
    { transform: `translateY(${tyIn}px)`, clipPath: clip(tyIn) },
    { transform: `translateY(${tyOut}px)`, clipPath: clip(tyOut) },
  ], at(c0, 380, 'cubic-bezier(.3, .8, .4, 1)', 'both'));
  // ...then rises to its place with a little settle while the envelope falls away
  const c1 = c0 + 360;
  card.animate([
    { transform: `translateY(${tyOut}px) scale(.96)`, clipPath: clip(tyOut) },
    { offset: 0.7, transform: 'translateY(-6px) scale(1.012)', clipPath: 'inset(0 0 0 0)' },
    { transform: 'none', clipPath: 'inset(0 0 0 0)' },
  ], at(c1, 560, 'cubic-bezier(.3, .7, .3, 1)'));
  for (const el of parts) {
    el.animate([{ translate: '0 0', rotate: '0deg', opacity: 1 }, { translate: `0 ${envH * 0.7}px`, rotate: '4deg', opacity: 0 }], at(c1, 440, 'cubic-bezier(.5, 0, .9, .5)'));
  }
  for (const el of extras) el.animate([{ opacity: 0, translate: '0 8px' }, { opacity: 1, translate: '0 0' }], at(c1 + 300, 350, ease, 'both'));

  // A tap or key press while it plays jumps to the end.
  const anims = [...stage.getAnimations({ subtree: true }), ...extras.flatMap((el) => el.getAnimations())];
  const dlg = stage.closest('dialog');
  const skip = (e) => {
    if (anims.every((a) => a.playState === 'finished')) return stop();
    e.preventDefault(); e.stopPropagation();
    for (const a of anims) a.finish();
    stop();
    // the click that follows this tap must not close the dialog (a tap on the backdrop would)
    const eat = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
    dlg.addEventListener('click', eat, { capture: true, once: true });
    setTimeout(() => dlg.removeEventListener('click', eat, true), 600);
  };
  const stop = () => { dlg.removeEventListener('pointerdown', skip, true); dlg.removeEventListener('keydown', skipKey, true); };
  const skipKey = (e) => { if (e.key === 'Enter' || e.key === ' ') skip(e); };
  dlg.addEventListener('pointerdown', skip, true);
  dlg.addEventListener('keydown', skipKey, true);
  Promise.all(anims.map((a) => a.finished)).then(() => {
    // the card ends where it rests anyway; dropping its animations also drops their leftover clip-path
    for (const a of card.getAnimations()) a.cancel();
    env.classList.add('opened');
    stop();
  }, stop);
}

for (const dlg of document.querySelectorAll('dialog')) {
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
}

if (new URLSearchParams(location.search).has('saved')) {
  history.replaceState(null, '', '/');
  toast('Your card is saved! Everyone can see it now.', 'ok');
}

