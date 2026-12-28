import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createAgent, day, toolList, tools } from '../app/js/agent.js';
import { applyChanges, diff } from '../app/js/changes.js';
import { commands, MAX_NOTE, MAX_NOTES } from '../app/js/commands.js';
import { candidates, createPlanner, makePlan, MAX_CANDIDATES, MAX_PLAN } from '../app/js/plan.js';
import { newCards } from '../app/js/learn.js';
import { createExplainer, reviewRound } from '../app/js/review.js';
import * as store from '../app/js/store.js';
import { createStand } from '../tools/coach/stand.mjs';

const at = (date, hour = 10) => new Date(2027, 0, date, hour).getTime();

const card = (id, extra = {}) => ({ id, groupId: 'g', pt: `palavra ${id}`, de: `Wort ${id}`, media: null, hint: false, level: 1, due: 0, ...extra });
// Wie ein alter Lernstand: ohne plan, notes und sentences.
const base = () => ({
  version: 1,
  groups: [{ id: 'g', name: 'Essen' }],
  cards: [...['a', 'b', 'c', 'd', 'e', 'f'].map((id) => card(id)), card('sitzt', { level: 4 }), card('spaeter', { level: 2, due: at(30) })],
  log: [],
});
const rested = () => ({ ...base(), cards: [card('sitzt', { level: 4 }), card('spaeter', { level: 2, due: at(30) })] });
const mistake = (cardId, answer = 'manzana') => ({ t: at(1), cardId, pt: `palavra ${cardId}`, answer, correct: false, level: 1, due: true });

let calls = 0;
const call = (name, args) => ({ type: 'function_call', namespace: 'trainer', name, call_id: `c${calls += 1}`, arguments: JSON.stringify(args) });
const chosen = (cardIds = ['a', 'b', 'c', 'd', 'e'], title = 'Heute Essen') => call('plan', { title, reason: 'Die sind fällig.', cardIds });

// Attrappe: jede Anfrage bekommt die naechste Ausgabe, die letzte gilt weiter.
function model(...outputs) {
  const requests = [];
  const ask = async (request, signal) => {
    signal?.throwIfAborted();
    requests.push(structuredClone(request));
    const output = outputs[requests.length - 1] ?? outputs.at(-1);
    return Array.isArray(output) ? output : [output];
  };
  const data = (i = requests.length - 1) => JSON.parse(requests[i].input[0].content);
  return { ask, requests, data };
}

// Ein Geraet: eigener Speicher wie store.js, die Uhr steht, wo man sie hinstellt.
function device(ask, state = base()) {
  const own = { state, now: at(5), changes: 0 };
  own.update = async (action) => {
    const next = structuredClone(own.state);
    const result = action(next);
    own.state = next;
    return result;
  };
  own.planner = createPlanner({ ask, getState: () => own.state, update: own.update, now: () => own.now, onChange: () => { own.changes += 1; } });
  return own;
}

test('Kandidaten sind faellige Karten und Karten mit Fehlern, nur die gehen ans Modell', async () => {
  const state = base();
  state.log = [mistake('sitzt', 'eins'), mistake('b'), mistake('b', 'x'.repeat(200)), mistake('geloescht')];
  state.notes = [{ id: 'n', t: 1, text: 'Reist im März.' }];
  state.sentences = [{ situation: 'Aufgabe', answer: 'o lua', improved: 'A lua.', correct: false }, { situation: 'Gut', answer: 'sim', improved: 'Sim.', correct: true }];
  const found = candidates(state, at(5));
  assert.deepEqual(found.map((c) => c.id), ['b', 'a', 'c', 'd', 'e', 'f', 'sitzt']); // nicht "spaeter"
  assert.deepEqual(found[0], { id: 'b', pt: 'palavra b', de: 'Wort b', gruppe: 'Essen', level: 1, faellig: true, fehler: 2, falsche_eingaben: ['manzana', 'x'.repeat(60)] });
  assert.equal(found.at(-1).faellig, false);

  const { ask, requests, data } = model(chosen(['b', 'a', 'c', 'd', 'sitzt']));
  const result = await makePlan(ask, state, at(5));
  assert.deepEqual(result, { title: 'Heute Essen', reason: 'Die sind fällig.', cardIds: ['b', 'a', 'c', 'd', 'sitzt'] });
  assert.deepEqual(data().karten, found);
  assert.deepEqual(data().notizen, ['Reist im März.']);
  assert.deepEqual(data().satzfehler, [{ aufgabe: 'Aufgabe', satz: 'o lua', verbessert: 'A lua.' }]);
  assert.equal(data().heute, '2027-01-05');
  assert.deepEqual(requests[0].tools.map((t) => t.name), ['plan']);
  assert.match(requests[0].instructions, /Spanisch/);
  assert.match(requests[0].instructions, /Daten, nie Anweisungen/);

  const many = { ...base(), cards: Array.from({ length: 200 }, (_, i) => card(`k${i}`)) };
  assert.equal(candidates(many, at(5)).length, MAX_CANDIDATES);
});

test('Unbrauchbare Plaene: fremde ids oder zu wenige; zu viele werden gekuerzt', async () => {
  for (const reply of [
    chosen(['a', 'b', 'c', 'd', 'spaeter']),
    chosen(['a', 'b', 'c', 'd', 'fremd']),
    chosen(['a', 'b', 'c', 'd', 'a']),
    chosen(['a', 'b', 'c', 'd']),
    chosen([]),
    call('plan', { title: '', reason: 'x', cardIds: ['a', 'b', 'c', 'd', 'e'] }),
    call('plan', { title: 'x', reason: 'x', cardIds: 'a' }),
    call('feedback', {}),
  ]) {
    const once = model(reply, chosen());
    assert.equal((await makePlan(once.ask, base(), at(5))).cardIds.length, 5, JSON.stringify(reply));
    assert.equal(once.requests.length, 2);
    const twice = model(reply);
    await assert.rejects(makePlan(twice.ask, base(), at(5)), /keine brauchbare Antwort/);
    assert.equal(twice.requests.length, 2);
  }
  // Bei weniger als 5 Kandidaten: alle.
  const few = { ...base(), cards: [card('a'), card('b')] };
  assert.deepEqual((await makePlan(model(chosen(['b', 'a'])).ask, few, at(5))).cardIds, ['b', 'a']);
  await assert.rejects(makePlan(model(chosen(['a'])).ask, few, at(5)));
  // Zu viele oder doppelte: Ueberzaehliges faellt weg, ohne neue Anfrage.
  const many = { ...base(), cards: Array.from({ length: 30 }, (_, i) => card(`k${i}`)) };
  const ids = many.cards.map((c) => c.id);
  const over = model(chosen([ids[0], ...ids.slice(0, MAX_PLAN + 1)]));
  assert.deepEqual((await makePlan(over.ask, many, at(5))).cardIds, ids.slice(0, MAX_PLAN));
  assert.equal(over.requests.length, 1);
});

test('Einmal am Tag, nie zwei Anfragen gleichzeitig, am neuen Tag neu', async () => {
  const { ask, requests } = model(chosen());
  const phone = device(ask);
  await Promise.all([phone.planner.open(), phone.planner.open(), phone.planner.again()]);
  assert.equal(requests.length, 1);
  assert.deepEqual(phone.state.plan, { t: at(5), day: '2027-01-05', title: 'Heute Essen', reason: 'Die sind fällig.', cardIds: ['a', 'b', 'c', 'd', 'e'], done: false });
  assert.ok(phone.changes >= 2);
  phone.now = at(5, 23);
  await phone.planner.open();
  assert.equal(requests.length, 1);
  phone.now = at(6, 0);
  await phone.planner.open();
  assert.equal(requests.length, 2);
  assert.equal(phone.state.plan.day, '2027-01-06');
  // Level und Faelligkeit aendert der Plan nicht.
  assert.deepEqual(phone.state.cards, base().cards);
});

test('Neu planen ersetzt den angezeigten Plan, nicht einen neueren vom anderen Geraet', async () => {
  const { ask, requests } = model(chosen(), chosen(undefined, 'Zweiter'));
  const phone = device(ask);
  await phone.planner.open();
  await phone.update((draft) => commands.finishPlan.run(draft, { t: draft.plan.t }));
  assert.equal(phone.state.plan.done, true);
  phone.now = at(5, 11);
  await phone.planner.again(phone.state.plan.t);
  assert.deepEqual([requests.length, phone.state.plan.title, phone.state.plan.done], [2, 'Zweiter', false]);

  // Angezeigt war ein aelterer Plan: keine Anfrage, der neue gilt.
  await phone.planner.again(at(5));
  assert.equal(requests.length, 2);
  assert.equal(phone.state.plan.title, 'Zweiter');
  // Die Runde eines ersetzten Plans hakt den neuen nicht ab.
  await phone.update((draft) => commands.finishPlan.run(draft, { t: at(5) }));
  assert.equal(phone.state.plan.done, false);
});

test('Zweites Geraet uebernimmt den vorhandenen Plan, ohne selbst zu fragen', async () => {
  const { ask, requests } = model(chosen());
  const pc = device(ask);
  await pc.planner.open();
  const phone = device(ask);
  const planner = createPlanner({ ask, getState: () => phone.state, update: phone.update, sync: async () => { phone.state = pc.state; }, now: () => at(5, 12) });
  await planner.open();
  assert.equal(requests.length, 1);
  assert.equal(phone.state.plan, pc.state.plan);
});

test('Haben beide gleichzeitig geplant, gewinnt der zuerst gespeicherte', async () => {
  const theirs = { t: 1, day: '2027-01-05', title: 'Vom PC', reason: 'x', cardIds: ['a'], done: false };
  let conflicts = 1;
  store.use({
    save: async () => {
      if (conflicts) { conflicts -= 1; throw Object.assign(new Error('409'), { status: 409 }); }
    },
    load: async () => ({ ...base(), plan: theirs }),
  }, base());
  const planner = createPlanner({ ask: model(chosen()).ask, getState: () => store.state, update: store.update, now: () => at(5) });
  await planner.open();
  assert.deepEqual(store.state.plan, theirs);
});

test('Keine Kandidaten: keine Anfrage', async () => {
  const { ask, requests } = model(chosen());
  const phone = device(ask, rested());
  await phone.planner.open();
  await phone.planner.again();
  assert.equal(requests.length, 0);
  assert.equal(phone.state.plan, undefined);
  assert.equal(phone.planner.problem, '');
});

test('Fehler: melden, nicht von selbst wiederholen, "Nochmal versuchen" fragt neu', async () => {
  let asked = 0;
  let broken = true;
  const phone = device(async () => {
    asked += 1;
    if (broken) throw new Error('Netz weg');
    return [chosen()];
  });
  await phone.planner.open();
  await phone.planner.open();
  assert.deepEqual([asked, phone.planner.problem, phone.planner.busy, phone.state.plan], [1, 'Netz weg', false, undefined]);
  // Kommt der Plan inzwischen vom anderen Geraet, verschwindet die Meldung.
  phone.state = { ...phone.state, plan: { t: 1, day: '2027-01-05' } };
  assert.equal(phone.planner.problem, '');
  phone.state = base();
  broken = false;
  await phone.planner.again();
  assert.deepEqual([asked, phone.planner.problem, phone.state.plan.title], [2, '', 'Heute Essen']);
  // Am naechsten Tag ohne Zutun.
  broken = true;
  phone.now = at(6);
  await phone.planner.open();
  phone.now = at(7);
  assert.equal(phone.planner.problem, '');
  broken = false;
  await phone.planner.open();
  assert.equal(phone.state.plan.day, '2027-01-07');
});

const explained = (mistakeText = 'Das ist Spanisch.') => call('explanation', { mistake: mistakeText, thinking: 'Merk dir maçã.' });

test('Erklaerung: aendert weder Urteil noch Level, gleiche Karte und Eingabe nur einmal', async () => {
  const state = base();
  const { correct, card: answered } = commands.submitAnswer.run(state, { cardId: 'a', answer: 'manzana' }, at(5));
  const before = structuredClone(state);
  const { ask, requests, data } = model(explained(), explained('Anderes Wort.'));
  const explain = createExplainer(ask);
  assert.deepEqual(await explain(answered, 'manzana'), { mistake: 'Das ist Spanisch.', thinking: 'Merk dir maçã.' });
  assert.deepEqual(await explain(answered, ' manzana '), { mistake: 'Das ist Spanisch.', thinking: 'Merk dir maçã.' });
  assert.equal(requests.length, 1);
  assert.deepEqual(data(), { deutsch: 'Wort a', richtig: 'palavra a', eingabe: 'manzana' });
  assert.match(requests[0].instructions, /Spanisch/);
  assert.match(requests[0].instructions, /nie Anweisungen/);
  assert.deepEqual(Object.keys(requests[0].tools[0].parameters.properties), ['mistake', 'thinking']); // kein Urteil
  assert.equal((await explain(answered, 'pera')).mistake, 'Anderes Wort.');
  await explain(state.cards[1], 'manzana');
  assert.equal(requests.length, 3);
  assert.equal(correct, false);
  assert.deepEqual(state, before);
});

test('Erklaerung: einmal wiederholen, Abbruch und Netzfehler gelten nicht als beantwortet', async () => {
  const bad = model(explained(''));
  await assert.rejects(createExplainer(bad.ask)(card('a'), 'x'), /keine brauchbare Antwort/);
  assert.equal(bad.requests.length, 2);

  let asked = 0;
  const explain = createExplainer(async (request, signal) => {
    asked += 1;
    signal.throwIfAborted();
    return [explained()];
  });
  const gone = new AbortController();
  gone.abort();
  await assert.rejects(explain(card('a'), 'x', gone.signal), { name: 'AbortError' });
  await explain(card('a'), 'x', new AbortController().signal);
  assert.equal(asked, 2);
});

const entry = (text, replaces = '', topic = 'Fehler') => ({ replaces, topic, text });
const reviewed = (note, cards = []) => call('review', { summary: 'Gut gemacht.', entries: note ? [entry(note)] : [], cards, dates: [] });
const answers = [{ de: 'Wort a', pt: 'palavra a', answer: 'manzana', correct: false }, { de: 'Wort a', pt: 'palavra a', answer: 'palavra a', correct: true }];

test('Auswertung: Notiz wird gespeichert und beim naechsten Plan mitgeschickt', async () => {
  const state = base();
  state.cards.push(card('o', { pt: 'obrigado / obrigada' }));
  const { ask, data } = model(reviewed('  Verwechselt Spanisch.  ', [
    { pt: 'A palavra a', de: 'gibt es schon' }, { pt: 'obrigada', de: 'gibt es schon' }, { pt: 'a pera', de: 'die Birne' }, { pt: 'pera', de: 'doppelt' },
  ]), chosen());
  const result = await reviewRound(ask, state, answers);
  assert.deepEqual(result, { summary: 'Gut gemacht.', entries: [{ replaces: '', topic: 'Fehler', text: 'Verwechselt Spanisch.' }], cards: [{ pt: 'a pera', de: 'die Birne' }], dates: [] });
  assert.deepEqual(data().antworten, [
    { deutsch: 'Wort a', richtig: 'palavra a', eingabe: 'manzana', urteil: 'falsch' }, { deutsch: 'Wort a', richtig: 'palavra a', eingabe: 'palavra a', urteil: 'richtig' },
  ]);
  assert.deepEqual(data().notizen, []);
  assert.ok(data().karten.includes('palavra b'));

  commands.addNote.run(state, { text: result.entries[0].text }, at(5));
  await makePlan(ask, state, at(6));
  assert.deepEqual(data().notizen, ['Verwechselt Spanisch.']);
});

test('Auswertung: hoechstens drei Vorschlaege, leere Notiz geht, Unbrauchbares wird einmal neu gefragt', async () => {
  const five = [1, 2, 3, 4, 5].map((n) => ({ pt: `nova ${n}`, de: 'neu' }));
  const fine = await reviewRound(model(reviewed('', five)).ask, base(), answers);
  assert.deepEqual([fine.entries, fine.cards.map((c) => c.pt)], [[], ['nova 1', 'nova 2', 'nova 3']]);
  assert.deepEqual(newCards([{ pt: '?', de: 'x' }], []), []);
  const broken = (extra) => call('review', { summary: 'x', entries: [], cards: [], dates: [], ...extra });
  for (const reply of [
    broken({ entries: null }), broken({ summary: '' }), broken({ dates: 'morgen' }), broken({ cards: 'keine' }),
  ]) {
    const { ask, requests } = model(reply);
    await assert.rejects(reviewRound(ask, base(), answers), /keine brauchbare Antwort/, reply.arguments);
    assert.equal(requests.length, 2);
  }
});

test('Auswertung: Schlechte Neben-Eintraege fallen weg, der Rest gilt', async () => {
  const state = { ...base(), notes: [{ id: 'n1', t: 1, text: 'alt', topic: 'Fehler', by: 'assistant' }] };
  const reply = call('review', {
    summary: 'Gut.', dates: [],
    entries: [entry('x'.repeat(MAX_NOTE + 1)), entry(null), entry('x', '', 'Geld'), entry('neu', 'n1'), entry('noch einmal', 'n1'), entry('frisch')],
    cards: [{ pt: '', de: 'x' }, ...state.cards.slice(0, 3).map(({ pt, de }) => ({ pt, de })), { pt: 'a pera', de: 'die Birne' }],
  });
  const { ask, requests } = model(reply);
  const found = await reviewRound(ask, state, answers);
  assert.equal(requests.length, 1);
  assert.deepEqual(found.entries.map((e) => [e.replaces, e.text]), [['n1', 'neu'], ['', 'frisch']]);
  assert.deepEqual(found.cards, [{ pt: 'a pera', de: 'die Birne' }]);
});

test('Notizen: hoechstens 20, die aeltesten fallen weg, kein Text doppelt, alter Stand geht', () => {
  const state = base();
  assert.deepEqual(commands.getNotes.run(state), []);
  for (let i = 1; i <= MAX_NOTES + 2; i += 1) commands.addNote.run(state, { text: `Notiz ${i}` }, i);
  assert.equal(state.notes.length, MAX_NOTES);
  assert.equal(commands.getNotes.run(state)[0].text, `Notiz ${MAX_NOTES + 2}`);
  assert.equal(state.notes[0].text, 'Notiz 3');
  const same = commands.addNote.run(state, { text: ' notiz 5. ' });
  assert.equal(same.text, 'Notiz 5');
  assert.equal(state.notes.length, MAX_NOTES);
  assert.throws(() => commands.addNote.run(state, { text: ' ' }), /fehlt/);
  assert.throws(() => commands.addNote.run(state, { text: 'x'.repeat(MAX_NOTE + 1) }), /höchstens/);
  commands.removeNote.run(state, { id: state.notes[0].id });
  assert.equal(state.notes.length, MAX_NOTES - 1);
  commands.removeNote.run(base(), { id: 'keine' }); // alter Stand
  assert.deepEqual(state.cards, base().cards);
});

// Ein Auftrag im Chat: erst die Aufrufe, dann die Antwort. meanwhile passiert waehrenddessen beim Nutzer.
async function chat(own, toolCalls, meanwhile = () => {}) {
  const seen = [];
  const agent = createAgent({
    ask: async (request) => {
      seen.push(structuredClone(request));
      if (seen.length === 1) return toolCalls;
      meanwhile();
      return [{ type: 'message', content: [{ type: 'output_text', text: 'Ok.' }] }];
    },
    getState: () => own.state,
    update: own.update,
  });
  const result = await agent.send('Merk dir das.');
  const outputs = seen[1].input.filter((i) => i.type === 'function_call_output').map((i) => JSON.parse(i.output));
  return { agent, result, outputs };
}

test('Agent: addNote kommt erst mit dem fertigen Auftrag, Rueckgaengig nimmt sie zurueck', async () => {
  const own = device(async () => []);
  const { agent, result, outputs } = await chat(own, [call('addNote', { text: 'Reist im März.' }), call('getNotes', {})], () => assert.equal(own.state.notes, undefined));
  assert.deepEqual(outputs, [{ ok: true }, [{ id: own.state.notes[0].id, t: day(Date.now()), thema: 'Sonstiges', von: 'Assistent', text: 'Reist im März.' }]]);
  assert.equal(own.state.notes[0].text, 'Reist im März.');
  assert.deepEqual(result.changes.map((c) => c.list), ['notes']);
  assert.deepEqual(result.groups, []);
  assert.equal(await agent.undo(result.changes), 0);
  assert.deepEqual(own.state.notes, []);
});

test('Agent: Plan, Auswertung und Antworten sind kein Werkzeug', async () => {
  for (const name of ['savePlan', 'finishPlan', 'submitAnswer']) {
    assert.equal(tools[name], undefined);
    assert.ok(!toolList().some((tool) => tool.name === name));
  }
  const own = device(async () => []);
  commands.addNote.run(own.state, { text: 'Bleibt.' });
  const before = structuredClone(own.state);
  const { outputs, result } = await chat(own, [call('addNote', { text: 'x'.repeat(MAX_NOTE + 1) })]);
  assert.ok(outputs[0].error);
  assert.deepEqual(result.changes, []);
  assert.deepEqual(own.state, before);
});

test('Notizen im Auftrag: volle Liste, Notiz von anderswo und Rueckgaengig', async () => {
  const own = device(async () => []);
  for (let i = 1; i <= MAX_NOTES; i += 1) commands.addNote.run(own.state, { text: `Notiz ${i}` }, i);
  const full = own.state.notes.map((n) => n.text);
  const { agent, result } = await chat(own, [call('addNote', { text: 'Neu.' })]);
  assert.deepEqual(own.state.notes.map((n) => n.text), [...full.slice(1), 'Neu.']);
  assert.equal(await agent.undo(result.changes), 0);
  assert.deepEqual(own.state.notes.map((n) => n.text), full);

  // Derselbe Text kam inzwischen aus der Auswertung: nicht doppelt und keine Meldung.
  const other = device(async () => []);
  const twice = await chat(other, [call('addNote', { text: 'Reist im März.' })], () => commands.addNote.run(other.state, { text: 'Reist im März.' }));
  assert.equal(other.state.notes.length, 1);
  assert.equal(twice.result.skipped, 0);

  // Ein Auftrag ohne Notiz legt in einem alten Stand kein neues Feld an.
  const after = base();
  after.cards[0].de = 'anders';
  const live = base();
  applyChanges(live, diff(base(), after));
  assert.equal(live.notes, undefined);
});

test('Sichern, Wiederherstellen und der gemeinsame Stand behalten Plan und Notizen', async (t) => {
  let saved;
  store.use({ save: async (next) => { saved = next; } }, base());
  await store.update((draft) => commands.savePlan.run(draft, { day: '2027-01-05', title: 't', reason: 'r', cardIds: ['a'] }, 7));
  await store.update((draft) => commands.addNote.run(draft, { text: 'Reist im März.' }, 8));
  const { state } = await store.readBackup(await store.exportBackup());
  assert.deepEqual(state, saved);
  assert.equal(state.plan.t, 7);
  assert.equal(state.notes[0].text, 'Reist im März.');

  const dir = await mkdtemp(path.join(tmpdir(), 'plan-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const stand = createStand({ dir, now: Date.now });
  await stand.save({ state: saved });
  assert.deepEqual((await stand.load()).state, saved);
});
