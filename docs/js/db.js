// IndexedDB: "meta" (заголовок шифрования, дата копии) и "entries" (только зашифрованные записи).
let opening;
function open() {
  return opening ??= new Promise((resolve, reject) => {
    const r = indexedDB.open('voice-diary', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('meta'); r.result.createObjectStore('entries', { keyPath: 'id' }); };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => { opening = null; reject(r.error); };
  });
}
async function tx(stores, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(stores, mode);
    const req = fn(t);
    t.oncomplete = () => resolve(req?.result);
    t.onerror = t.onabort = () => reject(t.error ?? new Error('Не удалось записать данные'));
  });
}
export const getMeta = (k) => tx('meta', 'readonly', (t) => t.objectStore('meta').get(k));
export const setMeta = (k, v) => tx('meta', 'readwrite', (t) => t.objectStore('meta').put(v, k));
export const allRecords = () => tx('entries', 'readonly', (t) => t.objectStore('entries').getAll());
export const putRecord = (r) => tx('entries', 'readwrite', (t) => t.objectStore('entries').put(r));
export const deleteRecord = (id) => tx('entries', 'readwrite', (t) => t.objectStore('entries').delete(id));
// Одной транзакцией: либо сохранится всё, либо ничего.
export const putAll = (records, header) => tx(['meta', 'entries'], 'readwrite', (t) => {
  if (header) t.objectStore('meta').put(header, 'vault');
  for (const r of records) t.objectStore('entries').put(r);
});
