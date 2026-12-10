// Photos on the back of a card. The browser shrinks each photo and sends it as a JPEG; here we
// check it really is one, remove the metadata blocks (camera, date and especially GPS location),
// and keep it in data/photos/<random id>.jpg. Nothing but these files is ever served from there.
import { writeFileSync, unlinkSync, createReadStream, statSync } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { db, PHOTO_DIR } from './db.js';
import { fail } from './users.js';

export const MAX_PHOTOS = 4;
const MAX_BYTES = 900 * 1024;      // after the browser has shrunk it (usually 150–400 KB)
const ID = /^[A-Za-z0-9_-]{22}$/;

// Keeps only the segments a JPEG needs to show the picture. APP1–APP15 carry Exif/XMP (location,
// camera, thumbnails) and comments; APP0 (JFIF) stays. Throws if the bytes aren't a sane JPEG.
export function cleanJpeg(buf) {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) fail(400, 'Photos must be JPEG images');
  const out = [buf.subarray(0, 2)];
  let i = 2;
  while (i + 4 <= buf.length) {
    if (buf[i] !== 0xff) fail(400, 'That photo file is damaged');
    const marker = buf[i + 1];
    if (marker === 0xff) { i++; continue; }                 // fill byte
    if (marker === 0xda) { out.push(buf.subarray(i)); return Buffer.concat(out); } // start of scan: the rest is image data
    const len = buf.readUInt16BE(i + 2);
    if (len < 2 || i + 2 + len > buf.length) fail(400, 'That photo file is damaged');
    const drop = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    if (!drop) out.push(buf.subarray(i, i + 2 + len));
    i += 2 + len;
  }
  fail(400, 'That photo file is damaged');
}

const file = (id) => path.join(PHOTO_DIR, id + '.jpg');
const removeFile = (id) => { try { unlinkSync(file(id)); } catch { /* already gone */ } };

export const photosOf = (userId) =>
  db.prepare('SELECT id, caption FROM photos WHERE user_id = ? ORDER BY position').all(userId)
    .map((p) => ({ id: p.id, url: `/photos/${p.id}.jpg`, caption: p.caption }));

// Checks the photos sent with a card before anything is saved. Each is either one the officer
// already has ({ id, caption }) or a new one ({ data: 'data:image/jpeg;base64,…', caption }).
export function preparePhotos(userId, list) {
  if (list == null) return null; // not sent: keep the photos as they are
  if (!Array.isArray(list)) fail(400, 'Bad photo list');
  if (list.length > MAX_PHOTOS) fail(400, `Up to ${MAX_PHOTOS} photos`);
  const mine = new Set(photosOf(userId).map((p) => p.id));
  return list.map((p) => {
    const caption = typeof p?.caption === 'string' ? p.caption.trim().replace(/\s+/g, ' ').slice(0, 60) : '';
    if (typeof p?.id === 'string' && mine.has(p.id)) return { id: p.id, caption };
    const m = typeof p?.data === 'string' && /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(p.data);
    if (!m) fail(400, 'Photos must be JPEG images');
    const bytes = Buffer.from(m[1], 'base64');
    if (bytes.length > MAX_BYTES) fail(413, 'A photo is too large');
    return { bytes: cleanJpeg(bytes), caption };
  });
}

// Saves the prepared list as the officer's photos, in order; removes the ones left out.
export function savePhotos(userId, prepared) {
  if (!prepared) return;
  const keep = new Set();
  const written = [];
  try {
    prepared.forEach((p, position) => {
      if (p.bytes) {
        p.id = crypto.randomBytes(16).toString('base64url');
        writeFileSync(file(p.id), p.bytes);
        written.push(p.id);
        db.prepare('INSERT INTO photos (id, user_id, position, caption, created) VALUES (?, ?, ?, ?, ?)')
          .run(p.id, userId, position, p.caption, Date.now());
      } else {
        db.prepare('UPDATE photos SET position = ?, caption = ? WHERE id = ? AND user_id = ?').run(position, p.caption, p.id, userId);
      }
      keep.add(p.id);
    });
  } catch (e) {
    written.forEach(removeFile);
    throw e;
  }
  for (const old of db.prepare('SELECT id FROM photos WHERE user_id = ?').all(userId)) {
    if (!keep.has(old.id)) deletePhoto(old.id);
  }
}

export function deletePhoto(id) {
  db.prepare('DELETE FROM photos WHERE id = ?').run(id);
  removeFile(id);
}
export function deletePhotosOf(userId) {
  for (const p of db.prepare('SELECT id FROM photos WHERE user_id = ?').all(userId)) deletePhoto(p.id);
}

// GET /photos/<id>.jpg — only ids that are in the table (so only photos on saved cards).
export function servePhoto(res, pathname) {
  const m = /^\/photos\/([A-Za-z0-9_-]+)\.jpg$/.exec(pathname);
  const id = m && ID.test(m[1]) && db.prepare('SELECT id FROM photos WHERE id = ?').get(m[1])?.id;
  if (!id) fail(404, 'Not found');
  let size;
  try { size = statSync(file(id)).size; } catch { fail(404, 'Not found'); }
  res.writeHead(200, {
    'Content-Type': 'image/jpeg', 'Content-Length': size,
    'Cache-Control': 'public, max-age=31536000, immutable', // a changed photo gets a new id
  });
  createReadStream(file(id)).pipe(res);
}
