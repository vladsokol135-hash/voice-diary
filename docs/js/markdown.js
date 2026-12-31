import { MOODS } from './mood.js';

const pad = (n) => String(n).padStart(2, '0');
export function isoDay(ts) { const d = new Date(ts); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
const time = (ts) => { const d = new Date(ts); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };

export function entryToMarkdown(e, level = 1, withDay = true) {
  const h = '#'.repeat(level);
  const parts = [`${h} ${withDay ? `${isoDay(e.createdAt)} ` : ''}${time(e.createdAt)}, ${e.title}`];
  if (e.mood) parts.push(`Настроение: ${MOODS[e.mood].name}`);
  for (const a of e.answers) if (a.text.trim()) parts.push(`${h}# ${a.q}`, a.text.trim());
  return parts.join('\n\n') + '\n';
}
export function diaryToMarkdown(list) {
  return ['# Дневник\n', ...list.map((e) => entryToMarkdown(e, 2))].join('\n');
}
// По файлу на каждый день, где есть записи. Внутри дня записи идут по порядку.
export function dayFiles(list) {
  const days = new Map();
  for (const e of [...list].sort((a, b) => a.createdAt - b.createdAt)) {
    const day = isoDay(e.createdAt);
    if (!days.has(day)) days.set(day, []);
    days.get(day).push(e);
  }
  return [...days].map(([day, own]) => ({ name: `${day}.md`, text: [`# ${day}\n`, ...own.map((e) => entryToMarkdown(e, 2, false))].join('\n') }));
}
