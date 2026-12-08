import { $, api, setBusy, showError, startSnow, homeFor } from './ui.js';
import { deriveFromSecret, unwrapPrivate } from './crypto-core.js';
import { saveKey, loadKey, clearKeys } from './keystore.js';

startSnow();

if (new URLSearchParams(location.search).has('locked')) $('#locked-note').hidden = false;

// Already logged in on this device? Go straight in.
api('/state').then(async (s) => {
  if (s.me.status === 'new' || s.me.role === 'admin') location.replace(homeFor(s.me));
  else if (await loadKey(s.me.id)) location.replace(homeFor(s.me));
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
    await clearKeys();
    if (me.role !== 'admin') await saveKey(me.id, await unwrapPrivate(me.wrappedPriv, wrapKey));
    location.replace(homeFor(me));
  } catch (e) {
    showError(err, e);
    setBusy(btn, false);
  }
});
