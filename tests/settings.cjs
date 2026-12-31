// Темы и вопросы: node tests/settings.cjs [папка для снимков экрана]
const { launch } = require('./harness.cjs');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert');
const PASS = 'надёжный пароль', shots = process.argv[2];
const step = (s) => console.log('ok', s);
(async () => {
  const { browser, open, problems, stop } = await launch();
  const shot = (page, n) => shots && page.screenshot({ path: path.join(shots, `${n}.png`), fullPage: true });
  const create = async (page) => { await page.fill('input >> nth=0', PASS); await page.fill('input >> nth=1', PASS); await page.click('text=Создать дневник'); await page.waitForSelector('.formats'); };
  const names = (page) => page.locator('.formats strong').allTextContents();
  const home = async (page) => { await page.click('text=На главную'); await page.waitForSelector('text=О чём поговорим?'); };
  const { page } = await open();
  await create(page);
  await page.click('.formats button >> nth=0'); await page.fill('textarea', 'Старый ответ'); await page.click('text=Выйти');

  await page.click('text=Настройки'); await shot(page, 'settings');
  await page.click('.item button:has-text("Вечер")');
  await page.fill('input', 'Мой вечер'); await page.fill('textarea >> nth=0', 'Что меня удивило?');
  await page.click('[aria-label="Ниже: вопрос 1"]'); await page.click('[aria-label="Удалить вопрос 6"]'); await shot(page, 'topic');
  await page.click('text=Сохранить'); await page.waitForSelector('text=5 вопросов'); step('тема изменена');

  await page.click('text=Добавить тему'); await page.click('text=Сохранить'); await page.waitForSelector('text=Дай теме название');
  await page.fill('input', 'Сны'); await page.click('text=Сохранить'); await page.waitForSelector('text=Добавь хотя бы один вопрос');
  await page.fill('textarea', 'Что снилось?'); await page.click('text=Добавить вопрос'); await page.click('text=Сохранить');
  await page.waitForSelector('.item:has-text("Сны") >> text=1 вопрос');
  await page.click('[aria-label="Выше: Сны"]');
  await page.click('.item button:has-text("Утро")'); await page.fill('input', 'Не сохранять'); await page.click('text=Отмена');
  await page.click('.item button:has-text("Итоги недели")'); await page.click('text=Удалить тему'); await page.waitForSelector('text=Вернуть: Итоги недели');
  await home(page); assert.deepEqual(await names(page), ['Мой вечер', 'Утро', 'Сны']); step('добавление, порядок, отмена, удаление');

  await page.reload(); await page.fill('input', PASS); await page.click('text=Открыть'); await page.waitForSelector('.formats');
  assert.deepEqual(await names(page), ['Мой вечер', 'Утро', 'Сны']);
  assert.equal(await page.locator('.list button').count(), 1);
  await page.click('.list button'); await page.waitForSelector('h1:has-text("Как прошёл день?")'); await page.click('text=Выйти');
  await page.click('.formats button >> nth=0'); await page.waitForSelector('text=вопрос 1 из 5');
  assert.equal(await page.textContent('h1'), 'Какой момент сегодня запомнился больше всего?');
  await page.click('text=Дальше'); await page.waitForSelector('h1:has-text("Что меня удивило?")'); await page.click('text=Выйти');
  step('после перезапуска темы на месте, старый черновик со старым вопросом');

  const [d] = await Promise.all([page.waitForEvent('download'), page.click('button:has-text("Резервная копия")')]);
  const copy = fs.readFileSync(await d.path()); assert(!copy.includes('Сны') && !copy.includes('settings":'));
  const other = await open(); await create(other.page);
  const [c] = await Promise.all([other.page.waitForEvent('filechooser'), other.page.click('button:has-text("Восстановить")')]);
  await c.setFiles({ name: 'copy.json', mimeType: 'application/json', buffer: copy });
  await other.page.fill('input', PASS); await other.page.click('form button'); await other.page.waitForSelector('text=Мой вечер');
  assert.deepEqual(await names(other.page), ['Мой вечер', 'Утро', 'Сны']); step('темы переезжают с резервной копией');

  await page.click('text=Настройки');
  for (const t of ['Мой вечер', 'Утро', 'Сны']) { await page.click(`.item button:has-text("${t}")`); await page.click('text=Удалить тему'); await page.waitForSelector('h1:has-text("Настройки")'); }
  await home(page); await page.waitForSelector('text=Тем пока нет');
  await page.click('text=Настройки'); await page.click('text=Вернуть:'); await page.setViewportSize({ width: 390, height: 844 });
  await page.click('.item button:has-text("Утро")'); await shot(page, 'topic-phone');
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert(await page.evaluate(() => [...document.querySelectorAll('textarea')].every((t) => t.scrollHeight <= t.clientHeight + 1)), 'вопрос обрезан');
  await page.click('text=Отмена'); await home(page); assert.equal((await names(page)).length, 3); step('исходные темы возвращаются');
  assert.deepEqual(problems, []); await browser.close(); stop();
})().catch((e) => { console.error(e); process.exit(1); });
