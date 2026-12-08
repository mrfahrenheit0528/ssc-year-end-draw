// The officers' sign-in page: one button that goes to Google. Problems with a sign-in
// (wrong account, not on the list) come back here as ?error=..., and are explained above the button.
import { $, h, getMe, startSnow, icon, brand, googleLogo, signInUrl } from './ui.js';
import { startMusic } from './music.js';

startSnow();

const params = new URLSearchParams(location.search);
// only a path on this site (never another site, and not //host which browsers treat as one)
const rawNext = params.get('next') || '';
const next = /^\/(?![/\\])/.test(rawNext) ? rawNext : '';
const error = params.get('error');

// Already signed in: nothing to do here.
const me = await getMe();
if (me) location.replace(me.role === 'admin' ? '/admin' : next || '/');

$('#brand').replaceWith(brand());
$('#close').append(icon('close'));
startMusic(null, { mount: $('#tools') });

const google = $('#google');
google.href = signInUrl(next);
google.append(googleLogo(), error && error !== 'notconfigured' ? 'Try another account' : 'Continue with Google');
$('#write').append(icon('arrowRight'));

const MESSAGES = {
  notlisted: ['That account isn’t on the officer list.', 'Sign in with your @my.cspc.edu.ph account. If it still doesn’t work, message the admin.'],
  domain: ['Please use your CSPC account.', 'Personal Gmail accounts can’t sign in. Choose your @my.cspc.edu.ph account.'],
  notconfigured: ['Sign-in isn’t set up yet.', 'Google sign-in hasn’t been set up on this server. Please tell the admin.'],
  failed: ['Sign-in didn’t work.', 'Something went wrong on the way back from Google. Please try again.'],
};
if (error) {
  const [title, text] = MESSAGES[error] || MESSAGES.failed;
  const box = $('#signin-error');
  box.append(icon('help'), h('div', {}, h('b', {}, title), h('span', {}, text)));
  box.hidden = false;
  $('#signin-title').textContent = 'Let’s try that again';
  $('.signin-sub').hidden = true;
  if (error === 'notconfigured') google.hidden = true;
  // keep ?next so "Try another account" returns to the same place, but drop the error from the address
  history.replaceState(null, '', '/signin' + (next ? '?next=' + encodeURIComponent(next) : ''));
}
