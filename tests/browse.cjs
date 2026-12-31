// Просмотр записей, настроение, вопросы вслух, словарь: node tests/browse.cjs [папка для снимков экрана]
const { launch } = require('./harness.cjs');
const path = require('node:path'), assert = require('node:assert');
const PASS = 'надёжный пароль', shots = process.argv[2];
const step = (s) => console.log('ok', s);
const create = async (page) => { await page.fill('input >> nth=0', PASS); await page.fill('input >> nth=1', PASS); await page.click('text=Создать дневник'); await page.waitForSelector('.formats'); };
const DAY = 86400000;

async function browse({ open }, shot) {
  const { page } = await open(); await create(page);
  await page.evaluate(async (DAY) => {
    const d = await import('./js/diary.js'), now = Date.now(), moods = [3, 4, 4, 5, 2, 0, 1, 3, 4, 5, 3];
    const y = new Date(); y.setFullYear(y.getFullYear() - 1);
    const add = (createdAt, mood, i) => d.save({ id: crypto.randomUUID(), title: i % 3 ? 'Вечер' : 'Утро', status: 'done', step: 0, createdAt, mood: mood || undefined,
      answers: [{ q: 'Как прошёл день?', text: `Ответ номер ${i}, гуляли в парке` }, ...(i % 2 ? [{ q: 'Что далось тяжело?', text: i === 7 ? 'Разговор с Нугзаром' : 'Рано встать' }] : [])] });
    for (const [i, m] of moods.entries()) await add(now - i * DAY * (i > 6 ? 2 : 1), m, i);
    await add(y.getTime(), 5, 100);
  }, DAY);
  await page.click('.formats button >> nth=0'); await page.click('text=Выйти');
  await page.waitForSelector('text=Год назад'); assert.equal(await page.locator('section:has-text("Последние записи") .list button').count(), 5); await shot(page, 'home2');
  await page.click('text=Все записи: 12'); assert.equal(await page.locator('.list button').count(), 12); await shot(page, 'archive');
  await page.focus('.chart'); await page.keyboard.press('ArrowLeft'); await page.waitForSelector('.tip:has-text("нормально")');
  await page.keyboard.press('ArrowLeft'); await page.waitForSelector('.tip:has-text("хорошо")');
  const box = await page.locator('.chart').boundingBox(); await page.mouse.move(box.x + box.width - 5, box.y + 40); await page.waitForSelector('.tip:has-text("нормально")'); step('график настроения');

  await page.fill('input[type=search]', 'нугзар'); assert.equal(await page.locator('.list button').count(), 1);
  assert((await page.textContent('.preview')).startsWith('Разговор с Нугзаром'));
  await page.click('.list button'); await page.click('text=Назад'); assert.equal(await page.inputValue('input[type=search]'), 'нугзар');
  await page.click('text=По вопросам'); assert.equal(await page.locator('.list button').count(), 1);
  await page.fill('input[type=search]', ''); assert.equal(await page.locator('.list button').count(), 2); await shot(page, 'questions');
  await page.click('.list button:has-text("Что далось тяжело?")'); await page.waitForSelector('text=Ответов: 5'); assert.equal(await page.locator('.past').count(), 5); await shot(page, 'question');
  await page.click('text=Вся запись >> nth=0'); await page.click('text=Все ответы на этот вопрос: 12'); await page.click('text=Назад'); await page.click('text=Назад'); await page.waitForSelector('text=Ответов: 5');
  await page.click('text=Назад'); await page.fill('input[type=search]', 'абракадабра'); await page.waitForSelector('text=Ничего не нашлось'); step('поиск, вкладки, возврат на то же место');

  await page.fill('input[type=search]', ''); await page.click('text=По дням'); await page.click('.list button >> nth=0'); await page.click('text=Править');
  await page.click('.moods button:has-text("отлично")'); await page.click('text=Готово'); await page.waitForSelector('h1 [aria-label="настроение: отлично"]');
  await page.click('text=Править'); await page.click('.moods [aria-pressed=true]'); await page.click('text=Готово'); assert.equal(await page.locator('h1 [role=img]').count(), 0); step('настроение ставится и снимается');
  await page.click('text=Назад'); await page.emulateMedia({ colorScheme: 'dark' }); await page.setViewportSize({ width: 390, height: 844 }); await page.click('text=На главную'); await page.click('text=Записи >> nth=0');
  assert(await page.evaluate(() => { const l = document.querySelector('.chart').getBoundingClientRect().left; return [...document.querySelectorAll('.chart text')].every((t) => t.getBoundingClientRect().left >= l); }), 'подпись графика обрезана');
  await shot(page, 'archive-phone');
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
}

async function aloud({ open, browser }, shot) {
  // В Chromium для тестов голосов нет, поэтому синтез речи подменён.
  const { page } = await open(); 
  await page.addInitScript(() => {
    const said = globalThis.said = []; let timer, now;
    const fake = { getVoices: () => [{ name: 'Сетевой', lang: 'ru-RU', localService: false }, { name: 'Milena', lang: 'ru-RU', localService: true }],
      speak(u) { said.push([u.text, u.voice.name]); now = u; timer = setTimeout(() => { now = null; u.onend(); }, 700); }, cancel() { clearTimeout(timer); const u = now; now = null; u?.onerror?.({ error: 'canceled' }); }, addEventListener() {}, removeEventListener() {} };
    Object.defineProperty(globalThis, 'speechSynthesis', { value: fake });
    globalThis.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; } };
  });
  await page.reload(); await create(page);
  await page.click('text=Настройки'); await page.click('text=После вопроса сразу включать микрофон');
  await page.click('text=Добавить слово'); await page.fill('.name input >> nth=0', 'Магазин'); await page.fill('.name input >> nth=1', 'парк, книг'); await page.press('.name input >> nth=1', 'Tab');
  await shot(page, 'settings2'); await page.click('text=На главную');
  await page.click('.formats button >> nth=0');
  await page.waitForSelector('.mic.on', { timeout: 40000 }); // микрофон включился сам
  assert.deepEqual(await page.evaluate(() => said), [['Как прошёл день?', 'Milena']]);
  await page.waitForFunction(() => /читал/i.test(document.querySelector('textarea').value), null, { timeout: 25000 }); await page.waitForTimeout(1500);
  await page.click('text=Дальше'); await page.waitForSelector('text=вопрос 2 из 6'); await page.click('text=Назад'); await page.waitForSelector('text=вопрос 1 из 6');
  const text = await page.inputValue('textarea'); assert(/в Магазине/.test(text) && /Магазину/.test(text) && !/парк/.test(text), text);
  await page.waitForTimeout(1200); assert.equal(await page.locator('.mic.on').count(), 0); step(`вопрос вслух, микрофон сам, словарь: ${text}`);
  await page.click('text=Дальше'); await page.click('text=Выйти'); await page.waitForTimeout(1000); assert.equal(await page.locator('.mic').count(), 0);
  await page.click('text=Настройки'); await page.click('text=Читать вопросы вслух'); await page.click('text=На главную');
  const n = await page.evaluate(() => said.length); await page.click('.formats button >> nth=1'); await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => said.length), n); await page.click('text=Прослушать'); assert.equal(await page.evaluate(() => said.length), n + 1); step('чтение вслух выключается, «Прослушать» работает');
}
(async () => {
  const env = await launch();
  const shot = (page, n) => shots && page.screenshot({ path: path.join(shots, `${n}.png`), fullPage: true });
  await Promise.all([browse(env, shot), aloud(env, shot)]);
  assert.deepEqual(env.problems, []); await env.browser.close(); env.stop();
})().catch((e) => { console.error(e); process.exit(1); });
