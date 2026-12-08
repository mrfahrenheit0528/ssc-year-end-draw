// Preview the site with sample officers and decorated cards.
//   npm run demo            start (creates sample data the first time)
//   npm run demo -- --reset start over with fresh sample data
// Uses its own database (data/demo.db) and a fake "pick an account" page instead of Google.

import { spawn } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { randomSalt, deriveAuthKey } from '../public/js/crypto-core.js';

const PORT = process.env.PORT || '3000';
const BASE = `http://localhost:${PORT}`;
const DB = 'data/demo.db';
const SHARED = 'welcome2026'; // first-time admin password
const ADMIN_PW = 'demo-admin-2026';

if (process.argv.includes('--reset')) for (const f of [DB, DB + '-wal', DB + '-shm']) rmSync(f, { force: true });
const fresh = !existsSync(DB);

const env = { ...process.env, DB_PATH: DB, DEFAULT_PASSWORD: SHARED, PORT, HOST: '127.0.0.1', COOKIE_SECURE: '0', DEV_LOGIN: '1', PUBLIC_URL: BASE };
delete env.GOOGLE_CLIENT_ID;
const server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/server.js'], { env, stdio: 'inherit' });
process.on('SIGINT', () => { server.kill(); process.exit(0); });

for (let i = 0; i < 50; i++) {
  try { await fetch(BASE + '/'); break; } catch { await new Promise((r) => setTimeout(r, 200)); }
}

// [email, name, nickname, card design or null (signed in, no card yet) or false (never signed in)]
const OFFICERS = [
  ['juan.delacruz', 'Juan Dela Cruz', 'Juan', { card: 'classic', font: 'festive', color: 'berry', envelope: 'berry', seal: 'star' },
    ['Black coffee tumbler', 'Any book by Bob Ong', 'Desk plant (succulent)'], 'Not a fan of scented stuff.'],
  ['maria.santos', 'Maria Santos', 'Mia', { card: 'snowfall', font: 'script', color: 'plum', envelope: 'airmail', seal: 'heart' },
    ['Pastel highlighters', 'Korean snacks', 'Cute tote bag'], 'I love anything lilac'],
  ['carlo.reyes', 'Carlo Reyes', 'Carlo', { card: 'kraft', font: 'typewriter', color: 'cocoa', envelope: 'kraft', seal: 'tree' },
    ['Bluetooth earphones', 'Basketball socks'], 'Shirt size L'],
  ['andrea.villanueva', 'Andrea Villanueva', 'Andi', { card: 'holly', font: 'handwritten', color: 'pine', envelope: 'pine', seal: 'holly' },
    ['Sketchbook (A5)', 'Fineliner pens', 'Chocolate!!'], ''],
  ['miguel.bautista', 'Miguel Bautista', 'Migs', { card: 'midnight', font: 'elegant', color: 'gold', envelope: 'starry', seal: 'initial' },
    ['Phone stand', 'Mechanical pencil', 'Ube pastries'], 'Allergic to peanuts'],
  ['patricia.gomez', 'Patricia Gomez', 'Pat', { card: 'candy', font: 'playful', color: 'rose', envelope: 'gold', seal: 'bell' },
    ['Planner for 2027', 'Hair clips', 'Mini perfume'], ''],
  ['rafael.mendoza', 'Rafael Mendoza', 'Raf', { card: 'gingham', font: 'modern', color: 'navy', envelope: 'plaid', seal: 'snowflake' },
    ['Rubik’s cube', 'Instant noodles bundle'], 'Anything is fine, thank you Santa!'],
  ['bea.navarro', 'Bea Navarro', 'Bea', false],
  ['kevin.castillo', 'Kevin Castillo', 'Kev', null],
];

async function call(cookie, path, body, method = body ? 'POST' : 'GET') {
  const r = await fetch(BASE + path, {
    method, redirect: 'manual',
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const sid = r.headers.getSetCookie().find((c) => c.startsWith('sid='));
  if (r.status >= 400) throw new Error(`${path}: ${(await r.json()).error}`);
  return { cookie: sid ? sid.split(';')[0] : cookie };
}

async function seed() {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(DB);
  const ins = db.prepare("INSERT OR IGNORE INTO users (email, name, nickname, role) VALUES (?, ?, ?, 'member')");
  for (const [user, name, nick] of OFFICERS) ins.run(`${user}@my.cspc.edu.ph`, name, nick);
  db.prepare("INSERT OR IGNORE INTO users (admin_id, name, nickname, role) VALUES ('ADMIN', 'SSC Admin', 'Admin', 'admin')").run();
  db.close();

  const { cookie: adminCookie } = await call(null, '/api/admin/login', { adminId: 'ADMIN', password: SHARED });
  const salt = randomSalt();
  await call(adminCookie, '/api/admin/setup', { salt, authKey: await deriveAuthKey(ADMIN_PW, salt) });

  for (const [user, , nickname, design, items, notes] of OFFICERS) {
    if (design === false) continue;
    const { cookie } = await call(null, `/auth/dev/login?email=${user}%40my.cspc.edu.ph`);
    if (design) await call(cookie, '/api/card', { nickname, items, notes, design }, 'PUT');
  }
}

if (fresh) {
  try {
    await seed();
    console.log('Sample data created.');
  } catch (e) {
    console.error('Could not create sample data:', e.message);
  }
}

console.log(`
  Demo running at ${BASE}  (press Ctrl+C to stop)

  Officers:  "Sign in" shows a demo account picker instead of Google.
             Kev has signed in but has no card yet; Bea hasn't signed in.
  Admin:     ${BASE}/admin   ADMIN  /  ${ADMIN_PW}
`);
