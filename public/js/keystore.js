// Keeps your unlocked private key in this browser only (IndexedDB),
// stored as a non-extractable key: page code can use it, but cannot copy it out.
// It is wiped when you log out.

const DB_NAME = 'ssc-yearend';
const STORE = 'keys';

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function run(mode, fn) {
  return openDb().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const result = fn(tx.objectStore(STORE));
    tx.oncomplete = () => { db.close(); resolve(result?.result); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  }));
}

export function saveKey(userId, privateKey) {
  return run('readwrite', (s) => { s.clear(); s.put({ userId, privateKey }, 'me'); });
}

export async function loadKey(userId) {
  try {
    const rec = await run('readonly', (s) => s.get('me'));
    return rec && rec.userId === userId ? rec.privateKey : null;
  } catch {
    return null;
  }
}

export function clearKeys() {
  return run('readwrite', (s) => s.clear()).catch(() => {});
}
