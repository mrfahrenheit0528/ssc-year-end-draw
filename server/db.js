// Database layer (Node's built-in SQLite — no third-party packages).
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const dbPath = process.env.DB_PATH || path.resolve('data', 'yearend.db');
mkdirSync(path.dirname(dbPath), { recursive: true });

export const db = new DatabaseSync(dbPath);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  PRAGMA secure_delete = ON;

  CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY,
    student_id    TEXT NOT NULL UNIQUE,
    name          TEXT NOT NULL,
    nickname      TEXT NOT NULL,
    role          TEXT NOT NULL DEFAULT 'member',   -- 'member' | 'admin'
    status        TEXT NOT NULL DEFAULT 'new',      -- 'new' | 'active' (members: has logged in; admins: password set)
    kdf_salt      TEXT,          -- admins only: salt for the browser-side password KDF
    auth_hash     TEXT,          -- admins only: scrypt(authKey); the server never sees the password
    wishlist      TEXT,          -- JSON { items: [], notes: '' }
    wishlist_done INTEGER NOT NULL DEFAULT 0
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

  -- Left over from older versions (draw, letters, event settings), if this database is that old.
  DROP TABLE IF EXISTS messages;
  DROP TABLE IF EXISTS assignments;
  DELETE FROM settings WHERE key IN ('unlock_at', 'draw_open', 'send_key', 'title', 'party_at', 'budget');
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
export function setSetting(key, value) {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, String(value));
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
