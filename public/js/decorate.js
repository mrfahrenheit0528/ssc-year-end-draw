import { $, h, api, toast, setBusy, getMe, startSnow, icon, googleLogo, signInUrl, brand } from './ui.js';
import { renderCard, renderTile, sealImg, fitCards } from './cardview.js';
import { startMusic } from './music.js';
import { CARDS, ENVELOPES, SEALS, FONTS, COLORS, DEFAULT_DESIGN, cleanDesign, tidyNickname, nicknameKey } from './designs.js';

startSnow();

const DRAFT = 'card-draft';
const PHOTO_DRAFT = 'card-draft-photos'; // kept apart: big, and only rewritten when the photos change
const MAX_PHOTOS = 4;
const me = await getMe();
if (me?.role === 'admin') location.replace('/admin');
const member = me?.role === 'member' ? me : null;

function loadDraft() {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT));
    if (d && typeof d === 'object') {
      let photos = [];
      try { photos = JSON.parse(localStorage.getItem(PHOTO_DRAFT)) || []; } catch { /* ignore */ }
      return { links: [], ...d, photos: Array.isArray(photos) ? photos.slice(0, MAX_PHOTOS) : [], design: cleanDesign(d.design) || { ...DEFAULT_DESIGN } };
    }
  } catch { /* ignore */ }
  return null;
}
const blank = () => ({ nickname: member?.nickname || '', items: [], links: [], notes: '', photos: [], design: { ...DEFAULT_DESIGN } });

let state;
let editing = false;
const draft = loadDraft();

async function save(card, btn) {
  const label = btn?.querySelector('.btn-festive-label');
  if (label) { setBusy(label, true, 'Saving…'); btn.disabled = true; }
  try {
    await api('/card', { method: 'PUT', body: {
      nickname: card.nickname, items: card.items, links: card.links || [], notes: card.notes, design: card.design,
      // photos already saved go by id; new ones as the shrunk JPEG
      photos: (card.photos || []).map((p) => (p.id ? { id: p.id, caption: p.caption || '' } : { data: p.data, caption: p.caption || '' })),
    } });
    localStorage.removeItem(DRAFT);
    localStorage.removeItem(PHOTO_DRAFT);
    location.replace('/?saved=1');
  } catch (e) {
    if (label) { setBusy(label, false); btn.disabled = false; }
    toast(e.message, 'error');
    if (e.status === 409) await loadTaken(); // the nickname was taken meanwhile: go back and pick another
    if (!state) { state = card; history.replaceState(null, '', '/decorate'); start(); }
    else if (e.status === 409) go(0);
  }
}

function persist() {
  if (!editing) localStorage.setItem(DRAFT, JSON.stringify({ ...state, photos: undefined }));
}

// ---------- the steps ----------
const STEPS = [stepName, stepWishlist, stepCard, stepStyle, stepEnvelope, stepSeal];
let step = 0;

const STEP_NAMES = ['Nickname', 'Wishlist', 'Card', 'Nickname style', 'Envelope', 'Seal'];

function start() {
  $('#brand').replaceWith(brand());
  const close = $('#close');
  close.append(icon('close'));
  // the music button sits beside the close button
  const tools = h('div', { class: 'flow-tools' });
  close.replaceWith(tools);
  tools.append(close);
  startMusic(null, { mount: tools });
  go(0);
}

function go(n) {
  step = n;
  // progress: a string of Christmas lights, lit up to the current step
  $('#lights').replaceChildren(...STEPS.map((_, i) => h('li', { class: i < step ? 'on' : i === step ? 'on now' : '', title: STEP_NAMES[i] })));
  document.body.dataset.step = String(step);
  $('#flow').replaceChildren(...STEPS[step]().filter(Boolean));
  fitCards($('#flow'));
  document.fonts.ready.then(() => fitCards($('#flow'))); // fonts can change the sizes
  scrollTo({ top: 0 });
  $('#flow').querySelector('[autofocus]')?.focus();
}

// valid() says whether Next can be pressed; ready() runs when it is, and can still say no (showing why).
function nextButton(valid = () => true, ready = () => true) {
  const last = step === STEPS.length - 1;
  const btn = h('button', { class: 'btn-festive btn-next', type: 'button' },
    h('span', { class: 'btn-festive-label' }, last ? 'Save my wishlist' : 'Next', icon('arrowRight')));
  const check = () => { btn.disabled = !valid(); };
  btn.addEventListener('click', () => {
    if (!valid() || !ready()) return;
    if (!last) return go(step + 1);
    if (member) save(state, btn);
    else openSaveDialog();
  });
  check();
  return { btn, check };
}

const head = (title, sub) => [
  h('p', { class: 'eyebrow flow-step' }, `${editing ? 'Edit card' : 'New card'} · Step ${step + 1} of ${STEPS.length}`),
  h('h1', { class: 'flow-h' }, title),
  sub ? h('p', { class: 'flow-sub' }, sub) : null,
];
// The bottom of each step: Back (except on the first) and the big Next button.
const foot = (btn) => h('div', { class: 'flow-foot' },
  step > 0 ? h('button', { class: 'btn-back', type: 'button', onclick: () => go(step - 1) }, icon('arrowLeft'), 'Back') : null,
  btn);

// 1. Nickname
function stepName() {
  const input = h('input', { class: 'big-input', maxlength: '30', value: state.nickname, autofocus: true, 'aria-label': 'Nickname', placeholder: 'Your nickname' });
  const count = h('span', { class: 'big-count' });
  const clear = h('button', { class: 'big-clear', type: 'button', 'aria-label': 'Clear' }, icon('close'));
  const note = h('p', { class: 'big-note', role: 'status' });
  const { btn, check } = nextButton(() => state.nickname.trim().length > 0 && !isTaken(state.nickname));
  const update = () => {
    state.nickname = input.value;
    count.textContent = `${input.value.length} / 30`;
    const taken = isTaken(input.value);
    field.classList.toggle('is-taken', taken);
    note.textContent = taken ? `“${tidyNickname(input.value)}” is already taken. Try another one.` : '';
    persist(); check();
  };
  const field = h('div', { class: 'big-field' }, clear, input, count);
  input.addEventListener('input', update);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !btn.disabled) btn.click(); });
  clear.addEventListener('click', () => { input.value = ''; update(); input.focus(); });
  update();
  return [...head('What should we call you?', 'It goes on top of your card. Everyone sees it, so a nickname is perfect.'),
    field, note, foot(btn)];
}

// Nicknames already on finished cards (not counting your own), so a taken one can't be picked.
let takenKeys = new Set();
const isTaken = (name) => !!nicknameKey(name) && takenKeys.has(nicknameKey(name));
async function loadTaken() {
  try {
    const { people } = await api('/wishlists');
    takenKeys = new Set(people.filter((p) => p.named && p.id !== member?.id).map((p) => nicknameKey(p.nickname)));
  } catch { /* the server checks again when saving */ }
}

// 2. Wishlist
// The same check the server makes when the card is saved, so a bad link is caught on this step.
// Returns what's wrong with it, or '' if it's fine (or empty).
function linkProblem(raw) {
  let s = (raw || '').trim();
  if (!s) return '';
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = 'https://' + s;
  let u;
  try { u = new URL(s); } catch { return 'That isn’t a web address. Paste the whole link, like https://shopee.ph/…'; }
  if ((u.protocol !== 'https:' && u.protocol !== 'http:') || !u.hostname.includes('.') || u.username || u.password) {
    return 'That isn’t a web address. Paste the whole link, like https://shopee.ph/…';
  }
  return '';
}

function stepWishlist() {
  const examples = ['e.g. A good book (any mystery novel)', 'e.g. Tumbler, black or white', 'e.g. Chocolate or chips', 'Optional', 'Optional'];
  state.links ??= [];
  // before moving on, every link must be a web address; the first bad one gets the focus
  const linkChecks = [];
  const { btn, check } = nextButton(() => state.items.some((s) => s && s.trim()),
    () => linkChecks.every((ok, i) => !(state.links[i] || '').trim() || ok()));
  const rows = examples.map((ph, i) => {
    const input = h('input', { class: 'dark-input', maxlength: '150', placeholder: ph, value: state.items[i] || '', autofocus: i === 0, 'aria-label': `Wish ${i + 1}` });
    input.addEventListener('input', () => { state.items[i] = input.value; persist(); check(); });
    // an optional shop link, behind the link button so the list stays short
    const link = h('input', { class: 'dark-input wish-link', type: 'url', inputmode: 'url', maxlength: '1000', placeholder: 'Paste a link (Shopee, Lazada…)', value: state.links[i] || '', 'aria-label': `Link for wish ${i + 1}` });
    const linkErr = h('p', { class: 'wish-link-error', role: 'alert', hidden: true });
    const linkRow = h('div', { class: 'wish-link-row', hidden: !state.links[i] }, icon('link'), link, linkErr);
    const showProblem = () => {
      const p = linkProblem(link.value);
      linkErr.textContent = p; linkErr.hidden = !p;
      link.classList.toggle('bad', !!p);
      link.setAttribute('aria-invalid', String(!!p));
      return p;
    };
    linkChecks[i] = () => { if (!showProblem()) return true; linkRow.hidden = false; toggle.setAttribute('aria-expanded', 'true'); link.focus(); return false; };
    link.addEventListener('blur', showProblem);
    const toggle = h('button', { class: 'wish-link-btn' + (state.links[i] ? ' on' : ''), type: 'button', title: 'Add a link', 'aria-label': `Add a link to wish ${i + 1}`, 'aria-expanded': String(!!state.links[i]) }, icon('link'));
    toggle.addEventListener('click', () => {
      linkRow.hidden = !linkRow.hidden;
      toggle.setAttribute('aria-expanded', String(!linkRow.hidden));
      if (!linkRow.hidden) link.focus();
    });
    link.addEventListener('input', () => { state.links[i] = link.value.trim(); if (!linkErr.hidden) showProblem(); toggle.classList.toggle('on', !!state.links[i]); persist(); });
    return h('li', {}, h('div', { class: 'wish-row' }, h('span', { class: 'wish-no' }, String(i + 1)), input, toggle), linkRow);
  });
  const notes = h('textarea', { class: 'dark-input', maxlength: '400', rows: '3', placeholder: 'Sizes, favorite colors, allergies, things you don’t want…', 'aria-label': 'Notes for your Secret Santa' });
  notes.value = state.notes || '';
  notes.addEventListener('input', () => { state.notes = notes.value; persist(); });
  return [...head('What’s on your wishlist?', 'Up to five things. Only the first is required.'),
    h('div', { class: 'wish-form' }, h('ol', { class: 'wish-list' }, rows),
      h('label', { class: 'dark-label' }, 'Notes for your Secret Santa (optional)', notes),
      photoPicker()),
    foot(btn)];
}

// ---------- photos for the back of the card ----------
// Each photo is shrunk here before it's kept: at most 1280 px, as a JPEG. That keeps uploads small
// on mobile data, and drawing it anew leaves out the hidden details phones add (like the location).
async function shrinkPhoto(file) {
  let src;
  try {
    src = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    // older browsers: read it as a data: URL (blob: URLs are not allowed by this site's security policy)
    const url = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); });
    src = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = url; });
  }
  const w = src.width, hgt = src.height;
  for (const [max, q] of [[1280, 0.82], [1024, 0.75], [800, 0.7]]) {
    const k = Math.min(1, max / Math.max(w, hgt));
    const c = document.createElement('canvas');
    c.width = Math.round(w * k); c.height = Math.round(hgt * k);
    c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
    const data = c.toDataURL('image/jpeg', q);
    if (data.length < 1.1e6) return data; // under ~800 KB
  }
  throw new Error('That photo is too large');
}

function savePhotoDraft() {
  if (editing) return;
  try { localStorage.setItem(PHOTO_DRAFT, JSON.stringify(state.photos)); }
  catch { toast('Your photos are too big to keep in this browser before you sign in. Save your card to keep them.', 'error'); }
}

function photoPicker() {
  state.photos ??= [];
  const grid = h('div', { class: 'photo-grid' });
  const file = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true });
  const paint = () => {
    const tiles = state.photos.map((p, i) => {
      const cap = h('input', { class: 'photo-cap', maxlength: '60', placeholder: 'Caption (optional)', value: p.caption || '', 'aria-label': `Caption for photo ${i + 1}` });
      cap.addEventListener('input', () => { p.caption = cap.value; savePhotoDraft(); });
      return h('div', { class: 'photo-tile' },
        h('img', { src: p.url || p.data, alt: '' }),
        h('button', { class: 'photo-del', type: 'button', 'aria-label': `Remove photo ${i + 1}`, onclick: () => { state.photos.splice(i, 1); savePhotoDraft(); paint(); } }, icon('close')),
        cap);
    });
    if (state.photos.length < MAX_PHOTOS) {
      tiles.push(h('button', { class: 'photo-add', type: 'button', onclick: () => file.click() },
        icon('plus'), h('span', {}, state.photos.length ? 'Add another' : 'Add a photo')));
    }
    grid.replaceChildren(...tiles);
  };
  file.addEventListener('change', async () => {
    const picked = [...file.files].slice(0, MAX_PHOTOS - state.photos.length);
    file.value = '';
    for (const f of picked) {
      try {
        state.photos.push({ data: await shrinkPhoto(f), caption: '' });
        paint();
      } catch (e) {
        toast(e.message || 'That file isn’t a photo this browser can open', 'error');
      }
    }
    savePhotoDraft();
  });
  paint();
  return h('div', { class: 'photo-picker' },
    h('p', { class: 'dark-label' }, 'Photos for the back of your card (optional)',
      h('small', {}, 'Up to 4, like the exact item or color you want. Everyone can see them.')),
    grid, file);
}

// A picker: big preview with arrows, a label, and a strip of thumbnails.
function picker({ key, list, preview, thumb, thumbClass = '' }) {
  const stage = h('div', { class: 'stage' });
  const label = h('p', { class: 'flow-sub picker-label' });
  const strip = h('div', { class: `thumbs ${thumbClass}`, role: 'radiogroup' });
  const index = () => Math.max(0, list.findIndex((x) => x.id === state.design[key]));
  const set = (i) => {
    state.design[key] = list[(i + list.length) % list.length].id;
    persist();
    paint();
  };
  const paint = () => {
    const i = index();
    label.textContent = `${list[i].name} · ${i + 1} / ${list.length}`;
    stage.replaceChildren(preview());
    fitCards(stage);
    [...strip.children].forEach((b, j) => { b.classList.toggle('on', j === i); b.setAttribute('aria-checked', String(j === i)); });
  };
  list.forEach((item, j) => {
    strip.append(h('button', { class: 'thumb', type: 'button', role: 'radio', title: item.name, 'aria-label': item.name, onclick: () => set(j) }, thumb(item)));
  });
  paint();
  const arrows = h('div', { class: 'stage-row' },
    h('button', { class: 'arrow', type: 'button', 'aria-label': 'Previous', onclick: () => set(index() - 1) }, icon('chevronLeft')),
    stage,
    h('button', { class: 'arrow', type: 'button', 'aria-label': 'Next design', onclick: () => set(index() + 1) }, icon('chevronRight')));
  return { label, arrows, strip, paint };
}

const cardPreview = () => h('div', { class: 'preview-card' }, renderCard(state, { maxItems: 5, links: true, back: true }));
const tilePreview = () => h('div', { class: 'preview-tile' }, renderTile(state));

// 3. Card
function stepCard() {
  const p = picker({
    key: 'card', list: CARDS, preview: cardPreview,
    thumb: (item) => renderCard({ ...state, design: { ...state.design, card: item.id } }, { nameOnly: true }),
    thumbClass: 'thumbs-cards',
  });
  return [...head('Choose your card'), p.label, p.arrows, p.strip, foot(nextButton().btn)];
}

// 4. Nickname style: font + color
function stepStyle() {
  const stage = h('div', { class: 'stage' });
  const label = h('p', { class: 'flow-sub picker-label' });
  const fonts = h('div', { class: 'thumbs thumbs-fonts', role: 'radiogroup', 'aria-label': 'Font' });
  const colors = h('div', { class: 'swatches', role: 'radiogroup', 'aria-label': 'Color' });
  const paint = () => {
    const f = FONTS.find((x) => x.id === state.design.font);
    const c = COLORS.find((x) => x.id === state.design.color);
    label.textContent = `${f.name} · ${c.name}`;
    stage.replaceChildren(cardPreview());
    fitCards(stage);
    [...fonts.children].forEach((b) => { const on = b.dataset.id === f.id; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); });
    [...colors.children].forEach((b) => { const on = b.dataset.id === c.id; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); });
  };
  for (const f of FONTS) {
    const b = h('button', { class: 'thumb thumb-font', type: 'button', role: 'radio', title: f.name, onclick: () => { state.design.font = f.id; persist(); paint(); } },
      h('span', { class: 'font-sample' }, state.nickname.trim().slice(0, 10) || 'Aa'), h('small', {}, f.name));
    b.dataset.id = f.id;
    b.firstChild.style.fontFamily = f.family;
    fonts.append(b);
  }
  for (const c of COLORS) {
    const b = h('button', { class: 'swatch', type: 'button', role: 'radio', title: c.name, 'aria-label': c.name, onclick: () => { state.design.color = c.id; persist(); paint(); } });
    b.dataset.id = c.id;
    b.style.setProperty('--swatch', c.hex);
    colors.append(b);
  }
  paint();
  return [...head('Style your nickname'), label, h('div', { class: 'stage-row' }, stage), fonts, colors, foot(nextButton().btn)];
}

// 5. Envelope
function stepEnvelope() {
  const p = picker({
    key: 'envelope', list: ENVELOPES, preview: tilePreview,
    thumb: (item) => renderTile({ ...state, design: { ...state.design, envelope: item.id } }, { empty: true }),
    thumbClass: 'thumbs-envelopes',
  });
  return [...head('Pick an envelope'), p.label, p.arrows, p.strip, foot(nextButton().btn)];
}

// 6. Seal: a wax seal or a sticker, chosen from two tabs
function stepSeal() {
  const isSticker = (id) => !!SEALS.find((x) => x.id === id)?.sticker;
  const kind = isSticker(state.design.seal) ? 'sticker' : 'wax';
  const list = SEALS.filter((x) => !!x.sticker === (kind === 'sticker'));
  const lastPick = { wax: sealMemory.wax, sticker: sealMemory.sticker };
  const tab = (k, text) => h('button', {
    class: 'seg-btn' + (k === kind ? ' on' : ''), type: 'button', role: 'tab', 'aria-selected': String(k === kind),
    onclick: () => {
      if (k === kind) return;
      sealMemory[kind] = state.design.seal;
      state.design.seal = lastPick[k] || SEALS.find((x) => !!x.sticker === (k === 'sticker')).id;
      persist();
      go(step);
    },
  }, text);
  const tabs = h('div', { class: 'seg', role: 'tablist', 'aria-label': 'Seal or sticker' }, tab('wax', 'Wax seal'), tab('sticker', 'Sticker'));
  const p = picker({
    key: 'seal', list, preview: tilePreview,
    thumb: (item) => sealImg(item.id, state.nickname, 'thumb-seal'),
    thumbClass: 'thumbs-seals' + (kind === 'sticker' ? ' thumbs-stickers' : ''),
  });
  return [...head(kind === 'sticker' ? 'Seal it with a sticker' : 'Seal it with wax'), p.label, p.arrows, tabs, p.strip, foot(nextButton().btn)];
}
const sealMemory = { wax: null, sticker: null }; // the last pick in each tab, to restore it when switching back

// ---------- not signed in yet: save with Google ----------
function openSaveDialog() {
  persist();
  const dlg = $('#save-dlg');
  dlg.replaceChildren(
    h('button', { class: 'dlg-close', type: 'button', 'aria-label': 'Close', onclick: () => dlg.close() }, icon('close')),
    h('h2', {}, 'Save your card'),
    h('p', { class: 'dlg-note' }, icon('shield'), 'Only SSC officers on the list can save a card'),
    h('a', { class: 'btn btn-google', href: signInUrl('/decorate#save') }, googleLogo(), 'Continue with Google'),
    h('p', { class: 'dlg-small' }, 'Use your ', h('b', {}, '@my.cspc.edu.ph'), ' account. Your card waits in this browser until you sign in.'),
  );
  dlg.showModal();
}
$('#save-dlg').addEventListener('click', (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });

// ---------- start (after everything above is defined) ----------
// Came back from Google sign-in with a card waiting in this browser: save it now.
if (member && location.hash === '#save' && draft) {
  await save(draft);
} else {
  if (member) {
    const card = await api('/card');
    if (card.done) { editing = true; state = { nickname: card.nickname, items: card.items, links: card.links || [], notes: card.notes, photos: card.photos || [], design: card.design }; }
  }
  state ??= draft || blank();
  await loadTaken();
  history.replaceState(null, '', '/decorate');
  start();
}
