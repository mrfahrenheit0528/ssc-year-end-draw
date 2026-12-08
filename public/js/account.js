import { $, api, toast, setBusy, showError, getMe, logout, startSnow } from './ui.js';
import { wishlistForm } from './wishlist-form.js';

startSnow();

const me = await getMe();
if (!me) location.replace('/login');
else if (me.role !== 'member') location.replace('/admin');
else {
  $('#hello-name').textContent = me.nickname;
  $('#f-name').textContent = me.name;
  $('#f-sid').textContent = me.studentId;
  $('#nickname').value = me.nickname;
  $('#logout').addEventListener('click', () => logout());

  const initial = await api('/wishlist');
  $('#wishlist-slot').replaceChildren(wishlistForm({
    initial,
    submitLabel: me.wishlistDone ? 'Save wishlist' : 'Save my wishlist',
    onSaved: () => toast('Wishlist saved! 🎄 Everyone can see it now.', 'ok'),
  }));

  $('#nick-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const err = $('#nick-err');
    showError(err, null);
    const btn = ev.submitter || ev.target.querySelector('[type=submit]');
    setBusy(btn, true, 'Saving…');
    try {
      const r = await api('/nickname', { method: 'PUT', body: { nickname: $('#nickname').value } });
      $('#hello-name').textContent = r.me.nickname;
      toast('Nickname saved', 'ok');
    } catch (e) {
      showError(err, e);
    } finally {
      setBusy(btn, false);
    }
  });
}
