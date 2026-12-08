// Background music, played quietly on the home, decorate and admin pages.
// The tracks are the audio files in public/audio (the server lists them at /api/music).
//
// Continuity: going from one page to the next reloads the page, which would restart the song,
// so the current track and position are kept in sessionStorage and the next page picks up
// where the last one left off.
//
// Browsers don't let a page play sound until the visitor interacts with the site. Most let a
// page that was opened by a click on the same site play right away; otherwise the music
// starts on the first click, tap or key press. The visitor can turn it off with the music
// button (remembered on this device).
import { h, icon, api } from './ui.js';

const VOLUME = 0.2;          // 0 to 1
const KEY = 'music';         // localStorage: 'off' when the visitor muted it
const POS = 'music-pos';     // sessionStorage: { track, time, at }

// Shuffle: a new random order for each visit, kept for the whole visit so that moving to
// another page doesn't reshuffle (and the song carries on).
const ORDER = 'music-order';
function shuffled(tracks) {
  try {
    const kept = JSON.parse(sessionStorage.getItem(ORDER));
    if (Array.isArray(kept) && kept.length === tracks.length && kept.every((t) => tracks.includes(t))) return kept;
  } catch { /* make a new order */ }
  const list = [...tracks];
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  sessionStorage.setItem(ORDER, JSON.stringify(list));
  return list;
}

// opts.mount: an element to put the button in (otherwise it floats in the bottom-right corner).
export async function startMusic(tracks, opts = {}) {
  if (!tracks) tracks = (await api('/music').catch(() => ({ music: [] }))).music;
  if (!tracks?.length) return;
  tracks = shuffled(tracks);

  const audio = new Audio();
  audio.preload = 'auto';
  audio.volume = 0;
  audio.loop = tracks.length === 1;
  let index = 0;
  let wanted = localStorage.getItem(KEY) !== 'off';
  let fade;

  const load = (i, time = 0) => {
    index = (i + tracks.length) % tracks.length;
    audio.src = tracks[index];
    if (time > 0) audio.addEventListener('loadedmetadata', () => {
      audio.currentTime = audio.duration ? time % audio.duration : time;
    }, { once: true });
  };

  // Where the last page stopped. If it was only a moment ago, add the time spent loading this
  // page so the song keeps its pace; after a long gap (like signing in with Google), just resume.
  const saved = () => {
    try {
      const s = JSON.parse(sessionStorage.getItem(POS));
      if (!s || tracks[s.track] !== s.src) return null;
      const gap = (Date.now() - s.at) / 1000;
      return { track: s.track, time: s.time + (gap < 15 ? gap : 0) };
    } catch { return null; }
  };
  const save = () => {
    if (audio.paused && !audio.currentTime) return;
    sessionStorage.setItem(POS, JSON.stringify({ track: index, src: tracks[index], time: audio.currentTime, at: Date.now() }));
  };
  const resume = saved();
  load(resume?.track ?? 0, resume?.time ?? 0);

  audio.addEventListener('ended', () => { load(index + 1); play(); });
  audio.addEventListener('error', () => { if (tracks.length > 1) { load(index + 1); if (wanted) play(); } });
  let lastSave = 0;
  audio.addEventListener('timeupdate', () => { if (Date.now() - lastSave > 1000) { lastSave = Date.now(); save(); } });
  addEventListener('pagehide', save);

  const fadeTo = (target, ms, then) => {
    clearInterval(fade);
    const from = audio.volume, t0 = performance.now();
    fade = setInterval(() => {
      const k = Math.min(1, (performance.now() - t0) / ms);
      audio.volume = from + (target - from) * k;
      if (k === 1) { clearInterval(fade); then?.(); }
    }, 40);
  };

  const btn = h('button', { class: 'music-btn' + (opts.mount ? ' music-btn-inline' : ''), type: 'button' });
  const paint = () => {
    btn.classList.toggle('on', !audio.paused);
    btn.setAttribute('aria-pressed', String(wanted));
    btn.setAttribute('aria-label', wanted ? 'Turn music off' : 'Turn music on');
    btn.title = btn.getAttribute('aria-label');
    btn.replaceChildren(icon(wanted ? 'music' : 'musicOff'), h('span', { class: 'music-bars', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')),
      h('span', { class: 'music-hint', 'aria-hidden': 'true' }, 'Tap anywhere for music'));
    if (!wanted) btn.classList.remove('blocked');
  };
  audio.addEventListener('play', paint);
  audio.addEventListener('pause', paint);

  // A song carried over from the last page comes back quickly; a fresh start fades in gently.
  let first = true;
  function play() {
    const ms = first && resume ? 350 : 2000;
    return audio.play()
      .then(() => { first = false; btn.classList.remove('blocked'); fadeTo(VOLUME, ms); })
      .catch(() => { if (wanted) btn.classList.add('blocked'); paint(); });
  }
  const stop = () => fadeTo(0, 400, () => { audio.pause(); save(); });

  btn.addEventListener('click', () => {
    wanted = !wanted;
    localStorage.setItem(KEY, wanted ? 'on' : 'off');
    if (wanted) play(); else stop();
    paint();
  });

  // If the browser blocked it, start on the visitor's first interaction (the button handles its own clicks).
  const kick = (e) => {
    if (!btn.contains(e.target) && wanted && audio.paused) play();
  };
  const GESTURES = ['pointerdown', 'pointerup', 'touchend', 'mousedown', 'click', 'keydown'];
  for (const t of GESTURES) addEventListener(t, kick, true);
  audio.addEventListener('playing', () => {
    for (const t of GESTURES) removeEventListener(t, kick, true);
  }, { once: true });

  // Quiet while the tab is hidden; back when it returns.
  document.addEventListener('visibilitychange', () => {
    if (!wanted) return;
    if (document.hidden) { clearInterval(fade); audio.pause(); save(); }
    else { audio.volume = 0; play(); }
  });
  // Coming back with the browser's Back button can restore this page as it was: catch up with
  // wherever the other page got to.
  addEventListener('pageshow', (e) => {
    if (!e.persisted || !wanted) return;
    const s = saved();
    if (s) load(s.track, s.time);
    first = true;
    audio.volume = 0;
    play();
  });

  paint();
  if (opts.mount) opts.mount.prepend(btn); else document.body.append(btn);
  if (wanted) play();
}
