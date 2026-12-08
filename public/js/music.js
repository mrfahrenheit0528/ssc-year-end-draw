// Background music for the home page, played quietly.
// The tracks are the audio files in public/audio (the server lists them). Browsers don't let a
// page play sound until the visitor interacts with it, so the music starts on the first click,
// tap or key press, unless the visitor turned it off with the button (remembered on this device).
import { h, icon } from './ui.js';

const VOLUME = 0.2;          // 0 to 1
const KEY = 'music';         // localStorage: 'off' when the visitor muted it

export function startMusic(tracks) {
  if (!tracks?.length) return;
  const audio = new Audio();
  audio.preload = 'auto';
  audio.volume = 0;
  audio.loop = tracks.length === 1;
  let index = 0;
  let wanted = localStorage.getItem(KEY) !== 'off';
  let fade;

  const load = (i) => { index = (i + tracks.length) % tracks.length; audio.src = tracks[index]; };
  load(0);
  audio.addEventListener('ended', () => { load(index + 1); play(); });
  audio.addEventListener('error', () => { if (tracks.length > 1) { load(index + 1); if (wanted) play(); } });

  const fadeTo = (target, ms, then) => {
    clearInterval(fade);
    const from = audio.volume, t0 = performance.now();
    fade = setInterval(() => {
      const k = Math.min(1, (performance.now() - t0) / ms);
      audio.volume = from + (target - from) * k;
      if (k === 1) { clearInterval(fade); then?.(); }
    }, 40);
  };

  const btn = h('button', { class: 'music-btn', type: 'button' });
  const paint = () => {
    const on = !audio.paused;
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-pressed', String(wanted));
    btn.setAttribute('aria-label', wanted ? 'Turn music off' : 'Turn music on');
    btn.title = btn.getAttribute('aria-label');
    btn.replaceChildren(icon(wanted ? 'music' : 'musicOff'), h('span', { class: 'music-bars', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')));
  };
  audio.addEventListener('play', paint);
  audio.addEventListener('pause', paint);

  function play() {
    return audio.play().then(() => fadeTo(VOLUME, 2000)).catch(() => {});
  }
  const stop = () => fadeTo(0, 400, () => audio.pause());

  btn.addEventListener('click', () => {
    wanted = !wanted;
    localStorage.setItem(KEY, wanted ? 'on' : 'off');
    if (wanted) play(); else stop();
    paint();
  });

  // Start on the visitor's first interaction (the button handles its own clicks).
  const kick = (e) => {
    if (!btn.contains(e.target) && wanted && audio.paused) play();
  };
  for (const t of ['pointerdown', 'keydown']) addEventListener(t, kick, true);
  audio.addEventListener('playing', () => {
    for (const t of ['pointerdown', 'keydown']) removeEventListener(t, kick, true);
  }, { once: true });

  // Quiet while the tab is hidden; back when it returns.
  document.addEventListener('visibilitychange', () => {
    if (!wanted) return;
    if (document.hidden) { clearInterval(fade); audio.pause(); }
    else { audio.volume = 0; play(); }
  });

  paint();
  document.body.append(btn);
  if (wanted) play(); // may be blocked until the first interaction; that's fine
}
