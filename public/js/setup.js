import { $, api, setBusy, showError, startSnow } from './ui.js';
import { randomSalt, deriveAuthKey } from './crypto-core.js';
import { wishlistForm } from './wishlist-form.js';

startSnow();

let state;
try {
  state = await api('/state');
} catch {
  location.replace('/');
}

function show(step) {
  for (const [n, id] of [[1, 'step-password'], [2, 'step-wishlist']]) {
    $('#' + id).hidden = n !== step;
    $('#st-' + n).className = n < step ? 'done' : n === step ? 'current' : '';
  }
}

function showWishlist() {
  show(2);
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
    $('#step-password .lead').textContent = 'This is an admin account. It manages the event but doesn’t have a wishlist. Choose a strong password you don’t use anywhere else.';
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
  const min = isAdmin ? 10 : 8;
  const pw1 = $('#pw1').value, pw2 = $('#pw2').value;
  if (pw1.length < min) return showError(err, new Error(`Password must be at least ${min} characters`));
  if (pw1 !== pw2) return showError(err, new Error('The two passwords do not match'));
  const btn = ev.submitter || ev.target.querySelector('[type=submit]');
  setBusy(btn, true, 'Saving…');
  try {
    const salt = randomSalt();
    const authKey = await deriveAuthKey(pw1, salt);
    const { me } = await api('/setup', {
      method: 'POST',
      body: { salt, authKey, nickname: isAdmin ? undefined : $('#nickname').value },
    });
    if (isAdmin) return location.replace('/admin');
    state.me = me;
    // A reset account keeps its wishlist, so it can skip straight in.
    if (me.wishlistDone) location.replace('/home');
    else showWishlist();
  } catch (e) {
    showError(err, e);
  } finally {
    setBusy(btn, false);
  }
});
