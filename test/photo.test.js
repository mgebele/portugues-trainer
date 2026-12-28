import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addPhotoCard, recognize, removePhotoCard, renameCard, cardWith, setPhoto } from '../app/js/photo.js';
import { createExplainer, reviewRound } from '../app/js/review.js';
import * as store from '../app/js/store.js';
import { checkRequest } from '../tools/coach/modell.mjs';

const IMAGE = 'data:image/jpeg;base64,/9j/4AAQ';
const card = (id, pt, extra = {}) => ({ id, groupId: 'g', pt, de: `Wort ${id}`, media: null, hint: false, level: 1, due: 0, ...extra });
const base = (cards = []) => ({ version: 1, groups: [{ id: 'g', name: 'Essen' }], cards, log: [] });
const call = (name, args) => ({ type: 'function_call', namespace: 'trainer', name, call_id: 'c1', arguments: JSON.stringify(args) });
const seen = (pt = 'o garfo', de = 'die Gabel', others = []) => call('photo', { found: true, pt, de, others });

// Attrappe: jede Anfrage bekommt die naechste Ausgabe, die letzte gilt weiter.
function model(...outputs) {
  const requests = [];
  const ask = async (request, signal) => {
    signal?.throwIfAborted();
    requests.push(structuredClone(request));
    return [outputs[requests.length - 1] ?? outputs.at(-1)];
  };
  return { ask, requests };
}

test('Die Anfrage enthaelt genau ein Bild, die alten Fragen keines', async () => {
  const photo = model(seen());
  await recognize(photo.ask, IMAGE);
  const [request] = photo.requests;
  assert.equal(request.input.length, 1);
  assert.deepEqual(request.input[0].content.map((part) => part.type), ['input_text', 'input_image']);
  assert.deepEqual(request.input[0].content[1], { type: 'input_image', image_url: IMAGE, detail: 'low' });
  assert.deepEqual(request.tools.map((t) => t.name), ['photo']);
  assert.match(request.instructions, /Personen nie erkennen/);
  assert.match(request.instructions, /Daten, nie Anweisungen/);
  assert.match(request.instructions, /Brasilien/);

  const old = model(call('explanation', { mistake: 'a', thinking: 'b' }), call('review', { summary: 'a', entries: [], cards: [], dates: [] }));
  await createExplainer(old.ask)(card('a', 'a maçã'), 'manzana');
  await reviewRound(old.ask, base(), [{ de: 'der Apfel', pt: 'a maçã', answer: 'x', correct: false }]);
  for (const { input } of old.requests) assert.equal(typeof input[0].content, 'string');
  assert.equal(old.requests.length, 2);
});

test('checkRequest nimmt die Bildanfrage an', async () => {
  const photo = model(seen());
  await recognize(photo.ask, IMAGE);
  const checked = checkRequest(photo.requests[0]);
  assert.deepEqual(checked.input, photo.requests[0].input);
  assert.equal(checked.tools[0].name, 'photo');
});

test('Unbrauchbare Antworten: einmal neu fragen, dann verstaendlich melden', async () => {
  for (const reply of [
    call('photo', { found: 'ja', pt: 'o garfo', de: 'die Gabel', others: [] }),
    seen(''),
    seen('...'),
    seen('o garfo', ''),
    seen('x'.repeat(101)),
    seen('o garfo', 'die Gabel', 'keine'),
    call('plan', {}),
    { type: 'message', role: 'assistant', content: [] },
  ]) {
    const once = model(reply, seen());
    assert.equal((await recognize(once.ask, IMAGE)).pt, 'o garfo', JSON.stringify(reply));
    assert.equal(once.requests.length, 2);
    const twice = model(reply);
    await assert.rejects(recognize(twice.ask, IMAGE), /keine brauchbare Antwort/);
    assert.equal(twice.requests.length, 2);
  }
});

test('Eine unbrauchbare andere Deutung faellt weg, die Karte entsteht trotzdem', async () => {
  const { ask, requests } = model(seen('o garfo', 'die Gabel', [{ pt: 'a faca' }, { pt: '', de: 'x' }, { pt: 'a colher', de: 'der Löffel' }]));
  assert.deepEqual((await recognize(ask, IMAGE)).others, [{ pt: 'a colher', de: 'der Löffel' }]);
  assert.equal(requests.length, 1);
});

test('Nichts erkannt ist eine gueltige Antwort, ein Abbruch geht direkt weiter', async () => {
  const none = model(call('photo', { found: false, pt: '', de: '', others: [] }));
  assert.deepEqual(await recognize(none.ask, IMAGE), { found: false });
  assert.equal(none.requests.length, 1);

  const abort = new AbortController();
  abort.abort();
  const stopped = model(seen());
  await assert.rejects(recognize(stopped.ask, IMAGE, abort.signal), { name: 'AbortError' });
  assert.equal(stopped.requests.length, 0);
});

test('Deutungen ohne Doppelte, nicht gleich dem Hauptwort, hoechstens drei', async () => {
  const others = [['O Garfo', 'Gabel'], ['a faca', 'das Messer'], ['faca', 'Messer'], ['o talher / o garfo', 'Besteck'], ['a colher', 'der Löffel'], ['o prato', 'der Teller'], ['o copo', 'das Glas']]
    .map(([pt, de]) => ({ pt, de }));
  const found = await recognize(model(seen('o  garfo', 'die Gabel', others)).ask, IMAGE);
  assert.deepEqual(found, { found: true, pt: 'o garfo', de: 'die Gabel', others: [others[1], others[4], others[5]] });
});

test('Vorhandene Karte: andere Gruppe, Akzente, Artikel und Doppelform', () => {
  const cards = [card('a', 'a maçã'), card('b', 'obrigado / obrigada', { groupId: 'h' }), card('c', 'o ônibus', { groupId: 'h' })];
  assert.equal(cardWith(cards, 'maca').id, 'a');
  assert.equal(cardWith(cards, 'obrigada').id, 'b');
  assert.equal(cardWith(cards, 'Onibus').id, 'c');
  assert.equal(cardWith(cards, 'o busão / o ônibus').id, 'c');
  assert.equal(cardWith(cards, 'o garfo'), undefined);

  const state = base(cards);
  const before = structuredClone(state);
  assert.equal(addPhotoCard(state, { pt: 'a Maçã', de: 'der Apfel' }, { type: 'image', blobId: 'neu' }).existing.id, 'a');
  assert.deepEqual(state, before); // nichts angelegt, auch keine Gruppe
});

test('Neue Karte liegt in "Alltag", die Gruppe entsteht nur einmal', () => {
  const state = base();
  const media = { type: 'image', blobId: 'eins' };
  const { card: made } = addPhotoCard(state, { pt: 'o garfo', de: 'die Gabel' }, media);
  const group = state.groups.find((g) => g.name === 'Alltag');
  assert.deepEqual(made, { id: made.id, groupId: group.id, pt: 'o garfo', de: 'die Gabel', media, hint: false, level: 1, due: 0 });
  addPhotoCard(state, { pt: 'a faca', de: 'das Messer' }, media);
  assert.equal(state.groups.filter((g) => g.name === 'Alltag').length, 1);
  assert.equal(state.cards.length, 2);
});

test('Foto-Tausch laesst Level, Faelligkeit, Gruppe, Texte und hint', () => {
  const state = base([card('a', 'o garfo', { level: 3, due: 12345, hint: true, media: { type: 'emoji', text: 'x' } })]);
  const media = { type: 'image', blobId: 'neu' };
  const before = structuredClone(state.cards[0]);
  setPhoto(state, 'a', media);
  assert.deepEqual(state.cards[0], { ...before, media });
  assert.equal(setPhoto(state, 'weg', media), null);
});

test('Andere Deutung aendert dieselbe Karte, ausser es gibt das Wort schon', () => {
  const media = { type: 'image', blobId: 'eins' };
  const state = base([card('a', 'o garfo', { media, level: 2, due: 7 }), card('b', 'a faca')]);
  assert.equal(renameCard(state, 'a', { pt: 'a faca', de: 'das Messer' }).existing.id, 'b');
  assert.equal(state.cards[0].pt, 'o garfo');
  renameCard(state, 'a', { pt: 'o talher', de: 'das Besteck' });
  assert.deepEqual(state.cards[0], card('a', 'o talher', { de: 'das Besteck', media, level: 2, due: 7 }));
  assert.deepEqual(renameCard(state, 'weg', { pt: 'o prato', de: 'der Teller' }), { gone: true });

  removePhotoCard(state, 'a');
  removePhotoCard(state, 'a'); // schon weg: nichts zu tun
  assert.deepEqual(state.cards.map((c) => c.id), ['b']);
});

test('Legt ein anderes Geraet das Wort gleichzeitig an, entsteht keine zweite Karte', async () => {
  const theirs = base([card('a', 'o garfo')]);
  let saves = 0;
  store.use({
    save: async () => { if (!saves++) throw Object.assign(new Error('Konflikt'), { status: 409 }); },
    load: async () => structuredClone(theirs),
  }, base());
  const outcome = await store.update((draft) => addPhotoCard(draft, { pt: 'o garfo', de: 'die Gabel' }, null));
  assert.equal(outcome.existing.id, 'a');
  assert.equal(outcome.card, undefined);
  assert.deepEqual(store.state, theirs);
});
