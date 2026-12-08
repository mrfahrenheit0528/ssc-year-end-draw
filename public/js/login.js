import { $, api, setBusy, showError, startSnow, getMe } from './ui.js';

startSnow();

// Already logged in on this device? Go straight to the account page.
getMe().then((me) => { if (me?.role === 'member') location.replace('/account'); });

$('#login-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const btn = ev.submitter || $('button[type=submit]');
  const err = $('#err');
  showError(err, null);
  setBusy(btn, true, 'Checking…');
  try {
    await api('/login', { method: 'POST', body: { studentId: $('#sid').value.trim().toUpperCase() } });
    location.replace('/account');
  } catch (e) {
    showError(err, e);
    setBusy(btn, false);
  }
});
