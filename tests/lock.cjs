// Блокировка при бездействии и выгрузка по дням: node tests/lock.cjs [папка для снимков экрана]
const { launch } = require('./harness.cjs');
const { execFileSync } = require('node:child_process');
const path = require('node:path'), assert = require('node:assert');
const PASS = 'надёжный пароль', shots = process.argv[2];
const step = (s) => console.log('ok', s);
const create = async (page) => { await page.fill('input >> nth=0', PASS); await page.fill('input >> nth=1', PASS); await page.click('text=Создать дневник'); await page.waitForSelector('.formats'); };
const unlock = async (page) => { await page.fill('input', PASS); await page.click('text=Открыть'); await page.waitForSelector('.formats'); };
const setLock = async (page, s) => { await page.click('text=Настройки'); await page.fill('input[type=number]', String(s)); await page.press('input[type=number]', 'Tab'); await page.waitForSelector(`text=через ${s} с`); await page.click('text=На главную'); };
const locked = (page, timeout) => page.waitForSelector('button:has-text("Открыть")', { timeout });

async function idle({ open }, shot) {
  const { page } = await open(); await create(page);
  await page.click('text=Настройки'); await shot(page, 'lock-settings'); await page.click('text=На главную');
  await setLock(page, 10);
  await page.click('.formats button >> nth=0');
  const today = new Intl.DateTimeFormat('ru', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());
  await page.waitForSelector(`text=${today}`); await shot(page, 'date');
  for (let i = 0; i < 7; i++) { await page.locator('textarea').pressSequentially('слово '); await page.waitForTimeout(1800); }
  assert(await page.isVisible('textarea'), 'закрылся во время набора');
  await locked(page, 14000); step('набор текста не прерывается, без действий дневник закрывается');
  await unlock(page); await page.waitForSelector('.list >> text=слово слово');
  await page.click('text=Настройки'); await page.click('text=Закрывать дневник при бездействии'); await page.waitForSelector('text=больше не закрывается сам'); await page.click('text=На главную');
  await page.waitForTimeout(12000); assert(await page.isVisible('.formats')); step('выключенная блокировка не срабатывает');
}
async function speaking({ open }) {
  const { page } = await open(); await create(page); await setLock(page, 10);
  await page.click('.formats button >> nth=0'); await page.click('.mic:not([disabled])', { timeout: 30000 });
  await page.waitForFunction(() => /книг/i.test(document.querySelector('textarea').value), null, { timeout: 25000 });
  await locked(page, 25000); await unlock(page); await page.waitForSelector('.list >> text=читал книгу'); step('тишина при включённом микрофоне: дневник закрыт, речь сохранена');
}
async function days({ open }, shot) {
  const { page } = await open(); await page.clock.install({ time: new Date('2026-03-01T09:05:00') }); await page.reload(); await create(page);
  const write = async (at, topic, text) => {
    await page.clock.setSystemTime(new Date(at)); await page.mouse.move(1, 1);
    if (await page.isVisible('input[type=password]')) await unlock(page);
    await page.click(`.formats button >> nth=${topic}`); await page.fill('textarea', text);
    for (let i = await page.locator('text=/из 5/').count() ? 4 : 5; i > 0; i--) { await page.click('text=Дальше'); await page.waitForSelector(`text=/вопрос ${(topic === 1 ? 5 : 6) - i + 1} из/`); }
    await page.click('text=Закончить'); await page.click('text=Готово'); await page.waitForSelector('.formats');
  };
  await write('2026-03-01T09:06:00', 1, 'Утро первого'); await write('2026-03-01T09:08:00', 0, 'Вечер первого'); await write('2026-03-01T09:10:00', 0, 'Ещё один');
  // Дату третьей записи сдвигаем через сам дневник: модули страницы общие.
  await page.evaluate(async () => { const d = await import('./js/diary.js'); const e = d.sorted()[0]; e.createdAt = new Date('2026-03-03T23:59:00').getTime(); await d.save(e); });
  await page.click('text=Выгрузить в Markdown'); await page.waitForSelector('text=Записей: 3, дней: 2'); await shot(page, 'export');
  await page.click('text=Отдельный файл на каждый день');
  const get = async () => { const [d] = await Promise.all([page.waitForEvent('download'), page.click('button:has-text("Выгрузить")')]); return [d.suggestedFilename(), await d.path()]; };
  const [name, file] = await get(); assert(name.endsWith('.zip'));
  const out = JSON.parse(execFileSync('python3', ['-I', '-c', 'import zipfile,json,sys\nz=zipfile.ZipFile(sys.argv[1])\nassert z.testzip() is None\nprint(json.dumps({n:z.read(n).decode() for n in z.namelist()}))', file]));
  assert.deepEqual(Object.keys(out), ['2026-03-01.md', '2026-03-03.md']);
  const one = out['2026-03-01.md']; assert(one.startsWith('# 2026-03-01\n') && one.includes('Утро первого') && one.indexOf('Утро первого') < one.indexOf('Вечер первого') && !one.includes('Ещё один'));
  await page.fill('input[type=date] >> nth=0', '2026-03-02'); await page.waitForSelector('text=Записей: 1, дней: 1');
  await page.click('text=Всё в одном файле'); const [md, mdFile] = await get(); const text = require('node:fs').readFileSync(mdFile, 'utf8');
  assert(md.endsWith('.md') && text.includes('## 2026-03-03 23:59, Вечер') && !text.includes('Утро первого'));
  await page.fill('input[type=date] >> nth=0', '2026-04-02'); await page.waitForSelector('text=За этот период записей нет'); step('выгрузка по дням и по периоду');
}
(async () => {
  const env = await launch();
  const shot = (page, n) => shots && page.screenshot({ path: path.join(shots, `${n}.png`), fullPage: true });
  await Promise.all([idle(env, shot), speaking(env), days(env, shot)]);
  assert.deepEqual(env.problems, []); await env.browser.close(); env.stop();
})().catch((e) => { console.error(e); process.exit(1); });
