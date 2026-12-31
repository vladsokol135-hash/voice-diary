// Собирает текст из событий распознавания: "commit" добавляет готовые слова,
// "replace" заменяет их уточнёнными, "partial" показывает ещё не готовые.
export class Transcript {
  constructor() { this.done = []; this.open = []; }
  apply(events) {
    for (const e of events) {
      if (e.type === 'commit') { this.done.push(...e.words); this.open = []; }
      else if (e.type === 'replace') { this.done = [...e.words]; this.open = []; }
      else if (e.type === 'partial') this.open = [...e.open, ...e.tail];
    }
  }
  get final() { return join(this.done); }
  get live() { return join([...this.done, ...this.open]); }
}
function join(words) {
  let s = '';
  for (const w of words) s += (s && !w.join && !w.text.startsWith('\n') && !s.endsWith('\n') ? ' ' : '') + w.text;
  return s.trim();
}
export const append = (base, text) => !text ? base : !base.trim() ? text : base.trimEnd() + (base.endsWith('\n') ? '\n' : ' ') + text;

// Словарь: [{ right: 'Нугзар', heard: ['Нукзар'] }]. Окончание до трёх букв сохраняется: «Нукзаром» → «Нугзаром».
export function corrector(names) {
  const rules = names.flatMap((n) => n.heard.map((w) => [w.trim(), n.right.trim()])).filter(([w, r]) => w && r)
    .sort((a, b) => b[0].length - a[0].length);
  if (!rules.length) return (text) => text;
  const map = new Map(rules.map(([w, r]) => [w.toLowerCase(), r]));
  const escape = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  // У коротких слов окончание не трогаем: слишком много случайных совпадений.
  const any = rules.map(([w]) => `(${escape(w)})${w.length >= 4 ? '(\\p{L}{0,3})' : '()'}`).join('|');
  const re = new RegExp(`(?<!\\p{L})(?:${any})(?!\\p{L})`, 'giu');
  return (text) => text.replace(re, (...m) => {
    const i = m.slice(1, 1 + rules.length * 2).findIndex((g, k) => k % 2 === 0 && g !== undefined);
    return map.get(m[1 + i].toLowerCase().replace(/\s+/g, ' ')) + m[2 + i];
  });
}
