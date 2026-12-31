// Поиск и группировка записей. Здесь только вычисления, без экрана.
import { isoDay } from './markdown.js';
import { MOODS } from './mood.js';

const MONTHS = 'январь февраль март апрель май июнь июль август сентябрь октябрь ноябрь декабрь'.split(' ');
const longDate = new Intl.DateTimeFormat('ru', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const plain = (s) => s.toLowerCase().replaceAll('ё', 'е');

// Дату можно искать как «31 декабря», «декабрь 2026», «31.12», «31.12.2026», «2026-12-31», «четверг».
function dateWords(ts) {
  const d = new Date(ts), [y, m, day] = isoDay(ts).split('-');
  return `${longDate.format(d)} ${MONTHS[d.getMonth()]} ${day}.${m}.${y} ${isoDay(ts)}`;
}
// Число ищем целиком, чтобы «1 декабря» не находило 31 декабря.
function matcher(word) {
  if (!/^\d/.test(word)) return (text) => text.includes(word);
  const re = new RegExp(`(?<!\\d)${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\d)`);
  return (text) => re.test(text);
}
export function search(query) {
  const words = plain(query).split(/[\s,]+/).filter(Boolean), tests = words.map(matcher);
  const all = (text) => { const t = plain(text); return tests.every((f) => f(t)); };
  const head = (e) => `${e.title} ${dateWords(e.createdAt)} ${MOODS[e.mood]?.name ?? ''}`;
  return {
    entry: (e) => all(`${head(e)} ${e.answers.map((a) => `${a.q} ${a.text}`).join(' ')}`),
    answer: (e, a) => all(`${head(e)} ${a.q} ${a.text}`),
    // Кусок ответа вокруг первого найденного слова
    preview(e) {
      const texts = e.answers.map((a) => a.text.trim());
      for (const w of words) for (const t of texts) {
        const i = plain(t).indexOf(w);
        if (i >= 0) return (i > 30 ? '…' : '') + t.slice(i > 30 ? t.indexOf(' ', i - 30) + 1 : 0);
      }
      return texts.join(' ');
    },
  };
}

export function byDay(list) {
  const days = new Map();
  for (const e of list) { const d = isoDay(e.createdAt); days.has(d) ? days.get(d).push(e) : days.set(d, [e]); }
  return [...days.values()];
}
// [{ q, answers: [{ entry, text }] }], сначала вопросы, на которые отвечали чаще
export function byQuestion(list, keep = () => true) {
  const qs = new Map();
  for (const entry of list) for (const a of entry.answers) {
    if (!a.text.trim() || !keep(entry, a)) continue;
    const q = a.q.trim();
    if (!qs.has(q)) qs.set(q, { q, answers: [] });
    qs.get(q).answers.push({ entry, text: a.text.trim() });
  }
  return [...qs.values()].sort((a, b) => b.answers.length - a.answers.length);
}

const years = new Intl.PluralRules('ru');
export function onThisDay(list, now = new Date()) {
  const found = [];
  for (const entry of list) {
    const d = new Date(entry.createdAt);
    if (d.getDate() !== now.getDate()) continue;
    const months = (now.getFullYear() - d.getFullYear()) * 12 + now.getMonth() - d.getMonth(), n = months / 12;
    if (months === 1) found.push({ entry, label: 'Месяц назад' });
    else if (months === 6) found.push({ entry, label: 'Полгода назад' });
    else if (n >= 1 && Number.isInteger(n)) found.push({ entry, label: n === 1 ? 'Год назад' : `${n} ${{ one: 'год', few: 'года' }[years.select(n)] ?? 'лет'} назад` });
  }
  return found.sort((a, b) => a.entry.createdAt - b.entry.createdAt).slice(0, 3);
}
