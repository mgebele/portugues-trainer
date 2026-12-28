import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAgent } from '../app/js/agent.js';
import { applyChanges, diff, invert } from '../app/js/changes.js';
import { commands, MAX_NOTES, statistics, topicOf } from '../app/js/commands.js';
import { reviewRound, writeEntries } from '../app/js/review.js';
import { makeSituations } from '../app/js/sentences.js';
import * as store from '../app/js/store.js';

const base = (notes) => ({ version: 1, groups: [], cards: [], log: [], ...(notes && { notes }) });
const note = (i, extra = {}) => ({ id: `n${i}`, t: i, text: `Eintrag ${i}`, topic: 'Alltag', by: 'assistant', ...extra });
const full = (extra = () => ({})) => base(Array.from({ length: MAX_NOTES }, (_, i) => note(i + 1, extra(i + 1))));
const texts = (state) => state.notes.map((n) => n.text);
const add = (state, text, by, now = 1000) => commands.addNote.run(state, { text, by }, now);

test('Alte Notizen: "Sonstiges", vom Assistenten, ueberall nutzbar, auch nach Wiederherstellen', async () => {
  const old = () => base([{ id: 'x', t: 1, text: 'Alt.' }]);
  assert.equal(topicOf(old().notes[0]), 'Sonstiges');
  assert.equal(topicOf({ topic: 'Geheim' }), 'Sonstiges');

  let saved;
  store.use({ save: async (next) => { saved = next; }, putMedia: async () => {} }, base());
  await store.restoreBackup({ state: old(), media: {} });
  assert.deepEqual(saved, old());
  await store.update((draft) => commands.editNote.run(draft, { id: 'x', topic: 'Ziele' }, 5));
  assert.deepEqual(store.state.notes, [{ id: 'x', t: 5, text: 'Alt.', topic: 'Ziele', by: 'assistant' }]);

  // Voll: Die alte Notiz ohne Herkunft faellt wie eine des Assistenten weg.
  const state = full();
  delete state.notes[0].by;
  delete state.notes[0].topic;
  add(state, 'Neu.', 'user');
  assert.ok(!texts(state).includes('Eintrag 1'));
  assert.equal(state.notes.length, MAX_NOTES);
});

test('Volle Lernakte: der aelteste Eintrag des Assistenten faellt weg, nie einer des Nutzers', () => {
  const state = full((i) => (i <= 3 || i === 5 ? { by: 'user' } : {}));
  add(state, 'Neu vom Assistenten.');
  assert.equal(state.notes.length, MAX_NOTES);
  assert.ok(!texts(state).includes('Eintrag 4'));
  add(state, 'Neu vom Nutzer.', 'user', 1001);
  assert.ok(!texts(state).includes('Eintrag 6'));
  for (const i of [1, 2, 3, 5]) assert.ok(texts(state).includes(`Eintrag ${i}`));

  // Geaendert heisst neuer: Weg faellt der, der am laengsten nicht angefasst wurde.
  const edited = full();
  commands.editNote.run(edited, { id: 'n1', text: 'Aktuell.' }, 999);
  add(edited, 'Neu.');
  assert.ok(texts(edited).includes('Aktuell.'));
  assert.ok(!texts(edited).includes('Eintrag 2'));
});

test('Nur noch Eintraege des Nutzers: Meldung, nichts geht verloren', () => {
  for (const by of ['user', 'assistant']) {
    const state = full(() => ({ by: 'user' }));
    const before = structuredClone(state);
    assert.throws(() => add(state, 'Neu.', by), /voll/);
    assert.deepEqual(state, before);
  }
});

test('Herkunft: Nutzer bleibt Nutzer, was er umschreibt wird seins', () => {
  const state = base([note(1), note(2, { by: 'user' })]);
  commands.editNote.run(state, { id: 'n2', text: 'Vom Assistenten geglättet.' }, 7);
  assert.equal(state.notes[1].by, 'user');
  commands.editNote.run(state, { id: 'n1', text: 'Eintrag 1' }, 7); // nichts anders
  assert.deepEqual(state.notes[0], note(1));
  commands.editNote.run(state, { id: 'n1', topic: 'Ziele', by: 'user' }, 7);
  assert.deepEqual(state.notes[0], note(1, { topic: 'Ziele', by: 'user', t: 7 }));
  // Traegt der Nutzer ein, was der Assistent schon hat, ist es seins, ohne Doppelte.
  const same = base([note(1)]);
  add(same, 'eintrag 1.', 'user');
  assert.deepEqual([same.notes.length, same.notes[0].by], [1, 'user']);
  assert.throws(() => commands.editNote.run(state, { id: 'fremd', text: 'x' }), /nicht gefunden/);
  assert.throws(() => commands.editNote.run(state, { id: 'n1', text: ' ' }), /fehlt/);
  assert.throws(() => commands.addNote.run(state, { text: 'x', topic: 'Geld' }), /Thema/);
});

const call = (name, args, id) => ({ type: 'function_call', namespace: 'trainer', name, call_id: id, arguments: JSON.stringify(args) });
const done = { type: 'message', content: [{ type: 'output_text', text: 'Ok.' }] };

async function chat(start, calls, confirm = async () => true, meanwhile = () => {}) {
  const own = { state: start };
  const requests = [];
  const questions = [];
  const agent = createAgent({
    ask: async (request) => {
      requests.push(structuredClone(request));
      if (requests.length === 1) return calls;
      meanwhile(own.state);
      return [done];
    },
    getState: () => own.state,
    update: async (action) => { const next = structuredClone(own.state); const result = action(next); own.state = next; return result; },
    confirm: async (question) => { questions.push(question); return confirm(question); },
  });
  const result = await agent.send('x');
  const results = requests[1].input.filter((i) => i.type === 'function_call_output').map((i) => JSON.parse(i.output));
  return { own, agent, result, results, questions };
}

test('Assistent: ergaenzt und aendert, loescht nur nach Ja, Rueckgaengig stellt den alten Stand her', async () => {
  const old = () => base([{ id: 'x', t: 1, text: 'Alt.' }, note(2, { by: 'user' })]);
  const { own, agent, result, results, questions } = await chat(old(), [
    call('addNote', { text: 'Will im Sommer reisen.', topic: 'Ziele' }, '1'),
    call('editNote', { id: 'x', text: 'Neuer Text.', topic: 'Fehler' }, '2'),
    call('removeNote', { id: 'n2' }, '3'),
    call('addNote', { text: 'y', topic: 'Geld' }, '4'),
    call('addNote', { text: 'y', topic: null, by: 'user' }, '5'),
    call('editNote', { id: 'x', text: 'y', topic: null, by: 'user' }, '6'),
    call('removeNote', { id: 'fremd' }, '7'),
  ], async () => false);
  assert.deepEqual(questions, ['Eintrag "Eintrag 2" aus der Lernakte löschen?']);
  assert.deepEqual(results.map((r) => Boolean(r.error)), [false, false, true, true, true, true, true]);
  // Nach Text sortiert: Ob beide Aenderungen in dieselbe Millisekunde fallen, ist Zufall und bestimmt sonst die Reihenfolge.
  assert.deepEqual(own.state.notes.map((n) => [n.text, topicOf(n), n.by]).sort(), [['Eintrag 2', 'Alltag', 'user'], ['Neuer Text.', 'Fehler', 'assistant'], ['Will im Sommer reisen.', 'Ziele', 'assistant']]);
  assert.equal(await agent.undo(result.changes), 0);
  assert.deepEqual(own.state, old());

  const yes = await chat(old(), [call('removeNote', { id: 'n2' }, '1')]);
  assert.deepEqual(texts(yes.own.state), ['Alt.']);
  await yes.agent.undo(yes.result.changes);
  assert.deepEqual(yes.own.state, old());
});

test('Assistent: Eintraege des Nutzers aendern sich nur mit seinem Ja', async () => {
  const own = () => base([note(1, { by: 'user' })]);
  const edits = [call('editNote', { id: 'n1', text: 'Anders.', topic: null }, '1'), call('editNote', { id: 'n1', text: 'Noch anders.', topic: null }, '2')];
  const no = await chat(own(), edits, async () => false);
  assert.deepEqual(no.questions, ['Deinen Eintrag "Eintrag 1" ändern in "Anders."?']); // nach dem Nein nicht noch einmal
  assert.deepEqual(no.results.map((r) => Boolean(r.error)), [true, true]);
  assert.deepEqual(no.own.state, own());

  const yes = await chat(own(), edits.slice(0, 1));
  assert.deepEqual(yes.own.state.notes.map((n) => [n.text, n.by]), [['Anders.', 'user']]);
});

test('Abgleich: Was der Nutzer inzwischen umschreibt, wird weder ueberschrieben noch geloescht', async () => {
  const rewrite = (state) => commands.editNote.run(state, { id: 'n1', text: 'Meins.', by: 'user' }, 50);
  for (const calls of [[call('removeNote', { id: 'n1' }, '1')], [call('editNote', { id: 'n1', text: 'Anders.', topic: null }, '1')]]) {
    const { own, result } = await chat(base([note(1)]), calls, undefined, rewrite);
    assert.equal(result.skipped, 1);
    assert.deepEqual(texts(own.state), ['Meins.']);
  }
  // Ist die Akte inzwischen voll mit Eintraegen des Nutzers, passt der neue nicht mehr.
  const { own, result } = await chat(base(), [call('addNote', { text: 'Neu.', topic: null }, '1')], undefined,
    (state) => { state.notes = full(() => ({ by: 'user' })).notes; });
  assert.equal(result.skipped, 1);
  assert.ok(!texts(own.state).includes('Neu.'));
  assert.equal(own.state.notes.length, MAX_NOTES);
});

const review = (entries) => call('review', { summary: 'Gut.', entries, cards: [], dates: [] }, '1');
const entry = (text, replaces = '', topic = 'Fehler') => ({ replaces, topic, text });
const answers = [{ id: 'a', pt: 'palavra', de: 'Wort', answer: 'x', correct: false }];

test('Nach der Runde: bis zu drei Eintraege, eigene ersetzen, nie die des Nutzers', async () => {
  const state = base([note(1), note(2, { by: 'user' })]);
  let asked;
  const ask = async (request) => {
    asked = JSON.parse(request.input[0].content);
    return [review([entry('Ersetzt Nutzer.', 'n2'), entry('Erfunden.', 'n9'), entry('  '), entry('Neuer Stand.', 'n1', 'Fortschritt'), entry('Zwei.'), entry('Drei.'), entry('Vier.')])];
  };
  const { entries } = await reviewRound(ask, state, answers);
  assert.deepEqual(entries.map((e) => e.text), ['Neuer Stand.', 'Zwei.', 'Drei.']);
  assert.deepEqual(asked.notizen, [{ id: 'n1', thema: 'Alltag', von: 'Assistent', text: 'Eintrag 1' }, { id: 'n2', thema: 'Alltag', von: 'Nutzer', text: 'Eintrag 2' }]);

  const after = structuredClone(state);
  assert.deepEqual(writeEntries(after, entries, 10), { written: ['Neuer Stand.', 'Zwei.', 'Drei.'], problem: '' });
  const changes = diff(state, after);
  const live = structuredClone(state);
  applyChanges(live, changes);
  assert.deepEqual(live.notes.map((n) => [n.text, n.by]), [['Eintrag 2', 'user'], ['Neuer Stand.', 'assistant'], ['Zwei.', 'assistant'], ['Drei.', 'assistant']]);
  applyChanges(live, invert(changes));
  assert.deepEqual(live, state);

  // Hat der Nutzer den Eintrag inzwischen selbst umgeschrieben, bleibt er.
  const taken = base([note(1, { by: 'user' })]);
  writeEntries(taken, [entry('Neuer Stand.', 'n1')], 10);
  assert.deepEqual(texts(taken), ['Eintrag 1', 'Neuer Stand.']);
});

test('Nach der Runde bei voller Akte des Nutzers: Meldung', () => {
  const state = full(() => ({ by: 'user' }));
  const before = structuredClone(state);
  const { written, problem } = writeEntries(state, [entry('Neu.')], 10);
  assert.deepEqual(written, []);
  assert.match(problem, /voll/);
  assert.deepEqual(state, before);
});

test('Satzuebungen bekommen die Lernakte mit', async () => {
  let asked;
  const situations = Array.from({ length: 5 }, (_, i) => ({ task: `Aufgabe ${i}`, words: [{ pt: 'a', de: 'b' }, { pt: 'c', de: 'd' }] }));
  await makeSituations(async (request) => { asked = JSON.parse(request.input[0].content); return [call('situations', { situations }, '1')]; }, base([note(1)]));
  assert.deepEqual(asked.notizen, ['Eintrag 1']);
});

test('Zahlen der Lernakte rechnet die App aus dem Protokoll', () => {
  assert.deepEqual(statistics(base()), { answers: 0, right: 0, mistakes: [] });
  const state = base();
  const group = commands.addGroup.run(state, { name: 'G' });
  const card = commands.saveCard.run(state, { groupId: group.id, pt: 'o pão', de: 'das Brot' });
  for (const answer of ['x', 'o pão', 'o pão']) commands.submitAnswer.run(state, { cardId: card.id, answer });
  const { answers: total, right, mistakes } = statistics(state);
  assert.deepEqual([total, right, mistakes.map((m) => [m.pt, m.wrong])], [3, 67, [['o pão', 1]]]);
});
