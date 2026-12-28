import { test } from 'node:test';
import assert from 'node:assert/strict';
import { commands } from '../app/js/commands.js';
import { coverage, curve, nextWords, words } from '../app/js/coverage.js';
import list, { CHECKED, EXCLUDED, TOTAL } from '../app/js/haeufig.js';
import { MASTERED, startOfDayIn } from '../app/js/learn.js';
import { orderText, summary } from '../app/js/progress-view.js';
import seed from '../app/js/seed.js';

const rows = list.trim().split('\n').map((line) => line.split(' '));
const count = (word) => Number(rows.find(([w]) => w === word)[1]);
const share = (...all) => all.reduce((sum, word) => sum + count(word), 0) / TOTAL;

const at = (date, hour = 10) => new Date(2027, 0, date, hour).getTime(); // date darf ueber 31 hinausgehen
const card = (id, pt, extra = {}) => ({ id, groupId: 'g', pt, de: id, media: null, hint: false, level: 1, due: 0, ...extra });
const base = (...cards) => ({ version: 1, groups: [{ id: 'g', name: 'Essen' }], cards, log: [] });
const answer = (state, id, right, now) => commands.submitAnswer.run(state, { cardId: id, answer: right ? state.cards.find((c) => c.id === id).pt : 'falsch' }, now);
const points = (state, now) => curve(state, now).map((p) => [p.t, p.value]);
const midnight = (date) => startOfDayIn(at(date), 0);
// Drei faellige richtige Antworten: am Tag 9 sitzt die Karte.
const learn = (state, id) => [1, 2, 9].forEach((date) => answer(state, id, true, at(date)));

test('Wortliste: 10.000 Woerter, haeufigste zuerst, fester Nenner', () => {
  assert.equal(TOTAL, 419352664);
  assert.equal(rows.length, 10000);
  assert.ok(rows.every(([, n], i) => i === 0 || Number(n) <= Number(rows[i - 1][1])));
  assert.equal(new Set(rows.map(([w]) => w)).size, rows.length);
});

test('Startkarten: alle sitzen ergibt 9,3 %, keine gelernt 0 %', () => {
  const cards = (level) => seed.cards.map((c) => ({ ...c, level, due: 0 }));
  assert.equal(seed.cards.length, 40);
  const all = coverage(cards(MASTERED));
  assert.ok(Math.abs(100 * all.known - 9.3) <= 0.1, String(100 * all.known));
  assert.equal(all.learning, 0);
  assert.deepEqual(coverage(cards(1)), { known: 0, learning: 0 });
  assert.equal(summary(cards(MASTERED)), 'Gelernt: 9,3 % der Alltagswörter');
});

test('Woerter einer Karte: Akzente, Artikel, Schraegstrich', () => {
  assert.deepEqual(words('É e'), ['é', 'e']);
  assert.deepEqual(words('o pão'), ['pão']);
  assert.deepEqual(words('Uma casa'), ['casa']);
  assert.deepEqual(words('o'), ['o']); // allein ist der Artikel das Wort
  assert.deepEqual(words('onde fica o banheiro?'), ['onde', 'fica', 'o', 'banheiro']);
  assert.deepEqual(words('obrigado / obrigada'), ['obrigado', 'obrigada']);
  assert.deepEqual(words('o amigo/a amiga'), ['amigo', 'amiga']);
  assert.deepEqual(words('água'.normalize('NFD')), ['água']);
  const known = (pt) => coverage([card('a', pt, { level: MASTERED })]).known;
  assert.equal(known('e'), share('e'));
  assert.equal(known('é'), share('é'));
  assert.notEqual(known('e'), known('é'));
});

test('Doppelte Woerter zaehlen einmal, "sitzt" geht vor "im Lernen"', () => {
  const cards = [
    card('a', 'a casa', { level: MASTERED }), card('b', 'casa, casa', { level: MASTERED }),
    card('c', 'minha casa', { level: 2 }), card('d', 'minha', { level: 3 }), card('e', 'nunca'),
  ];
  assert.deepEqual(coverage(cards), { known: share('casa'), learning: share('minha') });
});

test('Kurve: erst ab zwei Tagen mit Antworten', () => {
  const state = base(card('a', 'casa'));
  assert.deepEqual(curve(state, at(1)), []);
  answer(state, 'a', true, at(1));
  answer(state, 'a', true, at(1, 11));
  assert.deepEqual(curve(state, at(5)), []);
});

test('Kurve: sitzt, Rueckfall, wieder da', () => {
  const state = base(card('a', 'casa'));
  learn(state, 'a');
  answer(state, 'a', false, at(39));
  answer(state, 'a', true, at(40));
  const casa = share('casa');
  assert.deepEqual(points(state, at(41)), [
    [midnight(1), 0], [midnight(2), 0], [midnight(9), casa], [midnight(39), 0], [midnight(40), casa], [midnight(41), casa],
  ]);
});

test('Kurve: vorgezogener Termin laesst die Karte trotz richtiger Antwort auf Level 3', () => {
  const state = base(card('a', 'casa'));
  answer(state, 'a', true, at(1));
  answer(state, 'a', true, at(2)); // Level 3, fest faellig am 9.
  commands.setDue.run(state, { cardIds: ['a'], day: '2027-01-05' }, at(3));
  answer(state, 'a', true, at(5));
  assert.equal(state.cards[0].level, 3);
  assert.deepEqual(points(state, at(6)).map(([, v]) => v), [0, 0, 0, 0]);
  answer(state, 'a', true, at(9));
  assert.equal(state.cards[0].level, MASTERED);
  assert.deepEqual(points(state, at(9, 12)), [[midnight(1), 0], [midnight(2), 0], [midnight(5), 0], [midnight(9), share('casa')]]);
});

test('Kurve: geloeschte Karten zaehlen nicht, am Ende gilt der heutige Wert', () => {
  const state = base(card('a', 'casa'), card('b', 'nunca'), card('c', 'tempo', { level: MASTERED }));
  learn(state, 'a');
  learn(state, 'b');
  answer(state, 'b', true, at(10));
  commands.removeCard.run(state, { id: 'b' });
  // "tempo" sitzt ohne Eintrag im Protokoll: erst heute sichtbar.
  assert.deepEqual(points(state, at(11)), [[midnight(1), 0], [midnight(2), 0], [midnight(9), share('casa')], [midnight(11), share('casa', 'tempo')]]);
});

test('Vorschlaege: zehn, nicht auf Karten, nicht ausgeschlossen, nur aus den ersten 1.000', () => {
  const found = nextWords(seed.cards);
  assert.equal(found.length, 10);
  const taken = new Set(seed.cards.flatMap((c) => c.pt.toLowerCase().match(/\p{L}+/gu)));
  assert.ok(found.every((w) => !taken.has(w) && !EXCLUDED.has(w)));
  assert.ok(!found.includes('o') && !found.includes('a')); // stehen als Artikel auf Karten
  assert.ok(!nextWords([card('a', found[0])]).includes(found[0])); // jedes Level
  const all = nextWords([], 10000);
  assert.equal(all.length, CHECKED - EXCLUDED.size);
  assert.deepEqual(all.filter((w) => EXCLUDED.has(w)), []);
  assert.equal(all.at(-1), rows[CHECKED - 1][0]);
});

test('Auftrag an den Chat: Gruppe, Hinweis, Emoji und alle Woerter', () => {
  const text = orderText(['que', 'não']);
  for (const part of ['"Häufige Wörter"', 'hint: true', 'Emoji', 'que, não']) assert.ok(text.includes(part), part);
});
