import { $, api, setBusy, showError, startSnow, toast } from './ui.js';
import {
  generateKeyPair, exportPublic, randomSalt, deriveFromSecret, wrapPrivate,
  makeRecoveryCode, toNonExtractable,
} from './crypto-core.js';
import { saveKey, clearKeys } from './keystore.js';
import { wishlistForm } from './wishlist-form.js';

startSnow();

let state;
try {
  state = await api('/state');
} catch {
  location.replace('/');
}

function show(step) {
  for (const [n, id] of [[1, 'step-password'], [2, 'step-recovery'], [3, 'step-wishlist']]) {
    $('#' + id).hidden = n !== step;
    $('#st-' + n).className = n < step ? 'done' : n === step ? 'current' : '';
  }
}

function showWishlist() {
  show(3);
  if (state.settings.budget) {
    $('#budget-note').textContent = `Gift budget: ${state.settings.budget}`;
    $('#budget-note').hidden = false;
  }
  api('/wishlist').then((initial) => {
    $('#wishlist-slot').replaceChildren(wishlistForm({
      initial,
      submitLabel: 'Save and continue',
      onSaved: () => location.replace('/home'),
    }));
  });
}

const isAdmin = state?.me.role === 'admin';

if (state) {
  if (isAdmin && state.me.status === 'active') {
    location.replace('/admin');
  } else if (isAdmin) {
    show(1);
    $('#steps').hidden = true;
    $('#nickname-field').remove();
    $('#hello-name').textContent = 'Admin';
    $('#step-password .lead').textContent = 'This is an admin account. It manages the event but doesn’t join the draw or receive letters. Choose a strong password you don’t use anywhere else.';
  } else if (state.me.status === 'active') {
    if (state.me.wishlistDone && location.hash !== '#wishlist') location.replace('/home');
    else showWishlist();
  } else {
    show(1);
    $('#hello-name').textContent = state.me.nickname;
    $('#nickname').value = state.me.nickname;
  }
}

$('#pw-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const err = $('#pw-err');
  showError(err, null);
  const pw1 = $('#pw1').value, pw2 = $('#pw2').value;
  if (pw1.length < (isAdmin ? 10 : 8)) return showError(err, new Error(`Password must be at least ${isAdmin ? 10 : 8} characters`));
  if (pw1 !== pw2) return showError(err, new Error('The two passwords do not match'));
  const btn = ev.submitter || ev.target.querySelector('[type=submit]');
  setBusy(btn, true, isAdmin ? 'Saving…' : 'Creating your keys…');
  try {
    if (isAdmin) {
      const salt = randomSalt();
      const { authKey } = await deriveFromSecret(pw1, salt);
      await api('/setup-admin', { method: 'POST', body: { salt, authKey } });
      location.replace('/admin');
      return;
    }
    // 1. Your personal key pair. The private half never leaves this browser unencrypted.
    const { publicKey, privateKey } = await generateKeyPair();
    // 2. Lock the private key with your password…
    const salt = randomSalt();
    const pwKeys = await deriveFromSecret(pw1, salt);
    // 3. …and separately with a recovery code.
    const code = makeRecoveryCode();
    const recSalt = randomSalt();
    const recKeys = await deriveFromSecret(code, recSalt);

    const { me } = await api('/setup', {
      method: 'POST',
      body: {
        nickname: $('#nickname').value,
        salt,
        authKey: pwKeys.authKey,
        pubKey: await exportPublic(publicKey),
        wrappedPriv: await wrapPrivate(privateKey, pwKeys.wrapKey),
        recSalt,
        recAuthKey: recKeys.authKey,
        recWrappedPriv: await wrapPrivate(privateKey, recKeys.wrapKey),
      },
    });
    await clearKeys();
    await saveKey(me.id, await toNonExtractable(privateKey));
    state.me = me;

    $('#rec-code').textContent = code;
    show(2);
  } catch (e) {
    showError(err, e);
  } finally {
    setBusy(btn, false);
  }
});

$('#copy-code').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText($('#rec-code').textContent);
    toast('Copied!', 'ok');
  } catch {
    toast('Could not copy. Please write it down instead.', 'error');
  }
});

$('#download-code').addEventListener('click', () => {
  const content = `SSC Year-End Draw 2026 — recovery code\nStudent ID: ${state.me.studentId}\n\n${$('#rec-code').textContent}\n\nKeep this private. Use it on the "Forgot your password?" page.\n`;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type: 'text/plain' }));
  a.download = 'year-end-draw-recovery-code.txt';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

$('#saved-it').addEventListener('change', (e) => { $('#rec-continue').disabled = !e.target.checked; });
$('#rec-continue').addEventListener('click', () => {
  $('#rec-code').textContent = '';
  showWishlist();
});
