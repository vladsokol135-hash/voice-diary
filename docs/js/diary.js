// Дневник: расшифрованные записи в памяти, зашифрованные на диске.
import * as db from './db.js';
import { FORMATS } from './formats.js';
import { createVault, openVault, seal, unseal, validHeader } from './vault.js';

let key = null;
let queue = Promise.resolve();
export const entries = new Map();

// Настройки лежат рядом с записями, под тем же шифром, и поэтому попадают в резервную копию.
const SETTINGS = 'settings';
let settings = null;
export const formats = () => settings?.formats ?? FORMATS;
export function saveFormats(list) {
  settings = { ...settings, id: SETTINGS, updatedAt: Date.now(), formats: structuredClone(list) };
  const snapshot = settings;
  return inOrder(async () => db.putRecord(await seal(key, snapshot)));
}
function remember(item) {
  if (item.id === SETTINGS) settings = item; else entries.set(item.id, item);
}
const known = (id) => id === SETTINGS ? settings : entries.get(id);

export const exists = async () => Boolean(await db.getMeta('vault'));

export async function create(password) {
  const v = await createVault(password);
  await db.setMeta('vault', v.header);
  key = v.key;
}

export async function unlock(password) {
  const k = await openVault(await db.getMeta('vault'), password);
  const list = await Promise.all((await db.allRecords()).map((r) => unseal(k, r)));
  entries.clear();
  settings = null;
  list.forEach(remember);
  key = k;
}

const inOrder = (fn) => { const p = queue.then(fn); queue = p.catch(() => {}); return p; };
export const settled = () => queue;

export function save(entry) {
  entry.updatedAt = Date.now();
  entries.set(entry.id, entry);
  const snapshot = structuredClone(entry);
  return inOrder(async () => db.putRecord(await seal(key, snapshot)));
}
export function remove(id) {
  entries.delete(id);
  return inOrder(() => db.deleteRecord(id));
}

export const sorted = () => [...entries.values()].sort((a, b) => b.createdAt - a.createdAt);

// ---- Резервная копия: тот же шифр и тот же пароль ----
export async function backup() {
  await settled();
  return JSON.stringify({ app: 'voice-diary', v: 1, createdAt: Date.now(), vault: await db.getMeta('vault'), entries: await db.allRecords() });
}

function parseBackup(text) {
  let b;
  try { b = JSON.parse(text); } catch { throw new Error('Это не файл резервной копии'); }
  const ok = b?.app === 'voice-diary' && b.v === 1 && validHeader(b.vault) && Array.isArray(b.entries)
    && b.entries.every((r) => [r?.id, r?.iv, r?.data].every((x) => typeof x === 'string'));
  if (!ok) throw new Error('Это не файл резервной копии');
  return b;
}

// Возвращает число добавленных и обновлённых записей. При совпадении остаётся более новая версия.
export async function restore(text, password) {
  const b = parseBackup(text);
  const k = await openVault(b.vault, password);
  const list = await Promise.all(b.entries.map((r) => unseal(k, r)));
  if (!key) {
    if (await exists()) throw new Error('Сначала открой дневник');
    await db.putAll(b.entries, b.vault);
    list.forEach(remember);
    key = k;
    return entries.size;
  }
  const fresh = list.filter((e) => !(known(e.id)?.updatedAt >= e.updatedAt));
  const sealed = await Promise.all(fresh.map((e) => seal(key, e)));
  await inOrder(() => db.putAll(sealed));
  fresh.forEach(remember);
  return fresh.filter((e) => e.id !== SETTINGS).length;
}
