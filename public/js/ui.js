// Small shared helpers for every page. All user text is inserted with
// textContent (never innerHTML) so nobody can inject code through a letter.

import { loadKey, clearKeys } from './keystore.js';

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

// Sending a letter: no cookies, no referrer — the server can't tell who you are.
export async function anonSend(body) {
  const res = await fetch('/anon/send', {
    method: 'POST',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    let msg = 'Could not send the letter';
    try { msg = (await res.json()).error || msg; } catch { /* empty */ }
    throw new Error(msg);
  }
}

export function toast(message, kind = 'info') {
  let box = $('#toasts');
  if (!box) { box = h('div', { id: 'toasts', 'aria-live': 'polite' }); document.body.append(box); }
  const t = h('div', { class: `toast toast-${kind}` }, message);
  box.append(t);
  setTimeout(() => t.classList.add('out'), 3800);
  setTimeout(() => t.remove(), 4300);
}

export function setBusy(button, busy, busyLabel = 'Please wait…') {
  if (busy) {
    button.dataset.label = button.textContent;
    button.textContent = busyLabel;
    button.disabled = true;
  } else {
    button.textContent = button.dataset.label || button.textContent;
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
export function fmtShort(ms) {
  return new Date(ms).toLocaleString('en-PH', {
    timeZone: TZ, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  });
}

// Live countdown text, e.g. "10d 4h 12m 3s". Calls onDone once when it reaches zero.
export function countdown(el, targetIso, serverOffset = 0, onDone) {
  const target = Date.parse(targetIso);
  let done = false;
  const tick = () => {
    const left = target - (Date.now() + serverOffset);
    if (left <= 0) {
      el.textContent = 'It’s party time! 🎉';
      if (!done) { done = true; onDone?.(); }
      return;
    }
    const s = Math.floor(left / 1000);
    const d = Math.floor(s / 86400), hr = Math.floor((s % 86400) / 3600);
    const m = Math.floor((s % 3600) / 60), sec = s % 60;
    el.textContent = `${d ? d + 'd ' : ''}${hr}h ${m}m ${sec}s`;
  };
  tick();
  return setInterval(tick, 1000);
}

// Logged-in pages: get state + the unlocked private key, or send to the right page.
export async function requireUnlocked() {
  let state;
  try {
    state = await api('/state');
  } catch (e) {
    if (e.status === 401) location.replace('/');
    throw e;
  }
  if (state.me.status !== 'active') { location.replace('/setup'); throw new Error('setup'); }
  if (state.me.role === 'admin') { location.replace('/admin'); throw new Error('admin'); }
  const key = await loadKey(state.me.id);
  if (!key) { await logout('/?locked=1'); throw new Error('locked'); }
  state.serverOffset = state.serverNow - Date.now();
  return { state, key };
}

// Admin pages: logged in as an admin account (no letter keys needed).
export async function requireAdmin() {
  let state;
  try {
    state = await api('/state');
  } catch (e) {
    if (e.status === 401) location.replace('/');
    throw e;
  }
  if (state.me.status !== 'active') { location.replace('/setup'); throw new Error('setup'); }
  if (state.me.role !== 'admin') { location.replace('/home'); throw new Error('member'); }
  return state;
}

// Where to go after logging in.
export function homeFor(me) {
  if (me.status !== 'active') return '/setup';
  if (me.role === 'admin') return '/admin';
  return me.wishlistDone ? '/home' : '/setup#wishlist';
}

export async function logout(to = '/') {
  try { await api('/logout', { method: 'POST', body: {} }); } catch { /* ignore */ }
  await clearKeys();
  location.replace(to);
}

// ---------- falling snow ----------
export function startSnow() {
  const canvas = $('#snow');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let w, hgt, flakes;
  const resize = () => {
    w = canvas.width = innerWidth * devicePixelRatio;
    hgt = canvas.height = innerHeight * devicePixelRatio;
    const n = Math.min(140, Math.round(innerWidth / 9));
    flakes = Array.from({ length: n }, () => ({
      x: Math.random() * w, y: Math.random() * hgt,
      r: (Math.random() * 2.2 + 0.8) * devicePixelRatio,
      s: (Math.random() * 0.6 + 0.3) * devicePixelRatio,
      d: Math.random() * Math.PI * 2,
    }));
  };
  const draw = () => {
    ctx.clearRect(0, 0, w, hgt);
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    for (const f of flakes) {
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fill();
      if (!reduce) {
        f.d += 0.01;
        f.y += f.s;
        f.x += Math.sin(f.d) * 0.4 * devicePixelRatio;
        if (f.y > hgt + 5) { f.y = -5; f.x = Math.random() * w; }
      }
    }
    if (!reduce) requestAnimationFrame(draw);
  };
  addEventListener('resize', () => { resize(); if (reduce) draw(); });
  resize();
  draw();
}
