// Shared cryptography for the browser AND the server (both have WebCrypto).
// Everything uses standard, audited primitives: ECDH P-256, HKDF, AES-GCM,
// HMAC-SHA256 and PBKDF2-SHA256. No home-made ciphers.

const subtle = globalThis.crypto.subtle;
const te = new TextEncoder();
const td = new TextDecoder();
const CURVE = { name: 'ECDH', namedCurve: 'P-256' };
export const PBKDF2_ITERATIONS = 600000;

// ---------- encoding helpers (base64url) ----------
export function b64e(data) {
  const u8 = data instanceof Uint8Array ? data : new Uint8Array(data);
  let s = '';
  for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function b64d(str) {
  let s = String(str).replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  const bin = atob(s);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return u8;
}
export function randomBytes(n) {
  return globalThis.crypto.getRandomValues(new Uint8Array(n));
}
export function randomSalt() {
  return b64e(randomBytes(16));
}

// ---------- key pairs ----------
export function generateKeyPair() {
  return subtle.generateKey(CURVE, true, ['deriveBits']);
}
export async function exportPublic(pubKey) {
  return b64e(await subtle.exportKey('spki', pubKey));
}
export function importPublic(b64) {
  return subtle.importKey('spki', b64d(b64), CURVE, true, []);
}

async function hkdf(secretBits, salt, info, alg, usages) {
  const base = await subtle.importKey('raw', secretBits, 'HKDF', false, ['deriveKey']);
  return subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt, info: te.encode(info) },
    base, alg, false, usages,
  );
}

// ---------- sealed box: encrypt to someone's public key ----------
// A fresh throw-away key pair is made for every message, so the ciphertext
// carries no trace of who wrote it.
export async function sealTo(recipientPubB64, plaintext) {
  const recipient = await importPublic(recipientPubB64);
  const eph = await subtle.generateKey(CURVE, true, ['deriveBits']);
  const shared = await subtle.deriveBits({ name: 'ECDH', public: recipient }, eph.privateKey, 256);
  const epk = new Uint8Array(await subtle.exportKey('raw', eph.publicKey));
  const key = await hkdf(shared, epk, 'ssc-yearend/seal/v1', { name: 'AES-GCM', length: 256 }, ['encrypt']);
  const iv = randomBytes(12);
  const ct = await subtle.encrypt({ name: 'AES-GCM', iv }, key, te.encode(plaintext));
  return ['v1', b64e(epk), b64e(iv), b64e(ct)].join('.');
}

export async function openSealed(privKey, sealed) {
  const [v, epkB64, ivB64, ctB64] = String(sealed).split('.');
  if (v !== 'v1') throw new Error('Unknown format');
  const epk = b64d(epkB64);
  const ephPub = await subtle.importKey('raw', epk, CURVE, false, []);
  const shared = await subtle.deriveBits({ name: 'ECDH', public: ephPub }, privKey, 256);
  const key = await hkdf(shared, epk, 'ssc-yearend/seal/v1', { name: 'AES-GCM', length: 256 }, ['decrypt']);
  const pt = await subtle.decrypt({ name: 'AES-GCM', iv: b64d(ivB64) }, key, b64d(ctB64));
  return td.decode(pt);
}

// ---------- "reveal my name" proof ----------
// Both sides can compute the same HMAC key from (sender, recipient) keys,
// so the recipient can check the name is genuine. It sits INSIDE the
// encrypted letter, so the server never sees it.
async function pairKey(myPriv, theirPubB64) {
  const theirs = await importPublic(theirPubB64);
  const shared = await subtle.deriveBits({ name: 'ECDH', public: theirs }, myPriv, 256);
  return hkdf(shared, new Uint8Array(0), 'ssc-yearend/reveal/v1',
    { name: 'HMAC', hash: 'SHA-256', length: 256 }, ['sign', 'verify']);
}
export async function revealProof(myPriv, recipientPubB64, message) {
  const key = await pairKey(myPriv, recipientPubB64);
  return b64e(await subtle.sign('HMAC', key, te.encode(message)));
}
export async function verifyReveal(myPriv, senderPubB64, message, proofB64) {
  try {
    const key = await pairKey(myPriv, senderPubB64);
    return await subtle.verify('HMAC', key, b64d(proofB64), te.encode(message));
  } catch {
    return false;
  }
}

// ---------- password / recovery-code key derivation ----------
// One secret -> two independent keys:
//   authKey : sent to the server to log in (server can't reverse it)
//   wrapKey : stays in the browser, encrypts your private key
export async function deriveFromSecret(secret, saltB64) {
  const base = await subtle.importKey('raw', te.encode(String(secret).normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  const master = await subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: b64d(saltB64), iterations: PBKDF2_ITERATIONS },
    base, 256,
  );
  const hk = await subtle.importKey('raw', master, 'HKDF', false, ['deriveBits', 'deriveKey']);
  const empty = new Uint8Array(0);
  const authBits = await subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: empty, info: te.encode('ssc-yearend/auth/v1') }, hk, 256);
  const wrapKey = await subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: empty, info: te.encode('ssc-yearend/wrap/v1') }, hk,
    { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  return { authKey: b64e(authBits), wrapKey };
}

export async function wrapPrivate(privKey, wrapKey) {
  const pkcs8 = await subtle.exportKey('pkcs8', privKey);
  const iv = randomBytes(12);
  const ct = await subtle.encrypt({ name: 'AES-GCM', iv }, wrapKey, pkcs8);
  return b64e(iv) + '.' + b64e(ct);
}

// extractable=true only when we need to re-wrap (password change / recovery).
export async function unwrapPrivate(wrapped, wrapKey, extractable = false) {
  const [ivB64, ctB64] = String(wrapped).split('.');
  const pkcs8 = await subtle.decrypt({ name: 'AES-GCM', iv: b64d(ivB64) }, wrapKey, b64d(ctB64));
  return subtle.importKey('pkcs8', pkcs8, CURVE, extractable, ['deriveBits']);
}

export async function toNonExtractable(privKey) {
  const pkcs8 = await subtle.exportKey('pkcs8', privKey);
  return subtle.importKey('pkcs8', pkcs8, CURVE, false, ['deriveBits']);
}

// Recovery code: 20 characters, ~100 bits, easy to read aloud / write down.
const ALPHABET = 'ABCDEFGHJKMNPQRSTVWXYZ23456789'; // no 0/O, 1/I/L, U
export function makeRecoveryCode() {
  const out = [];
  while (out.length < 20) {
    for (const b of randomBytes(32)) {
      if (b < 240 && out.length < 20) out.push(ALPHABET[b % 30]); // 240 = 8*30, avoids bias
    }
  }
  return out.join('').match(/.{5}/g).join('-');
}
export function normalizeRecoveryCode(code) {
  const clean = String(code).toUpperCase().replace(/[^A-Z0-9]/g, '');
  return clean.match(/.{1,5}/g)?.join('-') ?? '';
}
