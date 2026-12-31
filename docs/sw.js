// Приложение работает без интернета: всё отдаётся из кэша.
// VERSION обновляет tools/version.mjs, иначе устройства не увидят новую версию.
const VERSION = 'e7e157355387';
const ENGINE_CACHE = 'diary-engine-1'; // движок и модель кладёт сюда js/speech.js
const SHELL = ['./', 'style.css', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
  ...['app', 'dom', 'browse', 'mood', 'voice', 'formats', 'diary', 'db', 'vault', 'words', 'zip', 'speech', 'markdown', 'speech-worker', 'mic-worklet'].map((n) => `js/${n}.js`)];
const APP_CACHE = `diary-app-${VERSION}`;

self.addEventListener('install', (e) => e.waitUntil(
  caches.open(APP_CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' }))))));
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const name of await caches.keys()) {
    if (name.startsWith('diary-') && name !== APP_CACHE && name !== ENGINE_CACHE) await caches.delete(name);
  }
  await self.clients.claim();
})()));
self.addEventListener('message', (e) => { if (e.data === 'activate') self.skipWaiting(); });
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(APP_CACHE);
    const hit = await cache.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true });
    return hit ?? fetch(e.request);
  })());
});
