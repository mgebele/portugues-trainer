import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createAgent, toolList, tools } from '../app/js/agent.js';
import { commands } from '../app/js/commands.js';
import { headline, reportText, runTest, SAMPLES } from '../app/js/satztest.js';
import { checkSentence, createRound, makeSituations, plain, sameSentence } from '../app/js/sentences.js';
import * as store from '../app/js/store.js';
import { createStand } from '../tools/coach/stand.mjs';

const base = () => ({
  version: 1,
  groups: [{ id: 'g', name: 'Essen' }],
  cards: [{ id: 'a', groupId: 'g', pt: 'a maçã', de: 'der Apfel', media: null, hint: false, level: 2, due: 5 }],
  log: [],
});

let calls = 0;
const call = (name, args) => ({ type: 'function_call', namespace: 'trainer', name, call_id: `c${calls += 1}`, arguments: JSON.stringify(args) });
const situations = {
  situations: [1, 2, 3, 4, 5].map((n) => ({ task: `Aufgabe ${n}`, words: [{ pt: 'o sol', de: 'die Sonne' }, { pt: 'o mar', de: 'das Meer' }] })),
};
const mistake = { found: 'o lua', right: 'a lua', why: 'Mond ist weiblich.', thinking: 'Aus dem Deutschen übertragen.' };
const feedback = (improved, errors = [], extra = {}) => ({ understandable: true, correct: !errors.length, improved, errors, tip: 'Merk dir das.', ...extra });
const good = (improved) => call('feedback', feedback(improved));
const bad = (improved) => call('feedback', feedback(improved, [mistake]));

// Attrappe: jede Anfrage bekommt die naechste Ausgabe, die letzte gilt weiter.
function model(...outputs) {
  const requests = [];
  const ask = async (request, signal) => {
    signal?.throwIfAborted();
    requests.push(structuredClone(request));
    const output = outputs[requests.length - 1] ?? outputs.at(-1);
    return Array.isArray(output) ? output : [output];
  };
  return { ask, requests };
}

test('Runde mit fuenf Situationen laeuft durch, ein falscher Satz kommt wieder', async () => {
  const state = { ...base(), sentences: [{ situation: 'Alte Aufgabe', answer: 'o lua', improved: 'A lua.', correct: false }] };
  const { ask, requests } = model(call('situations', situations), bad('A lua.'), good('Um.'), good('Dois.'), good('Três.'), good('Quatro.'), good('A lua.'));
  const round = createRound(await makeSituations(ask, state, 'Strand'));
  assert.equal(round.total, 5);
  // Karten, fruehere Fehler und Thema gehen als Daten mit, genau ein Werkzeug.
  assert.deepEqual(JSON.parse(requests[0].input[0].content), {
    thema: 'Strand', karten: ['a maçã - der Apfel'], fehler: [{ aufgabe: 'Alte Aufgabe', satz: 'o lua', verbessert: 'A lua.' }], schon_gestellt: ['Alte Aufgabe'],
  });
  assert.deepEqual(requests.map((r) => r.tools.map((t) => t.name)), [['situations']]);

  const asked = [];
  while (round.current) {
    asked.push(round.current.task);
    round.judged(await checkSentence(ask, { task: round.current.task, answer: 'o lua' }));
    round.next();
  }
  assert.deepEqual(asked, ['Aufgabe 1', 'Aufgabe 2', 'Aufgabe 3', 'Aufgabe 4', 'Aufgabe 5', 'Aufgabe 1']);
  assert.deepEqual(requests.at(-1).tools.map((t) => t.name), ['feedback']);
  assert.deepEqual(round.summary(), { total: 5, solved: 5, firstTry: 4, missed: [{ task: 'Aufgabe 1', improved: 'A lua.' }] });
});

test('Beenden mitten in der Runde: die Zusammenfassung zaehlt nur richtige Saetze', () => {
  const round = createRound(situations.situations);
  round.judged({ correct: false, improved: 'x' });
  round.judged({ correct: true, improved: 'y' }); // "Nochmal versuchen", noch ohne "Weiter"
  assert.deepEqual(round.summary(), { total: 5, solved: 1, firstTry: 0, missed: [{ task: 'Aufgabe 1', improved: 'y' }] });
  round.next();
  round.judged({ correct: false, improved: 'z' });
  assert.equal(round.summary().solved, 1);
  assert.equal(round.done, 1);
});

test('Nur Akzente, Grossschreibung oder Satzzeichen anders: richtig, auch wenn das Modell "falsch" sagt', async () => {
  const accent = { found: 'voce', right: 'Você', why: 'Akzent fehlt.', thinking: 'Vergessen.' };
  for (const reply of [feedback('Você está aí?', [accent]), feedback('Você está aí?', [], { correct: false, understandable: false })]) {
    const { ask, requests } = model(call('feedback', reply));
    assert.deepEqual(await checkSentence(ask, { task: 't', answer: 'voce esta ai' }),
      { understandable: true, correct: true, improved: 'Você está aí?', errors: [], tip: 'Merk dir das.' });
    assert.equal(requests.length, 1);
  }
  // Neben echten Fehlern fallen reine Akzentfehler weg.
  const { ask } = model(call('feedback', feedback('Você viu a lua?', [accent, mistake])));
  assert.deepEqual((await checkSentence(ask, { task: 't', answer: 'voce viu o lua' })).errors, [mistake]);
});

test('Ein falscher Artikel am Satzanfang bleibt ein Fehler', async () => {
  assert.equal(sameSentence('O lua está linda', 'A lua está linda.'), false);
  assert.equal(sameSentence('Lua está linda', 'A lua está linda.'), false);
  assert.equal(plain('  A LUA, está   linda! '), 'a lua esta linda');
  const { ask } = model(bad('A lua está linda.'));
  const result = await checkSentence(ask, { task: 't', answer: 'o lua esta linda' });
  assert.equal(result.correct, false);
  assert.deepEqual(result.errors, [mistake]);
});

test('Ungueltige oder widerspruechliche Antwort: einmal neu fragen, dann verstaendlich melden', async () => {
  const wrongReplies = [
    [{ type: 'message', content: [{ type: 'output_text', text: 'Der Satz ist gut.' }] }],
    { ...good('A lua.'), namespace: 'fremd' },
    call('situations', situations),
    { ...good('A lua.'), arguments: '{kaputt' },
    { ...good('A lua.'), arguments: 'null' },
    call('feedback', feedback('A lua.', [mistake], { correct: true })), // richtig, aber mit Fehlern
    call('feedback', feedback('o lua', [], { correct: false })), // falsch, ohne Fehler und ohne Aenderung
    call('feedback', feedback('O lua.', [mistake])), // echter Fehler gemeldet, aber nicht verbessert: nie als richtig zeigen
    call('feedback', feedback('A lua.', [], { correct: false })), // falsch, ohne Erklaerung
    call('feedback', feedback('A lua.', [], { understandable: false })),
    call('feedback', feedback('A lua.', [{ ...mistake, why: ' ' }])),
    call('feedback', feedback('A lua.', [{ ...mistake, found: undefined }])),
    call('feedback', feedback('')),
    call('feedback', feedback('A lua.', [], { tip: '' })),
    call('feedback', feedback('A lua.', [], { correct: 'ja' })),
    call('feedback', { ...feedback('A lua.'), errors: null }),
  ];
  for (const reply of wrongReplies) {
    const { ask, requests } = model(reply);
    await assert.rejects(checkSentence(ask, { task: 't', answer: 'o lua' }), /keine brauchbare Antwort/, JSON.stringify(reply));
    assert.equal(requests.length, 2);
    const second = model(reply, good('O lua.'));
    assert.equal((await checkSentence(second.ask, { task: 't', answer: 'o lua' })).correct, true);
    assert.equal(second.requests.length, 2);
  }
  for (const reply of [
    { situations: situations.situations.slice(1) },
    { situations: [...situations.situations.slice(1), { task: '', words: situations.situations[0].words }] },
    { situations: [...situations.situations.slice(1), { task: 'x', words: [] }] },
    { situations: 'fünf' },
  ]) {
    const { ask, requests } = model(call('situations', reply));
    await assert.rejects(makeSituations(ask, base()), /keine brauchbare Antwort/);
    assert.equal(requests.length, 2);
  }
});

test('Netzfehler und Abbruch gehen direkt weiter, ohne zweite Anfrage', async () => {
  let asked = 0;
  await assert.rejects(checkSentence(async () => { asked += 1; throw new Error('Netz weg'); }, { task: 't', answer: 'o lua' }), /Netz weg/);
  const abort = new AbortController();
  await assert.rejects(checkSentence(async () => { asked += 1; abort.abort(); return [good('O lua.')]; }, { task: 't', answer: 'o lua' }, abort.signal), { name: 'AbortError' });
  assert.equal(asked, 2);
});

const entry = { situation: 'Aufgabe 1', answer: 'o lua', ...feedback('A lua.', [mistake]) };

test('Saetze: alter Lernstand ohne sentences geht, Level und Faelligkeit bleiben', () => {
  const state = base();
  assert.deepEqual(commands.getSentences.run(state), []);
  commands.logSentence.run(state, entry, 1);
  commands.logSentence.run(state, { ...entry, situation: 'Aufgabe 2' }, 2);
  assert.deepEqual(state.sentences[0], { t: 1, ...entry });
  assert.deepEqual(commands.getSentences.run(state, { limit: 1 }).map((s) => s.situation), ['Aufgabe 2']);
  assert.deepEqual({ cards: state.cards, log: state.log, groups: state.groups }, { cards: base().cards, log: [], groups: base().groups });
});

test('Sichern, Wiederherstellen und der gemeinsame Stand behalten die Saetze', async (t) => {
  let saved;
  store.use({ save: async (next) => { saved = next; } }, base());
  await store.update((draft) => commands.logSentence.run(draft, entry, 1));
  assert.deepEqual(saved.sentences, [{ t: 1, ...entry }]);
  const { state } = await store.readBackup(await store.exportBackup());
  assert.deepEqual(state, saved);

  const dir = await mkdtemp(path.join(tmpdir(), 'saetze-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const stand = createStand({ dir, now: Date.now });
  await stand.save({ state: saved });
  assert.deepEqual((await stand.load()).state, saved);
});

test('Agent: getSentences liest, Eintragen ist kein Werkzeug, startSentences startet eine Runde', async () => {
  assert.equal(tools.logSentence, undefined);
  assert.ok(!toolList().some((tool) => tool.name === 'logSentence'));
  const state = base();
  commands.logSentence.run(state, entry, 1798400000000);
  const before = structuredClone(state);
  const rounds = [
    [call('getSentences', { limit: null }), call('logSentence', entry), call('startSentences', { topic: 'Strand' })],
    [{ type: 'message', content: [{ type: 'output_text', text: 'Los.' }] }],
  ];
  const seen = [];
  const agent = createAgent({
    ask: async (request) => { seen.push(structuredClone(request)); return rounds[seen.length - 1]; },
    getState: () => state,
    update: async () => assert.fail('nichts zu speichern'),
  });
  const result = await agent.send('Übe Sätze mit mir.');
  const [read, logged, started] = seen[1].input.filter((i) => i.type === 'function_call_output').map((i) => JSON.parse(i.output));
  assert.equal(read[0].answer, 'o lua');
  assert.deepEqual(read[0].errors, [mistake]);
  assert.match(read[0].t, /^2026-12-2\d \d\d:\d\d$/);
  assert.match(logged.error, /Unbekanntes Werkzeug/);
  assert.deepEqual(started, { ok: true });
  assert.deepEqual(result.sentences, { topic: 'Strand' });
  assert.equal(result.session, null);
  assert.deepEqual(state, before);
});

test('Satztest: zaehlt richtig, hoechstens vier gleichzeitig, speichert nichts', async () => {
  assert.deepEqual([SAMPLES.length, SAMPLES.filter((s) => s.correct).length], [20, 10]);
  let running = 0;
  let most = 0;
  const instructions = new Set();
  const ask = async ({ instructions: told, input }) => {
    instructions.add(told);
    most = Math.max(most, running += 1);
    await new Promise((resolve) => setTimeout(resolve, 2));
    running -= 1;
    const { satz } = JSON.parse(input[0].content);
    const index = SAMPLES.findIndex((s) => s.answer === satz);
    if (index === 2) throw new Error('Netz weg');
    if (index === 3) return []; // auch nach dem zweiten Mal unbrauchbar
    // Satz 0 und 10 beurteilt die Attrappe falsch, alle anderen richtig.
    const correct = [0, 10].includes(index) ? !SAMPLES[index].correct : SAMPLES[index].correct;
    return [correct ? good(satz) : bad('Outra frase.')];
  };
  let saves = 0;
  store.use({ save: async () => { saves += 1; } }, base());
  const progress = [];
  const report = await runTest(ask, { onProgress: (n) => progress.push(n) });
  assert.deepEqual([report.total, report.hits, report.failed], [20, 16, 2]);
  assert.equal(most, 4);
  assert.deepEqual(progress, SAMPLES.map((_, i) => i + 1));
  assert.deepEqual(report.results.slice(0, 4).map((r) => [r.answer, r.hit, Boolean(r.error)]), [
    [SAMPLES[0].answer, false, false], [SAMPLES[10].answer, false, false], [SAMPLES[2].answer, false, true], [SAMPLES[3].answer, false, true],
  ]);
  assert.equal(headline(report), '16 von 20 richtig beurteilt (Ziel: mindestens 18)');
  assert.match(reportText(report), /Falsch beurteilt: Du hast Durst[^]*Fehler: a lua statt o lua/);
  assert.equal(saves, 0);
  assert.deepEqual(store.state, base());

  // Die Anweisung darf keinen der Testsaetze verraten, sonst ist die Messung wertlos.
  assert.equal(instructions.size, 1);
  const told = plain([...instructions][0]);
  for (const { answer, expected } of SAMPLES) {
    for (const part of [answer, ...(expected ?? '').split(/[,/]/)]) {
      if (plain(part).includes(' ')) assert.ok(!told.includes(plain(part)), part);
    }
  }
});

test('Satztest: Bei erreichtem Limit oder nach Abmeldung ist sofort Schluss', async () => {
  for (const extra of [{ code: 'subscription_sharing_usage_limit_exceeded', status: 502 }, { status: 401 }]) {
    let asked = 0;
    const ask = async () => { asked += 1; throw Object.assign(new Error('Schluss'), extra); };
    await assert.rejects(runTest(ask), /Schluss/);
    assert.ok(asked <= 4, `${asked} Anfragen`);
  }
});
