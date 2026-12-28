import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAgent } from '../app/js/agent.js';
import { checkRequest } from '../tools/coach/modell.mjs';

const image = (name) => `data:image/jpeg;base64,${name}`;
const photo = (name) => ({ file: { name }, url: image(name) });
const base = () => ({ version: 1, groups: [{ id: 'g', name: 'Alltag' }], cards: [{ id: 'a', groupId: 'g', pt: 'o pão', de: 'das Brot', media: null, hint: false, level: 1, due: 0 }], log: [] });
let calls = 0;
const call = (name, args) => ({ type: 'function_call', namespace: 'trainer', name, call_id: `c${calls += 1}`, arguments: JSON.stringify(args) });
const save = (pt, extra = {}) => call('saveCard', { id: null, groupId: 'g', pt, de: 'x', hint: null, image: 'foto', emoji: null, ...extra });
const say = [{ type: 'message', content: [{ type: 'output_text', text: 'Ok.' }] }];

// Je Anfrage die naechste Ausgabe; ist die Liste zu Ende, kommt nur noch eine Antwort.
function setup(store = async (file) => ({ type: 'image', blobId: `blob-${file.name}` })) {
  const own = { state: base(), stored: [], requests: [], rounds: [] };
  own.agent = createAgent({
    ask: async (request) => {
      own.requests.push(structuredClone(request));
      const round = own.rounds.shift() ?? say;
      return typeof round === 'function' ? round() : round;
    },
    getState: () => own.state,
    update: async (action) => { const next = structuredClone(own.state); const result = action(next); own.state = next; return result; },
    storePhoto: async (file) => { own.stored.push(file.name); return store(file); },
  });
  own.images = (i = own.requests.length - 1) => own.requests[i].input.flatMap((m) => (Array.isArray(m.content) ? m.content : [])).filter((p) => p.type === 'input_image').map((p) => p.image_url);
  own.results = () => own.requests.at(-1).input.filter((i) => i.type === 'function_call_output').map((i) => JSON.parse(i.output));
  return own;
}

test('Foto im Chat: genau ein Bild je Anfrage, bleibt fuer Rueckfragen, ein neues ersetzt es', async () => {
  const own = setup();
  await own.agent.send('Was ist das?', undefined, photo('eins'));
  assert.deepEqual(own.requests[0].input, [{ role: 'user', content: [{ type: 'input_text', text: 'Was ist das?' }, { type: 'input_image', image_url: image('eins'), detail: 'auto' }] }]);
  assert.deepEqual(checkRequest(own.requests[0]).input, own.requests[0].input);
  await own.agent.send('Und auf Deutsch?');
  assert.deepEqual(own.images(), [image('eins')]);
  await own.agent.send('', undefined, photo('zwei'));
  assert.deepEqual(own.images(), [image('zwei')]);
  assert.deepEqual(own.requests.at(-1).input.at(-1).content.map((p) => p.type), ['input_image']); // ohne Text
  assert.equal(own.requests.at(-1).input[0].content, 'Was ist das? (früheres Foto)');
  assert.deepEqual(own.stored, []); // nie gespeichert, keine Karte
});

test('Gespeichert wird das Foto erst, wenn eine Karte es benutzt, und nur einmal', async () => {
  const own = setup();
  own.rounds = [[save('a caneca')], say];
  const { changes } = await own.agent.send('Karte bitte', undefined, photo('eins'));
  assert.deepEqual(own.stored, ['eins']);
  assert.deepEqual(own.state.cards.at(-1).media, { type: 'image', blobId: 'blob-eins' });
  // Spaeter noch eine Karte mit demselben Foto, auch beim Aendern einer vorhandenen.
  own.rounds = [[save('o pão', { id: 'a' })], say];
  await own.agent.send('Auch für das Brot');
  assert.deepEqual(own.stored, ['eins']);
  assert.deepEqual(own.state.cards[0].media, { type: 'image', blobId: 'blob-eins' });
  assert.equal(await own.agent.undo(changes), 0);
  assert.deepEqual(own.state.cards.map((c) => c.id), ['a']);
});

test('Ohne Karte, bei Abbruch oder Fehler wird nichts gespeichert', async () => {
  const own = setup();
  own.rounds = [[save('a caneca', { image: null, emoji: '☕' })], say];
  await own.agent.send('x', undefined, photo('eins'));
  const stop = new AbortController();
  own.rounds = [[save('a xícara')], () => { stop.abort(); return say; }];
  await assert.rejects(own.agent.send('x', stop.signal, photo('zwei')), { name: 'AbortError' });
  own.rounds = [[save('a xícara')], () => { throw new Error('Netz weg'); }];
  await assert.rejects(own.agent.send('x', undefined, photo('drei')), /Netz weg/);
  assert.deepEqual(own.stored, []);
  assert.equal(own.state.cards.length, 2);
  // Nach dem Fehlschlag steht noch das Foto des letzten fertigen Auftrags im Gespraech.
  await own.agent.send('y');
  assert.deepEqual(own.images(), [image('eins')]);
});

test('Scheitert das Ablegen, entsteht keine Karte', async () => {
  const own = setup(async () => { throw new Error('zu groß'); });
  own.rounds = [[save('a caneca')], say];
  await assert.rejects(own.agent.send('x', undefined, photo('eins')), /Das Foto ging nicht zu speichern: zu groß/);
  assert.deepEqual(own.state, base());
});

test('Ein Foto, eine Karte je Auftrag; ohne Foto im Gespraech geht "foto" nicht', async () => {
  const own = setup();
  own.rounds = [[save('a caneca'), save('a xícara'), save('o copo', { image: null, emoji: '🥛' })], say];
  await own.agent.send('x', undefined, photo('eins'));
  assert.deepEqual(own.results().map((r) => Boolean(r.error)), [false, true, false]);
  assert.match(own.results()[1].error, /searchImages/);

  const none = setup();
  none.rounds = [[save('a caneca')], say];
  await none.agent.send('x');
  assert.match(none.results()[0].error, /kein Foto/);
  assert.deepEqual(none.state, base());
});

test('Faellt die Nachricht mit dem Foto aus dem Verlauf, ist das Foto weg', async () => {
  const own = setup();
  await own.agent.send('x', undefined, photo('eins'));
  for (let i = 0; i < 6; i += 1) await own.agent.send(`Frage ${i}`);
  own.rounds = [[save('a caneca')], say];
  await own.agent.send('Jetzt die Karte');
  assert.deepEqual(own.images(), []);
  assert.match(own.results()[0].error, /kein Foto/);
  assert.deepEqual(own.stored, []);
});
