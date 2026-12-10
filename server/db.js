// Database layer (Node's built-in SQLite — no third-party packages).
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const dbPath = process.env.DB_PATH || path.resolve('data', 'yearend.db');
mkdirSync(path.dirname(dbPath), { recursive: true });

export const db = new DatabaseSync(dbPath);

// Databases from the earlier versions (student-number login) have a different shape.
const oldShape = db.prepare("SELECT 1 FROM pragma_table_info('users') WHERE name = 'student_id'").get();
if (oldShape) {
  console.error(`${dbPath} is from an older version of this site (before Google sign-in).\n` +
    'Delete it and import the members again (for the demo: npm run demo -- --reset).');
  process.exit(1);
}

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  PRAGMA secure_delete = ON;

  CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY,
    email         TEXT UNIQUE,      -- members: their CSPC Google account (lowercase)
    admin_id      TEXT UNIQUE,      -- admins: login ID such as ADMIN
    name          TEXT NOT NULL,
    nickname      TEXT NOT NULL,
    role          TEXT NOT NULL DEFAULT 'member',   -- 'member' | 'admin'
    status        TEXT NOT NULL DEFAULT 'new',      -- 'new' | 'active' (members: has signed in; admins: password set)
    kdf_salt      TEXT,             -- admins only: salt for the browser-side password KDF
    auth_hash     TEXT,             -- admins only: scrypt(authKey); the server never sees the password
    wishlist      TEXT,             -- JSON { items: [], notes: '' }
    design        TEXT,             -- JSON { card, font, color, envelope, seal }
    wishlist_done INTEGER NOT NULL DEFAULT 0,       -- 1 once their card is saved
    CHECK ((role = 'member' AND email IS NOT NULL) OR (role = 'admin' AND admin_id IS NOT NULL))
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires    INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`);

// Added after launch: whether the officer has chosen their nickname (on their card, or before their
// first comment). Until then it is just their first name, which may clash with someone's chosen one.
if (!db.prepare("SELECT 1 FROM pragma_table_info('users') WHERE name = 'nickname_set'").get()) {
  db.exec('ALTER TABLE users ADD COLUMN nickname_set INTEGER NOT NULL DEFAULT 0');
  db.exec('UPDATE users SET nickname_set = 1 WHERE wishlist_done = 1');
}

// Comments on a card. One level of replies: a reply's parent is always a top-level comment.
db.exec(`
  CREATE TABLE IF NOT EXISTS comments (
    id        INTEGER PRIMARY KEY,
    card_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,     -- whose card
    author_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    parent_id INTEGER REFERENCES comments(id) ON DELETE CASCADE,         -- NULL for a top-level comment
    body      TEXT NOT NULL,
    created   INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS comments_card ON comments(card_id, id);
`);

const DEFAULTS = {
  server_secret: () => crypto.randomBytes(32).toString('base64url'),
};
for (const [key, val] of Object.entries(DEFAULTS)) {
  db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)')
    .run(key, typeof val === 'function' ? val() : val);
}

export function getSetting(key) {
  return db.prepare('SELECT value FROM settings WHERE key = ?').get(key)?.value ?? null;
}

export function transaction(fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
