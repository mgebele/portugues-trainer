import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ACTIONS, askVovo, createScene, HEARTS, NEEDS } from '../app/js/scene.js';

const right = (game) => game.turn('uma frase', game.current.action);
const wrong = (game, action = 'kaffee') => game.turn('outra frase', action);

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
  const game = createScene();
  assert.deepEqual([game.total, game.hearts, game.solved, game.result, game.current], [5, HEARTS, 0, null, NEEDS[0]]);

  const miss = wrong(game);
  assert.deepEqual(miss, { need: NEEDS[0], answer: 'outra frase', hit: false });
  assert.deepEqual([game.hearts, game.solved, game.current], [2, 0, NEEDS[0]]);

  const hit = game.turn('  Quero água  ', 'wasser');
  assert.deepEqual(hit, { need: NEEDS[0], answer: 'Quero água', hit: true });
  assert.deepEqual([game.hearts, game.solved, game.current], [2, 1, NEEDS[1]]);
});

test('jede andere Handlung als die gesuchte kostet ein Herz, auch plaudern und versteht_nicht', () => {
  for (const action of Object.keys(ACTIONS).filter((a) => a !== NEEDS[0].action)) {
    const game = createScene();
    assert.equal(wrong(game, action).hit, false, action);
    assert.deepEqual([game.hearts, game.solved], [2, 0], action);
  }
  assert.ok(Object.hasOwn(ACTIONS, 'plaudern') && Object.hasOwn(ACTIONS, 'versteht_nicht'));
});

test('jede Handlung hat ein Bild', () => {
  for (const [key, { text, icon }] of Object.entries(ACTIONS)) assert.ok(text && icon, key);
});

test('drei Fehlgriffe: verloren, ein beendetes Spiel nimmt keinen Zug mehr an', () => {
  const game = createScene();
  right(game);
  wrong(game, 'plaudern');
  wrong(game, 'versteht_nicht');
  assert.equal(game.result, null);
  wrong(game);
  assert.deepEqual([game.result, game.hearts, game.solved, game.current], ['lost', 0, 1, null]);
  assert.equal(game.turn('mais', NEEDS[1].action), null);
  assert.deepEqual([game.hearts, game.solved, game.summary().length], [0, 1, 2]);
});

test('fuenf Beduerfnisse in fester Reihenfolge: gewonnen, auch mit zwei verlorenen Herzen', () => {
  const game = createScene();
  wrong(game);
  wrong(game);
  const asked = [];
  while (game.current) {
    asked.push(game.current.action);
    right(game);
  }
  assert.deepEqual(asked, ['wasser', 'gabel', 'salz', 'aufhoeren', 'bad']);
  assert.deepEqual([game.result, game.hearts, game.solved], ['won', 1, 5]);
  assert.equal(game.turn('mais', 'bad'), null);
});

test('Uebersicht: je Beduerfnis der Treffer, beim verlorenen der letzte Versuch, spaete Urteile inklusive', () => {
  const game = createScene();
  assert.deepEqual(game.summary(), []);
  wrong(game);
  const hit = right(game);
  game.turn('primeiro', 'kaffee');
  const lastTry = game.turn('segundo', 'plaudern');
  assert.deepEqual(game.summary().map((t) => [t.need.action, t.answer, t.hit]), [['wasser', 'uma frase', true], ['gabel', 'segundo', false]]);
  // Das Urteil kommt nach und haengt am Zug, den die Uebersicht zeigt.
  hit.check = { correct: true };
  lastTry.check = { improved: 'Preciso de um garfo.' };
  assert.deepEqual(game.summary().map((t) => t.check), [{ correct: true }, { improved: 'Preciso de um garfo.' }]);
});

test('askVovo: gueltige Antwort', async () => {
  const { ask, requests } = model(reaction({ verstanden: ' Ich möchte Wasser. ', aktion: 'wasser' }));
  assert.deepEqual(await askVovo(ask, { says: NEEDS[0].says, answer: ' Quero água ' }), { heard: 'Ich möchte Wasser.', action: 'wasser' });
  assert.equal(requests.length, 1);
  assert.deepEqual(requests[0].tools.map((t) => t.name), ['reaktion']);
  assert.deepEqual(requests[0].tools[0].parameters.properties.aktion.enum, Object.keys(ACTIONS));
});

test('askVovo: unbekannte action wird einmal neu gefragt und dann als Fehler gemeldet', async () => {
  const unknown = reaction({ verstanden: 'Ich möchte fliegen.', aktion: 'fliegen' });
  const failing = model(unknown);
  await assert.rejects(askVovo(failing.ask, { says: 'Oi', answer: 'voar' }), /keine brauchbare Antwort/);
  assert.equal(failing.requests.length, 2);

  const second = model(unknown, reaction({ verstanden: 'Ich möchte Salz.', aktion: 'salz' }));
  assert.equal((await askVovo(second.ask, { says: 'Oi', answer: 'sal' })).action, 'salz');
  assert.equal(second.requests.length, 2);
});

test('askVovo erfaehrt nichts ueber das Beduerfnis', async () => {
  const { ask, requests } = model(reaction({ verstanden: 'Ja.', aktion: 'plaudern' }));
  for (const need of NEEDS) await askVovo(ask, { says: need.says, answer: 'sim' });
  requests.forEach((request, i) => {
    const need = NEEDS[i];
    // Als Daten gehen nur ihr Satz und der Satz des Lerners mit, und die Anweisung ist fuer jedes Beduerfnis dieselbe.
    assert.deepEqual(JSON.parse(request.input[0].content), { oma_sagt: need.says, gast_sagt: 'sim' });
    assert.equal(request.instructions, requests[0].instructions);
    const sent = JSON.stringify(request);
    assert.ok(!sent.includes(need.task), need.task);
    assert.ok(!sent.includes(need.check), need.check);
  });
});
