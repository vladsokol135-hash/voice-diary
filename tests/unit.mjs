// Чистая логика без браузера: node tests/unit.mjs
import assert from 'node:assert/strict';
import { corrector } from '../docs/js/words.js';
import { byQuestion, onThisDay, search } from '../docs/js/browse.js';
import { moodDays } from '../docs/js/mood.js';
import { entryToMarkdown } from '../docs/js/markdown.js';

const fix = corrector([{ right: 'Нугзар', heard: ['Нукзар'] }, { right: 'с Тинатин', heard: ['Стенатин'] }, { right: 'Дареджан', heard: ['до Реджин', 'дореджин'] }, { right: 'Ия', heard: ['Иа'] }]);
assert.equal(fix('Мы с Нукзаром созвонились Стенатин.'), 'Мы с Нугзаром созвонились с Тинатин.');
assert.equal(fix('ужинали до  Реджин, а Нукзаровский нет'), 'ужинали Дареджан, а Нукзаровский нет');
assert.equal(fix('Иа и Иаков, переНукзар'), 'Ия и Иаков, переНукзар');
assert.equal(corrector([])('как есть'), 'как есть');

const e = (at, title, q, text, mood) => ({ id: at, title, mood, status: 'done', createdAt: new Date(at).getTime(), answers: [{ q, text }] });
const list = [e('2026-12-31T20:00', 'Вечер', 'Как прошёл день?', 'Гулял с Нугзаром в парке', 4), e('2026-12-01T09:00', 'Утро', 'Что важно?', 'Дописать отчёт'), e('2025-12-31T21:00', 'Вечер', 'Как прошёл день?', 'Ёлка и гости', 5)];
const hits = (q) => list.filter(search(q).entry).map((x) => x.id.slice(0, 10));
assert.deepEqual(hits('1 декабря'), ['2026-12-01']);
assert.deepEqual(hits('31.12'), ['2026-12-31', '2025-12-31']);
assert.deepEqual(hits('31.12.2025'), ['2025-12-31']);
assert.deepEqual(hits('декабрь 2026'), ['2026-12-31', '2026-12-01']);
assert.deepEqual(hits('елка'), ['2025-12-31']);
assert.deepEqual(hits('ПРОШЕЛ хорошо'), ['2026-12-31']);
assert.deepEqual(hits('утро'), ['2026-12-01']);
assert.deepEqual(hits('(нет'), []);
assert.equal(hits('').length, 3);
assert.deepEqual(byQuestion(list).map((x) => [x.q, x.answers.length]), [['Как прошёл день?', 2], ['Что важно?', 1]]);

const labels = (now, ...at) => onThisDay(at.map((d) => e(d, 'x', 'q', 't')), new Date(now)).map((x) => x.label);
assert.deepEqual(labels('2026-12-31T10:00', '2026-12-31T08:00', '2026-11-30T08:00', '2025-12-31T08:00', '2024-12-31T08:00', '2021-12-31T08:00'), ['5 лет назад', '2 года назад', 'Год назад']);
assert.deepEqual(labels('2027-01-15T10:00', '2026-12-15T23:00', '2026-07-15T08:00', '2026-12-14T08:00'), ['Полгода назад', 'Месяц назад']);

const days = moodDays([...list, e('2026-12-31T08:00', 'Утро', 'q', 't', 2)], new Date('2026-12-31T22:00'));
assert.equal(days.length, 30); assert.equal(days[29].value, 3); assert.equal(days[0].value, null);
assert(entryToMarkdown(list[0]).includes('\n\nНастроение: хорошо\n\n## Как'));
console.log('ok логика: словарь, поиск, группировка, «в этот день», настроение');
