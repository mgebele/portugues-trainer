import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createAgent, toolList, tools } from '../app/js/agent.js';
import { commands } from '../app/js/commands.js';
import { BLOCKS, createPlacement, MAX_ANSWER, neighbours, TASKS } from '../app/js/placement.js';
import { SKILL } from '../app/js/placement-skill.js';
import { makePlan, MAX_PLAN } from '../app/js/plan.js';
import {
  currentWeek, LEVELS, MAX_FREE, maxRound, planDay, planOver, profileData, readQuestions, selfProfile, testProfile,
} from '../app/js/profile.js';
import { reviewRound } from '../app/js/review.js';
import { checkSentence, makeSituations } from '../app/js/sentences.js';
import * as store from '../app/js/store.js';

const at = (month, date, hour = 10, minute = 0) => new Date(2027, month - 1, date, hour, minute).getTime();
const card = (id, extra = {}) => ({ id, groupId: 'g', pt: `palavra ${id}`, de: `Wort ${id}`, media: null, hint: false, level: 1, due: 0, ...extra });
// Wie ein alter Lernstand: ohne profile, plan, notes und sentences.
const base = (count = 6) => ({
  version: 1, groups: [{ id: 'g', name: 'Essen' }], cards: Array.from({ length: count }, (_, i) => card(`k${i}`)), log: [],
});

const WHY = 'Geheimwort-Warum: Besuche bei Freunden';
const WHO = 'Geheimwort-Wer: Gespräche beim Essen';
const questions = (extra = {}) => ({ why: WHY, who: WHO, minutes: 10, self: 'A1', ...extra });

let calls = 0;
const call = (name, args) => ({ type: 'function_call', namespace: 'trainer', name, call_id: `c${calls += 1}`, arguments: JSON.stringify(args) });
function model(...outputs) {
  const requests = [];
  const ask = async (request, signal) => {
    signal?.throwIfAborted();
    requests.push(structuredClone(request));
    const output = outputs[requests.length - 1] ?? outputs.at(-1);
    if (output instanceof Error) throw output;
    return Array.isArray(output) ? output : [output];
  };
  const data = (i = requests.length - 1) => JSON.parse(requests[i].input[0].content);
  return { ask, requests, data };
}

const item = (kind, n) => ({ kind, task: `Aufgabe ${n}`, pt: `texto ${n}` });
const items = (kinds, n = 0) => kinds.map((kind, i) => item(kind, n + i));
const first = (tasks = items(BLOCKS[0])) => call('aufgaben', { tasks });
// Je Aufgabe des Blocks ein Feld, die Nummern laufen ueber den ganzen Test.
const rate = (number, value = 'richtig') => {
  const before = BLOCKS.slice(0, number - 1).flat().length;
  return Object.fromEntries(BLOCKS[number - 1].map((_, i) => [`aufgabe_${before + i + 1}`, value]));
};
const block = (number, level, extra = {}) => call('block', {
  ratings: rate(number), level, tasks: items(BLOCKS[number], 10 * number), ...extra,
});
const words = (week, count = 8) => Array.from({ length: count }, (_, i) => ({ pt: `a novidade ${week}x${i}`, de: `Neues ${week}-${i}` }));
const weeks = (change = (w) => w) => [1, 2, 3, 4].map((n) => change({ title: `Woche ${n}`, goal: 'Ein Ziel.', grammar: 'Ein Punkt.', words: words(n) }, n));
const outcome = (level = 'A2', extra = {}) => call('einstufung', {
  level, sure: 'ungefähr', reason: 'Du verstehst einfache Sätze.', strengths: ['Essen'], gaps: ['Vergangenheit'], weeks: weeks(), ...extra,
});
const answersFor = (test) => test.tasks.map((t, i) => ({ text: `resposta ${i}` }));

async function run(ask, q = questions(), cards = base().cards) {
  const placement = createPlacement(ask, readQuestions(q), cards);
  for (let i = 0; i < 4; i += 1) {
    await placement.step();
    if (placement.result) break;
    placement.answer(answersFor(placement));
  }
  return placement;
}

test('Ganzer Kurztest: 4, 3 und 3 Aufgaben, vier Anfragen, Ergebnis mit vier Wochen', async () => {
  const state = base();
  const before = structuredClone(state);
  const { ask, requests, data } = model(first(), block(1, 'A2'), block(2, 'A2'), outcome('B1'));
  const placement = createPlacement(ask, readQuestions(questions()), state.cards);
  const sizes = [];
  while (!placement.result) {
    await placement.step();
    if (placement.result) break;
    sizes.push([placement.level, placement.before, placement.tasks.length]);
    placement.answer(placement.tasks.map((t, i) => (i ? { text: ' sim ' } : { unknown: true })));
    assert.deepEqual(placement.tasks, []);
  }
  assert.deepEqual(sizes, [['A1', 0, 4], ['A2', 4, 3], ['A2', 7, 3]]);
  assert.equal(TASKS, 10);
  assert.deepEqual(requests.map((r) => r.tools.map((t) => t.name)), [['aufgaben'], ['block'], ['block'], ['einstufung']]);
  assert.deepEqual(data(0), { angaben: { warum: WHY, fuer_wen: WHO, minuten_am_tag: 10, eigene_einschaetzung: 'A1' }, stufe: 'A1', arten: BLOCKS[0] });
  // Die Bewertung des ersten Blocks und der naechste Block kommen aus derselben Anfrage.
  assert.deepEqual(data(1).erlaubte_stufen, ['A0', 'A1', 'A2']);
  assert.deepEqual(data(1).bisher[0].aufgaben.slice(0, 2), [
    { nr: 1, art: 'verstehen', pt: 'texto 0', weiss_nicht: true }, { nr: 2, art: 'nennen', auftrag: 'Aufgabe 1', antwort: 'sim' },
  ]);
  assert.equal(data(3).bisher.length, 3);
  assert.deepEqual(data(3).bisher[0].aufgaben.map((a) => a.bewertung), ['richtig', 'richtig', 'richtig', 'richtig']);
  assert.deepEqual(data(3).karten, state.cards.map((c) => c.pt));
  assert.equal(placement.result.level, 'B1');
  assert.equal(placement.result.sure, false);
  assert.deepEqual(placement.result.weeks.map((w) => w.words.length), [8, 8, 8, 8]);
  assert.deepEqual(state, before); // keine Karte, kein Termin, kein Protokoll
  await placement.step();
  assert.equal(requests.length, 4);
});

test('Freitext steht nur in den Daten, der Skill ist die Anweisung', async () => {
  const { ask, requests } = model(first(), block(1, 'A1'), block(2, 'A1'), outcome('A1'));
  await run(ask);
  for (const request of requests) {
    assert.ok(request.instructions.startsWith(SKILL));
    assert.doesNotMatch(request.instructions, /Geheimwort|resposta/);
    assert.match(request.input[0].content, /Geheimwort-Warum/);
  }
  const long = readQuestions(questions({ why: ` ${'x'.repeat(500)} `, who: 'y'.repeat(500) }));
  assert.deepEqual([long.why.length, long.who.length], [MAX_FREE, MAX_FREE]);
  assert.equal(readQuestions(questions({ who: '  ' })).who, '');
  for (const bad of [{ why: ' ' }, { minutes: 7 }, { minutes: '10' }, { self: 'C1' }, { self: '' }]) {
    assert.throws(() => readQuestions(questions(bad)), /Bitte/, JSON.stringify(bad));
  }
});

test('Antworten: Hoechstlaenge, leer zaehlt wie "Weiss ich nicht", falsche Anzahl geht nicht', async () => {
  const { ask, data } = model(first(), block(1, 'A1'));
  const placement = createPlacement(ask, readQuestions(questions()));
  assert.throws(() => placement.answer([]));
  await placement.step();
  assert.throws(() => placement.answer([{ text: 'a' }]));
  placement.answer([{ text: 'x'.repeat(1000) }, { text: '  ' }, { text: 'egal', unknown: true }, { text: 'ok' }]);
  assert.throws(() => placement.answer([1, 2, 3, 4]));
  await placement.step();
  const sent = data().bisher[0].aufgaben;
  assert.equal(sent[0].antwort.length, MAX_ANSWER);
  assert.deepEqual([sent[1].weiss_nicht, sent[2].weiss_nicht, sent[2].antwort, sent[3].antwort], [true, true, undefined, 'ok']);
});

test('Niveau: je Block hoechstens eine Stufe, auch beim Ergebnis', async () => {
  assert.deepEqual(neighbours('A0'), ['A0', 'A1']);
  assert.deepEqual(neighbours('A2'), ['A1', 'A2', 'B1']);
  assert.deepEqual(neighbours('B2'), ['B1', 'B2']);
  // Das Modell will von A1 nach B2, dann nach A0 und am Ende nach B2.
  const { ask, requests } = model(first(), block(1, 'B2'), block(2, 'A0'), outcome('B2'));
  const placement = createPlacement(ask, readQuestions(questions()));
  const levels = [];
  while (!placement.result) {
    await placement.step();
    if (placement.result) break;
    levels.push(placement.level);
    placement.answer(answersFor(placement));
  }
  assert.deepEqual(levels, ['A1', 'A2', 'A1']);
  assert.equal(placement.result.level, 'A2');
  assert.deepEqual(requests[1].tools[0].parameters.properties.level.enum, ['A0', 'A1', 'A2']);
  assert.deepEqual(requests[3].tools[0].parameters.properties.level.enum, ['A0', 'A1', 'A2']);
  // "Noch nichts" beginnt auf A0.
  const zero = model(first());
  const beginner = createPlacement(zero.ask, readQuestions(questions({ self: 'A0' })));
  await beginner.step();
  assert.equal(zero.data(0).stufe, 'A0');
});

test('Unbrauchbare Bloecke: unbekanntes Niveau, fehlende Felder, zu wenig; zu viele Aufgaben fallen weg', async () => {
  const many = model(first([...items(BLOCKS[0]), ...items(BLOCKS[0], 20)]));
  const placement = createPlacement(many.ask, readQuestions(questions()));
  await placement.step();
  assert.deepEqual(placement.tasks.map((t) => t.kind), BLOCKS[0]);
  // Felder, die zur Art nicht gehoeren, werden nie gezeigt: keine Loesung unter "nennen" oder "satz".
  assert.deepEqual(placement.tasks.map((t) => [Boolean(t.task), Boolean(t.pt)]), [[false, true], [true, false], [true, false], [true, true]]);

  for (const reply of [
    first(items(BLOCKS[0]).slice(1)),
    first(items(['verstehen', 'verstehen', 'verstehen', 'verstehen'])),
    first(items(BLOCKS[0]).map((t) => ({ ...t, pt: '' }))),
    first(items(BLOCKS[0]).map((t) => ({ ...t, task: undefined }))),
    first('keine Liste'),
    call('aufgaben', {}),
    call('plan', { tasks: items(BLOCKS[0]) }),
  ]) {
    const bad = model(reply);
    await assert.rejects(createPlacement(bad.ask, readQuestions(questions())).step(), /keine brauchbare Antwort/);
    assert.equal(bad.requests.length, 2);
  }

  for (const reply of [
    block(1, 'C1'),
    block(1, undefined),
    block(1, 'A1', { ratings: { aufgabe_1: 'richtig' } }),
    block(1, 'A1', { ratings: { ...rate(1), aufgabe_4: 'super' } }),
    block(1, 'A1', { ratings: ['richtig', 'richtig', 'richtig', 'richtig'] }),
    block(1, 'A1', { ratings: undefined }),
    block(1, 'A1', { tasks: [] }),
  ]) {
    const bad = model(first(), reply);
    const test2 = createPlacement(bad.ask, readQuestions(questions()));
    await test2.step();
    test2.answer(answersFor(test2));
    await assert.rejects(test2.step(), /keine brauchbare Antwort/);
  }
});

// Das echte Modell gab fuer den zweiten Block mit drei Aufgaben oft vier Bewertungen, die Einstufung brach dann ab.
test('Bewertungen haengen an der Nummer der Aufgabe, eine zu viel stoert nicht', async () => {
  const extra = { ratings: { ...rate(2, 'falsch'), aufgabe_6: 'teilweise', aufgabe_8: 'richtig' } };
  const { ask, requests, data } = model(first(), block(1, 'A1'), block(2, 'A1', extra), outcome('A1'));
  const placement = await run(ask);
  assert.equal(requests.length, 4); // keine Antwort verworfen
  assert.ok(placement.result);
  const fields = (i) => Object.keys(requests[i].tools[0].parameters.properties.ratings.properties);
  assert.deepEqual(fields(1), ['aufgabe_1', 'aufgabe_2', 'aufgabe_3', 'aufgabe_4']);
  assert.deepEqual(fields(2), ['aufgabe_5', 'aufgabe_6', 'aufgabe_7']);
  assert.deepEqual(requests[2].tools[0].parameters.properties.ratings.required, fields(2));
  const sent = data(3).bisher.map((b) => b.aufgaben.map((a) => [a.nr, a.bewertung]));
  assert.deepEqual(sent[1], [[5, 'falsch'], [6, 'teilweise'], [7, 'falsch']]);
  assert.deepEqual(sent[2].map(([nr]) => nr), [8, 9, 10]);
});

test('Ergebnis: Felder geprueft, Listen begrenzt, Woerter ohne vorhandene und doppelte', async () => {
  for (const reply of [
    outcome('C2'),
    outcome('A2', { sure: 'vielleicht' }),
    outcome('A2', { reason: '' }),
    outcome('A2', { strengths: 'Essen' }),
    outcome('A2', { weeks: weeks().slice(1) }),
    outcome('A2', { weeks: weeks((w) => ({ ...w, grammar: '' })) }),
    outcome('A2', { weeks: weeks((w, n) => (n === 2 ? { ...w, words: words(2, 4) } : w)) }),
    // Acht Woerter, aber alle aus Woche 1: fuer Woche 2 bleiben keine.
    outcome('A2', { weeks: weeks((w) => ({ ...w, words: words(1) })) }),
  ]) {
    const { ask } = model(first(), block(1, 'A1'), block(2, 'A1'), reply);
    await assert.rejects(run(ask), /keine brauchbare Antwort/, reply.arguments.slice(0, 200));
  }

  const cards = [card('x', { pt: 'a novidade 1x0' }), card('y', { pt: 'A Novidade 1x1!' })];
  const many = weeks((w, n) => ({ ...w, words: words(n, 12) }));
  many.push({ ...many[0], title: 'Woche 5' });
  const { ask } = model(first(), block(1, 'A1'), block(2, 'A1'),
    outcome('A1', { strengths: ['a', 'b', 'c', 'd'], gaps: [], weeks: many }));
  const { result } = await run(ask, questions(), cards);
  assert.deepEqual(result.strengths, ['a', 'b', 'c']);
  assert.deepEqual(result.gaps, []);
  assert.equal(result.weeks.length, 4);
  assert.deepEqual(result.weeks[0].words.map((w) => w.pt), words(1, 10).slice(2).map((w) => w.pt));
});

test('Ergebnis: Ein schlechtes Wort, ein leerer oder zu langer Stichpunkt kostet nicht den ganzen Plan', async () => {
  const long = 'x'.repeat(200);
  const { ask, requests } = model(first(), block(1, 'A1'), block(2, 'A1'), outcome('A2', {
    strengths: ['', long], weeks: weeks((w, n) => ({ ...w, title: long, words: [{ pt: '', de: 'x' }, ...words(n, 6)] })),
  }));
  const { result } = await run(ask);
  assert.equal(requests.length, 4);
  assert.deepEqual(result.strengths, [`${'x'.repeat(149)}…`]);
  assert.equal(result.weeks[0].title.length, 80);
  assert.equal(result.weeks[0].words.length, 6);
});

test('Ergebnis: Das Modell kennt alle Karten, auch bei vielen', async () => {
  const cards = Array.from({ length: 1500 }, (_, i) => card(`c${i}`, { pt: `o termo ${i}` }));
  const { ask, data } = model(first(), block(1, 'A1'), block(2, 'A1'), outcome('A1'));
  await run(ask, questions(), cards);
  assert.equal(data(3).karten.length, 1500);
});

test('Fehler und Abbruch: nichts geht verloren, "Nochmal versuchen" fragt dasselbe noch einmal', async () => {
  const { ask, requests } = model(first(), new Error('Netz weg'), block(1, 'A2'), block(2, 'A2'), call('einstufung', {}), call('einstufung', {}), outcome());
  const placement = createPlacement(ask, readQuestions(questions()));
  await placement.step();
  placement.answer(answersFor(placement));
  await assert.rejects(placement.step(), /Netz weg/);
  assert.equal(placement.blocks, 1);
  await placement.step();
  assert.equal(requests[2].input[0].content, requests[1].input[0].content);
  placement.answer(answersFor(placement));
  await placement.step();
  placement.answer(answersFor(placement));
  await assert.rejects(placement.step(), /keine brauchbare Antwort/);
  assert.equal(placement.result, null);
  await placement.step();
  assert.equal(placement.result.level, 'A2');

  const stopped = model(first());
  const abort = new AbortController();
  abort.abort();
  const gone = createPlacement(stopped.ask, readQuestions(questions()));
  await assert.rejects(gone.step(abort.signal), { name: 'AbortError' });
  assert.deepEqual([stopped.requests.length, gone.tasks.length], [0, 0]);
});

const answers = () => readQuestions(questions());
const profile = (start = at(1, 5), extra = {}) => ({
  ...testProfile(answers(), {
    level: 'A2', sure: true, reason: 'Weil.', strengths: ['a'], gaps: ['b'],
    weeks: weeks().map((w) => ({ ...w, words: w.words.slice(0, 5) })),
  }, start),
  ...extra,
});

test('Profil aus Test und aus eigener Einschaetzung', () => {
  const tested = profile();
  assert.deepEqual([tested.t, tested.by, tested.level, tested.plan.start, tested.plan.weeks.length], [at(1, 5), 'test', 'A2', '2027-01-05', 4]);
  assert.deepEqual(tested.answers, { why: WHY, who: WHO, minutes: 10, self: 'A1' });
  assert.deepEqual(selfProfile(answers(), 7), { t: 7, level: 'A1', by: 'selbst', answers: answers(), strengths: [], gaps: [], plan: null });
});

test('Speichern: ein inzwischen gespeichertes Profil wird nicht stillschweigend ersetzt', () => {
  const state = base();
  const mine = profile();
  assert.equal(commands.saveProfile.run(state, { profile: mine, seen: null }), true);
  assert.deepEqual(state.profile, mine);
  // Dieses Geraet hatte beim Start noch keines gesehen.
  assert.equal(commands.saveProfile.run(state, { profile: profile(at(1, 9)), seen: null }), false);
  assert.deepEqual(state.profile, mine);
  // Auch eine Niveauaenderung woanders zaehlt.
  commands.setLevel.run(state, { level: 'B1' });
  assert.equal(commands.saveProfile.run(state, { profile: profile(at(1, 9)), seen: mine }), false);
  assert.equal(commands.saveProfile.run(state, { profile: profile(at(1, 9)), seen: structuredClone(state.profile) }), true);
  assert.equal(state.profile.t, at(1, 9));
  assert.deepEqual([state.cards, state.log], [base().cards, []]);
});

test('Gleichzeitig am anderen Geraet (409): das zuerst gespeicherte Profil bleibt', async () => {
  const theirs = profile(at(1, 4));
  let conflicts = 1;
  store.use({
    save: async () => {
      if (conflicts) { conflicts -= 1; throw Object.assign(new Error('409'), { status: 409 }); }
    },
    load: async () => ({ ...base(), profile: theirs }),
  }, base());
  const saved = await store.update((draft) => commands.saveProfile.run(draft, { profile: profile(), seen: null }));
  assert.equal(saved, false);
  assert.deepEqual(store.state.profile, theirs);
});

test('Niveau aendern: Herkunft selbst, Plan, Staerken und Luecken bleiben, Begruendung entfaellt', () => {
  const state = { ...base(), profile: profile() };
  commands.setLevel.run(state, { level: 'A2' });
  assert.equal(state.profile.by, 'test'); // dasselbe Niveau aendert nichts
  commands.setLevel.run(state, { level: 'B1' });
  const { reason, sure, ...rest } = profile();
  assert.deepEqual(state.profile, { ...rest, level: 'B1', by: 'selbst' });
  assert.throws(() => commands.setLevel.run(state, { level: 'C1' }), /Niveau/);
  assert.throws(() => commands.setLevel.run(base(), { level: 'A1' }), /keine Einstufung/);
});

test('Laufende Woche: Tag 1, 7, 8, 28 und 29, ueber die Sommerzeit', () => {
  const plan = profile(at(1, 5, 23, 59));
  for (const [date, number] of [[5, 1], [11, 1], [12, 2], [18, 2], [19, 3], [26, 4]]) {
    assert.equal(currentWeek(plan, at(1, date, 0, 1)).number, number, `${date}.1.`);
  }
  assert.equal(currentWeek(plan, at(2, 1, 23, 59)).title, 'Woche 4'); // Tag 28
  assert.deepEqual([planDay(plan, at(2, 1)), planOver(plan, at(2, 1))], [28, false]);
  assert.deepEqual([planDay(plan, at(2, 2, 0, 0)), currentWeek(plan, at(2, 2)), planOver(plan, at(2, 2))], [29, null, true]);
  assert.equal(currentWeek(plan, at(1, 4)).number, 1); // Uhr eines Geraets geht nach

  // Sommerzeit beginnt am 28.3., endet am 31.10.: trotzdem ist der achte Kalendertag Tag 8.
  for (const [month, date] of [[3, 24], [10, 27]]) {
    const spring = profile(at(month, date, 0, 30));
    const eighth = new Date(2027, month - 1, date + 7, 0, 5).getTime();
    assert.deepEqual([planDay(spring, eighth), currentWeek(spring, eighth).number], [8, 2]);
    assert.equal(planDay(spring, eighth - 10 * 60_000), 7);
  }

  for (const none of [undefined, selfProfile(answers(), 1)]) {
    assert.deepEqual([planDay(none, at(3, 1)), currentWeek(none, at(3, 1)), planOver(none, at(3, 1))], [0, null, false]);
  }
});

test('Tagesrunde hoechstens 8 bei 5 Minuten, 12 bei 10, sonst 20', async () => {
  const minutes = (m) => ({ answers: { minutes: m } });
  assert.deepEqual([undefined, minutes(5), minutes(10), minutes(20), minutes(30)].map((p) => maxRound(p, MAX_PLAN)), [20, 8, 12, 20, 20]);
  for (const [m, most] of [[5, 8], [10, 12], [20, 20]]) {
    const state = { ...base(30), profile: { level: 'A1', answers: { minutes: m, why: 'x' }, plan: null } };
    const ids = (n) => call('plan', { title: 'x', reason: 'y', cardIds: state.cards.slice(0, n).map((c) => c.id) });
    const fits = model(ids(most));
    assert.equal((await makePlan(fits.ask, state, at(1, 5))).cardIds.length, most);
    assert.match(fits.requests[0].instructions, new RegExp(`5 bis ${most} ids`));
    assert.equal((await makePlan(model(ids(most + 1)).ask, state, at(1, 5))).cardIds.length, most); // zu viel faellt weg
  }
});

const situations = call('situations', {
  situations: [1, 2, 3, 4, 5].map((n) => ({ task: `Aufgabe ${n}`, words: [{ pt: 'o sol', de: 'die Sonne' }, { pt: 'o mar', de: 'das Meer' }] })),
});
const plan = call('plan', { title: 'x', reason: 'y', cardIds: ['k0', 'k1', 'k2', 'k3', 'k4'] });
const review = call('review', { summary: 'Gut.', entries: [], cards: [], dates: [] });
const given = [{ id: 'k0', de: 'Wort k0', pt: 'palavra k0', answer: 'x', correct: false }];

// Die drei Anfragen, die das Profil mitbekommen.
async function requests(state) {
  const { ask, requests: made, data } = model(plan, review, situations);
  await makePlan(ask, state, at(1, 13));
  await reviewRound(ask, state, given, undefined, at(1, 13));
  await makeSituations(ask, state, null, undefined, at(1, 13));
  return made.map((request, i) => ({ instructions: request.instructions, data: data(i) }));
}

test('Ohne Profil bleiben die Anfragen wie bisher', async () => {
  for (const { instructions, data } of await requests(base())) {
    assert.match(instructions, /bei seinen Schwiegereltern/);
    assert.doesNotMatch(instructions, /profil|Wofür er lernt/);
    assert.ok(!('profil' in data));
  }
  assert.equal(profileData(undefined, at(1, 5)), undefined);
});

test('Mit Profil: Niveau, Lernzweck und laufende Woche als Daten, nie in den Anweisungen', async () => {
  const state = { ...base(), profile: profile() };
  for (const { instructions, data } of await requests(state)) {
    assert.doesNotMatch(instructions, /Schwiegereltern|Geheimwort|Woche 2|novidade/);
    assert.match(instructions, /Wofür er lernt, steht in den Daten/);
    assert.equal(data.profil.niveau, 'A2');
    assert.equal(data.profil.warum, WHY);
    assert.equal(data.profil.fuer_wen, WHO);
    assert.deepEqual([data.profil.woche.nummer, data.profil.woche.titel, data.profil.woche.woerter.length], [2, 'Woche 2', 5]);
  }
  assert.ok(!('woche' in JSON.parse(JSON.stringify(profileData(state.profile, at(3, 1))))));
  // Die Pruefung eines Satzes bleibt unveraendert, sie wird mit dem Satztest gemessen.
  const judged = model(call('feedback', { understandable: true, correct: true, improved: 'Sim.', errors: [], tip: 't' }));
  await checkSentence(judged.ask, { task: 't', answer: 'sim' });
  assert.match(judged.requests[0].instructions, /Gespräche in der Familie/);
  assert.doesNotMatch(judged.requests[0].input[0].content, /profil/);
});

test('Agent: getProfile liest, startPlacement startet, Niveau und Plan aendert er nicht', async () => {
  assert.deepEqual([tools.saveProfile, tools.setLevel], [undefined, undefined]);
  assert.ok(!toolList().some((tool) => ['saveProfile', 'setLevel', 'submitAnswer'].includes(tool.name)));
  const state = { ...base(), profile: profile(Date.now()) };
  const before = structuredClone(state);
  const rounds = [
    [call('getProfile', {}), call('setLevel', { level: 'B2' }), call('startPlacement', {})],
    [{ type: 'message', content: [] }],
  ];
  const seen = [];
  const agent = createAgent({
    ask: async (request) => { seen.push(structuredClone(request)); return rounds[seen.length - 1]; },
    getState: () => state,
    update: async () => assert.fail('nichts zu speichern'),
  });
  const result = await agent.send('Wie gut bin ich?');
  assert.doesNotMatch(seen[0].instructions, /Geheimwort/);
  const [read, set, started] = seen[1].input.filter((i) => i.type === 'function_call_output').map((i) => JSON.parse(i.output));
  assert.deepEqual([read.profil.niveau, read.profil.warum, read.profil.woche.nummer], ['A2', WHY, 1]);
  assert.match(set.error, /Unbekanntes Werkzeug/);
  assert.deepEqual(started, { ok: true });
  assert.deepEqual([result.placement, result.sentences, result.text], [true, null, 'Erledigt.']);
  assert.deepEqual(state, before);
  assert.deepEqual(commands.getProfile.run(base()), { profil: null });
});

test('Offline: alles, was die App ohne Assistenten laedt, steht in SHELL', () => {
  const app = new URL('../app/', import.meta.url);
  const shell = readFileSync(new URL('sw.js', app), 'utf8').match(/const SHELL = \[([^\]]*)\]/)[1].match(/[^'\s,]+\.js/g);
  const offline = new Set(['js/app.js', 'js/placement-view.js']);
  for (const file of offline) {
    assert.ok(existsSync(new URL(file, app)), file);
    for (const [, name] of readFileSync(new URL(file, app), 'utf8').matchAll(/^import [^;]*?from '\.\/([\w-]+\.js)';/gm)) {
      offline.add(`js/${name}`);
    }
  }
  assert.deepEqual([...offline].filter((file) => !shell.includes(file)), []);
  assert.ok(!offline.has('js/placement.js') && !offline.has('js/ask.js'));
  assert.equal(LEVELS.length, 5);
});
