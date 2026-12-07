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
    id               INTEGER PRIMARY KEY,
    student_id       TEXT NOT NULL UNIQUE,
    name             TEXT NOT NULL,
    nickname         TEXT NOT NULL,
    role             TEXT NOT NULL DEFAULT 'member',   -- 'member' | 'admin'
    status           TEXT NOT NULL DEFAULT 'new',      -- 'new' (must set password) | 'active'
    kdf_salt         TEXT,          -- salt for the browser-side password KDF
    auth_hash        TEXT,          -- scrypt(authKey); the server never sees the password
    pub_key          TEXT,          -- ECDH P-256 public key (spki, base64url)
    wrapped_priv     TEXT,          -- private key encrypted with a password-derived key
    rec_salt         TEXT,
    rec_auth_hash    TEXT,
    rec_wrapped_priv TEXT,          -- private key encrypted with the recovery-code key
    wishlist         TEXT,          -- JSON { items: [], notes: '' }
    wishlist_done    INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires    INTEGER NOT NULL
  );

  -- Anonymous letters. Deliberately: no sender column, no timestamp,
  -- random primary key + WITHOUT ROWID so storage order is not send order.
  CREATE TABLE IF NOT EXISTS messages (
    id           TEXT PRIMARY KEY,
    recipient_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    sealed       INTEGER NOT NULL,   -- 1 = opens only at unlock time
    payload      TEXT NOT NULL       -- end-to-end encrypted to the recipient
  ) WITHOUT ROWID;

  -- One row per participant, created when the admin opens the drawing period.
  -- Both blobs are encrypted to THIS user's key:
  --   giving_blob: who this user gives a gift to (+ a secret token)
  --   santa_blob : the token this user's own Secret Santa holds
  -- The server never stores the plain pairing.
  CREATE TABLE IF NOT EXISTS assignments (
    user_id     INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    giving_blob TEXT NOT NULL,
    santa_blob  TEXT NOT NULL,
    drawn       INTEGER NOT NULL DEFAULT 0   -- 1 once the member pressed "Draw"
  ) WITHOUT ROWID;

  CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`);

const DEFAULTS = {
  title: 'SSC Year-End Draw 2026',
  party_at: '2026-12-19T18:00:00+08:00',
  unlock_at: '2026-12-19T18:00:00+08:00',
  budget: '',
  draw_open: '0',
  server_secret: () => crypto.randomBytes(32).toString('base64url'),
  send_key: () => crypto.randomBytes(24).toString('base64url'),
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
