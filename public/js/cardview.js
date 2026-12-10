// Draws cards, envelopes and wax seals. All artwork is made here and in style.css
// (no image files). User text is only ever inserted with textContent.
import { h, icon } from './ui.js';
import { SEALS, find } from './designs.js';
import { stickerSvg } from './stickers.js';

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

// a ring of leaves with a bow at the bottom
const WREATH = Array.from({ length: 12 }, (_, i) =>
  `<ellipse cx="50" cy="35.5" rx="4.6" ry="2.6" transform="rotate(${i * 30} 50 49) rotate(-30 50 35.5)"/>`).join('')
  + '<circle cx="50" cy="49" r="13.5" fill="none" stroke="currentColor" stroke-width="4.5"/>'
  + '<path d="M50 62l-7 -4.5v9zM50 62l7 -4.5v9z"/><path d="M48.6 63.5l-3.6 7h3.2l2.6 -5M51.4 63.5l3.6 7h-3.2l-2.6 -5"/>';

const ICONS = {
  star: (c) => `<polygon points="${starPoints(50, 51, 18, 7.5)}" fill="${c}"/>`,
  snowflake: (c) => `<g fill="none" stroke="${c}" stroke-width="3.4" stroke-linecap="round">${SNOWFLAKE}</g>`,
  heart: (c) => `<path fill="${c}" d="M50 67C35 56 28 48 31 39.5C34 31 44 30.5 50 38.5C56 30.5 66 31 69 39.5C72 48 65 56 50 67Z"/>`,
  tree: (c) => `<path fill="${c}" d="M50 30L62 45H56L67 59H33L44 45H38ZM46.5 59h7v8h-7z"/>`,
  bell: (c) => `<path fill="${c}" d="M50 33C42.5 33 39.5 39.5 39.5 47V55L34.5 61H65.5L60.5 55V47C60.5 39.5 57.5 33 50 33ZM46 64a4 4 0 0 0 8 0Z"/><circle fill="${c}" cx="50" cy="31" r="2.6"/>`,
  holly: (c) => `<g fill="${c}"><ellipse cx="39.5" cy="45" rx="12" ry="5.8" transform="rotate(-28 39.5 45)"/><ellipse cx="60.5" cy="45" rx="12" ry="5.8" transform="rotate(28 60.5 45)"/><circle cx="50" cy="55" r="4.4"/><circle cx="43.5" cy="60" r="3.8"/><circle cx="56.5" cy="60" r="3.8"/></g>`,
  wreath: (c) => `<g fill="${c}" color="${c}">${WREATH}</g>`,
  candle: (c) => `<g fill="${c}"><path d="M50 29C54.5 35 55.5 39.5 50 42.5C44.5 39.5 45.5 35 50 29Z"/><path d="M43.5 45H56.5V67H43.5ZM43.5 45v6q2 3 4 0v-6z"/><rect x="38" y="66" width="24" height="3.6" rx="1.8"/></g>`,
  ornament: (c) => `<path fill="${c}" fill-rule="evenodd" d="M36 56a14 14 0 1 0 28 0a14 14 0 1 0 -28 0ZM37.2 52.5h25.6v3.6H37.2ZM37.2 58.5h25.6v2.2H37.2Z"/><rect fill="${c}" x="45.5" y="37.5" width="9" height="5" rx="1"/><circle cx="50" cy="34.5" r="2.8" fill="none" stroke="${c}" stroke-width="1.8"/>`,
  gift: (c) => `<g fill="${c}"><path fill-rule="evenodd" d="M36 48h28v18H36ZM48.4 48h3.2v18h-3.2Z"/><path fill-rule="evenodd" d="M34 41h32v6H34ZM48.4 41h3.2v6h-3.2Z"/><ellipse cx="44" cy="36.5" rx="6" ry="3.4" transform="rotate(-25 44 36.5)"/><ellipse cx="56" cy="36.5" rx="6" ry="3.4" transform="rotate(25 56 36.5)"/></g>`,
  moon: (c) => `<g fill="${c}"><path d="M46.96 34.03A18 18 0 1 0 64.96 58.03A15 15 0 0 1 46.96 34.03Z"/><polygon points="${starPoints(61, 37, 6, 2.5)}"/></g>`,
  candycane: (c) => `<path d="M56 67V42a7 7 0 0 0 -14 0v2" fill="none" stroke="${c}" stroke-width="6" stroke-linecap="round"/>`,
  gingerbread: (c) => `<g fill="${c}"><circle cx="50" cy="35" r="6.5"/><path d="M41 44H59Q65 44 65 48.5Q65 53 60 53H58L61.5 64Q62.5 68 59 68Q56.5 68 55.5 65.5L50 58L44.5 65.5Q43.5 68 41 68Q37.5 68 38.5 64L42 53H40Q35 53 35 48.5Q35 44 41 44Z"/></g>`,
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
  if (seal.sticker) {
    const src = 'data:image/svg+xml,' + encodeURIComponent(stickerSvg(seal.sticker));
    sealCache.set(key, src);
    return src;
  }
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
  const img = h('img', { class: cls, src: sealSrc(sealId, nickname), alt: '', draggable: 'false' });
  if (find('seal', sealId).sticker) img.classList.add('is-sticker');
  return img;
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
  // each item with its link (links[i] belongs to items[i]; empty rows are skipped)
  const items = (person.items || []).map((text, i) => ({ text, link: person.links?.[i] || '' })).filter((x) => x.text && x.text.trim());
  card.append(...[
    h('div', { class: 'xcard-nick' }, person.nickname || 'Your nickname'),
    opts.nameOnly ? null : h('div', { class: 'xcard-label' }, 'Wishlist'),
    opts.nameOnly ? null : opts.skeleton
      ? h('div', { class: 'xcard-skel', 'aria-hidden': 'true' }, h('span'), h('span'), h('span'))
      : items.length
      ? h('ol', { class: 'xcard-items' }, items.slice(0, opts.maxItems || 5).map((x) =>
        h('li', {}, x.text, opts.links && x.link ? linkChip(x.link) : null)))
      : h('p', { class: 'xcard-empty' }, opts.emptyText || 'Your wishes go here'),
    !opts.nameOnly && person.notes && !opts.hideNotes ? h('p', { class: 'xcard-notes' }, person.notes) : null,
  ].filter(Boolean));
  // The box is what gets sized by the page; the card's sizes (cqw) are relative to it.
  const photos = opts.back ? (person.photos || []) : [];
  if (!photos.length) return h('div', { class: 'xcard-box' }, card);

  // With photos the card has a back: the same card design, with the photos instead of the list.
  // The peeled-up bottom-right corner turns it over. Tapping a photo sends a 'photo-open' event.
  const back = h('div', { class: `xcard xcard-back card-${d.card}` },
    h('div', { class: 'xcard-label' }, 'Photos'),
    h('div', { class: `xcard-photos n${photos.length}` }, photos.map((p, i) => h('button', {
      class: 'xcard-photo', type: 'button', 'aria-label': p.caption ? `Photo: ${p.caption}` : `Photo ${i + 1}`,
      onclick: (e) => e.currentTarget.dispatchEvent(new CustomEvent('photo-open', { bubbles: true, detail: { photos, index: i } })),
    }, h('img', { src: p.url || p.data, alt: '', loading: 'lazy', draggable: 'false' }),
      p.caption ? h('span', { class: 'xcard-caption' }, p.caption) : null))));
  back.inert = true;
  const box = h('div', { class: 'xcard-box has-back' }, h('div', { class: 'xcard-flip' }, card, back));
  // each side has its own folded corner, so it turns over with the card; it goes first in the card
  // so that fitCards, which measures the last line, doesn't count it
  const peel = (iconName, label, title) => h('button', { class: 'xcard-peel', type: 'button', 'aria-label': label, title }, icon(iconName));
  const toBack = peel('camera', 'Turn the card over to see the photos', 'Photos');
  const toFront = peel('flip', 'Turn the card back to the wishlist', 'Wishlist');
  card.prepend(toBack); back.prepend(toFront);
  const turn = () => {
    const flipped = box.classList.toggle('flipped');
    card.inert = flipped; back.inert = !flipped;
    (flipped ? toFront : toBack).focus({ preventScroll: true });
  };
  toBack.addEventListener('click', turn);
  toFront.addEventListener('click', turn);
  return box;
}

// The shop link under a wishlist item: just the site's name (the full address is long and noisy).
function linkChip(raw) {
  // as typed in the designer it may lack https:// (the server adds it when saving)
  const href = /^[a-z][a-z0-9+.-]*:/i.test(raw.trim()) ? raw.trim() : 'https://' + raw.trim();
  let host;
  try { host = new URL(href).hostname.replace(/^www\./, ''); } catch { return null; }
  if (!/^https?:/i.test(href) || !host.includes('.')) return null;
  return h('a', { class: 'xcard-link', href, target: '_blank', rel: 'noopener noreferrer nofollow ugc', title: href }, icon('link'), host);
}

// Shrinks the writing on cards that are on the page until everything fits on the card
// (a long wishlist would otherwise run off the bottom). Short wishlists keep the full size.
export function fitCards(root) {
  for (const card of root.querySelectorAll('.xcard:not(.xcard-back)')) {
    if (!card.clientHeight) continue; // not laid out (hidden): nothing to measure
    // Where the writing must end: above the bottom padding (where some cards draw a border or band).
    // Measured from the last line itself, since browsers disagree on what scrollHeight includes.
    const limit = card.clientHeight - parseFloat(getComputedStyle(card).paddingBottom);
    const fits = () => {
      const last = card.lastElementChild;
      return !last || last.offsetTop + last.offsetHeight <= limit + 1;
    };
    let lo = 0.4, hi = 1;
    card.style.setProperty('--fit', '1');
    if (fits()) continue;
    for (let i = 0; i < 7; i++) {   // binary search for the biggest size that fits
      const mid = (lo + hi) / 2;
      card.style.setProperty('--fit', mid.toFixed(3));
      if (fits()) lo = mid; else hi = mid;
    }
    card.style.setProperty('--fit', lo.toFixed(3));
  }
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
export const isLight = (hex) => {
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
    opts.card ? renderCard(person, { links: true, back: true }) : null,
    h('span', { class: 'envl-front' }),
    h('span', { class: 'envl-flap' },
      h('span', { class: 'flap-out' }, h('span', { class: 'flap-shadow' }), h('span', { class: 'flap-face' })),
      h('span', { class: 'flap-in' })),
    sealImg(d.seal, person.nickname, 'envl-seal'),
    label,
  ].filter(Boolean));
  return env;
}
