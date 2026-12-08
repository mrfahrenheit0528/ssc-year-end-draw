// Password hashing in the browser, so the server never receives anyone's password.
// It only gets an "auth key" derived from it (PBKDF2-SHA256, 600,000 rounds, then HKDF),
// which it hashes again with scrypt before storing.

const subtle = globalThis.crypto.subtle;
const te = new TextEncoder();
export const PBKDF2_ITERATIONS = 600000;

export function b64e(data) {
  const u8 = data instanceof Uint8Array ? data : new Uint8Array(data);
  let s = '';
  for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function b64d(str) {
  let s = String(str).replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  const bin = atob(s);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return u8;
}

export function randomSalt() {
  return b64e(globalThis.crypto.getRandomValues(new Uint8Array(16)));
}

export async function deriveAuthKey(password, saltB64) {
  const base = await subtle.importKey('raw', te.encode(String(password).normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  const master = await subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: b64d(saltB64), iterations: PBKDF2_ITERATIONS },
    base, 256,
  );
  const hk = await subtle.importKey('raw', master, 'HKDF', false, ['deriveBits']);
  const bits = await subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: te.encode('ssc-yearend/auth/v1') }, hk, 256);
  return b64e(bits);
}
