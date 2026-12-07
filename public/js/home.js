import {
  $, h, api, anonSend, toast, setBusy, showError, fmtDate, fmtShort, countdown,
  requireUnlocked, logout, startSnow,
} from './ui.js';
import {
  openSealed, sealTo, revealProof, verifyReveal, deriveFromSecret, unwrapPrivate, wrapPrivate, randomSalt,
} from './crypto-core.js';
import { wishlistForm } from './wishlist-form.js';

startSnow();

const { state, key } = await requireUnlocked();
const me = state.me;
const S = state.settings;
const now = () => Date.now() + state.serverOffset;

$('#event-title').textContent = S.title;
document.title = S.title;
$('#party-date').textContent = fmtDate(S.partyAt);
countdown($('#party-countdown'), S.partyAt, state.serverOffset);
if (me.role === 'admin') $('#admin-link').hidden = false;
$('#logout').addEventListener('click', () => logout());

// Load everything up-front, so the server sees the same requests from everyone
// and can't learn anything from what you look at or when you send.
const [dir, wls, asg, sendKey] = await Promise.all([
  api('/directory'), api('/wishlists'), api('/assignment'), api('/send-key'),
]);
const people = new Map(dir.people.map((p) => [p.id, p]));
const wishlists = new Map(wls.wishlists.map((w) => [w.id, w]));

// Decrypt my draw result (only my key can open these).
let draw = asg;
let matchId = null, givingToken = null, mySantaToken = null;
async function openDraw(a) {
  draw = a;
  if (a.giving) {
    try {
      const g = JSON.parse(await openSealed(key, a.giving));
      matchId = g.recipientId;
      givingToken = g.token;
    } catch { /* not readable */ }
  }
  if (a.santa) {
    try { mySantaToken = JSON.parse(await openSealed(key, a.santa)).token; } catch { /* ignore */ }
  }
}
await openDraw(asg);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const proofMessage = (to, text, sentAt) => JSON.stringify(['ssc-yearend-letter', to, text, sentAt]);

// ---------- unread badge ----------
const seenKey = `seen-letters:${me.id}`;
const seen = new Set(JSON.parse(localStorage.getItem(seenKey) || '[]'));
function setBadge(n) {
  const b = $('#mail-badge');
  b.textContent = n;
  b.hidden = !n;
}
api('/inbox').then((ib) => setBadge(ib.letters.filter((l) => !seen.has(l.id)).length)).catch(() => {});

// ---------- tabs ----------
const renderers = { match: renderMatch, mailbox: renderMailbox, write: renderWrite, wishlist: renderWishlist, account: renderAccount };

function route() {
  const [name, query] = location.hash.slice(1).split('?');
  const tab = renderers[name] ? name : 'match';
  for (const t of Object.keys(renderers)) $('#tab-' + t).hidden = t !== tab;
  for (const a of document.querySelectorAll('.tabs a')) {
    if (a.dataset.tab === tab) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  renderers[tab]($('#tab-' + tab), new URLSearchParams(query || ''));
}
addEventListener('hashchange', route);
$('#loading').remove();
route();

// ---------- My Monito/Monita ----------
function renderMatch(el) {
  if (!S.drawOpen) {
    el.replaceChildren(h('div', { class: 'card center' },
      h('div', { class: 'big-emoji' }, '⏳'),
      h('h2', {}, 'The drawing period hasn’t started yet'),
      h('p', {}, 'When the admin opens the drawing period, come back here to draw your monito/monita. Make sure your wishlist is ready in the meantime!'),
      h('a', { class: 'btn btn-primary', href: '#wishlist' }, 'Check my wishlist'),
    ));
    return;
  }
  if (!draw.inDraw) {
    el.replaceChildren(h('div', { class: 'card center' },
      h('div', { class: 'big-emoji' }, '❄️'),
      h('h2', {}, 'You’re not in this draw'),
      h('p', {}, 'You may have set up your account after the drawing period started, or your account was reset. Please message the admin.'),
    ));
    return;
  }
  if (!draw.drawn) return renderDrawStage(el);
  const p = people.get(matchId);
  if (!p) {
    el.replaceChildren(h('div', { class: 'card center' },
      h('div', { class: 'big-emoji' }, '⚠️'),
      h('h2', {}, 'We couldn’t open your result'),
      h('p', {}, 'Please refresh the page. If this keeps happening, message the admin.'),
    ));
    return;
  }

  const reveal = () => {
    sessionStorage.setItem('revealed', '1');
    const wl = wishlists.get(p.id);
    box.replaceChildren(...[
      h('p', { class: 'eyebrow' }, 'You are the Secret Santa of'),
      h('h2', { class: 'match-name' }, p.nickname),
      h('p', { class: 'muted' }, p.name),
      S.budget ? h('p', { class: 'note' }, `Gift budget: ${S.budget}`) : null,
      h('div', { class: 'wish-view' },
        h('h3', {}, `${p.nickname}'s wishlist`),
        wl && wl.items.length
          ? h('ol', {}, wl.items.map((i) => h('li', {}, i)))
          : h('p', { class: 'muted' }, 'They haven’t made a wishlist yet. Check back later!'),
        wl?.notes ? h('p', { class: 'wish-notes' }, '📌 ', wl.notes) : null,
      ),
      h('div', { class: 'row center' },
        h('a', { class: 'btn btn-primary', href: `#write?to=${p.id}` }, 'Write them a letter 💌'),
        h('button', {
          class: 'btn', type: 'button',
          onclick: () => { sessionStorage.removeItem('revealed'); renderMatch(el); },
        }, 'Hide'),
      ),
    ].filter(Boolean));
  };

  const box = h('div', { class: 'card center match-card' },
    h('button', { class: 'gift-button', type: 'button', onclick: reveal },
      h('span', { class: 'gift-emoji', 'aria-hidden': 'true' }, '🎁'),
      h('span', {}, 'Tap to reveal your monito/monita'),
    ),
    h('p', { class: 'small muted' }, 'Make sure nobody is peeking! 🤫'),
  );
  el.replaceChildren(box);
  if (sessionStorage.getItem('revealed')) reveal();
}

function renderDrawStage(el) {
  const name = h('strong', { class: 'slip-name' });
  const box = h('div', { class: 'drawbox', 'aria-hidden': 'true' },
    h('div', { class: 'slip' }, h('span', { class: 'slip-label' }, 'Your monito/monita'), name),
    h('div', { class: 'drawbox-body' }),
    h('div', { class: 'drawbox-lid' }),
  );
  const status = h('p', { class: 'muted', 'aria-live': 'polite' }, 'Make sure nobody is peeking! 🤫');
  const err = h('p', { class: 'error', role: 'alert', hidden: true });
  const btn = h('button', { class: 'btn btn-primary btn-big', type: 'button' }, 'Draw my monito/monita 🎲');
  const card = h('div', { class: 'card center draw-stage' },
    h('p', { class: 'eyebrow' }, 'The drawing period is open!'),
    h('h2', {}, 'Time to draw your monito/monita'),
    box, status, err, btn,
  );
  btn.addEventListener('click', async () => {
    showError(err, null);
    setBusy(btn, true, 'Drawing…');
    box.classList.add('shaking');
    status.textContent = 'Shuffling the names…';
    try {
      const [res] = await Promise.all([api('/draw', { method: 'POST', body: {} }), wait(2000)]);
      await openDraw(res);
      const p = people.get(matchId);
      if (!p) throw new Error('We couldn’t open your result. Please refresh the page.');
      name.textContent = p.nickname;
      box.classList.remove('shaking');
      box.classList.add('open');
      btn.remove();
      status.textContent = `🎉 You are ${p.nickname}'s Secret Santa!`;
      confetti(card);
      sessionStorage.setItem('revealed', '1');
      await wait(3200);
      renderMatch(el);
    } catch (e) {
      box.classList.remove('shaking');
      status.textContent = '';
      showError(err, e);
      setBusy(btn, false);
    }
  });
  el.replaceChildren(card);
}

function confetti(container) {
  const colors = ['#b4232c', '#d9a441', '#2f7a4b', '#ffffff', '#e86b73'];
  for (let i = 0; i < 60; i++) {
    const c = h('span', { class: 'confetti' });
    c.style.left = Math.random() * 100 + '%';
    c.style.background = colors[i % colors.length];
    c.style.animationDelay = Math.random() * 0.6 + 's';
    c.style.animationDuration = 1.8 + Math.random() * 1.4 + 's';
    container.append(c);
    setTimeout(() => c.remove(), 4000);
  }
}

// ---------- Mailbox ----------
async function renderMailbox(el) {
  el.replaceChildren(h('p', { class: 'card center muted' }, 'Opening your letters…'));
  let inbox;
  try {
    inbox = await api('/inbox');
  } catch (e) {
    el.replaceChildren(h('p', { class: 'card error' }, e.message));
    return;
  }

  const letters = [];
  for (const l of inbox.letters) {
    const L = { ...l, ok: false };
    try {
      L.p = JSON.parse(await openSealed(key, l.payload));
      L.ok = typeof L.p.text === 'string';
    } catch { /* can't open */ }
    if (L.ok && L.p.from) {
      const sender = people.get(L.p.from.id);
      const valid = sender && await verifyReveal(key, sender.pubKey, proofMessage(me.id, L.p.text, L.p.sentAt), L.p.from.proof);
      L.signer = valid ? sender : null;
      L.badSign = !valid;
    }
    L.fromSanta = L.ok && mySantaToken && L.p.santa === mySantaToken;
    letters.push(L);
  }
  letters.sort((a, b) => (b.p?.sentAt || 0) - (a.p?.sentAt || 0));

  const parts = [
    h('div', { class: 'section-head' },
      h('h2', {}, 'Your mailbox'),
      h('button', { class: 'btn btn-small', type: 'button', onclick: () => renderMailbox(el) }, '↻ Refresh'),
    ),
  ];

  if (inbox.waiting > 0) {
    const cd = h('span', { class: 'countdown' });
    countdown(cd, inbox.unlockAt, state.serverOffset, () => setTimeout(() => renderMailbox(el), 1500));
    parts.push(h('div', { class: 'card sealed-card' },
      h('div', { class: 'big-emoji' }, '🔒'),
      h('h3', {}, `${inbox.waiting} sealed letter${inbox.waiting > 1 ? 's' : ''} waiting for you`),
      h('p', {}, `They open on ${fmtDate(inbox.unlockAt)}.`),
      cd,
    ));
  }

  if (!letters.length && !inbox.waiting) {
    parts.push(h('div', { class: 'card center' },
      h('div', { class: 'big-emoji' }, '📭'),
      h('p', {}, 'No letters yet. Why not write one to someone?'),
      h('a', { class: 'btn btn-primary', href: '#write' }, 'Write a letter ✍️'),
    ));
  }

  parts.push(h('div', { class: 'letters' }, letters.map((L) => {
    if (!L.ok) {
      return h('article', { class: 'letter letter-broken' },
        h('p', {}, 'This letter couldn’t be opened. It may have been sent to an old key.'));
    }
    return h('article', { class: 'letter' + (L.fromSanta ? ' letter-santa' : '') + (seen.has(L.id) ? '' : ' is-new') },
      h('div', { class: 'letter-tags' },
        L.fromSanta ? h('span', { class: 'tag tag-santa' }, '🎅 From your Secret Santa') : null,
        L.sealed ? h('span', { class: 'tag' }, '🔓 Party-day letter') : null,
        seen.has(L.id) ? null : h('span', { class: 'tag tag-new' }, 'New'),
      ),
      h('p', { class: 'letter-body' }, L.p.text),
      L.signer
        ? h('p', { class: 'letter-sign', title: 'Verified: this really came from them' }, `— ${L.signer.nickname} ✓`)
        : L.badSign
          ? h('p', { class: 'letter-sign warn' }, '— (signed, but the name could not be verified)')
          : h('p', { class: 'letter-sign muted' }, '— Anonymous'),
      L.p.sentAt ? h('p', { class: 'letter-date' }, fmtShort(L.p.sentAt)) : null,
    );
  })));

  el.replaceChildren(...parts);
  for (const L of letters) seen.add(L.id);
  localStorage.setItem(seenKey, JSON.stringify([...seen]));
  setBadge(0);
}

// ---------- Write a letter ----------
function renderWrite(el, params) {
  const others = dir.people.filter((p) => p.id !== me.id);
  const select = h('select', { required: true, 'aria-label': 'Recipient' },
    h('option', { value: '' }, 'Choose who to write to…'),
    others.map((p) => h('option', { value: String(p.id) },
      p.id === matchId ? `${p.nickname} (${p.name}) · your monito/monita 🎁` : `${p.nickname} (${p.name})`)),
  );
  const pre = params.get('to');
  if (pre && people.has(Number(pre))) select.value = pre;

  const textarea = h('textarea', { rows: '8', maxlength: '1000', required: true, placeholder: 'Merry Christmas! …' });
  const counter = h('span', { class: 'small muted' }, '0 / 1000');
  textarea.addEventListener('input', () => { counter.textContent = `${textarea.value.length} / 1000`; });

  const sign = h('input', { type: 'checkbox' });
  const signPreview = h('span', { class: 'small muted' });
  const updatePreview = () => {
    signPreview.textContent = sign.checked ? `Your letter will end with “— ${me.nickname}”.` : 'Your letter will stay anonymous.';
  };
  sign.addEventListener('change', updatePreview);
  updatePreview();

  const canSeal = now() < Date.parse(S.unlockAt);
  const rNow = h('input', { type: 'radio', name: 'when', value: 'now', checked: true });
  const rSeal = h('input', { type: 'radio', name: 'when', value: 'sealed' });

  const santaHint = h('p', { class: 'note', hidden: true },
    '🎅 This letter will be marked “From your Secret Santa”. Your name stays hidden unless you sign it.');
  const updateHint = () => { santaHint.hidden = Number(select.value) !== matchId || !givingToken; };
  select.addEventListener('change', updateHint);
  updateHint();

  const err = h('p', { class: 'error', role: 'alert', hidden: true });
  const btn = h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, 'Send letter 💌');

  const form = h('form', { class: 'card write-form' },
    h('h2', {}, 'Write a letter'),
    h('label', {}, 'To', select),
    santaHint,
    h('label', {}, 'Your message', textarea),
    h('div', { class: 'right' }, counter),
    h('label', { class: 'check' }, sign, ' Sign with my nickname'),
    signPreview,
    canSeal ? h('fieldset', { class: 'when' },
      h('legend', {}, 'When can they open it?'),
      h('label', { class: 'check' }, rNow, ' Right away'),
      h('label', { class: 'check' }, rSeal, ` Seal it until ${fmtDate(S.unlockAt)} 🔒`),
    ) : null,
    err,
    btn,
    h('p', { class: 'small muted privacy-note' },
      '🔐 Your letter is locked on this device before it is sent. Only the person you write to can open it. ' +
      'The server stores who it is for, but not who wrote it, and nobody can read it, not even the admin.'),
  );

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    showError(err, null);
    const to = Number(select.value);
    const recipient = people.get(to);
    const text = textarea.value.trim();
    if (!recipient) return showError(err, new Error('Please choose who to write to'));
    if (!text) return showError(err, new Error('Your letter is empty'));
    setBusy(btn, true, 'Sealing your letter…');
    try {
      const sentAt = now();
      const payload = { v: 1, text, sentAt };
      if (to === matchId && givingToken) payload.santa = givingToken;
      if (sign.checked) {
        payload.from = { id: me.id, proof: await revealProof(key, recipient.pubKey, proofMessage(to, text, sentAt)) };
      }
      const sealedPayload = await sealTo(recipient.pubKey, JSON.stringify(payload));
      await anonSend({ key: sendKey.key, to, sealed: canSeal && rSeal.checked, payload: sealedPayload });
      toast(`Letter sent to ${recipient.nickname}! 💌`, 'ok');
      textarea.value = '';
      counter.textContent = '0 / 1000';
      sign.checked = false;
      updatePreview();
    } catch (e) {
      showError(err, e);
    } finally {
      setBusy(btn, false);
    }
  });

  el.replaceChildren(form);
}

// ---------- My wishlist ----------
async function renderWishlist(el) {
  const initial = await api('/wishlist');
  el.replaceChildren(h('div', { class: 'card' },
    h('h2', {}, 'My wishlist 📝'),
    h('p', { class: 'muted' }, 'Your Secret Santa will see this. Wishlists aren’t secret like letters are, so don’t put anything private here.'),
    S.budget ? h('p', { class: 'note' }, `Gift budget: ${S.budget}`) : null,
    wishlistForm({
      initial,
      onSaved: (w) => {
        wishlists.set(me.id, { id: me.id, ...w });
        toast('Wishlist saved! 🎄', 'ok');
      },
    }),
  ));
}

// ---------- Account ----------
function renderAccount(el) {
  const cur = h('input', { type: 'password', autocomplete: 'current-password', required: true });
  const n1 = h('input', { type: 'password', autocomplete: 'new-password', minlength: '8', required: true });
  const n2 = h('input', { type: 'password', autocomplete: 'new-password', minlength: '8', required: true });
  const err = h('p', { class: 'error', role: 'alert', hidden: true });
  const btn = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Change password');

  const form = h('form', {},
    h('label', {}, 'Current password', cur),
    h('label', {}, 'New password (at least 8 characters)', n1),
    h('label', {}, 'Type the new password again', n2),
    err, btn,
  );
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    showError(err, null);
    if (n1.value.length < 8) return showError(err, new Error('New password must be at least 8 characters'));
    if (n1.value !== n2.value) return showError(err, new Error('The new passwords do not match'));
    setBusy(btn, true, 'Updating…');
    try {
      const fresh = (await api('/state')).me;
      const old = await deriveFromSecret(cur.value, fresh.kdfSalt);
      let priv;
      try { priv = await unwrapPrivate(fresh.wrappedPriv, old.wrapKey, true); } catch { throw new Error('Current password is wrong'); }
      const salt = randomSalt();
      const next = await deriveFromSecret(n1.value, salt);
      await api('/password', {
        method: 'POST',
        body: { currentAuthKey: old.authKey, newSalt: salt, newAuthKey: next.authKey, newWrappedPriv: await wrapPrivate(priv, next.wrapKey) },
      });
      form.reset();
      toast('Password changed! Your recovery code still works.', 'ok');
    } catch (e) {
      showError(err, e);
    } finally {
      setBusy(btn, false);
    }
  });

  el.replaceChildren(
    h('div', { class: 'card' },
      h('h2', {}, 'My account'),
      h('dl', { class: 'facts' },
        h('dt', {}, 'Name'), h('dd', {}, me.name),
        h('dt', {}, 'Nickname'), h('dd', {}, me.nickname),
        h('dt', {}, 'Student ID'), h('dd', {}, me.studentId),
      ),
    ),
    h('div', { class: 'card' }, h('h2', {}, 'Change password'), form),
    h('div', { class: 'card' },
      h('h2', {}, 'How your privacy is protected 🔐'),
      h('ul', { class: 'plain-list' },
        h('li', {}, 'Your letters are encrypted in the sender’s browser. Only your password (or recovery code) can unlock them.'),
        h('li', {}, 'The server stores who a letter is for, but never who wrote it. Letters are sent without your login, and no IP addresses or times are recorded.'),
        h('li', {}, 'The draw result is locked to each person’s own key. Not even the admin can see who drew whom.'),
        h('li', {}, 'If you forget your password AND lose your recovery code, your letters can’t be recovered by anyone.'),
      ),
    ),
  );
}
