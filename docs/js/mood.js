// Настроение: выбор и график за 30 дней.
import { h } from './dom.js';
import { isoDay } from './markdown.js';

export const MOODS = {
  1: { icon: '😣', name: 'тяжело' }, 2: { icon: '🙁', name: 'так себе' }, 3: { icon: '😐', name: 'нормально' },
  4: { icon: '🙂', name: 'хорошо' }, 5: { icon: '😄', name: 'отлично' },
};

// Повторное нажатие снимает оценку.
export function moodPicker(value, onpick) {
  const buttons = Object.entries(MOODS).map(([n, m]) => h('button', { type: 'button', ariaPressed: String(Number(n) === value), onclick: () => {
    value = value === Number(n) ? undefined : Number(n);
    buttons.forEach((b, i) => { b.ariaPressed = String(i + 1 === value); });
    onpick(value);
  } }, h('span', { class: 'face', ariaHidden: 'true' }, m.icon), m.name));
  return h('div', { class: 'moods', role: 'group', ariaLabel: 'Настроение' }, buttons);
}

const DAYS = 30;
export function moodDays(list, now = new Date()) {
  return Array.from({ length: DAYS }, (_, i) => {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - DAYS + 1 + i, 12);
    const marks = list.filter((e) => e.mood && isoDay(e.createdAt) === isoDay(date)).map((e) => e.mood);
    return { date, value: marks.length ? marks.reduce((a, b) => a + b) / marks.length : null };
  });
}

const s = (tag, attrs, text) => {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  if (text) el.textContent = text;
  return el;
};
const short = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'short' });
const full = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long' });

// null, пока оценок меньше чем за два дня: рисовать нечего.
export function moodChart(list) {
  const days = moodDays(list), known = days.map((d, i) => i).filter((i) => days[i].value);
  if (known.length < 2) return null;
  const W = Math.max(280, Math.min(680, innerWidth - 60)), H = 190, L = 92, R = 16, T = 14, B = 30;
  const x = (i) => L + i * (W - L - R) / (DAYS - 1), y = (v) => T + (5 - v) * (H - T - B) / 4;
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', tabindex: 0, role: 'img', 'aria-label': `Настроение за ${DAYS} дней, дней с оценкой: ${known.length}. Стрелки влево и вправо переключают дни.` });
  for (const v of [5, 4, 3, 2, 1]) svg.append(s('line', { class: 'grid', x1: L, x2: W - R, y1: y(v), y2: y(v) }), s('text', { x: L - 12, y: y(v) + 5, 'text-anchor': 'end' }, MOODS[v].name));
  for (const [i, a] of [[0, 'start'], [Math.floor(DAYS / 2), 'middle'], [DAYS - 1, 'end']]) svg.append(s('text', { x: x(i), y: H - 6, 'text-anchor': a }, short.format(days[i].date)));
  // Линия соединяет только соседние дни: пропуски остаются пропусками.
  for (const i of known) if (days[i + 1]?.value) svg.append(s('line', { class: 'line', x1: x(i), y1: y(days[i].value), x2: x(i + 1), y2: y(days[i + 1].value) }));
  const cross = s('line', { class: 'cross', y1: T, y2: H - B, visibility: 'hidden' });
  svg.append(cross);
  for (const i of known) svg.append(s('circle', { class: 'dot', cx: x(i), cy: y(days[i].value), r: W < 500 ? 4 : 5 }));

  const tip = h('div', { class: 'tip', hidden: true }), box = h('div', { class: 'chart-box' }, svg, tip);
  let at = -1;
  function point(k) {
    at = Math.max(0, Math.min(known.length - 1, k));
    const i = known[at], d = days[i];
    cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.setAttribute('visibility', 'visible');
    tip.replaceChildren(h('strong', {}, MOODS[Math.round(d.value)].name), ` ${full.format(d.date)}`);
    tip.hidden = false;
    const px = x(i) / W * svg.clientWidth, half = tip.offsetWidth / 2;
    tip.style.left = `${Math.max(half, Math.min(svg.clientWidth - half, px))}px`;
  }
  const hide = () => { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); };
  const follow = (ev) => {
    const r = svg.getBoundingClientRect(), i = ((ev.clientX - r.left) / r.width * W - L) / (W - L - R) * (DAYS - 1);
    point(known.reduce((best, k, n) => Math.abs(k - i) < Math.abs(known[best] - i) ? n : best, 0));
  };
  svg.addEventListener('pointermove', follow); svg.addEventListener('pointerdown', follow);
  svg.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') hide(); });
  svg.addEventListener('blur', hide);
  svg.addEventListener('keydown', (e) => {
    const move = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (move) { e.preventDefault(); point(at < 0 ? known.length - 1 : at + move); }
  });
  return box;
}
