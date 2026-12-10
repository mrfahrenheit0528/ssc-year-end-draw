// Live updates: one Server-Sent Events stream per page. The server sends a short note when cards
// ('cards') or a card's comments ('comments', { card }) change; pages fetch what they need again.
// After a dropped connection (phone asleep, server restart) the browser reconnects by itself, and
// every listener is called once as if everything changed, since notes may have been missed.
const handlers = { cards: new Set(), comments: new Set() };
let source = null;
let wasOpen = false;

function connect() {
  if (source || typeof EventSource === 'undefined') return;
  source = new EventSource('/api/events');
  source.addEventListener('open', () => {
    if (wasOpen) { // a reconnect: catch up
      for (const fn of handlers.cards) fn({});
      for (const fn of handlers.comments) fn({ card: null });
    }
    wasOpen = true;
  });
  for (const type of Object.keys(handlers)) {
    source.addEventListener(type, (e) => {
      let data = {};
      try { data = JSON.parse(e.data); } catch { /* keep {} */ }
      for (const fn of handlers[type]) fn(data);
    });
  }
}

// onLive('cards', fn) or onLive('comments', fn): fn(data). Returns a function that stops it.
export function onLive(type, fn) {
  handlers[type].add(fn);
  connect();
  return () => handlers[type].delete(fn);
}
