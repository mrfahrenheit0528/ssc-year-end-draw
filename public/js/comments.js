// The comment thread of a card: comments with one level of replies, shown in a panel beside the
// card (a sheet from the bottom on phones). Signed-in officers post under their nickname; those
// without a card yet choose a nickname first. Authors delete their own comments, admins any.
import { $, h, api, toast, icon, ask, setBusy } from './ui.js';
import { FONTS, COLORS, DEFAULT_DESIGN } from './designs.js';
import { isLight } from './cardview.js';
import { onLive } from './live.js';

const MAX = 500;
// the reactions, in the order the server keeps them
const REACTIONS = [['heart', '❤️', 'Love'], ['haha', '😂', 'Haha'], ['wow', '😮', 'Wow'], ['sad', '😢', 'Sad'], ['like', '👍', 'Like'], ['gift', '🎁', 'Gift']];
const EMOJI = Object.fromEntries(REACTIONS.map(([k, e]) => [k, e]));
const LABEL = Object.fromEntries(REACTIONS.map(([k, , l]) => [k, l]));

// "Mia", "Mia and Raf", "Mia, Raf and 3 others"
function who(names) {
  if (names.length <= 1) return names[0] || '';
  if (names.length <= 3) return names.slice(0, -1).join(', ') + ' and ' + names.at(-1);
  return names.slice(0, 2).join(', ') + ` and ${names.length - 2} others`;
}

// "just now", "5 min ago", "3 h ago", "Dec 12"
function ago(ts) {
  const s = (Date.now() - ts) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(ts).toLocaleDateString('en-PH', { month: 'short', day: 'numeric' });
}

// The nickname as the author styled it on their card: their font and colour, on a little paper
// label like the one on their envelope (a dark label for a light colour). Officers without a card
// yet get the default style a new card starts with.
function nameTag(c) {
  if (c.anonymous) return h('span', { class: 'cm-name cm-anon' }, icon('anon'), 'Anonymous');
  const style = c.style || DEFAULT_DESIGN;
  const font = FONTS.find((f) => f.id === style.font) || FONTS.find((f) => f.id === DEFAULT_DESIGN.font);
  const color = COLORS.find((x) => x.id === style.color) || COLORS.find((x) => x.id === DEFAULT_DESIGN.color);
  const tag = h('span', { class: 'cm-name cm-name-styled' + (isLight(color.hex) ? ' is-dark' : '') }, c.author);
  tag.style.setProperty('--nick-font', font.family);
  tag.style.setProperty('--nick-scale', font.scale);
  tag.style.setProperty('--nick-color', color.hex);
  return tag;
}

// person: the card's owner ({ id, nickname }). me: from getMe() (or null); it is updated when the
// officer chooses a nickname. onCount(n) is told the new number of comments after each change.
export function openComments(person, me, onCount = () => {}) {
  const dlg = $('#comments');
  const member = me?.role === 'member' ? me : null;
  const isOwner = member?.id === person.id;
  let replyTo = null; // the comment being replied to

  // the list takes the focus when the panel opens (not the close button, and no keyboard popping up on phones)
  const list = h('div', { class: 'cm-list', 'aria-live': 'polite', tabindex: '-1', autofocus: true }, h('p', { class: 'cm-empty' }, 'Loading comments…'));
  const foot = h('div', { class: 'cm-foot' });

  dlg.replaceChildren(
    h('header', { class: 'cm-head' },
      h('div', {},
        h('h2', {}, 'Comments'),
        h('p', {}, isOwner ? 'On your wishlist' : `On ${person.nickname}’s wishlist`)),
      h('button', { class: 'dlg-close', type: 'button', 'aria-label': 'Close comments', onclick: () => dlg.close() }, icon('close'))),
    list, foot);
  if (!dlg.open) dlg.showModal();

  // ---------- the thread ----------
  let comments = [];
  // live: another officer comments or reacts while the panel is open. The list is drawn again
  // where it was scrolled to (following along if it was at the bottom); not while the emoji picker
  // is open, which would close it under the finger: that waits until it closes.
  let livePending = false;
  async function liveReload() {
    if (picker) { livePending = true; return; }
    livePending = false;
    await load(null, true);
  }

  async function load(scrollToId, keepScroll = false) {
    try {
      comments = (await api(`/comments?card=${person.id}`)).comments;
    } catch (e) {
      list.replaceChildren(h('p', { class: 'cm-empty' }, e.message));
      return;
    }
    onCount(comments.length);
    if (replyTo && !comments.some((c) => c.id === replyTo.id)) setReply(null);
    const tops = comments.filter((c) => !c.parent);
    if (!tops.length) {
      list.replaceChildren(h('p', { class: 'cm-empty' },
        isOwner ? 'No comments yet. Officers can ask you about your wishlist here.'
          : `No comments yet. Ask ${person.nickname} about their wishlist!`));
      return;
    }
    const y = list.scrollTop, atEnd = list.scrollHeight - y - list.clientHeight < 40;
    list.replaceChildren(...tops.map((c) => h('div', { class: 'cm-thread' },
      item(c),
      h('div', { class: 'cm-replies' }, comments.filter((r) => r.parent === c.id).map((r) => item(r, c))))));
    if (keepScroll) list.scrollTop = atEnd ? list.scrollHeight : y;
    if (scrollToId) list.querySelector(`[data-id="${scrollToId}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  function item(c, top = null) {
    const el = h('article', { class: 'cm' + (top ? ' cm-reply' : '') + (c.mine ? ' is-mine' : '') },
      h('div', { class: 'cm-main' },
        h('div', { class: 'cm-meta' },
          nameTag(c),
          c.byOwner ? h('span', { class: 'cm-tag' }, 'Wishlist owner') : null,
          c.anonymous && c.mine ? h('span', { class: 'cm-tag cm-tag-soft', title: 'Only you (and the admins) know this is yours' }, 'You') : null,
          c.realAuthor ? h('span', { class: 'cm-tag cm-tag-soft', title: 'Only admins see this' }, `by ${c.realAuthor}`) : null,
          h('time', { datetime: new Date(c.at).toISOString(), title: new Date(c.at).toLocaleString('en-PH') }, ago(c.at))),
        h('p', { class: 'cm-text' }, c.body),
        reactRow(c),
        h('div', { class: 'cm-actions' },
          member?.nicknameSet ? h('button', { type: 'button', onclick: () => setReply(top || c, c) }, icon('reply'), 'Reply') : null,
          member?.nicknameSet ? reactButton(c) : null,
          c.canDelete ? h('button', { type: 'button', class: 'cm-del', onclick: () => remove(c) }, icon('trash'), 'Delete') : null)));
    el.dataset.id = c.id;
    return el;
  }

  // ---------- reactions ----------
  // The counts under a comment. Tapping one of them adds or takes back that reaction.
  function reactRow(c) {
    const row = h('div', { class: 'cm-reacts' }, c.reactions.map((r) => {
      const label = `${LABEL[r.kind]}: ${who(r.names)}`;
      return h('button', {
        class: 'cm-react' + (r.mine ? ' is-mine' : ''), type: 'button', title: label, 'aria-label': label,
        'aria-pressed': String(r.mine), disabled: !member?.nicknameSet,
        onclick: () => react(c, r.kind),
      }, h('span', { class: 'cm-emoji' }, EMOJI[r.kind]), String(r.count));
    }));
    row.dataset.for = c.id;
    return row;
  }

  // The React button opens a little row of emoji above it.
  function reactButton(c) {
    const mine = c.reactions.find((r) => r.mine);
    const btn = h('button', { type: 'button', class: 'cm-react-btn' + (mine ? ' on' : ''), 'aria-haspopup': 'true', 'aria-expanded': 'false' },
      mine ? h('span', { class: 'cm-emoji' }, EMOJI[mine.kind]) : icon('smile'), mine ? LABEL[mine.kind] : 'React');
    btn.addEventListener('click', (e) => { e.stopPropagation(); togglePicker(btn, c); });
    return h('span', { class: 'cm-react-wrap' }, btn);
  }

  let picker = null;
  function closePicker() {
    if (!picker) return;
    picker.previousElementSibling?.setAttribute('aria-expanded', 'false');
    picker.remove(); picker = null;
    if (livePending) liveReload();
  }
  function togglePicker(btn, c) {
    const wasFor = picker?.dataset.for;
    closePicker();
    if (wasFor === String(c.id)) return;
    const mine = c.reactions.find((r) => r.mine)?.kind;
    picker = h('div', { class: 'cm-picker', role: 'group', 'aria-label': 'Reactions' }, REACTIONS.map(([kind, emoji, label]) =>
      h('button', { type: 'button', class: kind === mine ? 'on' : '', title: label, 'aria-label': label, onclick: () => { closePicker(); react(c, kind); } }, emoji)));
    picker.dataset.for = c.id;
    btn.after(picker);
    btn.setAttribute('aria-expanded', 'true');
    picker.querySelector('button').focus({ preventScroll: true });
  }
  // the panel is reused for every card: these listeners go when it closes
  const off = new AbortController();
  dlg.addEventListener('click', (e) => { if (picker && !picker.contains(e.target)) closePicker(); }, { signal: off.signal });
  dlg.addEventListener('keydown', (e) => { if (e.key === 'Escape' && picker) { e.preventDefault(); e.stopPropagation(); closePicker(); } }, { capture: true, signal: off.signal });
  let liveTimer = 0;
  const stopLive = onLive('comments', (d) => {
    if (d.card != null && d.card !== person.id) return;
    clearTimeout(liveTimer);
    liveTimer = setTimeout(liveReload, 250);
  });
  dlg.addEventListener('close', () => { stopLive(); clearTimeout(liveTimer); livePending = false; closePicker(); off.abort(); }, { once: true });

  async function react(c, kind) {
    try {
      const r = await api('/comments/react', { method: 'POST', body: { id: c.id, kind } });
      c.reactions = r.reactions;
      // redraw just this comment (keeps the scroll and everything else as it is)
      const old = list.querySelector(`article[data-id="${c.id}"]`);
      const top = c.parent ? comments.find((x) => x.id === c.parent) : null;
      old?.replaceWith(item(c, top));
    } catch (e) {
      toast(e.message, 'error');
      if (e.status === 404) load();
    }
  }

  async function remove(c) {
    const replies = comments.filter((r) => r.parent === c.id).length;
    const ok = await ask({
      title: 'Delete this comment?',
      text: replies ? `Its ${replies === 1 ? 'reply goes' : `${replies} replies go`} with it.` : 'This can’t be undone.',
      yes: 'Delete', icon: 'trash', danger: true,
    });
    if (!ok) return;
    try {
      await api('/comments/delete', { method: 'POST', body: { id: c.id } });
      load();
    } catch (e) { toast(e.message, 'error'); }
  }

  // ---------- writing ----------
  const chip = h('div', { class: 'cm-replying', hidden: true });
  const input = h('textarea', { class: 'cm-input', rows: '1', maxlength: String(MAX), placeholder: 'Write a comment…', 'aria-label': 'Write a comment' });
  const send = h('button', { class: 'cm-send', type: 'submit', 'aria-label': 'Send', disabled: true }, icon('send'));
  const count = h('span', { class: 'cm-count' });
  // Anonymous: the comment shows "Anonymous" instead of the nickname (handy for asking about a gift
  // without giving away who drew whom). Not on your own card, where it would be obvious anyway.
  let anon = false;
  const anonBtn = isOwner ? null : h('button', { class: 'cm-anon-toggle', type: 'button', role: 'switch', 'aria-checked': 'false',
    title: 'Post without your nickname. Only admins can see who wrote it.' },
  h('span', { class: 'cm-switch', 'aria-hidden': 'true' }), icon('anon'), 'Anonymous');
  const setAnon = (on) => {
    anon = on;
    anonBtn?.setAttribute('aria-checked', String(on));
    form.classList.toggle('is-anon', on);
    placeholder();
  };
  anonBtn?.addEventListener('click', () => { setAnon(!anon); input.focus(); });

  let replyName = null;
  const placeholder = () => {
    const who_ = anon ? ' anonymously' : '';
    input.placeholder = replyName ? `Reply to ${replyName}${who_}…` : anon ? 'Write a comment anonymously…' : 'Write a comment…';
  };
  // thread: the top comment the reply goes under; to: the comment being answered (for the label)
  function setReply(thread, to = thread) {
    replyTo = thread;
    chip.hidden = !thread;
    if (thread) {
      chip.replaceChildren(icon('reply'), 'Replying to ', h('b', {}, to.author),
        h('button', { type: 'button', 'aria-label': 'Cancel reply', onclick: () => setReply(null) }, icon('close')));
      replyName = to.author;
      input.focus();
    } else replyName = null;
    placeholder();
  }

  const grow = () => {
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 140) + 'px';
    input.style.overflowY = input.scrollHeight > 140 ? 'auto' : 'hidden'; // a scrollbar only once it's that long
    send.disabled = !input.value.trim();
    count.textContent = input.value.length > MAX - 100 ? `${input.value.length} / ${MAX}` : '';
  };
  input.addEventListener('input', grow);
  input.addEventListener('keydown', (e) => { // Ctrl/Cmd + Enter sends; Enter alone is a new line
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); form.requestSubmit(); }
  });

  const form = h('form', { class: 'cm-form' }, chip, h('div', { class: 'cm-row' }, input, send),
    h('div', { class: 'cm-opts' }, anonBtn, count));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = input.value.trim();
    if (!body) return;
    send.disabled = true;
    try {
      await api('/comments', { method: 'POST', body: { card: person.id, parent: replyTo?.id ?? null, body, anonymous: anon } });
      input.value = '';
      grow();
      const thread = replyTo;
      setReply(null);
      await load();
      // show the new comment: the last one in its thread, or the last thread
      const target = thread ? list.querySelector(`[data-id="${thread.id}"]`)?.parentElement.querySelector('.cm-replies > :last-child')
        : list.querySelector('.cm-thread:last-child');
      target?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    } catch (err) {
      toast(err.message, 'error');
      grow();
    }
  });

  // Officers without a card choose their nickname once; it becomes their card's nickname too.
  function nicknameForm() {
    const nick = h('input', { class: 'cm-input cm-nick', maxlength: '30', placeholder: 'Your nickname', 'aria-label': 'Your nickname', value: member.nickname || '' });
    const save = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Save');
    const f = h('form', { class: 'cm-form cm-setnick' },
      h('p', {}, h('b', {}, 'Choose your nickname to comment.'), ' Everyone sees it, and it will be your card’s nickname too.'),
      h('div', { class: 'cm-row' }, nick, save));
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      setBusy(save, true, 'Saving…');
      try {
        const r = await api('/nickname', { method: 'PUT', body: { nickname: nick.value } });
        Object.assign(member, r.me);
        toast(`You’re “${r.me.nickname}” now`, 'ok');
        renderFoot();
        load();
      } catch (err) {
        setBusy(save, false);
        toast(err.message, 'error');
      }
    });
    return f;
  }

  function renderFoot() {
    if (member?.nicknameSet) {
      foot.replaceChildren(form);
      grow();
    } else if (member) {
      foot.replaceChildren(nicknameForm());
    } else if (me?.role === 'admin') {
      foot.replaceChildren(h('p', { class: 'cm-note' }, 'Admins can delete comments but don’t post.'));
    } else {
      foot.replaceChildren(h('p', { class: 'cm-note' },
        h('a', { href: '/signin' }, 'Sign in'), ' with your CSPC account to join the conversation.'));
    }
  }

  setReply(null);
  renderFoot();
  load();
}
