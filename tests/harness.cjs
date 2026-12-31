// Общий стенд: раздаёт docs/ как GitHub Pages, запускает Chromium, собирает ошибки и чужие запросы.
const { chromium } = require('playwright');
const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const DOCS = path.join(__dirname, '../docs');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.gz': 'application/gzip', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((q, r) => { // адрес с подпапкой, как на GitHub Pages
  const p = decodeURIComponent(new URL(q.url, 'http://x').pathname);
  const f = p.startsWith('/voice-diary/') && path.join(DOCS, p.slice(12) === '/' ? 'index.html' : p.slice(12));
  if (!f || !f.startsWith(DOCS) || !fs.existsSync(f)) return r.writeHead(404).end();
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] ?? 'application/octet-stream' }); fs.createReadStream(f).pipe(r);
});

exports.launch = async () => {
  await new Promise((r) => server.listen(0, r));
  const base = `http://localhost:${server.address().port}/voice-diary/`;
  const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-audio-capture=${path.join(__dirname, 'speech.wav')}%noloop`] });
  const problems = [];
  const open = async (opts = {}) => {
    const ctx = await browser.newContext({ viewport: { width: 820, height: 1180 }, permissions: ['microphone'], acceptDownloads: true, ...opts });
    const page = await ctx.newPage();
    page.setDefaultTimeout(10000);
    page.on('pageerror', (e) => problems.push(String(e)));
    page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
    page.on('request', (q) => { if (!q.url().startsWith(base) && !q.url().startsWith('blob:')) problems.push(`чужой адрес: ${q.url()}`); });
    page.on('dialog', (d) => d.accept());
    await page.goto(base);
    return { ctx, page };
  };
  const stop = () => { server.close(); server.closeAllConnections(); };
  return { browser, open, problems, stop };
};
