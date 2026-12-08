// Shared helpers for validation and adding members (used by the server and scripts).
import { db, transaction } from './db.js';

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
export const fail = (status, message) => { throw new HttpError(status, message); };

export function text(v, { max, min = 0, name = 'value' }) {
  if (typeof v !== 'string') fail(400, `Missing ${name}`);
  const s = v.trim();
  if (s.length < min || s.length > max) fail(400, `${name} must be ${min}–${max} characters`);
  return s;
}

export function studentId(v) {
  const s = String(v ?? '').trim().toUpperCase();
  if (!/^[A-Z0-9-]{3,24}$/.test(s)) fail(400, 'Invalid student ID');
  return s;
}

export function parseCsv(textIn) {
  const rows = [];
  for (const line of String(textIn).split(/\r?\n/)) {
    if (!line.trim()) continue;
    const cells = [];
    let cur = '', q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (q) {
        if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
        else if (ch === '"') q = false;
        else cur += ch;
      } else if (ch === '"') q = true;
      else if (ch === ',') { cells.push(cur.trim()); cur = ''; }
      else cur += ch;
    }
    cells.push(cur.trim());
    rows.push(cells);
  }
  return rows;
}

export function addUser({ studentId: sid, name, nickname, role }) {
  const id = studentId(sid);
  const n = text(name, { max: 80, min: 1, name: 'Name' });
  const nick = text(nickname || n.split(/\s+/)[0], { max: 30, min: 1, name: 'Nickname' });
  const r = role === 'admin' ? 'admin' : 'member';
  try {
    db.prepare('INSERT INTO users (student_id, name, nickname, role) VALUES (?, ?, ?, ?)').run(id, n, nick, r);
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) fail(409, `Student ID ${id} already exists`);
    throw e;
  }
}

// Back to "first login" state. Letters and draw result were locked to the old key
// and could never be opened again, so they are deleted.
export function resetUser(id) {
  transaction(() => {
    db.prepare(`UPDATE users SET status = 'new', kdf_salt = NULL, auth_hash = NULL, pub_key = NULL,
                wrapped_priv = NULL, rec_salt = NULL, rec_auth_hash = NULL, rec_wrapped_priv = NULL
                WHERE id = ?`).run(id);
    db.prepare('DELETE FROM messages WHERE recipient_id = ?').run(id);
    db.prepare('DELETE FROM assignments WHERE user_id = ?').run(id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
  });
}

// Rows: studentId, name, nickname, role  (a header row is skipped)
export function importCsv(csvText) {
  let added = 0;
  const errors = [];
  for (const [i, r] of parseCsv(csvText).entries()) {
    if (i === 0 && /student/i.test(r[0] || '')) continue;
    try {
      addUser({ studentId: r[0], name: r[1], nickname: r[2], role: (r[3] || '').toLowerCase() });
      added++;
    } catch (e) {
      errors.push(`Line ${i + 1}: ${e.message}`);
    }
  }
  return { added, errors };
}
