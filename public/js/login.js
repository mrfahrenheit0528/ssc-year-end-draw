import { $, api, setBusy, showError, startSnow } from './ui.js';
import { deriveFromSecret, unwrapPrivate } from './crypto-core.js';
import { saveKey, loadKey, clearKeys } from './keystore.js';

startSnow();

if (new URLSearchParams(location.search).has('locked')) $('#locked-note').hidden = false;

// Already logged in on this device? Go straight in.
api('/state').then(async (s) => {
  if (s.me.status === 'new') location.replace('/setup');
  else if (await loadKey(s.me.id)) location.replace(s.me.wishlistDone ? '/home' : '/setup#wishlist');
}).catch(() => {});

$('#login-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const btn = ev.submitter || $('button[type=submit]');
  const err = $('#err');
  showError(err, null);
  const studentId = $('#sid').value.trim().toUpperCase();
  const password = $('#pw').value;
  setBusy(btn, true, 'Checking…');
  try {
    const pre = await api('/prelogin?id=' + encodeURIComponent(studentId));
    if (!pre.setup) {
      // First login with the shared password.
      await api('/login', { method: 'POST', body: { studentId, password } });
      location.replace('/setup');
      return;
    }
    setBusy(btn, false); setBusy(btn, true, 'Unlocking your mailbox…');
    const { authKey, wrapKey } = await deriveFromSecret(password, pre.salt);
    const { me } = await api('/login', { method: 'POST', body: { studentId, authKey } });
    const priv = await unwrapPrivate(me.wrappedPriv, wrapKey);
    await clearKeys();
    await saveKey(me.id, priv);
    location.replace(me.wishlistDone ? '/home' : '/setup#wishlist');
  } catch (e) {
    showError(err, e);
    setBusy(btn, false);
  }
});
