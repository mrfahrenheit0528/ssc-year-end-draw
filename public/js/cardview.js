// Draws cards, envelopes and wax seals. All artwork is made here and in style.css
// (no image files). User text is only ever inserted with textContent.
import { h } from './ui.js';
import { SEALS, find } from './designs.js';

// ---------- wax seals (SVG images) ----------
function mix(hex, toward, amount) {
  const n = parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  const t = toward === 'white' ? 255 : 0;
  return '#' + c.map((v) => Math.round(v + (t - v) * amount).toString(16).padStart(2, '0')).join('');
}

function blobPath() {
  let d = '';
  for (let i = 0; i <= 90; i++) {
    const a = (i / 90) * Math.PI * 2;
    const r = 45 + 2.2 * Math.sin(7 * a) + 1.5 * Math.sin(11 * a + 1) + 1.1 * Math.sin(17 * a + 2);
    d += `${i ? 'L' : 'M'}${(50 + r * Math.cos(a)).toFixed(1)} ${(50 + r * Math.sin(a)).toFixed(1)}`;
  }
  return d + 'Z';
}
const BLOB = blobPath();

function starPoints(cx, cy, R, r) {
  const pts = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rad = i % 2 ? r : R;
    pts.push(`${(cx + rad * Math.cos(a)).toFixed(1)},${(cy + rad * Math.sin(a)).toFixed(1)}`);
  }
  return pts.join(' ');
}

const SNOWFLAKE = [0, 60, 120].map((deg) =>
  `<g transform="rotate(${deg} 50 50)"><path d="M50 33V67M50 39l-5-5M50 39l5-5M50 61l-5 5M50 61l5 5"/></g>`).join('');

const ICONS = {
  star: (c) => `<polygon points="${starPoints(50, 51, 18, 7.5)}" fill="${c}"/>`,
  snowflake: (c) => `<g fill="none" stroke="${c}" stroke-width="3.4" stroke-linecap="round">${SNOWFLAKE}</g>`,
  heart: (c) => `<path fill="${c}" d="M50 67C35 56 28 48 31 39.5C34 31 44 30.5 50 38.5C56 30.5 66 31 69 39.5C72 48 65 56 50 67Z"/>`,
  tree: (c) => `<path fill="${c}" d="M50 30L62 45H56L67 59H33L44 45H38ZM46.5 59h7v8h-7z"/>`,
  bell: (c) => `<path fill="${c}" d="M50 33C42.5 33 39.5 39.5 39.5 47V55L34.5 61H65.5L60.5 55V47C60.5 39.5 57.5 33 50 33ZM46 64a4 4 0 0 0 8 0Z"/><circle fill="${c}" cx="50" cy="31" r="2.6"/>`,
  holly: (c) => `<g fill="${c}"><ellipse cx="39.5" cy="45" rx="12" ry="5.8" transform="rotate(-28 39.5 45)"/><ellipse cx="60.5" cy="45" rx="12" ry="5.8" transform="rotate(28 60.5 45)"/><circle cx="50" cy="55" r="4.4"/><circle cx="43.5" cy="60" r="3.8"/><circle cx="56.5" cy="60" r="3.8"/></g>`,
  initial: (c, letter) => `<text x="50" y="52" fill="${c}" text-anchor="middle" dominant-baseline="central" font-family="Georgia, 'Times New Roman', serif" font-size="36" font-weight="700">${letter}</text>`,
};

const sealCache = new Map();
export function sealSrc(sealId, nickname = '') {
  const seal = find('seal', sealId);
  let letter = String(nickname).trim().charAt(0).toUpperCase();
  if (!/^[A-Z0-9]$/.test(letter)) letter = '';
  const kind = seal.id === 'initial' && !letter ? 'star' : seal.id;
  const key = `${seal.id}:${letter}`;
  if (sealCache.has(key)) return sealCache.get(key);
  const w = seal.wax;
  const icon = ICONS[kind];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
<defs><radialGradient id="g" cx="36%" cy="30%" r="80%"><stop offset="0" stop-color="${mix(w, 'white', 0.32)}"/><stop offset=".5" stop-color="${w}"/><stop offset="1" stop-color="${mix(w, 'black', 0.38)}"/></radialGradient></defs>
<path d="${BLOB}" fill="url(#g)"/>
<circle cx="50" cy="50" r="31" fill="none" stroke="${mix(w, 'black', 0.32)}" stroke-width="3" opacity=".55"/>
<circle cx="50.8" cy="50.8" r="31" fill="none" stroke="${mix(w, 'white', 0.45)}" stroke-width="1" opacity=".45"/>
<g transform="translate(-.9 -.9)">${icon(mix(w, 'black', 0.42), letter)}</g>
<g transform="translate(.9 .9)">${icon(mix(w, 'white', 0.4), letter)}</g>
${icon(w, letter)}
<ellipse cx="36" cy="28" rx="11" ry="5" fill="#fff" opacity=".18" transform="rotate(-30 36 28)"/>
</svg>`;
  const src = 'data:image/svg+xml,' + encodeURIComponent(svg);
  sealCache.set(key, src);
  return src;
}

export function sealImg(sealId, nickname, cls = 'seal') {
  return h('img', { class: cls, src: sealSrc(sealId, nickname), alt: '', draggable: 'false' });
}

// ---------- cards ----------
// person: { nickname, items, notes, design }. opts.preview limits the items shown.
export function renderCard(person, opts = {}) {
  const d = person.design;
  const font = find('font', d.font);
  const color = find('color', d.color);
  const card = h('div', { class: `xcard card-${d.card}` });
  card.style.setProperty('--nick-font', font.family);
  card.style.setProperty('--nick-scale', font.scale);
  card.style.setProperty('--nick-color', color.hex);
  const items = (person.items || []).filter(Boolean);
  card.append(...[
    h('div', { class: 'xcard-nick' }, person.nickname || 'Your nickname'),
    opts.nameOnly ? null : h('div', { class: 'xcard-label' }, 'Wishlist'),
    opts.nameOnly ? null : opts.skeleton
      ? h('div', { class: 'xcard-skel', 'aria-hidden': 'true' }, h('span'), h('span'), h('span'))
      : items.length
      ? h('ol', { class: 'xcard-items' }, items.slice(0, opts.maxItems || 5).map((i) => h('li', {}, i)))
      : h('p', { class: 'xcard-empty' }, opts.emptyText || 'Your wishes go here'),
    !opts.nameOnly && person.notes && !opts.hideNotes ? h('p', { class: 'xcard-notes' }, person.notes) : null,
  ].filter(Boolean));
  // The box is what gets sized by the page; the card's sizes (cqw) are relative to it.
  return h('div', { class: 'xcard-box' }, card);
}

// ---------- the card in its envelope ----------
export function renderTile(person, opts = {}) {
  const d = person.design;
  const tile = h(opts.button ? 'button' : 'div', { class: `tile env-${d.envelope}` + (opts.empty ? ' tile-empty' : ''), type: opts.button ? 'button' : null });
  tile.append(...[
    h('span', { class: 'env-back' }),
    h('span', { class: 'env-flap' }),
    opts.empty ? null : renderCard(person, { maxItems: 3, hideNotes: true, nameOnly: opts.nameOnly, skeleton: opts.skeleton }),
    h('span', { class: 'env-front' }),
    sealImg(d.seal, person.nickname),
  ].filter(Boolean));
  return tile;
}

// ---------- the closed envelope, with the nickname written on a label ----------
// Layers, bottom to top: back (inside of the envelope), [card], front pocket, flap, seal, label.
// The flap has two faces so it shows the liner when it opens.
const isLight = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 190;
};
export function renderEnvelope(person, opts = {}) {
  const d = person.design;
  const font = find('font', d.font);
  const color = find('color', d.color);
  const env = h(opts.button ? 'button' : 'div', {
    class: `envl env-${d.envelope}` + (opts.className ? ' ' + opts.className : ''),
    type: opts.button ? 'button' : null,
  });
  const label = h('span', { class: 'envl-label' + (isLight(color.hex) ? ' is-dark' : '') },
    h('span', { class: 'envl-name' }, person.nickname));
  label.style.setProperty('--nick-font', font.family);
  label.style.setProperty('--nick-scale', font.scale);
  label.style.setProperty('--nick-color', color.hex);
  env.append(...[
    h('span', { class: 'envl-back' }),
    opts.card ? renderCard(person) : null,
    h('span', { class: 'envl-front' }),
    h('span', { class: 'envl-flap' },
      h('span', { class: 'flap-out' }, h('span', { class: 'flap-shadow' }), h('span', { class: 'flap-face' })),
      h('span', { class: 'flap-in' })),
    sealImg(d.seal, person.nickname, 'envl-seal'),
    label,
  ].filter(Boolean));
  return env;
}
