import { $, api, setBusy, showError, startSnow, homeFor } from './ui.js';
import { deriveAuthKey } from './crypto-core.js';

startSnow();

// Already logged in on this device? Go straight in.
api('/state').then((s) => location.replace(homeFor(s.me))).catch(() => {});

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
    const authKey = await deriveAuthKey(password, pre.salt);
    const { me } = await api('/login', { method: 'POST', body: { studentId, authKey } });
    location.replace(homeFor(me));
  } catch (e) {
    showError(err, e);
    setBusy(btn, false);
  }
});
