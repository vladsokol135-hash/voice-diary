import { FORMATS } from './formats.js';
import * as diary from './diary.js';
import * as db from './db.js';
import * as speech from './speech.js';
import { append, corrector } from './words.js';
import { h } from './dom.js';
import { byDay, byQuestion, onThisDay, search } from './browse.js';
import { MOODS, moodChart, moodPicker } from './mood.js';
import * as voice from './voice.js';
import { WrongPassword } from './vault.js';
import { dayFiles, diaryToMarkdown, entryToMarkdown, isoDay } from './markdown.js';
import { zip } from './zip.js';

const app = document.getElementById('app');
const DAY = 86_400_000;

// ---- Мелочи ----
let leave = null; // что сделать перед уходом с экрана
function show(...nodes) {
  voice.hush();
  app.replaceChildren(...nodes.flat().filter(Boolean));
  scrollTo(0, 0);
}
let toastTimer;
function toast(text) {
  const t = document.getElementById('toast');
  t.textContent = text; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 4500);
}
const guard = (fn) => async (...a) => { try { await fn(...a); } catch (e) { console.error(e); toast(e.message || 'Что-то пошло не так'); } };
const saveEntry = (e) => diary.save(e).catch((err) => { console.error(err); toast('Не удалось сохранить запись. Скопируй текст, чтобы не потерять его.'); });
const dateText = (ts) => new Intl.DateTimeFormat('ru', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(ts);
const dayText = (ts) => new Intl.DateTimeFormat('ru', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(ts);
const touch = navigator.maxTouchPoints > 1;
const isApple = /iPad|iPhone/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && touch);
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const autosize = (t) => { t.style.height = 'auto'; t.style.height = `${t.scrollHeight + 2}px`; };

// Отдаёт файл: на планшете через «Поделиться», на компьютере скачиванием. false, если человек передумал.
async function giveFile(name, text, type) {
  const file = new File([text], name, { type });
  if (touch && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return true; }
    catch (e) { if (e.name === 'AbortError') return false; }
  }
  const url = URL.createObjectURL(file);
  h('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return true;
}
function pickFile() {
  return new Promise((resolve) => {
    const input = h('input', { type: 'file', hidden: true, onchange: () => { input.remove(); resolve(input.files[0]); } });
    document.body.append(input); // вне страницы Safari может не прислать выбранный файл
    input.click();
  });
}

// ---- Вход ----
function passwordForm({ button, repeat, onsubmit }) {
  const pass = h('input', { type: 'password', autocomplete: repeat ? 'new-password' : 'current-password', required: true });
  const again = repeat && h('input', { type: 'password', autocomplete: 'new-password', required: true });
  const submit = h('button', { class: 'main', type: 'submit' }, button);
  const error = h('p', { class: 'small', role: 'alert' });
  return h('form', { class: 'stack', onsubmit: async (ev) => {
    ev.preventDefault();
    error.textContent = '';
    if (repeat && pass.value.length < 8) { error.textContent = 'Нужно хотя бы 8 символов.'; return; }
    if (repeat && pass.value !== again.value) { error.textContent = 'Пароли не совпадают.'; return; }
    submit.disabled = true;
    try { await onsubmit(pass.value); }
    catch (e) { console.error(e); error.textContent = e instanceof WrongPassword ? 'Пароль не подошёл.' : e.message; pass.select(); }
    finally { submit.disabled = false; }
  } },
  h('label', {}, 'Пароль', pass), repeat && h('label', {}, 'Пароль ещё раз', again), error, h('div', { class: 'row' }, submit));
}

function setupScreen() {
  const install = isApple && !standalone && h('div', { class: 'note' },
    h('strong', {}, 'Сначала добавь дневник на домашний экран'),
    h('ol', {}, h('li', {}, 'Нажми «Поделиться» в Safari.'), h('li', {}, 'Выбери «На экран “Домой”».'), h('li', {}, 'Открой дневник с новой иконки и создай пароль там.')),
    h('p', { class: 'small soft' }, 'У приложения с иконкой своё хранилище: записи, сделанные во вкладке Safari, в нём не появятся.'));
  show(h('h1', {}, 'Дневник, который задаёт вопросы'),
    h('p', {}, 'Ты отвечаешь голосом, а в дневнике остаётся текст. Речь распознаётся на этом устройстве, звук не сохраняется.'),
    install,
    h('h2', {}, 'Придумай пароль'),
    h('p', { class: 'soft' }, 'Им шифруются записи. Восстановить забытый пароль нельзя, поэтому сохрани его в надёжном месте.'),
    passwordForm({ button: 'Создать дневник', repeat: true, onsubmit: async (p) => { await diary.create(p); entered(); } }),
    h('button', { class: 'link', onclick: guard(restoreFlow) }, 'Восстановить из резервной копии'));
}
function lockScreen() {
  show(h('h1', {}, 'Дневник'),
    passwordForm({ button: 'Открыть', onsubmit: async (p) => { await diary.unlock(p); entered(); } }));
  app.querySelector('input').focus();
}
function entered() {
  navigator.storage?.persist?.();
  loadEngine();
  homeScreen();
}
async function restoreFlow() {
  const file = await pickFile();
  if (!file) return;
  const text = await file.text();
  show(h('h1', {}, 'Восстановление'), h('p', { class: 'soft' }, 'Введи пароль, который был у дневника, когда ты делал эту копию.'),
    passwordForm({ button: 'Восстановить', onsubmit: async (p) => {
      const n = await diary.restore(text, p);
      entered();
      toast(n ? `Восстановлено записей: ${n}` : 'Все записи из копии уже есть в дневнике');
    } }),
    h('button', { class: 'link', onclick: () => isOpen ? homeScreen() : start() }, 'Отмена'));
}

// ---- Распознавание ----
const engine = { state: 'idle', progress: 0, error: '' };
const engineChanged = () => dispatchEvent(new Event('engine'));
async function loadEngine() {
  if (engine.state === 'loading' || engine.state === 'ready') return;
  Object.assign(engine, { state: 'loading', progress: 0, error: '' }); engineChanged();
  try {
    await speech.load((p) => { engine.progress = p; engineChanged(); });
    engine.state = 'ready';
  } catch (e) { console.error(e); engine.state = 'failed'; engine.error = e.message; }
  engineChanged();
}
function engineStatus() {
  const el = h('div', { class: 'small soft stack' });
  const render = () => {
    if (engine.state === 'loading') {
      el.replaceChildren(engine.progress > 0 && engine.progress < 1
        ? h('span', {}, `Скачиваю модель распознавания: ${Math.round(engine.progress * 32)} из 32 МБ. Это нужно один раз.`) : h('span', {}, 'Готовлю распознавание речи…'),
      h('progress', engine.progress > 0 && engine.progress < 1 ? { max: 1, value: engine.progress } : {}));
    } else if (engine.state === 'failed') {
      el.replaceChildren(h('span', {}, `Распознавание не запустилось: ${engine.error}. Писать текстом можно и сейчас.`),
        h('div', {}, h('button', { onclick: loadEngine }, 'Попробовать снова')));
    } else el.replaceChildren();
    el.hidden = engine.state === 'ready';
  };
  const listen = () => { if (el.isConnected) render(); else removeEventListener('engine', listen); };
  render();
  setTimeout(() => { addEventListener('engine', listen); listen(); });
  return el;
}

// ---- Главный экран ----
let isOpen = false;
let update = null; // новая версия приложения, которая ждёт включения

async function homeScreen() {
  if (locking) return;
  if (!isOpen) lastActive = Date.now();
  isOpen = true; leave = null;
  const list = diary.sorted(), drafts = list.filter((e) => e.status === 'draft'), done = list.filter((e) => e.status === 'done');
  const memories = onThisDay(done);
  const last = await db.getMeta('backupAt');
  const changed = done.some((e) => !last || e.updatedAt > last);
  const remind = changed && (last ? Date.now() - last > 7 * DAY : done.length >= 3);

  show(h('div', { class: 'row spread' }, h('h1', {}, 'О чём поговорим?'), h('div', { class: 'row' },
      h('button', { class: 'link', onclick: archiveScreen }, 'Записи'), h('button', { class: 'link', onclick: settingsScreen }, 'Настройки'), h('button', { class: 'link', onclick: lock }, 'Закрыть дневник'))),
    engineStatus(),
    update && h('div', { class: 'note row spread' }, h('span', {}, 'Есть новая версия приложения.'), h('button', { onclick: () => update.postMessage('activate') }, 'Обновить')),
    remind && h('div', { class: 'note row spread' },
      h('span', {}, last ? 'Последней резервной копии больше недели.' : 'Резервной копии ещё нет. Без неё потеря планшета означает потерю дневника.'),
      h('button', { class: 'main', onclick: guard(makeBackup) }, 'Сделать копию')),
    diary.formats().length
      ? h('div', { class: 'formats' }, diary.formats().map((f) => h('button', { onclick: () => begin(f) }, h('strong', {}, f.title), h('span', { class: 'soft small' }, questionCount(f)))))
      : h('div', { class: 'note row spread' }, h('span', {}, 'Тем пока нет.'), h('button', { class: 'main', onclick: () => formatScreen() }, 'Добавить тему')),
    drafts.length > 0 && h('section', {}, h('h2', {}, 'Незаконченные'), entryList(drafts, (e) => interview(e))),
    memories.length > 0 && h('section', {}, h('h2', {}, 'В этот день'), h('div', { class: 'list' }, memories.map((m) => entryRow(m.entry, () => readScreen(m.entry, homeScreen), m.label)))),
    h('section', {}, h('h2', {}, 'Последние записи'), done.length ? entryList(done.slice(0, 5), (e) => readScreen(e, homeScreen)) : h('p', { class: 'soft' }, 'Здесь появится первая запись.'),
      done.length > 5 && h('button', { class: 'link', onclick: archiveScreen }, `Все записи: ${done.length}`)),
    h('section', { class: 'stack' }, h('h2', {}, 'Сохранить дневник'),
      h('div', { class: 'row' },
        h('button', { onclick: guard(makeBackup) }, 'Резервная копия'),
        h('button', { onclick: guard(restoreFlow) }, 'Восстановить'),
        h('button', { disabled: !done.length, onclick: exportScreen }, 'Выгрузить в Markdown')),
      h('p', { class: 'small soft' }, 'Резервная копия зашифрована твоим паролем. Файл Markdown обычный: его прочитает любой, кто откроет.')));
}
const plural = new Intl.PluralRules('ru');
const questionCount = (f) => `${f.questions.length} ${{ one: 'вопрос', few: 'вопроса' }[plural.select(f.questions.length)] ?? 'вопросов'}`;
function entryList(list, open) {
  return h('div', { class: 'list' }, list.map((e) => entryRow(e, () => open(e))));
}
function entryRow(e, open, when = dateText(e.createdAt), preview = e.answers.map((a) => a.text.trim()).filter(Boolean).join(' ')) {
  return h('button', { onclick: open },
    h('div', { class: 'row spread' }, h('strong', {}, e.title, moodIcon(e)), h('span', { class: 'soft small' }, when)),
    h('div', { class: 'preview soft' }, preview));
}
const moodIcon = (e) => e.mood && h('span', { role: 'img', ariaLabel: `настроение: ${MOODS[e.mood].name}` }, ` ${MOODS[e.mood].icon}`);

// ---- Просмотр записей: по дням и по вопросам, с поиском ----
const archive = { tab: 'days', query: '' }; // помним, чтобы вернуться туда же
function archiveScreen() {
  leave = null;
  const done = diary.sorted().filter((e) => e.status === 'done'), chart = moodChart(done), results = h('div', { class: 'stack' });
  const field = h('input', { type: 'search', value: archive.query, placeholder: 'Слово, тема, «31 декабря», «31.12», «хорошо»', ariaLabel: 'Поиск по записям', oninput: () => { archive.query = field.value; render(); } });
  const tab = (id, name) => h('button', { onclick: () => { archive.tab = id; render(); } }, name);
  const tabs = { days: tab('days', 'По дням'), questions: tab('questions', 'По вопросам') };
  const time = new Intl.DateTimeFormat('ru', { hour: '2-digit', minute: '2-digit' });

  function render() {
    for (const [id, b] of Object.entries(tabs)) b.ariaPressed = String(id === archive.tab);
    const find = search(archive.query);
    let found;
    if (archive.tab === 'days') {
      found = byDay(done.filter(find.entry)).map((day) => h('section', {}, h('h2', {}, dayText(day[0].createdAt)),
        h('div', { class: 'list' }, day.map((e) => entryRow(e, () => readScreen(e, archiveScreen), time.format(e.createdAt), find.preview(e))))));
    } else {
      const list = byQuestion(done, find.answer);
      found = list.length ? [h('div', { class: 'list' }, list.map(({ q, answers }) => h('button', { onclick: () => questionScreen(q, archiveScreen) },
        h('strong', {}, q), h('div', { class: 'soft small' }, `Ответов: ${answers.length}, последний ${dayText(answers[0].entry.createdAt)}`))))] : [];
    }
    results.replaceChildren(...(found.length ? found : [h('p', { class: 'soft' }, done.length ? 'Ничего не нашлось. Попробуй другое слово или только начало слова.' : 'Записей пока нет.')]));
  }
  render();
  show(h('div', {}, h('button', { class: 'link', onclick: homeScreen }, 'На главную')), h('h1', {}, 'Записи'), field,
    h('div', { class: 'tabs', role: 'group', ariaLabel: 'Как показать записи' }, Object.values(tabs)),
    chart && h('details', { open: true }, h('summary', {}, 'Настроение за 30 дней'), chart), results);
}
// Все ответы на один вопрос, новые сверху
function questionScreen(q, back) {
  leave = null;
  const { answers } = byQuestion(diary.sorted().filter((e) => e.status === 'done'), (_, a) => a.q.trim() === q)[0] ?? { answers: [] };
  const again = () => questionScreen(q, back);
  show(h('div', {}, h('button', { class: 'link', onclick: back }, 'Назад')),
    h('div', {}, h('h1', {}, q), h('p', { class: 'soft' }, `Ответов: ${answers.length}`)),
    answers.map(({ entry, text }) => h('section', { class: 'past' },
      h('div', { class: 'row spread' }, h('h3', {}, dayText(entry.createdAt), moodIcon(entry)), h('button', { class: 'link', onclick: () => readScreen(entry, again) }, 'Вся запись')),
      h('p', { class: 'answer' }, text))));
}
async function makeBackup() {
  const at = Date.now();
  if (!await giveFile(`diary-${isoDay(at)}.json`, await diary.backup(), 'application/json')) return;
  await db.setMeta('backupAt', at);
  homeScreen();
  toast('Копия готова. Храни её отдельно от планшета.');
}
function exportScreen() {
  leave = null;
  const done = diary.sorted().filter((e) => e.status === 'done');
  const from = h('input', { type: 'date', value: isoDay(done.at(-1).createdAt), oninput: refresh });
  const to = h('input', { type: 'date', value: isoDay(done[0].createdAt), oninput: refresh });
  const one = h('input', { type: 'radio', name: 'split', checked: true }), byDay = h('input', { type: 'radio', name: 'split' });
  const count = h('p', { class: 'soft' });
  // Даты вида 2026-12-31 сравниваются как строки. Пустое поле не ограничивает.
  const chosen = () => done.filter((e) => { const d = isoDay(e.createdAt); return (!from.value || d >= from.value) && (!to.value || d <= to.value); });
  const go = h('button', { class: 'main', onclick: guard(async () => {
    const list = chosen(), name = `diary-${isoDay(Date.now())}`;
    if (byDay.checked) await giveFile(`${name}.zip`, zip(dayFiles(list)), 'application/zip');
    else await giveFile(`${name}.md`, diaryToMarkdown(list), 'text/markdown');
  }) }, 'Выгрузить');
  function refresh() {
    const list = chosen();
    count.textContent = list.length ? `Записей: ${list.length}, дней: ${dayFiles(list).length}` : 'За этот период записей нет.';
    go.disabled = !list.length;
  }
  refresh();
  show(h('div', {}, h('button', { class: 'link', onclick: homeScreen }, 'На главную')),
    h('h1', {}, 'Выгрузка в Markdown'),
    h('section', {}, h('h2', {}, 'Период'), h('div', { class: 'row' }, h('label', {}, 'С', from), h('label', {}, 'По', to))),
    count,
    h('section', { class: 'stack' }, h('h2', {}, 'Как разложить'),
      h('label', { class: 'check' }, one, h('span', {}, 'Всё в одном файле')),
      h('label', { class: 'check' }, byDay, h('span', {}, 'Отдельный файл на каждый день', h('span', { class: 'soft small' }, 'Файлы вида 2026-12-31.md придут одним ZIP-архивом.')))),
    h('p', { class: 'small soft' }, 'Эти файлы не зашифрованы: их прочитает любой, кто откроет.'),
    h('div', {}, go));
}

// ---- Настройки: темы и вопросы ----
const swap = (list, i, j) => { const c = [...list]; [c[i], c[j]] = [c[j], c[i]]; return c; };
const moveButtons = (what, i, count, move) => [
  h('button', { class: 'icon', ariaLabel: `Выше: ${what}`, disabled: i === 0, onclick: () => move(i - 1) }, '↑'),
  h('button', { class: 'icon', ariaLabel: `Ниже: ${what}`, disabled: i === count - 1, onclick: () => move(i + 1) }, '↓'),
];

function settingsScreen() {
  leave = null;
  const list = diary.formats(), missing = FORMATS.filter((d) => !list.some((f) => f.id === d.id));
  const change = guard(async (next) => { await diary.saveFormats(next); settingsScreen(); });
  show(h('div', {}, h('button', { class: 'link', onclick: homeScreen }, 'На главную')),
    h('h1', {}, 'Настройки'),
    h('section', { class: 'stack' }, h('h2', {}, 'Темы и вопросы'),
      h('p', { class: 'soft' }, 'Нажми на тему, чтобы изменить её название или вопросы. Уже начатые и готовые записи останутся с прежними вопросами.'),
      list.length > 0 && h('div', { class: 'list' }, list.map((f, i) => h('div', { class: 'item' },
        h('button', { onclick: () => formatScreen(f) }, h('strong', {}, f.title), h('div', { class: 'soft small' }, questionCount(f))),
        moveButtons(f.title, i, list.length, (j) => change(swap(list, i, j)))))),
      h('div', { class: 'row' }, h('button', { class: 'main', onclick: () => formatScreen() }, 'Добавить тему'),
        missing.length > 0 && h('button', { onclick: () => change([...list, ...missing]) }, `Вернуть: ${missing.map((f) => f.title).join(', ')}`))),
    voiceSection(), namesSection(), autoLockSection());
}

function voiceSection() {
  const now = diary.voice();
  const save = guard(async () => { mic.disabled = !read.checked; await diary.saveVoice({ read: read.checked, mic: mic.checked }); });
  const read = h('input', { type: 'checkbox', checked: now.read, onchange: save });
  const mic = h('input', { type: 'checkbox', checked: now.mic, disabled: !now.read, onchange: save });
  const note = h('p', { class: 'small soft' });
  voice.available().then((ok) => { if (!ok) note.textContent = 'На этом устройстве не нашлось русского голоса, который работает без интернета. На iPad его можно скачать в настройках: «Универсальный доступ» → «Устный контент» → «Голоса».'; });
  return h('section', { class: 'stack' }, h('h2', {}, 'Вопросы вслух'),
    h('label', { class: 'check' }, read, h('span', {}, 'Читать вопросы вслух')),
    h('label', { class: 'check' }, mic, h('span', {}, 'После вопроса сразу включать микрофон', h('span', { class: 'soft small' }, 'Останется отвечать и нажимать «Дальше».'))), note);
}

function namesSection() {
  let rows = diary.names().map((n) => ({ right: n.right, heard: n.heard.join(', ') }));
  const box = h('div', { class: 'stack' });
  const save = guard(() => diary.saveNames(rows.map((r) => ({ right: r.right.trim(), heard: r.heard.split(',').map((w) => w.trim().replace(/\s+/g, ' ')).filter(Boolean) })).filter((r) => r.right && r.heard.length)));
  const render = () => box.replaceChildren(...rows.map((r, i) => h('div', { class: 'name' },
    h('label', {}, 'Правильно', h('input', { value: r.right, placeholder: 'Нугзар', oninput: (e) => { r.right = e.target.value; }, onchange: save })),
    h('label', {}, 'Как распознаётся', h('input', { value: r.heard, placeholder: 'Нукзар, Нук зар', oninput: (e) => { r.heard = e.target.value; }, onchange: save })),
    h('button', { class: 'icon danger', ariaLabel: `Удалить слово ${i + 1}`, onclick: () => { rows = rows.filter((x) => x !== r); render(); save(); } }, '×'))));
  render();
  return h('section', { class: 'stack' }, h('h2', {}, 'Имена и слова'),
    h('p', { class: 'soft' }, 'Если имя или название распознаётся с ошибкой, впиши оба варианта. Дальше дневник будет исправлять его сам, вместе с окончаниями: «Нукзаром» станет «Нугзаром».'),
    box, h('div', {}, h('button', { onclick: () => { rows.push({ right: '', heard: '' }); render(); box.lastChild.querySelector('input').focus(); } }, 'Добавить слово')));
}

const MIN_LOCK = 10, MAX_LOCK = 86_400;
function autoLockSection() {
  const now = diary.autoLock();
  const on = h('input', { type: 'checkbox', checked: now.on, onchange: guard(save) });
  const seconds = h('input', { type: 'number', inputMode: 'numeric', min: MIN_LOCK, max: MAX_LOCK, step: 1, value: now.seconds, onchange: guard(save) });
  const field = h('label', { hidden: !now.on }, 'Через сколько секунд', seconds);
  async function save() {
    const n = Math.round(Number(seconds.value)) || diary.autoLock().seconds;
    seconds.value = Math.min(MAX_LOCK, Math.max(MIN_LOCK, n));
    field.hidden = !on.checked;
    await diary.saveAutoLock(on.checked, Number(seconds.value));
    toast(on.checked ? `Дневник закроется через ${seconds.value} с бездействия` : 'Дневник больше не закрывается сам');
  }
  return h('section', { class: 'stack' }, h('h2', {}, 'Автоматическая блокировка'),
    h('label', { class: 'check' }, on, h('span', {}, 'Закрывать дневник при бездействии')), field,
    h('p', { class: 'small soft' }, `Действует и когда приложение свёрнуто. Пока ты говоришь, дневник не закроется, а набранный текст перед закрытием сохранится. Минимум ${MIN_LOCK} секунд.`));
}

function formatScreen(format) {
  const before = diary.formats();
  let title = format?.title ?? '', questions = format ? [...format.questions] : [''], touched = false, autosaved = false;
  const id = format?.id ?? crypto.randomUUID();
  const error = h('p', { role: 'alert' }), box = h('div', { class: 'stack' });
  const name = h('input', { value: title, placeholder: 'Например, «Разговор с собой»', oninput: () => { title = name.value; touched = true; } });

  function result() {
    const f = { id, title: title.trim(), questions: questions.map((q) => q.trim()).filter(Boolean) };
    return f.title && f.questions.length ? f : null;
  }
  const save = (f) => diary.saveFormats(format ? before.map((x) => x.id === id ? f : x) : [...before, f]);
  // Если приложение свернули посреди правки, сохраняем то, что уже можно сохранить.
  leave = async () => { const f = touched && result(); if (f) { await save(f); autosaved = true; } };

  function render(focus) {
    box.replaceChildren(...questions.map((q, i) => {
      const t = h('textarea', { value: q, rows: 1, ariaLabel: `Вопрос ${i + 1}`, placeholder: 'Текст вопроса', oninput: () => { questions[i] = t.value; touched = true; autosize(t); } });
      const edit = (next) => { questions = next; touched = true; render(); };
      return h('div', { class: 'question' }, t, h('div', { class: 'row' },
        moveButtons(`вопрос ${i + 1}`, i, questions.length, (j) => edit(swap(questions, i, j))),
        h('button', { class: 'icon danger', ariaLabel: `Удалить вопрос ${i + 1}`, onclick: () => edit(questions.filter((_, k) => k !== i)) }, '×')));
    }));
    const areas = box.querySelectorAll('textarea');
    areas.forEach(autosize);
    if (focus) areas[areas.length - 1].focus();
  }

  show(h('h1', {}, format ? 'Тема' : 'Новая тема'),
    h('label', {}, 'Название', name), h('h2', {}, 'Вопросы'), box,
    h('div', {}, h('button', { onclick: () => { questions.push(''); touched = true; render(true); } }, 'Добавить вопрос')),
    error,
    h('div', { class: 'row spread' }, h('div', { class: 'row' },
      h('button', { class: 'main', onclick: guard(async () => {
        const f = result();
        if (!f) { error.textContent = title.trim() ? 'Добавь хотя бы один вопрос.' : 'Дай теме название.'; return; }
        await save(f); settingsScreen();
      }) }, 'Сохранить'),
      h('button', { onclick: guard(async () => { if (autosaved) await diary.saveFormats(before); settingsScreen(); }) }, 'Отмена')),
    format && h('button', { class: 'danger', onclick: guard(async () => {
      if (!confirm(`Удалить тему «${format.title}»? Записи по ней останутся.`)) return;
      await diary.saveFormats(before.filter((x) => x.id !== id)); settingsScreen();
    }) }, 'Удалить тему')));
  render();
}

// ---- Интервью ----
function begin(format) {
  interview({
    id: crypto.randomUUID(), format: format.id, title: format.title, status: 'draft', step: 0,
    createdAt: Date.now(), updatedAt: Date.now(), answers: format.questions.map((q) => ({ q, text: '' })),
  });
}
const hasText = (e) => e.answers.some((a) => a.text.trim());

function interview(entry) {
  const a = entry.answers[entry.step], lastStep = entry.step === entry.answers.length - 1;
  const fix = corrector(diary.names());
  let rec = null, busy = false, saveTimer, micWhenReady = false;
  const text = h('textarea', { value: a.text, placeholder: 'Нажми «Ответить голосом» или напиши здесь', ariaLabel: a.q, oninput: () => store(text.value) });
  const mic = h('button', { class: 'mic main', onclick: guard(toggle) });
  const back = h('button', { onclick: guard(() => go(entry.step - 1)) }, 'Назад');
  const next = h('button', { onclick: guard(() => lastStep ? finish() : go(entry.step + 1)) }, lastStep ? 'Закончить' : 'Дальше');
  const exit = h('button', { class: 'link', onclick: guard(async () => { await flush(); homeScreen(); }) }, 'Выйти');

  function store(value) {
    a.text = value;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(write, 400);
  }
  function write() {
    clearTimeout(saveTimer);
    if (hasText(entry)) return saveEntry(entry);
    if (diary.entries.has(entry.id)) return diary.remove(entry.id); // весь текст стёрли
  }
  function refresh() {
    mic.disabled = busy || engine.state !== 'ready';
    mic.textContent = busy ? (rec ? 'Дописываю…' : 'Включаю микрофон…') : rec ? 'Остановить' : a.text.trim() ? 'Продолжить голосом' : 'Ответить голосом';
    mic.classList.toggle('on', Boolean(rec) && !busy);
    back.disabled = busy || entry.step === 0;
    next.disabled = exit.disabled = busy;
    text.readOnly = Boolean(rec) || busy;
    text.classList.toggle('live', Boolean(rec));
  }
  async function toggle() { return rec ? stopRec() : startRec(); }
  async function startRec() {
    if (busy) return;
    voice.hush(); // чтобы голос не попал в запись
    micWhenReady = false;
    busy = true; refresh();
    const base = text.value;
    const r = new speech.Recording({
      onText: (live, final) => {
        live = fix(live); final = fix(final);
        if (append(base, live) !== text.value) lastActive = Date.now(); // речь тоже считается действием
        text.value = append(base, live);
        text.scrollTop = text.scrollHeight;
        const ready = append(base, final);
        if (ready !== a.text) store(ready);
      },
      onLevel: (l) => mic.style.setProperty('--level', l.toFixed(2)),
      onEnd: () => stopRec(),
      onError: (e) => { console.error(e); rec = null; text.value = a.text; write(); engineLost(e); refresh(); },
    });
    try { await r.start(); rec = r; rec.base = base; }
    catch (e) {
      if (e.name === 'NotAllowedError') throw new Error('Нет доступа к микрофону. Разреши его в настройках браузера.');
      if (e.name === 'NotFoundError') throw new Error('Микрофон не найден.');
      throw e;
    } finally { busy = false; refresh(); }
    if (document.hidden) await stopRec();
  }
  let stopping = null;
  function stopRec() {
    if (!rec) return stopping;
    return stopping ??= (async () => {
      busy = true; refresh();
      try { a.text = append(rec.base, fix(await rec.stop())); }
      catch (e) { engineLost(e); }
      text.value = a.text;
      rec = null; busy = false; stopping = null;
      await write();
      refresh();
    })();
  }
  function engineLost(e) {
    engine.state = 'failed'; engine.error = e.message; engineChanged();
    toast('Распознавание остановилось. Уже распознанный текст сохранён.');
  }
  async function flush() { await stopRec(); await write(); }
  async function go(step) {
    await flush();
    entry.step = step;
    await write();
    interview(entry);
  }
  async function finish() {
    await flush();
    if (!hasText(entry)) { toast('Ответов пока нет, сохранять нечего.'); return homeScreen(); }
    entry.answers = entry.answers.filter((x) => x.text.trim());
    entry.status = 'done'; entry.step = 0;
    await saveEntry(entry);
    editScreen(entry);
  }
  leave = flush;
  async function ask() {
    const whole = await voice.say(a.q);
    if (!whole || !diary.voice().mic || !mic.isConnected || document.hidden || rec || busy || text.value.trim()) return;
    lastActive = Date.now();
    if (engine.state === 'ready') await startRec(); else micWhenReady = true;
  }
  const listen = h('button', { class: 'link', hidden: true, onclick: guard(() => rec || busy ? null : ask()) }, 'Прослушать');
  voice.available().then((ok) => { listen.hidden = !ok; });
  addEventListener('engine', function onEngine() { if (mic.isConnected) { refresh(); if (micWhenReady && engine.state === 'ready' && !document.hidden) guard(startRec)(); } else removeEventListener('engine', onEngine); });
  refresh();
  show(h('div', { class: 'interview' },
    h('div', { class: 'row spread' }, h('span', { class: 'soft' }, `${entry.title}, вопрос ${entry.step + 1} из ${entry.answers.length}`), exit),
    h('div', {}, h('h1', {}, a.q), h('div', { class: 'row spread' }, h('p', { class: 'soft' }, dayText(entry.createdAt)), listen)), engineStatus(), text,
    h('div', { class: 'row spread' }, back, mic, next)));
  if (diary.voice().read) guard(ask)();
}

// ---- Чтение и правка ----
function readScreen(entry, back) {
  leave = null;
  const all = diary.sorted().filter((e) => e.status === 'done');
  const answered = (q) => all.filter((e) => e.answers.some((a) => a.q.trim() === q.trim() && a.text.trim())).length;
  show(h('div', { class: 'row spread' }, h('button', { class: 'link', onclick: back }, 'Назад'), h('button', { onclick: () => editScreen(entry, back) }, 'Править')),
    h('div', {}, h('h1', {}, entry.title, moodIcon(entry)), h('p', { class: 'soft' }, dateText(entry.createdAt))),
    entry.answers.map((a) => h('section', { class: 'stack' }, h('h3', {}, a.q), h('p', { class: 'answer' }, a.text),
      answered(a.q) > 1 && h('button', { class: 'link', onclick: () => questionScreen(a.q.trim(), () => readScreen(entry, back)) }, `Все ответы на этот вопрос: ${answered(a.q)}`))),
    h('div', { class: 'row spread' },
      h('button', { onclick: guard(() => giveFile(`diary-${isoDay(entry.createdAt)}.md`, entryToMarkdown(entry), 'text/markdown')) }, 'Скачать Markdown'),
      h('button', { class: 'danger', onclick: guard(async () => {
        if (!confirm('Удалить эту запись? Вернуть её можно будет только из резервной копии.')) return;
        await diary.remove(entry.id); back();
      }) }, 'Удалить')));
}
function editScreen(entry, back) {
  const justFinished = !back; // сразу после интервью возвращаться некуда, кроме главной
  let timer;
  const write = () => { clearTimeout(timer); timer = null; return saveEntry(entry); };
  const flush = async () => { if (timer) await write(); };
  leave = flush;
  const areas = entry.answers.map((a) => {
    const t = h('textarea', { value: a.text, ariaLabel: a.q, oninput: () => { a.text = t.value; autosize(t); clearTimeout(timer); timer = setTimeout(write, 400); } });
    return h('section', { class: 'stack' }, h('h3', {}, a.q), t);
  });
  show(h('div', {}, h('h1', {}, justFinished ? 'Запись сохранена' : 'Правка'),
    h('p', { class: 'soft' }, justFinished ? 'Перечитай и поправь, если что-то распозналось неточно. Правки сохраняются сами.' : 'Правки сохраняются сами.')),
  h('section', {}, h('h2', {}, 'Настроение'), moodPicker(entry.mood, (m) => { entry.mood = m; write(); })),
  h('div', { class: 'stack' }, areas),
  h('div', { class: 'row' }, h('button', { class: 'main', onclick: guard(async () => { await flush(); justFinished ? homeScreen() : readScreen(entry, back); }) }, 'Готово')));
  app.querySelectorAll('textarea').forEach(autosize);
}

// ---- Блокировка: перезагрузка стирает ключ и текст из памяти ----
let locking = false;
async function lock() {
  if (locking) return;
  locking = true;
  const save = leave;
  show(h('p', { class: 'soft' }, 'Закрываю дневник…'));
  // Распознавание может дописывать последние слова, но держать дневник открытым не должно.
  const saved = (async () => { await save?.(); await diary.settled(); })().catch((e) => console.error(e));
  await Promise.race([saved, new Promise((r) => setTimeout(r, 15_000))]);
  location.reload();
}

// Считаем по часам, а не таймером: на спящем устройстве таймеры стоят.
let lastActive = Date.now(), warned = false;
function checkIdle() {
  if (!isOpen || locking) return;
  if (engine.state === 'loading') lastActive = Date.now(); // не обрываем скачивание модели
  const { on, seconds } = diary.autoLock();
  const left = on ? seconds - (Date.now() - lastActive) / 1000 : Infinity;
  if (left <= 0) return lock();
  if (left > 10) warned = false;
  else if (!warned && seconds >= 30) { warned = true; toast('Дневник закроется через 10 секунд. Коснись экрана, чтобы продолжить.'); }
}
function active() { checkIdle(); lastActive = Date.now(); }
for (const type of ['pointerdown', 'pointermove', 'keydown', 'input', 'wheel', 'touchmove']) addEventListener(type, active, { passive: true, capture: true });
setInterval(checkIdle, 1000);
document.addEventListener('visibilitychange', async () => {
  if (!isOpen || locking) return;
  if (!document.hidden) return checkIdle();
  try { await leave?.(); } catch (e) { console.error(e); }
});

// ---- Запуск ----
async function start() { (await diary.exists()) ? lockScreen() : setupScreen(); }

if ('serviceWorker' in navigator) {
  const hadOne = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadOne) lock(); });
  navigator.serviceWorker.register('sw.js').then((reg) => {
    const check = () => { if (reg.waiting && navigator.serviceWorker.controller) update = reg.waiting; };
    check();
    reg.addEventListener('updatefound', () => reg.installing?.addEventListener('statechange', check));
  }).catch((e) => console.error('Офлайн-режим не включился', e));
}
start().catch((e) => { console.error(e); show(h('h1', {}, 'Не удалось открыть дневник'), h('p', {}, `${e.message}. Проверь, что это не приватная вкладка.`)); });
