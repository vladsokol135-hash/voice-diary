// Сквозной тест в Chromium: node tests/e2e.cjs [папка для снимков экрана]
// Вместо микрофона подаётся tests/speech.wav (синтезированный голос), распознавание настоящее.
const { chromium } = require('playwright');
const http = require('node:http'), fs = require('node:fs'), path = require('node:path'), assert = require('node:assert');
const DOCS = path.join(__dirname, '../docs'), shots = process.argv[2];
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.gz': 'application/gzip', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((q, r) => { // адрес с подпапкой, как на GitHub Pages
  const p = decodeURIComponent(new URL(q.url, 'http://x').pathname);
  const f = p.startsWith('/voice-diary/') && path.join(DOCS, p.slice(12) === '/' ? 'index.html' : p.slice(12));
  if (!f || !f.startsWith(DOCS) || !fs.existsSync(f)) return r.writeHead(404).end();
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] ?? 'application/octet-stream' }); fs.createReadStream(f).pipe(r);
});
const PASS = 'надёжный пароль';
const step = (s) => console.log('ok', s);

(async () => {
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
  const shot = (page, n) => shots && page.screenshot({ path: path.join(shots, `${n}.png`), fullPage: true });
  const dictate = async (page) => {
    await page.click('.mic:not([disabled])', { timeout: 60000 });
    await page.waitForFunction(() => /книг/i.test(document.querySelector('textarea').value), null, { timeout: 40000 });
    await shot(page, 'recording');
    await page.click('.mic.on');
    await page.waitForFunction(() => !document.querySelector('textarea').readOnly);
    return page.inputValue('textarea');
  };
  const check = (t) => { for (const w of ['хороший день', 'в парке', 'читал книгу']) assert(t.toLowerCase().includes(w), `нет «${w}»: ${t}`); };

  const { ctx, page } = await open();
  await shot(page, 'setup');
  await page.fill('input >> nth=0', PASS); await page.fill('input >> nth=1', PASS + '!');
  await page.click('text=Создать дневник'); await page.waitForSelector('text=Пароли не совпадают');
  await page.fill('input >> nth=1', PASS); await page.click('text=Создать дневник');
  await page.click('.formats button >> nth=0');
  const said = await dictate(page); check(said); step(`распознано: ${said}`);

  await page.fill('textarea', said + ' Дописано руками.');
  await page.click('text=Дальше'); await page.waitForSelector('text=вопрос 2 из 6');
  await page.reload(); // черновик должен пережить перезагрузку
  await page.fill('input', 'не тот пароль'); await page.click('text=Открыть'); await page.waitForSelector('text=Пароль не подошёл');
  await page.fill('input', PASS); await page.click('text=Открыть');
  await page.click('.list button'); await page.waitForSelector('text=вопрос 2 из 6'); step('неверный пароль отклонён, черновик на месте');
  await page.fill('textarea', 'Второй ответ');
  for (let i = 0; i < 4; i++) { await page.click('text=Дальше'); await page.waitForSelector(`text=вопрос ${i + 3} из 6`); }
  await page.click('text=Закончить'); await page.waitForSelector('text=Запись сохранена');
  assert.equal(await page.locator('textarea').count(), 2); await shot(page, 'review');
  await page.fill('textarea >> nth=1', 'Второй ответ, исправлен'); await page.click('text=Готово');
  await page.waitForSelector('.list button'); await shot(page, 'home'); step('интервью закончено, пустые ответы убраны');

  const raw = await page.evaluate(() => new Promise((res) => { const r = indexedDB.open('voice-diary'); r.onsuccess = () => {
    const t = r.result.transaction(['meta', 'entries']), a = t.objectStore('entries').getAll(), b = t.objectStore('meta').getAll();
    t.oncomplete = () => res(JSON.stringify([a.result, b.result])); }; }));
  for (const w of ['Второй', 'Вечер', 'день', 'evening', 'createdAt', PASS]) assert(!raw.includes(w), `на диске открыто: ${w}`);
  step('на диске только шифр');

  const save = async (label) => { const [d] = await Promise.all([page.waitForEvent('download'), page.click(`button:has-text("${label}")`)]); return { name: d.suggestedFilename(), file: await d.path() }; };
  const md = await save('Скачать Markdown'), text = fs.readFileSync(md.file, 'utf8');
  assert(md.name.endsWith('.md') && text.includes('### Как прошёл день?') && text.includes('Дописано руками.') && text.includes('Второй ответ, исправлен')); step('Markdown');
  const copy = await save('Резервная копия'), copyText = fs.readFileSync(copy.file, 'utf8');
  assert(!copyText.includes('Второй'));

  const other = await open();
  const restore = async (pass) => { const [c] = await Promise.all([other.page.waitForEvent('filechooser'), other.page.click('button:has-text("Восстановить")')]); await c.setFiles({ name: copy.name, mimeType: 'application/json', buffer: Buffer.from(copyText) }); await other.page.fill('input', pass); await other.page.click('form button'); };
  await restore('чужой пароль'); await other.page.waitForSelector('text=Пароль не подошёл'); await other.page.click('text=Отмена');
  await restore(PASS); await other.page.click('.list button'); await other.page.waitForSelector('text=Второй ответ, исправлен'); await shot(other.page, 'read');
  await other.page.click('text=Удалить'); await other.page.waitForSelector('text=Здесь появится первая запись');
  await restore(PASS); await other.page.waitForSelector('.list button'); await other.ctx.close(); step('копия восстановлена на чистом устройстве и поверх дневника');

  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await ctx.setOffline(true); server.close(); server.closeAllConnections();
  await page.reload(); await page.fill('input', PASS); await page.click('text=Открыть');
  await page.click('.formats button >> nth=1'); check(await dictate(page));
  await page.click('text=Выйти'); await page.waitForSelector('text=Незаконченные'); step('без сети: открывается, распознаёт, сохраняет');

  await page.emulateMedia({ colorScheme: 'dark' }); await page.setViewportSize({ width: 390, height: 844 }); await shot(page, 'home-dark-phone');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'страница шире экрана');
  const unexpected = problems.filter((p) => !/WrongPassword|Неверный пароль/.test(p));
  assert.deepEqual(unexpected, []); step('ошибок и чужих адресов нет');
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
