// Шифрование. Случайный ключ данных (AES-GCM 256) шифрует записи, а сам хранится
// завёрнутым в ключ, полученный из пароля (PBKDF2). Пароль нигде не сохраняется.
const ITERATIONS = 600_000;
const enc = new TextEncoder();
const dec = new TextDecoder();

export const toB64 = (buf) => {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
export const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const random = (n) => crypto.getRandomValues(new Uint8Array(n));

async function passwordKey(password, salt, iterations) {
  const raw = await crypto.subtle.importKey('raw', enc.encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, raw,
    { name: 'AES-GCM', length: 256 }, false, ['wrapKey', 'unwrapKey']);
}

export async function createVault(password) {
  const salt = random(16), iv = random(12);
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  const wrapped = await crypto.subtle.wrapKey('raw', key, await passwordKey(password, salt, ITERATIONS), { name: 'AES-GCM', iv });
  const header = { v: 1, iterations: ITERATIONS, salt: toB64(salt), iv: toB64(iv), key: toB64(wrapped) };
  return { header, key: await openVault(header, password) };
}

export function validHeader(h) {
  return h?.v === 1 && Number.isInteger(h.iterations) && h.iterations >= 100_000 && h.iterations <= 5_000_000
    && [h.salt, h.iv, h.key].every((x) => typeof x === 'string');
}

// Бросает WrongPassword, если пароль не подошёл.
export class WrongPassword extends Error {}
export async function openVault(header, password) {
  const kek = await passwordKey(password, fromB64(header.salt), header.iterations);
  try {
    return await crypto.subtle.unwrapKey('raw', fromB64(header.key), kek, { name: 'AES-GCM', iv: fromB64(header.iv) },
      { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  } catch { throw new WrongPassword('Неверный пароль'); }
}

// id записи входит в проверку подлинности: подменить одну запись другой нельзя.
export async function seal(key, entry) {
  const iv = random(12);
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(entry.id) }, key, enc.encode(JSON.stringify(entry)));
  return { id: entry.id, iv: toB64(iv), data: toB64(data) };
}
export async function unseal(key, rec) {
  const data = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(rec.iv), additionalData: enc.encode(rec.id) }, key, fromB64(rec.data));
  return JSON.parse(dec.decode(data));
}
