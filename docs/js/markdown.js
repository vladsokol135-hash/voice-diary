const pad = (n) => String(n).padStart(2, '0');
export function isoDay(ts) { const d = new Date(ts); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
const time = (ts) => { const d = new Date(ts); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };

export function entryToMarkdown(e, level = 1) {
  const h = '#'.repeat(level);
  const parts = [`${h} ${isoDay(e.createdAt)} ${time(e.createdAt)}, ${e.title}`];
  for (const a of e.answers) if (a.text.trim()) parts.push(`${h}# ${a.q}`, a.text.trim());
  return parts.join('\n\n') + '\n';
}
export function diaryToMarkdown(list) {
  return ['# Дневник\n', ...list.map((e) => entryToMarkdown(e, 2))].join('\n');
}
