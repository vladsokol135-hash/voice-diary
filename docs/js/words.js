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
