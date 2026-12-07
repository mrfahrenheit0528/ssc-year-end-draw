import { $, api, setBusy, showError, startSnow } from './ui.js';
import {
  deriveFromSecret, unwrapPrivate, wrapPrivate, randomSalt, normalizeRecoveryCode, toNonExtractable,
} from './crypto-core.js';
import { saveKey, clearKeys } from './keystore.js';

startSnow();

$('#rec-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const err = $('#err');
  showError(err, null);
  const studentId = $('#sid').value.trim().toUpperCase();
  const code = normalizeRecoveryCode($('#code').value);
  const pw1 = $('#pw1').value, pw2 = $('#pw2').value;
  if (pw1.length < 8) return showError(err, new Error('Password must be at least 8 characters'));
  if (pw1 !== pw2) return showError(err, new Error('The two passwords do not match'));

  const btn = ev.submitter || ev.target.querySelector('[type=submit]');
  setBusy(btn, true, 'Checking your code…');
  try {
    const { recSalt } = await api('/recover/start', { method: 'POST', body: { studentId } });
    const rec = await deriveFromSecret(code, recSalt);
    const { recWrappedPriv } = await api('/recover/unlock', { method: 'POST', body: { studentId, recAuthKey: rec.authKey } });
    const priv = await unwrapPrivate(recWrappedPriv, rec.wrapKey, true);

    const salt = randomSalt();
    const next = await deriveFromSecret(pw1, salt);
    const { me } = await api('/recover/finish', {
      method: 'POST',
      body: {
        studentId, recAuthKey: rec.authKey,
        newSalt: salt, newAuthKey: next.authKey, newWrappedPriv: await wrapPrivate(priv, next.wrapKey),
      },
    });
    await clearKeys();
    await saveKey(me.id, await toNonExtractable(priv));
    location.replace(me.wishlistDone ? '/home' : '/setup#wishlist');
  } catch (e) {
    showError(err, e);
    setBusy(btn, false);
  }
});
