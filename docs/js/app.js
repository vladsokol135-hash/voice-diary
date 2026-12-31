import { FORMATS } from './formats.js';
import * as diary from './diary.js';
import * as db from './db.js';
import * as speech from './speech.js';
import { append } from './words.js';
import { WrongPassword } from './vault.js';
import { diaryToMarkdown, entryToMarkdown, isoDay } from './markdown.js';

const app = document.getElementById('app');
const DAY = 86_400_000;
const LOCK_AFTER = 2 * 60_000;

// ---- Мелочи ----
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else el[k] = v;
  }
  el.append(...children.flat().filter((c) => c != null && c !== false));
  return el;
}
let leave = null; // что сделать перед уходом с экрана
function show(...nodes) {
  app.replaceChildren(...nodes.filter(Boolean));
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
  isOpen = true; leave = null;
  const list = diary.sorted(), drafts = list.filter((e) => e.status === 'draft'), done = list.filter((e) => e.status === 'done');
  const last = await db.getMeta('backupAt');
  const changed = done.some((e) => !last || e.updatedAt > last);
  const remind = changed && (last ? Date.now() - last > 7 * DAY : done.length >= 3);

  show(h('div', { class: 'row spread' }, h('h1', {}, 'О чём поговорим?'), h('button', { class: 'link', onclick: lock }, 'Закрыть дневник')),
    engineStatus(),
    update && h('div', { class: 'note row spread' }, h('span', {}, 'Есть новая версия приложения.'), h('button', { onclick: () => update.postMessage('activate') }, 'Обновить')),
    remind && h('div', { class: 'note row spread' },
      h('span', {}, last ? 'Последней резервной копии больше недели.' : 'Резервной копии ещё нет. Без неё потеря планшета означает потерю дневника.'),
      h('button', { class: 'main', onclick: guard(makeBackup) }, 'Сделать копию')),
    h('div', { class: 'formats' }, FORMATS.map((f) => h('button', { onclick: () => begin(f) }, h('strong', {}, f.title), h('span', { class: 'soft small' }, f.note)))),
    drafts.length > 0 && h('section', {}, h('h2', {}, 'Незаконченные'), entryList(drafts, (e) => interview(e))),
    h('section', {}, h('h2', {}, 'Записи'), done.length ? entryList(done, readScreen) : h('p', { class: 'soft' }, 'Здесь появится первая запись.')),
    h('section', { class: 'stack' }, h('h2', {}, 'Сохранить дневник'),
      h('div', { class: 'row' },
        h('button', { onclick: guard(makeBackup) }, 'Резервная копия'),
        h('button', { onclick: guard(restoreFlow) }, 'Восстановить'),
        h('button', { disabled: !done.length, onclick: guard(exportAll) }, 'Скачать Markdown')),
      h('p', { class: 'small soft' }, 'Резервная копия зашифрована твоим паролем. Файл Markdown обычный: его прочитает любой, кто откроет.')));
}
function entryList(list, open) {
  return h('div', { class: 'list' }, list.map((e) => h('button', { onclick: () => open(e) },
    h('div', { class: 'row spread' }, h('strong', {}, e.title), h('span', { class: 'soft small' }, dateText(e.createdAt))),
    h('div', { class: 'preview soft' }, e.answers.map((a) => a.text.trim()).filter(Boolean).join(' ')))));
}
async function makeBackup() {
  const at = Date.now();
  if (!await giveFile(`diary-${isoDay(at)}.json`, await diary.backup(), 'application/json')) return;
  await db.setMeta('backupAt', at);
  homeScreen();
  toast('Копия готова. Храни её отдельно от планшета.');
}
async function exportAll() {
  await giveFile(`diary-${isoDay(Date.now())}.md`, diaryToMarkdown(diary.sorted().filter((e) => e.status === 'done')), 'text/markdown');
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
  let rec = null, busy = false, saveTimer;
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
    busy = true; refresh();
    const base = text.value;
    const r = new speech.Recording({
      onText: (live, final) => {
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
      try { a.text = append(rec.base, await rec.stop()); }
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
    editScreen(entry, true);
  }
  leave = flush;
  addEventListener('engine', function onEngine() { if (mic.isConnected) refresh(); else removeEventListener('engine', onEngine); });
  refresh();
  show(h('div', { class: 'interview' },
    h('div', { class: 'row spread' }, h('span', { class: 'soft' }, `${entry.title}, вопрос ${entry.step + 1} из ${entry.answers.length}`), exit),
    h('h1', {}, a.q), engineStatus(), text,
    h('div', { class: 'row spread' }, back, mic, next)));
}

// ---- Чтение и правка ----
function readScreen(entry) {
  leave = null;
  show(h('div', { class: 'row spread' }, h('button', { class: 'link', onclick: homeScreen }, 'К записям'), h('button', { onclick: () => editScreen(entry) }, 'Править')),
    h('div', {}, h('h1', {}, entry.title), h('p', { class: 'soft' }, dateText(entry.createdAt))),
    entry.answers.map((a) => h('section', { class: 'stack' }, h('h3', {}, a.q), h('p', { class: 'answer' }, a.text))).reduce((box, s) => (box.append(s), box), h('div', { class: 'stack' })),
    h('div', { class: 'row spread' },
      h('button', { onclick: guard(() => giveFile(`diary-${isoDay(entry.createdAt)}.md`, entryToMarkdown(entry), 'text/markdown')) }, 'Скачать Markdown'),
      h('button', { class: 'danger', onclick: guard(async () => {
        if (!confirm('Удалить эту запись? Вернуть её можно будет только из резервной копии.')) return;
        await diary.remove(entry.id); homeScreen();
      }) }, 'Удалить')));
}
function editScreen(entry, justFinished = false) {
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
  h('div', { class: 'stack' }, areas),
  h('div', { class: 'row' }, h('button', { class: 'main', onclick: guard(async () => { await flush(); justFinished ? homeScreen() : readScreen(entry); }) }, 'Готово')));
  app.querySelectorAll('textarea').forEach(autosize);
}

// ---- Блокировка: перезагрузка стирает ключ и текст из памяти ----
async function lock() {
  try { await leave?.(); } catch (e) { console.error(e); }
  await diary.settled();
  location.reload();
}
let hiddenAt = 0;
document.addEventListener('visibilitychange', async () => {
  if (!isOpen) return;
  if (document.hidden) {
    hiddenAt = Date.now();
    try { await leave?.(); } catch (e) { console.error(e); }
  } else if (hiddenAt && Date.now() - hiddenAt > LOCK_AFTER) lock();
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
