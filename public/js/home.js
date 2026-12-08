import { $, h, api, toast, fmtDate, countdown, getMe, startSnow } from './ui.js';

startSnow();

const [data, me] = await Promise.all([api('/wishlists'), getMe()]);

$('#party-date').textContent = fmtDate(data.partyAt);
countdown($('#party-countdown'), data.partyAt);

// Top-right button: "Log in", or "My account" once logged in.
const btn = $('#account-btn');
if (me?.role === 'member') {
  btn.textContent = `👤 ${me.nickname} · My account`;
  btn.href = '/account';
} else if (me?.role === 'admin') {
  btn.textContent = 'Admin panel';
  btn.href = '/admin';
}

// Your monito/monita is remembered only on this device, never sent to the server.
const PIN = 'monito';
const getPin = () => Number(localStorage.getItem(PIN)) || null;
const setPin = (id) => (id ? localStorage.setItem(PIN, String(id)) : localStorage.removeItem(PIN));

const people = data.people;
const myId = me?.role === 'member' ? me.id : null;

function wishBody(p) {
  return [
    p.done
      ? h('ol', { class: 'wish-items' }, p.items.map((i) => h('li', {}, i)))
      : h('p', { class: 'muted' }, 'No wishlist yet. Check back later!'),
    p.notes ? h('p', { class: 'wish-notes' }, '📌 ', p.notes) : null,
  ];
}

function render() {
  const el = $('#main');
  const others = people.filter((p) => p.id !== myId);
  const ready = people.filter((p) => p.done).length;

  const search = h('input', {
    type: 'search', placeholder: 'Search by name or nickname…', 'aria-label': 'Search wishlists',
    autocomplete: 'off', class: 'search',
  });
  const grid = h('div', { class: 'wish-grid' });
  const empty = h('p', { class: 'card center muted', hidden: true }, 'No one matches that name.');

  // Nudge a logged-in member who hasn't made a wishlist yet.
  const nudge = myId && !me.wishlistDone
    ? h('div', { class: 'card pin-card' },
      h('h2', {}, `Hi ${me.nickname}! You don’t have a wishlist yet 🎁`),
      h('p', {}, 'Help your Secret Santa pick the perfect gift.'),
      h('a', { class: 'btn btn-primary', href: '/account' }, 'Make my wishlist'))
    : null;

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
    unpin.addEventListener('click', () => { setPin(null); render(); });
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
      render();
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

  el.replaceChildren(...[
    nudge,
    pinCard,
    h('div', { class: 'card' },
      h('h2', {}, 'Everyone’s wishlists'),
      h('p', { class: 'muted' }, `Drew your monito/monita at the face-to-face draw? Find them here. ${ready} of ${people.length} have a wishlist so far.`),
      search,
    ),
    empty,
    grid,
  ].filter(Boolean));
}

render();
