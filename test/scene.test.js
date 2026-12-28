import { test } from 'node:test';
import assert from 'node:assert/strict';
import { askReaction, createScene, HEARTS, PILE, serving } from '../app/js/scene.js';
import { SCENES } from '../app/js/scenes.js';

const [table, bakery, bus] = SCENES;
const { actions: ACTIONS, needs: NEEDS } = table;

const right = (game) => game.turn('uma frase', { action: game.current.action, amount: game.current.amount });
const wrong = (game, action = 'kaffee') => game.turn('outra frase', { action });

let calls = 0;
const reaction = (args) => [{ type: 'function_call', namespace: 'trainer', name: 'reaktion', call_id: `c${calls += 1}`, arguments: JSON.stringify(args) }];

// Attrappe: jede Anfrage bekommt die naechste Ausgabe, die letzte gilt weiter.
function model(...outputs) {
  const requests = [];
  const ask = async (request) => {
    requests.push(structuredClone(request));
    return outputs[requests.length - 1] ?? outputs.at(-1);
  };
  return { ask, requests };
}

test('Treffer bringt das naechste Beduerfnis, Fehlgriff kostet ein Herz und laesst es stehen', () => {
  const game = createScene(table);
  assert.deepEqual([game.total, game.hearts, game.solved, game.result, game.current], [5, HEARTS, 0, null, NEEDS[0]]);

  const miss = wrong(game);
  assert.deepEqual(miss, { need: NEEDS[0], answer: 'outra frase', hit: false });
  assert.deepEqual([game.hearts, game.solved, game.current], [2, 0, NEEDS[0]]);

  const hit = game.turn('  Quero água  ', { action: 'wasser' });
  assert.deepEqual(hit, { need: NEEDS[0], answer: 'Quero água', hit: true });
  assert.deepEqual([game.hearts, game.solved, game.current], [2, 1, NEEDS[1]]);
});

test('jede andere Handlung als die gesuchte kostet ein Herz, auch plaudern und versteht_nicht', () => {
  for (const scene of SCENES) {
    const first = scene.needs[0];
    for (const action of Object.keys(scene.actions).filter((a) => a !== first.action)) {
      const game = createScene(scene);
      // Auch die passende Menge rettet die falsche Handlung nicht.
      assert.equal(game.turn('outra frase', { action, amount: first.amount }).hit, false, action);
      assert.deepEqual([game.hearts, game.solved], [2, 0], action);
    }
    assert.ok(Object.hasOwn(scene.actions, 'plaudern') && Object.hasOwn(scene.actions, 'versteht_nicht'));
  }
});

test('drei Szenen: fuenf Beduerfnisse, jede action gibt es, jede Handlung hat Text und Bild', () => {
  assert.deepEqual(SCENES.map((s) => s.id), ['esstisch', 'baeckerei', 'bus']);
  for (const { id, needs, actions } of SCENES) {
    assert.equal(needs.length, 5, id);
    for (const need of needs) assert.ok(Object.hasOwn(actions, need.action), `${id}: ${need.action}`);
    for (const [key, { text, icon }] of Object.entries(actions)) assert.ok(text && icon, `${id}: ${key}`);
  }
});

test('Menge: die richtige Handlung mit falscher Menge oder ohne Zahl kostet ein Herz, die richtige trifft', () => {
  for (const [index, wrongAmounts, amount] of [[0, [40, 14, 0, undefined], 4], [1, [20, 2000, 0, undefined], 200]]) {
    const need = bakery.needs[index];
    assert.equal(need.amount, amount);
    for (const value of wrongAmounts) {
      const game = createScene(bakery);
      for (let i = 0; i < index; i += 1) right(game);
      assert.equal(game.turn('frase', { action: need.action, amount: value }).hit, false, `${need.action} ${value}`);
      assert.deepEqual([game.hearts, game.solved, game.current], [2, index, need]);
      assert.equal(game.turn('frase', { action: need.action, amount }).hit, true);
      assert.deepEqual([game.hearts, game.solved], [2, index + 1]);
    }
  }
  // Ohne gesuchte Menge zaehlt nur die Handlung.
  const game = createScene(bakery);
  right(game);
  right(game);
  assert.equal(game.turn('dois cafés', { action: 'kaffee_ohne', amount: 2 }).hit, true);
});

test('Mengentexte fuer Stueckzahlen: Einzahl, Mehrzahl, gedeckelter Haufen', () => {
  const rolls = (amount) => serving(bakery.actions.broetchen, amount);
  const one = { text: 'Sie packt dir ein Brötchen ein.', drawn: 1, more: 0 };
  assert.deepEqual(rolls(0), one);
  assert.deepEqual(rolls(1), one);
  assert.deepEqual(rolls(4), { text: 'Sie packt dir 4 Brötchen ein.', drawn: 4, more: 0 });
  assert.deepEqual(rolls(40), { text: 'Sie packt dir 40 Brötchen ein.', drawn: 40, more: 0 });
  assert.deepEqual(rolls(1000000), { text: 'Sie packt dir 1.000.000 Brötchen ein.', drawn: PILE, more: 1000000 - PILE });
  assert.equal(serving(bakery.actions.kuchen, 2).text, 'Sie gibt dir 2 Stück Kuchen.');
  // Ohne Mehrzahl, etwa beim Preis oder am Esstisch, bleibt der Text der Handlung.
  assert.deepEqual(serving(bakery.actions.preis, 40), { text: bakery.actions.preis.text, drawn: 1, more: 0 });
  assert.deepEqual(serving(ACTIONS.wasser, undefined), { text: 'Vovó bringt Wasser.', drawn: 1, more: 0 });
});

test('Mengentexte fuer Abgewogenes: Gramm, Kilo, ganzer Laib', () => {
  const cheese = (amount) => serving(bakery.actions.kaese, amount);
  assert.deepEqual([0, 1, 4, 20, 200, 2000, 1000000].map((n) => cheese(n).text), [
    'Sie legt dir einen ganzen Laib Käse hin.', 'Sie wiegt dir 1 Gramm Käse ab.', 'Sie wiegt dir 4 Gramm Käse ab.',
    'Sie wiegt dir 20 Gramm Käse ab.', 'Sie wiegt dir 200 Gramm Käse ab.', 'Sie wiegt dir 2 Kilo Käse ab.', 'Sie wiegt dir 1.000 Kilo Käse ab.',
  ]);
  assert.equal(serving(bakery.actions.schinken, 1500).text, 'Sie wiegt dir 1,5 Kilo Schinken ab.');
  const [tiny, normal, big, huge] = [20, 200, 2000, 1000000].map((n) => cheese(n).size);
  assert.ok(tiny < normal / 2 && big > normal * 2 && huge === big, `${tiny} ${normal} ${big} ${huge}`);
  assert.equal(cheese(0).size, big);
});

test('drei Fehlgriffe: verloren, ein beendetes Spiel nimmt keinen Zug mehr an', () => {
  const game = createScene(table);
  right(game);
  wrong(game, 'plaudern');
  wrong(game, 'versteht_nicht');
  assert.equal(game.result, null);
  wrong(game);
  assert.deepEqual([game.result, game.hearts, game.solved, game.current], ['lost', 0, 1, null]);
  assert.equal(game.turn('mais', { action: NEEDS[1].action }), null);
  assert.deepEqual([game.hearts, game.solved, game.summary().length], [0, 1, 2]);
});

test('fuenf Beduerfnisse in fester Reihenfolge: gewonnen, auch mit zwei verlorenen Herzen', () => {
  const game = createScene(table);
  wrong(game);
  wrong(game);
  const asked = [];
  while (game.current) {
    asked.push(game.current.action);
    right(game);
  }
  assert.deepEqual(asked, ['wasser', 'gabel', 'salz', 'aufhoeren', 'bad']);
  assert.deepEqual([game.result, game.hearts, game.solved], ['won', 1, 5]);
  assert.equal(game.turn('mais', { action: 'bad' }), null);

  const ride = createScene(bus);
  const stops = [];
  while (ride.current) {
    stops.push(ride.current.action);
    right(ride);
  }
  assert.deepEqual(stops, ['zentrum', 'preis', 'bescheid', 'aussteigen', 'markt']);
  assert.deepEqual([ride.result, ride.hearts, ride.solved], ['won', HEARTS, 5]);
});

test('Uebersicht: je Beduerfnis der Treffer, beim verlorenen der letzte Versuch, spaete Urteile inklusive', () => {
  const game = createScene(table);
  assert.deepEqual(game.summary(), []);
  wrong(game);
  const hit = right(game);
  game.turn('primeiro', { action: 'kaffee' });
  const lastTry = game.turn('segundo', { action: 'plaudern' });
  assert.deepEqual(game.summary().map((t) => [t.need.action, t.answer, t.hit]), [['wasser', 'uma frase', true], ['gabel', 'segundo', false]]);
  // Das Urteil kommt nach und haengt am Zug, den die Uebersicht zeigt.
  hit.check = { correct: true };
  lastTry.check = { improved: 'Preciso de um garfo.' };
  assert.deepEqual(game.summary().map((t) => t.check), [{ correct: true }, { improved: 'Preciso de um garfo.' }]);
});

test('askReaction: gueltige Antwort', async () => {
  const { ask, requests } = model(reaction({ verstanden: ' Ich möchte Wasser. ', aktion: 'wasser' }));
  assert.deepEqual(await askReaction(ask, table, { says: NEEDS[0].says, answer: ' Quero água ' }), { heard: 'Ich möchte Wasser.', action: 'wasser' });
  assert.equal(requests.length, 1);
  assert.deepEqual(requests[0].tools.map((t) => t.name), ['reaktion']);
  assert.deepEqual(requests[0].tools[0].parameters.properties.aktion.enum, Object.keys(ACTIONS));
});

test('askReaction: unbekannte action wird einmal neu gefragt und dann als Fehler gemeldet', async () => {
  const unknown = reaction({ verstanden: 'Ich möchte fliegen.', aktion: 'fliegen' });
  const failing = model(unknown);
  await assert.rejects(askReaction(failing.ask, table, { says: 'Oi', answer: 'voar' }), /keine brauchbare Antwort/);
  assert.equal(failing.requests.length, 2);

  const second = model(unknown, reaction({ verstanden: 'Ich möchte Salz.', aktion: 'salz' }));
  assert.equal((await askReaction(second.ask, table, { says: 'Oi', answer: 'sal' })).action, 'salz');
  assert.equal(second.requests.length, 2);
});

test('Schema: menge gibt es nur bei der Baeckerei, am Esstisch und im Bus nicht', async () => {
  const plain = model(reaction({ verstanden: 'Ja.', aktion: 'plaudern', menge: 3 }));
  assert.deepEqual(await askReaction(plain.ask, table, { says: 'Oi', answer: 'sim' }), { heard: 'Ja.', action: 'plaudern' });
  const counted = model(reaction({ verstanden: 'Vier.', aktion: 'broetchen', menge: 4 }));
  assert.deepEqual(await askReaction(counted.ask, bakery, { says: 'Oi', answer: 'quatro' }), { heard: 'Vier.', action: 'broetchen', amount: 4 });
  const [without, withAmount] = [plain, counted].map(({ requests }) => requests[0].tools[0].parameters);
  assert.equal(without.properties.menge, undefined);
  assert.ok(!without.required.includes('menge'));
  const riding = model(reaction({ verstanden: 'Ja.', aktion: 'plaudern', menge: 3 }));
  assert.deepEqual(await askReaction(riding.ask, bus, { says: 'Oi', answer: 'sim' }), { heard: 'Ja.', action: 'plaudern' });
  const ride = riding.requests[0].tools[0].parameters;
  assert.equal(ride.properties.menge, undefined);
  assert.ok(!ride.required.includes('menge'));
  assert.deepEqual(ride.properties.aktion.enum, Object.keys(bus.actions));
  assert.deepEqual(withAmount.properties.menge, { type: 'integer' });
  assert.ok(withAmount.required.includes('menge'));
  assert.deepEqual(withAmount.properties.aktion.enum, Object.keys(bakery.actions));
});

test('askReaction: ungueltige Menge wird einmal neu gefragt und dann als Fehler gemeldet', async () => {
  const valid = reaction({ verstanden: 'Nichts.', aktion: 'broetchen', menge: 0 });
  for (const menge of [-1, 1.5, undefined]) {
    const invalid = reaction({ verstanden: 'Brot.', aktion: 'broetchen', menge });
    const failing = model(invalid);
    await assert.rejects(askReaction(failing.ask, bakery, { says: 'Oi', answer: 'pão' }), /keine brauchbare Antwort/, String(menge));
    assert.equal(failing.requests.length, 2);

    const second = model(invalid, valid);
    assert.equal((await askReaction(second.ask, bakery, { says: 'Oi', answer: 'pão' })).amount, 0);
    assert.equal(second.requests.length, 2);
  }
});

test('askReaction erfaehrt nichts ueber das Beduerfnis, in keiner Szene', async () => {
  for (const scene of SCENES) {
    const { key, guest } = scene.role;
    const { ask, requests } = model(reaction({ verstanden: 'Ja.', aktion: 'plaudern', menge: 0 }));
    for (const need of scene.needs) await askReaction(ask, scene, { says: need.says, answer: 'sim' });
    assert.equal(requests.length, scene.needs.length);
    requests.forEach((request, i) => {
      const need = scene.needs[i];
      // Als Daten gehen nur ihr Satz und der Satz des Lerners mit, und die Anweisung ist fuer jedes Beduerfnis dieselbe.
      assert.deepEqual(JSON.parse(request.input[0].content), { [`${key}_sagt`]: need.says, [`${guest.toLowerCase()}_sagt`]: 'sim' });
      assert.equal(request.instructions, requests[0].instructions);
      const sent = JSON.stringify(request);
      assert.ok(!sent.includes(need.task), need.task);
      assert.ok(!sent.includes(need.check), need.check);
      if (need.amount !== undefined) assert.doesNotMatch(sent, new RegExp(`\\b${need.amount}\\b`));
    });
  }
});
