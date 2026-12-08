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

export function adminId(v) {
  const s = String(v ?? '').trim().toUpperCase();
  if (!/^[A-Z0-9-]{3,24}$/.test(s)) fail(400, 'Invalid admin ID');
  return s;
}

// Officers sign in with Google, so only these email domains can be added.
export const EMAIL_DOMAINS = String(process.env.ALLOWED_EMAIL_DOMAINS || 'my.cspc.edu.ph,cspc.edu.ph')
  .split(',').map((d) => d.trim().toLowerCase()).filter(Boolean);

export function email(v) {
  const s = String(v ?? '').trim().toLowerCase();
  if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(s) || s.length > 120) fail(400, `Invalid email: ${s || '(blank)'}`);
  if (!EMAIL_DOMAINS.includes(s.split('@')[1])) fail(400, `${s} is not a ${EMAIL_DOMAINS.map((d) => '@' + d).join(' or ')} address`);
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

// Members: { email, name }. Admins: { adminId, name, role: 'admin' }.
// The nickname starts as the first name; officers choose their own when they make their card.
export function addUser({ email: mail, adminId: aid, name, role }) {
  const n = text(name, { max: 80, min: 1, name: 'Name' });
  const nick = text(n.split(/\s+/)[0], { max: 30, min: 1, name: 'Nickname' });
  const isAdmin = role === 'admin';
  const key = isAdmin ? adminId(aid) : email(mail);
  try {
    db.prepare(`INSERT INTO users (${isAdmin ? 'admin_id' : 'email'}, name, nickname, role) VALUES (?, ?, ?, ?)`)
      .run(key, n, nick, isAdmin ? 'admin' : 'member');
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) fail(409, `${key} is already on the list`);
    throw e;
  }
}

// Admin accounts: back to the shared first-time password (DEFAULT_PASSWORD).
export function resetUser(id) {
  transaction(() => {
    db.prepare("UPDATE users SET status = 'new', kdf_salt = NULL, auth_hash = NULL WHERE id = ?").run(id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
  });
}

// Rows: email (or admin ID), name, role   (a header row is skipped)
// Older files with a nickname column (email, name, nickname, role) still work; the nickname is ignored.
export function importCsv(csvText) {
  let added = 0;
  const errors = [];
  for (const [i, r] of parseCsv(csvText).entries()) {
    if (i === 0 && /email|student|^id$/i.test(r[0] || '')) continue;
    try {
      const roleCell = (r.length >= 4 ? r[3] : r[2]) || '';
      const role = roleCell.trim().toLowerCase() === 'admin' ? 'admin' : 'member';
      addUser({ email: r[0], adminId: r[0], name: r[1], role });
      added++;
    } catch (e) {
      errors.push(`Line ${i + 1}: ${e.message}`);
    }
  }
  return { added, errors };
}
