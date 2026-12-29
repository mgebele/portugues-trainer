import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isCorrect, afterAnswer, newCards, sameWord, sessionCards, nextQueue, MASTERED, mixedUp } from '../app/js/learn.js';
import { commands } from '../app/js/commands.js';

const at = (day, hour = 10) => new Date(2027, 0, day, hour).getTime();
const card = (over = {}) => ({ id: 'a', level: 1, due: 0, ...over });

test('Akzente, Artikel, Grossschreibung und Satzzeichen sind egal', () => {
  assert.ok(isCorrect('a maçã', 'maca'));
  assert.ok(isCorrect('o feijão', ' O Feijao '));
  assert.ok(isCorrect('tudo bem?', 'Tudo bem'));
  assert.ok(isCorrect('obrigado / obrigada', 'obrigada'));
  assert.ok(isCorrect('a água', 'agua'));
});

test('beide Formen zusammen oder kurz geschrieben gelten', () => {
  for (const answer of ['obrigado / obrigada', 'obrigado/obrigada', 'Obrigado/a', 'obrigada']) assert.ok(isCorrect('obrigado / obrigada', answer), answer);
  for (const answer of ['obrigado / gracias', '/', '/ obrigado', 'gracias/a']) assert.ok(!isCorrect('obrigado / obrigada', answer), answer);
  assert.ok(!isCorrect('a maçã', 'maçã / pera'));
});

test('Karten gelten nur als gleich, wenn Akzente und Geschlecht passen', () => {
  for (const [one, other] of [['a maçã', 'Maçã'], ['um copo', 'o copo'], ['a maçã', 'maca'], ['tudo bem?', 'Tudo bem'], ['obrigado / obrigada', 'obrigada']]) assert.ok(sameWord(one, other), other);
  for (const [one, other] of [['o avô', 'a avó'], ['os pais', 'o país'], ['a caixa', 'o caixa']]) assert.ok(!sameWord(one, other), other);
  const grandma = { pt: 'a avó', de: 'die Oma' };
  assert.deepEqual(newCards([grandma, { pt: 'avó', de: 'Oma' }, { pt: 'o avô', de: 'der Opa' }], [{ pt: 'o avô' }]), [grandma]);
});

test('falsche und leere Antworten zaehlen nicht', () => {
  assert.ok(!isCorrect('a laranja', 'naranja'));
  assert.ok(!isCorrect('a maçã', ''));
  assert.ok(!isCorrect('a maçã', 'a'));
});

test('Level 2 ist am naechsten Tag faellig, Level 3 eine Woche spaeter', () => {
  const two = afterAnswer(card(), true, at(1, 23));
  assert.equal(two.level, 2);
  assert.equal(two.due, at(2, 0));
  const three = afterAnswer(two, true, at(2));
  assert.equal(three.level, 3);
  assert.equal(three.due, at(9, 0));
  assert.equal(afterAnswer(three, true, at(9)).level, MASTERED);
});

test('falsch oder noch nicht faellig: Level bleibt', () => {
  assert.equal(afterAnswer(card(), false, at(1)).level, 1);
  assert.equal(afterAnswer(card({ level: 2, due: at(5) }), true, at(1)).level, 2);
});

test('Level 1 kommt vor Level 2, gemeisterte Karten fehlen', () => {
  const cards = [card({ id: 'x', level: 2 }), card({ id: 'y' }), card({ id: 'z', level: MASTERED })];
  assert.deepEqual(sessionCards(cards, at(1)).map((c) => c.id), ['y']);
  assert.deepEqual(sessionCards([cards[2]], at(1)), []);
});

test('falsche Karte wandert ans Ende, richtige verschwindet', () => {
  assert.deepEqual(nextQueue(['a', 'b'], false), ['b', 'a']);
  assert.deepEqual(nextQueue(['a', 'b'], true), ['b']);
});

test('alle Startkarten sind zu Beginn faellig', async () => {
  const { freshState } = await import('../app/js/store.js');
  const state = freshState();
  assert.equal(state.cards.length, 40);
  assert.equal(sessionCards(state.cards, at(1)).length, 40);
});

test('Antworten werden protokolliert und als Fehler ausgewertet', () => {
  const state = { groups: [], cards: [], log: [] };
  const group = commands.addGroup.run(state, { name: 'Test' });
  const saved = commands.saveCard.run(state, { groupId: group.id, pt: 'a laranja', de: 'die Orange' });
  commands.submitAnswer.run(state, { cardId: saved.id, answer: 'naranja' }, at(1));
  commands.submitAnswer.run(state, { cardId: saved.id, answer: 'laranja' }, at(1));
  assert.equal(state.log.length, 2);
  assert.equal(saved.level, 2);
  assert.deepEqual(commands.getMistakes.run(state)[0].answers, ['naranja']);
  assert.equal(commands.snapshot.run(state).cards[0].media, undefined);
});

test('Aendern behaelt den Lernstand, leere Felder werden abgelehnt', () => {
  const state = { groups: [{ id: 'g', name: 'G' }], cards: [], log: [] };
  const saved = commands.saveCard.run(state, { groupId: 'g', pt: 'o pão', de: 'das Brot' });
  saved.level = 3;
  commands.saveCard.run(state, { id: saved.id, groupId: 'g', pt: 'o pão', de: 'Brot' });
  assert.equal(state.cards.length, 1);
  assert.equal(state.cards[0].level, 3);
  assert.throws(() => commands.saveCard.run(state, { groupId: 'g', pt: ' ', de: 'x' }));
});

test('Die Kurzform "/a" gilt nur bei Karten mit zwei Formen', () => {
  assert.equal(isCorrect('obrigado / obrigada', 'obrigado/a'), true);
  assert.equal(isCorrect('a casa', 'casa/o'), false);
});

test('Verwechselt: nur mit Akzenten und nur, wenn es genau ein anderes Wort der eigenen Karten ist', () => {
  const grandpa = { id: 'o', pt: 'o avô' };
  const cards = [grandpa, { id: 'a', pt: 'a avó' }, { id: 'p', pt: 'o pão' }, { id: 'l', pt: 'o país / a nação' }];
  for (const answer of ['avó', 'a avó', 'A AVÓ!', 'a avo\u0301']) {
    assert.equal(isCorrect(grandpa.pt, answer), true);
    assert.equal(mixedUp(cards, grandpa, answer)?.id, 'a', answer);
  }
  for (const answer of ['avo', 'o avo', 'avô', 'o avô', 'avõ']) assert.equal(mixedUp(cards, grandpa, answer), undefined, answer);
  assert.equal(mixedUp([grandpa], grandpa, 'avó'), undefined); // keine Karte dazu
  assert.equal(mixedUp(cards, { id: 'x', pt: 'o avô / a avó' }, 'avó'), undefined); // beide Formen gelten
});
