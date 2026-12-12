// Small shared helpers for every page. All user text is inserted with
// textContent (never innerHTML) so nobody can inject code through a wishlist.

export const $ = (sel, root = document) => root.querySelector(sel);

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch('/api' + path, {
    method,
    credentials: 'same-origin',
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch { /* empty */ }
  if (!res.ok) {
    const err = new Error(data?.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export function toast(message, kind = 'info') {
  let box = $('#toasts');
  if (!box) { box = h('div', { id: 'toasts', 'aria-live': 'polite' }); document.body.append(box); }
  const t = h('div', { class: `toast toast-${kind}` }, message);
  box.append(t);
  setTimeout(() => t.classList.add('out'), 3800);
  setTimeout(() => t.remove(), 4300);
}

// Busy state that keeps the button's icons: the original children come back afterwards.
const saved = new WeakMap();
export function setBusy(button, busy, busyLabel = 'Please wait…') {
  if (busy) {
    if (!saved.has(button)) saved.set(button, [...button.childNodes]);
    button.replaceChildren(h('span', { class: 'spinner', 'aria-hidden': 'true' }), busyLabel);
    button.disabled = true;
  } else {
    if (saved.has(button)) { button.replaceChildren(...saved.get(button)); saved.delete(button); }
    button.disabled = false;
  }
}

export function showError(el, err) {
  el.textContent = err ? (err.message || String(err)) : '';
  el.hidden = !err;
}

const TZ = 'Asia/Manila';
export function fmtDate(iso) {
  return new Date(iso).toLocaleString('en-PH', {
    timeZone: TZ, weekday: 'short', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit',
  });
}

// Live countdown into four boxes (days / hours / minutes / seconds).
export function countdown(el, targetIso) {
  const target = Date.parse(targetIso);
  const units = [['days', 86400], ['hrs', 3600], ['min', 60], ['sec', 1]];
  const nums = units.map(() => h('b'));
  el.replaceChildren(...units.map(([label], i) => h('span', { class: 'cd-unit' }, nums[i], h('small', {}, label))));
  const tick = () => {
    let s = Math.max(0, Math.floor((target - Date.now()) / 1000));
    if (s === 0) { el.replaceChildren(h('span', { class: 'cd-done' }, 'It’s party time!')); clearInterval(timer); return; }
    units.forEach(([, size], i) => { nums[i].textContent = String(Math.floor(s / size)).padStart(2, '0'); s %= size; });
  };
  const timer = setInterval(tick, 1000);
  tick();
}

// Who is signed in on this browser, or null.
export async function getMe() {
  try { return (await api('/me')).me; } catch { return null; }
}

export const signInUrl = (next) => '/auth/google' + (next ? '?next=' + encodeURIComponent(next) : '');

export async function logout(to = '/') {
  try { await api('/logout', { method: 'POST', body: {} }); } catch { /* ignore */ }
  location.replace(to);
}

// A yes/no question in a small glass dialog, in place of the browser's confirm().
// Resolves true if the visitor confirms. opts: { title, text, yes, icon, danger }
export function ask({ title, text = '', yes = 'OK', icon: iconName = 'help', danger = false }) {
  return new Promise((resolve) => {
    let answer = false;
    const dlg = h('dialog', { class: 'confirm-dlg' + (danger ? ' is-danger' : ''), 'aria-labelledby': 'confirm-title' });
    const yesBtn = h('button', { class: 'btn btn-primary', type: 'button', onclick: () => { answer = true; dlg.close(); } }, yes);
    const noBtn = h('button', { class: 'btn btn-glass', type: 'button', onclick: () => dlg.close() }, 'Cancel');
    dlg.append(
      h('span', { class: 'confirm-icon', 'aria-hidden': 'true' }, icon(iconName)),
      h('h2', { id: 'confirm-title' }, title),
      text ? h('p', { class: 'muted' }, text) : null,
      h('div', { class: 'confirm-actions' }, noBtn, yesBtn),
    );
    dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); }); // click outside = cancel
    dlg.addEventListener('close', () => { dlg.remove(); resolve(answer); });
    document.body.append(dlg);
    dlg.showModal();
    noBtn.focus(); // Enter by accident doesn't confirm
  });
}

export async function confirmLogout(to = '/') {
  if (await ask({ title: 'Sign out?', text: 'You can sign back in any time.', yes: 'Sign out', icon: 'logout' })) await logout(to);
}


// ---------- icons (our own static SVG markup only, never user text) ----------
const ICON_PATHS = {
  arrowRight: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  arrowLeft: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  chevronLeft: '<path d="M15 18l-6-6 6-6"/>',
  chevronRight: '<path d="M9 18l6-6-6-6"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  music: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
  musicOff: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/><path d="M3 3l18 18"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
  shield: '<path d="M12 3l7 3v6c0 4.5-3 7.6-7 9-4-1.4-7-4.5-7-9V6z"/><path d="M9 12l2 2 4-4"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17.2v.3"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  eraser: '<path d="M8 20h12M5.5 14.5l8-8 5 5-8 8H8z"/><path d="M10 9.9l5 5"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M16 7l3 3M14 9l2 2"/>',
  logout: '<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3"/><path d="M10 17l-5-5 5-5M5 12h11"/>',
  comment: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-4.5 4v-4h0A2.5 2.5 0 0 1 4 13.5z"/>',
  send: '<path d="M4 12l16-8-6 16-2.5-6.5z"/><path d="M11.5 13.5L20 4"/>',
  anon: '<path d="M3 11.5h18"/><path d="M5.5 11.5L7.5 5h9l2 6.5"/><circle cx="7.5" cy="16.5" r="2.6"/><circle cx="16.5" cy="16.5" r="2.6"/><path d="M10.1 16.2q1.9-1.2 3.8 0"/>',
  smile: '<circle cx="12" cy="12" r="8.5"/><path d="M8.6 14.2a4.4 4.4 0 0 0 6.8 0"/><path d="M9.3 9.6h.01M14.7 9.6h.01" stroke-width="2.6"/>',
  reply: '<path d="M10 8L5 12.5l5 4.5"/><path d="M5 12.5h9a5 5 0 0 1 5 5V19"/>',
  link: '<path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1.2 1.2"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1.2-1.2"/>',
  camera: '<path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h2.2l1.5-2h5.6l1.5 2h2.2A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z"/><circle cx="12" cy="13" r="3.3"/>',
  flip: '<path d="M4 9a8 8 0 0 1 14.5-3.5L20 7"/><path d="M20 3v4h-4"/><path d="M20 15a8 8 0 0 1-14.5 3.5L4 17"/><path d="M4 21v-4h4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7.5 8-7.5s8 3.1 8 7.5"/>',
  pin: '<path d="M9 3.5h6l-.9 5.6 3.4 3.4v2H6.5v-2l3.4-3.4z" fill="currentColor"/><path d="M12 14.5V21"/>',
  tree: '<path d="M12 2.5l4.5 6h-2.5l4 5.5h-3l3.5 5H5.5l3.5-5h-3l4-5.5H7.5z" fill="currentColor" stroke="none"/><path d="M12 19v3"/>',
};
export function icon(name, cls = 'icon') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', cls);
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.innerHTML = ICON_PATHS[name];
  return svg;
}

// Google's "G" mark for the sign-in button.
export function googleLogo() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 48 48');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = '<path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>';
  return svg;
}

// Site header: brand on the left, the right side is filled in by each page.
export function brand() {
  return h('a', { class: 'brand', href: '/' },
    h('img', { class: 'brand-logo', src: '/img/ssc-logo.png', alt: '', width: '132', height: '144' }),
    h('span', { class: 'brand-name' }, 'SSC Wishlist 2026'));
}

// ---------- falling snow ----------
export function startSnow() {
  const canvas = $('#snow');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Soft dots don't need a phone's full 3x resolution; 1.5x looks the same and is 4x less to draw.
  const dpr = Math.min(devicePixelRatio || 1, 1.5);
  let w = 0, hgt = 0, cssW = 0, flakes = [];
  const resize = () => {
    // Phones change the height while scrolling (the address bar slides away). Rebuilding the
    // canvas then is slow and makes the snow jump, so only the width starts the snow over;
    // the canvas just grows to the tallest height seen.
    const newH = Math.round(innerHeight * dpr);
    if (innerWidth === cssW && newH <= hgt) return;
    const rebuild = innerWidth !== cssW;
    cssW = innerWidth;
    w = canvas.width = Math.round(innerWidth * dpr);
    hgt = canvas.height = Math.max(newH, rebuild ? 0 : hgt);
    canvas.style.height = hgt / dpr + 'px'; // may be taller than the screen; the rest is just off-screen
    if (!rebuild) return;
    const n = Math.min(90, Math.round(innerWidth / 16));
    flakes = Array.from({ length: n }, () => ({
      x: Math.random() * w, y: Math.random() * hgt,
      r: (Math.random() * 1.6 + 0.6) * dpr,
      s: (Math.random() * 0.6 + 0.3) * dpr,
      d: Math.random() * Math.PI * 2,
    }));
  };
  const draw = () => {
    ctx.clearRect(0, 0, w, hgt);
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.beginPath(); // one path for all the flakes: one fill instead of 90
    for (const f of flakes) {
      ctx.moveTo(f.x + f.r, f.y);
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      if (!reduce) {
        f.d += 0.01;
        f.y += f.s;
        f.x += Math.sin(f.d) * 0.4 * dpr;
        if (f.y > hgt + 5) { f.y = -5; f.x = Math.random() * w; }
      }
    }
    ctx.fill();
    if (!reduce) requestAnimationFrame(draw);
  };
  addEventListener('resize', () => { resize(); if (reduce) draw(); });
  resize();
  draw();
}
