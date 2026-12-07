import { h, api, setBusy, showError } from './ui.js';

// Reusable wishlist editor (setup page + "My Wishlist" tab).
export function wishlistForm({ initial = { items: [], notes: '' }, submitLabel = 'Save wishlist', onSaved }) {
  const inputs = Array.from({ length: 5 }, (_, i) => h('input', {
    maxlength: '150',
    placeholder: ['e.g. A good book (any mystery novel)', 'e.g. Tumbler (black or white)',
      'e.g. Snacks I love: chocolate, chips', 'Optional', 'Optional'][i],
    'aria-label': `Wish ${i + 1}`,
    value: initial.items?.[i] || '',
  }));
  inputs[0].required = true;

  const notes = h('textarea', {
    maxlength: '400', rows: '3',
    placeholder: 'Sizes, favorite colors, allergies, things you don’t want…',
  });
  notes.value = initial.notes || '';

  const err = h('p', { class: 'error', role: 'alert', hidden: true });
  const btn = h('button', { class: 'btn btn-primary', type: 'submit' }, submitLabel);

  const form = h('form', { class: 'wishlist-form' },
    h('ol', { class: 'wish-inputs' }, inputs.map((i) => h('li', {}, i))),
    h('label', {}, 'Notes for your Secret Santa (optional)', notes),
    err,
    btn,
  );

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    showError(err, null);
    setBusy(btn, true, 'Saving…');
    try {
      const body = { items: inputs.map((i) => i.value.trim()).filter(Boolean), notes: notes.value.trim() };
      await api('/wishlist', { method: 'PUT', body });
      onSaved?.(body);
    } catch (e) {
      showError(err, e);
    } finally {
      setBusy(btn, false);
    }
  });
  return form;
}
