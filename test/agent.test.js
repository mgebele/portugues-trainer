import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAgent, MAX_CARDS, MAX_STEPS, toolList, tools } from '../app/js/agent.js';
import { applyChanges, diff } from '../app/js/changes.js';
import { commands } from '../app/js/commands.js';

const base = () => ({
  version: 1,
  groups: [{ id: 'g', name: 'Essen' }],
  cards: [
    { id: 'a', groupId: 'g', pt: 'a maçã', de: 'der Apfel', media: { type: 'image', blobId: 'foto' }, hint: true, level: 2, due: 5 },
    { id: 'b', groupId: 'g', pt: 'o pão', de: 'das Brot', media: null, hint: false, level: 1, due: 0 },
  ],
  log: [{ t: 1798400000000, cardId: 'a', pt: 'a maçã', answer: 'manzana', correct: false, level: 1, due: true }],
});

const picture = (name) => ({ type: 'image', url: `https://upload.wikimedia.org/${name}.jpg`, credit: { author: 'X', license: 'CC0', source: 'https://commons.wikimedia.org/x' } });
const message = (text) => ({ type: 'message', role: 'assistant', phase: 'final_answer', content: [{ type: 'output_text', text }] });
const reasoning = { type: 'reasoning', encrypted_content: 'geheim' };
let calls = 0;
const call = (name, args = {}) => ({ type: 'function_call', namespace: 'trainer', name, call_id: `c${calls += 1}`, arguments: JSON.stringify(args) });

// Attrappe: jede Runde ist eine Ausgabe oder eine Funktion, die die bisherigen Ergebnisse bekommt.
function setup(rounds, { confirm = async () => true, state = base(), save = async () => {} } = {}) {
  const seen = { requests: [], steps: [], questions: [], saved: 0 };
  const agent = createAgent({
    async ask(request, signal) {
      signal.throwIfAborted();
      seen.requests.push(structuredClone(request));
      const results = request.input.filter((i) => i.type === 'function_call_output').map((i) => JSON.parse(i.output));
      const round = rounds[seen.requests.length - 1] ?? rounds.at(-1);
      return typeof round === 'function' ? round(results) : round;
    },
    findImages: async (terms) => terms.map((term) => ({ term, images: term === 'nichts' ? [] : [{ title: `${term}.jpg`, about: '', media: picture(term) }] })),
    findDrawings: async (words) => words.map((term) => ({ term, images: [{ title: term, about: '', media: picture(`zeichnung-${term}`) }] })),
    getState: () => state,
    // wie store.js: auf einer Kopie, die erst nach dem Speichern gilt
    update: async (action) => {
      const next = structuredClone(state);
      const result = action(next);
      await save(next);
      seen.saved += 1;
      Object.assign(state, next);
      return result;
    },
    confirm: async (question) => { seen.questions.push(question); return confirm(question); },
    onStep: (text) => seen.steps.push(text),
  });
  const results = () => seen.requests.at(-1).input.filter((i) => i.type === 'function_call_output').map((i) => JSON.parse(i.output));
  return { agent, state, seen, results };
}

const rio = [
  [reasoning, call('snapshot')],
  [call('addGroup', { name: 'Rio' }), call('searchImages', { terms: ['beach', 'nichts'] })],
  (results) => {
    const [, group, images] = results;
    return [
      call('saveCard', { id: null, groupId: group.id, pt: 'a praia', de: 'der Strand', hint: null, image: images[0].images[0].id, emoji: null }),
      call('saveCard', { id: null, groupId: group.id, pt: 'quanto custa?', de: 'Wie viel kostet das?', hint: true, image: null, emoji: '💰' }),
    ];
  },
  [message('Die Gruppe Rio ist da.')],
];

test('Auftrag vom Text bis zu Gruppe, Karten und Bildern, danach Rueckgaengig', async () => {
  const { agent, state, seen } = setup(rio);
  const old = structuredClone(state);
  const result = await agent.send('Ich reise nach Rio, leg eine Gruppe an.');
  assert.equal(result.text, 'Die Gruppe Rio ist da.');
  const group = state.groups.at(-1);
  assert.equal(group.name, 'Rio');
  assert.deepEqual(result.groups, [group]);
  assert.deepEqual(state.cards.slice(2).map(({ id, ...card }) => card), [
    { groupId: group.id, pt: 'a praia', de: 'der Strand', media: picture('beach'), hint: false, level: 1, due: 0 },
    { groupId: group.id, pt: 'quanto custa?', de: 'Wie viel kostet das?', media: { type: 'emoji', text: '💰' }, hint: true, level: 1, due: 0 },
  ]);
  assert.equal(seen.saved, 1);
  assert.deepEqual(seen.steps.slice(0, 3), ['Liest deinen Lernstand', 'Gruppe: Rio', 'Sucht Bilder: beach, nichts']);
  // Reasoning und Aufrufe gehen unveraendert und in ihrer Reihenfolge zurueck.
  assert.deepEqual(seen.requests[1].input.slice(1, 3), rio[0]);

  assert.equal(await agent.undo(result.changes), 0);
  assert.deepEqual(state, old);
});

test('Was der Nutzer waehrend des Auftrags lernt oder anlegt, bleibt erhalten', async () => {
  const { agent, state } = setup([
    [call('saveCard', { id: 'b', groupId: 'g', pt: 'o pãozinho', de: 'das Brötchen', hint: null, image: null, emoji: null })],
    () => {
      commands.submitAnswer.run(state, { cardId: 'b', answer: 'o pão' });
      commands.addGroup.run(state, { name: 'Vom Nutzer' });
      return rio[1];
    },
    (results) => rio[2]([null, ...results.slice(1)]),
    rio[3],
  ]);
  const { changes } = await agent.send('x');
  assert.equal(state.log.length, 2);
  assert.equal(state.cards[1].level, 2);
  assert.equal(state.cards[1].pt, 'o pãozinho');
  assert.equal(state.cards.length, 4);

  // Eigene Karte in der neuen Gruppe: Rueckgaengig laesst sie und damit die Gruppe stehen.
  const group = state.groups.find((g) => g.name === 'Rio');
  commands.saveCard.run(state, { groupId: group.id, pt: 'o sol', de: 'die Sonne' });
  assert.equal(await agent.undo(changes), 1);
  assert.deepEqual(state.cards.map((c) => c.pt), ['a maçã', 'o pão', 'o sol']);
  assert.equal(state.cards[1].level, 2);
  assert.deepEqual(state.groups.map((g) => g.name).sort(), ['Essen', 'Rio', 'Vom Nutzer']);
});

test('Aendern behaelt eigenes Foto und Lernstand', async () => {
  const { agent, state } = setup([[call('saveCard', { id: 'a', groupId: 'g', pt: 'a maçã', de: 'Apfel', hint: null, image: null, emoji: null })], [message('ok')]]);
  const { changes } = await agent.send('x');
  assert.deepEqual(state.cards[0], { ...base().cards[0], de: 'Apfel' });
  await agent.undo(changes);
  assert.deepEqual(state, base());
});

test('Ungueltige Parameter, unbekannte Werkzeuge und fremde Bilder aendern nichts und gehen als Fehler zurueck', async () => {
  const card = { id: null, groupId: 'g', pt: 'o sol', de: 'die Sonne', hint: null, image: null, emoji: '☀️' };
  const wrong = [
    call('submitAnswer', { cardId: 'a', answer: 'a maçã' }),
    call('constructor'),
    { ...call('snapshot'), namespace: 'fremd' },
    { ...call('addGroup'), arguments: '{kaputt' },
    { ...call('addGroup'), arguments: '[]' },
    call('addGroup', { name: 7 }),
    call('addGroup', {}),
    call('addGroup', { name: ' ' }),
    call('addGroup', { name: 'x'.repeat(301) }),
    call('addGroup', { name: 'essen' }),
    call('searchImages', { terms: 'beach' }),
    call('saveCard', { ...card, media: { type: 'image', url: 'https://boese.example/x.png' } }),
    call('saveCard', { ...card, image: 'https://boese.example/x.png' }),
    call('saveCard', { ...card, emoji: null }),
    call('saveCard', { ...card, emoji: '<img src=x>' }),
    call('saveCard', { ...card, groupId: 'fremd' }),
    call('saveCard', { ...card, id: 'fremd' }),
    call('saveCard', { ...card, pt: 'Maca' }),
    call('saveCard', { ...card, level: 4 }),
    call('startSession', { title: 'x', cardIds: ['fremd'] }),
    call('removeCard', { id: 'fremd' }),
  ];
  const { agent, state, results, seen } = setup([wrong, [message('Das ging nicht.')]]);
  const result = await agent.send('x');
  assert.equal(results().length, wrong.length);
  results().forEach((r, i) => assert.ok(r.error, `${wrong[i].name} ${wrong[i].arguments}`));
  assert.deepEqual(state, base());
  assert.equal(result.session, null);
  assert.equal(seen.saved, 0);
  assert.equal(seen.questions.length, 0);
});

test('Loeschfrage nennt den Namen vor dem Auftrag, auch wenn der Auftrag vorher umbenennt', async () => {
  const rounds = [[
    call('saveCard', { id: 'a', groupId: 'g', pt: 'teste', de: 'leere Testkarte', hint: null, image: null, emoji: null }),
    call('removeCard', { id: 'a' }),
  ], [message('ok')]];
  const { agent, state, seen } = setup(rounds, { confirm: async () => false });
  await agent.send('x');
  assert.deepEqual(seen.questions, ['Karte "a maçã" (der Apfel) löschen?']);
  assert.equal(state.cards.length, 2);
});

test('Loeschen nur nach Ja, je Fall eine Frage', async () => {
  const rounds = [[call('removeCard', { id: 'a' }), call('removeCard', { id: 'b' }), call('removeCard', { id: 'a' })], [message('ok')]];
  const { agent, state, seen, results } = setup(rounds, { confirm: async (question) => question.includes('pão') });
  const { changes } = await agent.send('x');
  assert.deepEqual(seen.questions, ['Karte "a maçã" (der Apfel) löschen?', 'Karte "o pão" (das Brot) löschen?']);
  assert.deepEqual(state.cards.map((c) => c.id), ['a']);
  assert.match(results()[2].error, /nicht löschen/);
  await agent.undo(changes);
  assert.deepEqual(state, base());

  const no = setup([[call('removeGroup', { groupId: 'g' })], [message('ok')]], { confirm: async () => false });
  await no.agent.send('x');
  assert.deepEqual(no.seen.questions, ['Gruppe "Essen" mit 2 Karten löschen?']);
  assert.deepEqual(no.state, base());

  const yes = setup([[call('removeGroup', { groupId: 'g' })], [message('ok')]]);
  const done = await yes.agent.send('x');
  assert.deepEqual([yes.state.groups, yes.state.cards], [[], []]);
  await yes.agent.undo(done.changes);
  assert.deepEqual(yes.state, base());
});

test('Abbruch mitten im Auftrag laesst nichts Halbes zurueck', async () => {
  let stop;
  for (const rounds of [
    [rio[0], rio[1], rio[2], () => { stop.abort(); return rio[3]; }], // Antwort kommt nach dem Abbruch
    [rio[0], rio[1], (results) => { stop.abort(); return rio[2](results); }],
    [rio[1], () => { throw new Error('Netz weg'); }],
  ]) {
    stop = new AbortController();
    const { agent, state, seen } = setup(rounds);
    await assert.rejects(agent.send('x', stop.signal));
    assert.deepEqual(state, base());
    assert.equal(seen.saved, 0);
  }
  // Abbruch waehrend der Rueckfrage
  const halt = new AbortController();
  const { agent, state, seen } = setup([[call('removeCard', { id: 'a' })], [message('ok')]], { confirm: async () => { halt.abort(); return false; } });
  await assert.rejects(agent.send('x', halt.signal), { name: 'AbortError' });
  assert.equal(seen.requests.length, 1);
  assert.deepEqual(state, base());
});

test('Scheitert das Speichern, bleibt der Stand wie vorher', async () => {
  const { agent, state } = setup(rio, { save: async () => { throw new Error('voll'); } });
  await assert.rejects(agent.send('x'), /Speichern ging nicht: voll/);
  assert.deepEqual(state, base());
});

test('Grenzen fuer Schritte und Karten', async () => {
  const endless = setup([[call('addGroup', { name: 'Rio' })], [call('snapshot')]]);
  await assert.rejects(endless.agent.send('x'), /zu groß/);
  assert.equal(endless.seen.requests.length, MAX_STEPS);
  assert.deepEqual(endless.state, base());

  const many = Array.from({ length: MAX_CARDS + 5 }, (_, i) => call('saveCard', { id: null, groupId: 'g', pt: `wort ${i}`, de: 'x', hint: null, image: null, emoji: '🌊' }));
  const { agent, state, results } = setup([many, [message('ok')]]);
  await agent.send('x');
  assert.equal(state.cards.length, 2 + MAX_CARDS);
  assert.match(results().at(-1).error, /Mehr als/);
});

test('Lernrunde mit ausgewaehlten Karten, Fehler aus den echten Antworten', async () => {
  const { agent, results, seen } = setup([
    [call('getMistakes', { limit: null }), call('getAnswers', { limit: 5 }), call('snapshot')],
    [call('startSession', { title: 'Meine Fehler', cardIds: ['a', 'a'] })],
    [message('Los geht es.')],
  ]);
  const result = await agent.send('Übe meine Fehler mit mir.');
  assert.deepEqual(result.session, { title: 'Meine Fehler', cardIds: ['a'] });
  assert.deepEqual(result.changes, []);
  const [mistakes, answers, snapshot] = results();
  assert.deepEqual(mistakes[0].answers, ['manzana']);
  assert.match(answers[0].t, /^2026-12-2\d \d\d:\d\d$/);
  assert.equal(snapshot.cards[1].due, 'jetzt');
  assert.doesNotMatch(JSON.stringify(seen.requests.map((r) => r.input)), /foto|blobId/); // keine Bilder
});

test('Spaetere Auftraege kennen Frage und Antwort, aber keine alten Werkzeugdaten', async () => {
  const { agent, seen } = setup([rio[0], [message('Eins.')], [message('Zwei.')]]);
  await agent.send('Erste Frage');
  await agent.send('Zweite Frage');
  assert.deepEqual(seen.requests[2].input, [
    { role: 'user', content: 'Erste Frage' }, { role: 'assistant', phase: 'final_answer', content: 'Eins.' }, { role: 'user', content: 'Zweite Frage' },
  ]);
});

test('Werkzeuge: Beschreibung und Parameter kommen von den commands, submitAnswer fehlt', () => {
  assert.equal(tools.submitAnswer, undefined);
  const list = Object.fromEntries(toolList().map((tool) => [tool.name, tool]));
  assert.equal(list.addGroup.description, commands.addGroup.description);
  assert.deepEqual(list.addGroup.parameters, { type: 'object', properties: { name: { type: 'string' } }, required: ['name'], additionalProperties: false });
  assert.deepEqual(list.saveCard.parameters.properties.id, { type: ['string', 'null'] });
  assert.equal(list.saveCard.parameters.properties.media, undefined);
  for (const { parameters } of toolList()) assert.deepEqual(parameters.required, Object.keys(parameters.properties));
});

test('Aenderungen passen nicht mehr: Stand bleibt gueltig', () => {
  const after = base();
  commands.addGroup.run(after, { name: 'Neu' });
  commands.saveCard.run(after, { groupId: 'g', pt: 'o sol', de: 'die Sonne' });
  after.cards[0].groupId = after.groups[1].id;
  after.cards[1].de = 'Brot';
  const changes = diff(base(), after);
  const live = base();
  live.cards[1].de = 'das Weißbrot'; // vom Nutzer inzwischen geaendert
  live.groups = [];
  assert.equal(applyChanges(live, changes), 2);
  assert.equal(live.cards[1].de, 'das Weißbrot');
  assert.equal(live.cards.length, 2);
});

test('Zeichnung: Das Modell sieht id und Titel, die Karte bekommt das Bild', async () => {
  const { agent, seen, state } = setup([
    [call('searchDrawings', { words: ['levar'] })],
    ([found]) => [call('saveCard', { id: null, groupId: 'g', pt: 'levar', de: 'mitnehmen', hint: null, image: found[0].images[0].id, emoji: null })],
    [message('Fertig.')],
  ]);
  await agent.send('Lege levar an');
  assert.equal(state.cards.at(-1).media.url, picture('zeichnung-levar').url);
  assert.ok(!JSON.stringify(seen.requests.at(-1).input).includes('wikimedia'));
});

// 12 vorhandene Karten, der Auftrag setzt bei count davon den Termin und legt eine neue an.
const many = () => ({ ...base(), log: [], cards: Array.from({ length: 12 }, (_, i) => ({ id: `k${i}`, groupId: 'g', pt: `palavra ${i}`, de: `Wort ${i}`, media: null, hint: false, level: 2, due: 5 })) });
const tomorrow = () => new Date(Date.now() + 24 * 60 * 60_000).toLocaleDateString('sv-SE');
const reschedule = (count) => [[
  call('setDue', { cardIds: many().cards.slice(0, count).map((c) => c.id), day: tomorrow() }),
  call('saveCard', { id: null, groupId: 'g', pt: 'o sol', de: 'die Sonne', hint: null, image: null, emoji: '☀️' }),
], [message('Alles verschoben.')]];

test('Viele vorhandene Karten aendern: eine Rueckfrage mit Zahl, bis 10 keine', async () => {
  const few = setup(reschedule(10), { state: many() });
  await few.agent.send('x');
  assert.deepEqual(few.seen.questions, []);
  assert.ok(few.state.cards[0].due > 5);

  const yes = setup(reschedule(11), { state: many() });
  const result = await yes.agent.send('x');
  assert.deepEqual(yes.seen.questions, ['11 vorhandene Karten ändern? Termin bei 11. Zum Beispiel: palavra 0, palavra 1, palavra 2.']);
  assert.equal(result.text, 'Alles verschoben.');
  assert.equal(yes.state.cards.filter((c) => c.due > 5).length, 11);
  assert.equal(await yes.agent.undo(result.changes), 0);
  assert.deepEqual(yes.state, many());
});

test('Nein bei vielen Aenderungen: vorhandene Karten bleiben, Neues entsteht, die Antwort stimmt', async () => {
  const { agent, state } = setup(reschedule(12), { state: many(), confirm: async () => false });
  const { text } = await agent.send('x');
  assert.deepEqual(state.cards.slice(0, 12), many().cards);
  assert.equal(state.cards.at(-1).pt, 'o sol');
  assert.equal(text, 'Deine 12 vorhandenen Karten bleiben, wie sie sind. Den Rest habe ich übernommen.');
});

test('Stopp waehrend der Rueckfrage aendert nichts', async () => {
  const abort = new AbortController();
  const { agent, state, seen } = setup(reschedule(12), { state: many(), confirm: async () => { abort.abort(); return false; } });
  await assert.rejects(agent.send('x', abort.signal), { name: 'AbortError' });
  assert.equal(seen.saved, 0);
  assert.deepEqual(state, many());
});

test('Nein beim Verschieben, Ja beim Loeschen der alten Gruppe: Die Antwort behauptet nicht, der Rest sei uebernommen', async () => {
  const { agent, state } = setup([
    [call('addGroup', { name: 'Neu' })],
    ([{ id }]) => many().cards.map((c) => call('saveCard', { id: c.id, groupId: id, pt: c.pt, de: c.de, hint: null, image: null, emoji: null })),
    [call('removeGroup', { groupId: 'g' })],
    [message('Alles verschoben.')],
  ], { state: many(), confirm: async (question) => question.startsWith('Gruppe') });
  const { text, skipped } = await agent.send('x');
  assert.deepEqual(state.cards, many().cards);
  assert.ok(state.groups.some((g) => g.id === 'g'));
  assert.equal(skipped, 1);
  assert.equal(text, 'Deine 12 vorhandenen Karten bleiben, wie sie sind. Vom Rest ging nicht alles.');
});
