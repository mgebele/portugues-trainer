import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAgent } from '../app/js/agent.js';
import { applyChanges, diff, invert } from '../app/js/changes.js';
import { commands } from '../app/js/commands.js';
import { afterAnswer, isDue, MASTERED, sessionCards } from '../app/js/learn.js';
import { reviewRound, writeDates } from '../app/js/review.js';

const at = (date, hour = 10) => new Date(2027, 0, date, hour).getTime(); // date darf ueber 31 hinausgehen
const card = (id, extra = {}) => ({ id, groupId: 'g', pt: `palavra ${id}`, de: `Wort ${id}`, media: null, hint: false, level: 1, due: 0, ...extra });
const base = (...cards) => ({ version: 1, groups: [{ id: 'g', name: 'Essen' }], cards, log: [] });
const answer = (state, id, right, now) => commands.submitAnswer.run(state, { cardId: id, answer: right ? `palavra ${id}` : 'falsch' }, now);
const term = (state, ids, day, now) => commands.setDue.run(state, { cardIds: ids, day }, now);

test('Feste Regel: 1 Tag, 7 Tage, sitzt nach 30, danach alle 90 Tage', () => {
  const state = base(card('a'));
  const [a] = state.cards;
  for (const [now, level, due] of [[at(1), 2, at(2, 0)], [at(2), 3, at(9, 0)], [at(9), MASTERED, at(39, 0)], [at(39), MASTERED, at(129, 0)], [at(129), MASTERED, at(219, 0)]]) {
    answer(state, 'a', true, now);
    assert.deepEqual([a.level, a.due], [level, due]);
  }
  assert.equal(isDue(a, at(218, 23)), false);
  assert.equal(isDue(a, at(219, 0)), true);
  assert.deepEqual(sessionCards(state.cards, at(219)), [a]);
  assert.equal(state.log.at(-1).due, true);
});

test('Sass und ist faellig: falsch geht auf Level 3 zurueck und bleibt faellig, richtig gibt 30 Tage', () => {
  const state = base(card('a', { level: MASTERED, due: at(5, 0) }));
  const [a] = state.cards;
  answer(state, 'a', false, at(6));
  assert.deepEqual([a.level, a.due, isDue(a, at(6))], [3, at(5, 0), true]);
  answer(state, 'a', false, at(6));
  assert.equal(a.level, 3);
  answer(state, 'a', true, at(6));
  assert.deepEqual([a.level, a.due], [MASTERED, at(36, 0)]);
});

test('Level 1 bis 3 bleiben bei Fehlern, Ueben ohne Faelligkeit aendert nichts', () => {
  for (const level of [1, 2, 3]) assert.deepEqual(afterAnswer(card('a', { level }), false, at(1)), card('a', { level }));
  for (const early of [card('a', { level: MASTERED, due: at(20) }), card('a', { level: 2, due: at(20), rise: at(25) })]) {
    for (const right of [true, false]) assert.deepEqual(afterAnswer(early, right, at(10)), early);
  }
});

test('Gelernt ohne Termin aus alten Staenden: nicht faellig, Antworten aendern nichts', () => {
  const old = card('a', { level: MASTERED });
  assert.equal(isDue(old, at(1)), false);
  assert.deepEqual(sessionCards([old], at(1)), []);
  assert.deepEqual(afterAnswer(old, false, at(1)), old);
  assert.equal(isDue(card('b'), at(1)), true); // neue Karten sind weiter sofort faellig
});

test('setDue: heute bis in 365 Tagen, Level bleibt, Unbrauchbares aendert nichts', () => {
  const state = base(card('a', { level: 3, due: at(9, 0) }), card('b', { level: MASTERED }));
  const before = structuredClone(state);
  for (const day of ['2027-01-04', '2028-01-06', '2027-02-30', '2027-1-5', '05.01.2027', 'morgen', '']) {
    assert.throws(() => term(state, ['a'], day, at(5)), undefined, day);
  }
  assert.throws(() => term(state, [], '2027-01-05', at(5)), /leer/);
  assert.throws(() => term(state, ['a', 'fremd'], '2027-01-05', at(5)), /nicht gefunden/);
  assert.deepEqual(state, before);
  term(state, ['a', 'b'], '2027-01-05', at(5));
  assert.deepEqual(state.cards.map((c) => [c.level, c.due, c.rise]), [[3, at(5, 0), at(9, 0)], [MASTERED, at(5, 0), 0]]);
  term(state, ['a'], '2028-01-05', at(5));
  assert.deepEqual([state.cards[0].due, state.cards[0].rise, state.cards[0].level], [new Date(2028, 0, 5).getTime(), at(9, 0), 3]);
});

test('Vorziehen beschleunigt nicht: richtig davor behaelt das Level, der Termin der festen Regel gilt wieder', () => {
  const state = base(card('a', { level: 2, due: at(9, 0) }));
  const [a] = state.cards;
  term(state, ['a'], '2027-01-05', at(5));
  answer(state, 'a', false, at(5));
  assert.deepEqual([a.level, a.due, a.rise], [2, at(5, 0), at(9, 0)]);
  answer(state, 'a', true, at(5));
  assert.deepEqual([a.level, a.due, 'rise' in a], [2, at(9, 0), false]);
  answer(state, 'a', true, at(9));
  assert.deepEqual([a.level, a.due], [3, at(16, 0)]);
});

test('Ab rise gilt die feste Regel, rise faellt weg', () => {
  const state = base(card('a', { level: 2, due: at(9, 0) }));
  const [a] = state.cards;
  term(state, ['a'], '2027-01-12', at(5));
  answer(state, 'a', true, at(12));
  assert.deepEqual([a.level, a.due, 'rise' in a], [3, at(19, 0), false]);
  // Eine neue Karte hat als Termin der Regel "sofort".
  const fresh = base(card('n'));
  term(fresh, ['n'], '2027-01-07', at(5));
  answer(fresh, 'n', true, at(7));
  assert.deepEqual([fresh.cards[0].level, fresh.cards[0].due, 'rise' in fresh.cards[0]], [2, at(8, 0), false]);
});

test('Vorgezogen und dann falsch, obwohl sie sass: Level 3, der alte Termin zaehlt nicht mehr', () => {
  const state = base(card('a', { level: MASTERED, due: at(80, 0) }));
  const [a] = state.cards;
  term(state, ['a'], '2027-01-05', at(5));
  answer(state, 'a', false, at(5));
  assert.deepEqual([a.level, 'rise' in a], [3, false]);
  answer(state, 'a', true, at(5));
  assert.deepEqual([a.level, a.due], [MASTERED, at(35, 0)]);
});

test('Abgleich nimmt due und rise nur zusammen, Rueckgaengig stellt beide wieder her', () => {
  const start = base(card('a', { level: 2, due: at(9, 0) }), card('b', { level: 2, due: at(9, 0), rise: at(20, 0) }));
  const draft = structuredClone(start);
  term(draft, ['a', 'b'], '2027-01-06', at(5));
  const changes = diff(start, draft);

  const live = structuredClone(start);
  assert.equal(applyChanges(live, changes), 0);
  assert.deepEqual(live, draft);
  assert.equal(applyChanges(live, invert(changes)), 0);
  assert.deepEqual(live, start); // auch ohne rise, wo vorher keines stand

  // Nur eines von beiden anders: nichts davon wird uebernommen, der Rest des Auftrags schon.
  const moved = structuredClone(start);
  moved.cards[0].rise = at(30, 0);
  const renamed = structuredClone(draft);
  renamed.cards[0].de = 'anders';
  assert.equal(applyChanges(moved, diff(start, renamed)), 1);
  assert.deepEqual([moved.cards[0].due, moved.cards[0].rise, moved.cards[0].de], [at(9, 0), at(30, 0), 'anders']);
});

test('Hat der Nutzer inzwischen geantwortet, gewinnt seine Antwort, auch beim Rueckgaengig', () => {
  for (const [right, expected] of [[true, [3, at(12, 0)]], [false, [2, at(5, 0)]]]) {
    const start = base(card('a', { level: 2, due: at(5, 0) }));
    const draft = structuredClone(start);
    term(draft, ['a'], '2027-01-20', at(5));
    const live = structuredClone(start);
    answer(live, 'a', right, at(5));
    assert.equal(applyChanges(live, diff(start, draft)), 1);
    assert.deepEqual([live.cards[0].level, live.cards[0].due, live.cards[0].rise], [...expected, undefined]);

    const done = structuredClone(start);
    const changes = diff(start, draft);
    applyChanges(done, changes);
    term(done, ['a'], '2027-01-05', at(5)); // der Nutzer zieht vor und antwortet
    answer(done, 'a', right, at(5));
    assert.equal(applyChanges(done, invert(changes)), 1);
  }
});

const call = (name, args, id = 'c1') => ({ type: 'function_call', namespace: 'trainer', name, call_id: id, arguments: JSON.stringify(args) });

test('Assistent: setDue kommt mit dem Auftrag, Unbrauchbares geht als Fehler zurueck, snapshot zeigt Termine', async () => {
  let state = base(card('a', { level: 2, due: at(9, 0) }), card('b', { level: MASTERED }));
  const today = new Date().toLocaleDateString('sv-SE');
  const requests = [];
  const outputs = [
    [call('setDue', { cardIds: ['a'], day: '1999-01-01' }, '1'), call('setDue', { cardIds: 'a', day: today }, '2'), call('setDue', { cardIds: ['a'], day: today, level: 4 }, '3'),
      call('setDue', { cardIds: ['fremd'], day: today }, '4'), call('setDue', { cardIds: ['a'], day: today }, '5'), call('snapshot', {}, '6')],
    [{ type: 'message', content: [{ type: 'output_text', text: 'Ok.' }] }],
  ];
  const agent = createAgent({
    ask: async (request) => { requests.push(structuredClone(request)); return outputs[requests.length - 1]; },
    getState: () => state,
    update: async (action) => { const next = structuredClone(state); const result = action(next); state = next; return result; },
  });
  const { changes } = await agent.send('Heute noch einmal a.');
  const results = requests[1].input.filter((i) => i.type === 'function_call_output').map((i) => JSON.parse(i.output));
  assert.deepEqual(results.slice(0, 4).map((r) => Boolean(r.error)), [true, true, true, true]);
  assert.deepEqual(results[4], { ok: true });
  assert.deepEqual(results[5].cards.map((c) => c.due), ['jetzt', 'kein Termin']);
  assert.deepEqual([state.cards[0].level, state.cards[0].rise, state.cards[0].due], [2, at(9, 0), new Date(`${today}T00:00`).getTime()]);
  await agent.undo(changes);
  assert.deepEqual(state.cards[0], card('a', { level: 2, due: at(9, 0) }));
});

const review = (dates) => call('review', { summary: 'Gut.', entries: [], cards: [], dates });
const answers = ['a', 'b'].map((id) => ({ id, pt: `palavra ${id}`, de: `Wort ${id}`, answer: 'x', correct: false }));

test('Auswertung: Termine nur fuer Karten der Runde und 1 bis 60 Tage, gelten mit Rueckgaengig', async () => {
  const state = base(card('a', { level: 1 }), card('b', { level: 2, due: at(5, 0) }), card('c'));
  let asked;
  const ask = async (request) => {
    asked = JSON.parse(request.input[0].content);
    return [review([{ id: 'a', days: 3 }, { id: 'a', days: 9 }, { id: 'c', days: 3 }, { id: 'b', days: 61 }, { id: 'b', days: 0 }, { id: 'b', days: 1.5 }, { id: 'b', days: '2' }, null, { id: 'b', days: 60 }])];
  };
  const { dates } = await reviewRound(ask, state, answers);
  assert.deepEqual(dates, [{ id: 'a', days: 3 }, { id: 'b', days: 60 }]);
  assert.deepEqual(asked.antworten.map((a) => a.id), ['a', 'b']);

  const after = structuredClone(state);
  assert.deepEqual(writeDates(after, [...dates, { id: 'weg', days: 2 }], at(5)),
    [{ id: 'a', pt: 'palavra a', due: at(8, 0) }, { id: 'b', pt: 'palavra b', due: at(65, 0) }]);
  const changes = diff(state, after);
  const live = structuredClone(state);
  applyChanges(live, changes);
  assert.deepEqual(live.cards.map((c) => [c.level, c.due]), [[1, at(8, 0)], [2, at(65, 0)], [1, 0]]);
  applyChanges(live, invert(changes));
  assert.deepEqual(live, state);
});
