import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countdown, createGame, MIN_CARDS, pickCards, playable, shuffle } from '../app/js/memory.js';
import { commands, MAX_GAMES } from '../app/js/commands.js';
import { createAgent, tools } from '../app/js/agent.js';
import { makePlan } from '../app/js/plan.js';

// Fester Zufall: 0.999... laesst beim Mischen alles an seinem Platz.
const keep = () => 0.999999;
// Wiederholbarer Zufall.
const seeded = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

const card = (id, over = {}) => ({ id, pt: `palavra ${id}`, de: `Wort ${id}`, media: { type: 'emoji', text: `bild-${id}` }, ...over });
const cards = (n) => Array.from({ length: n }, (_, i) => card(`k${i}`));
const ids = (list) => list.map((c) => c.id);

test('nur Karten mit Bild, Emoji oder Video spielen mit', () => {
  const list = [
    card('a'),
    card('b', { media: { type: 'image', url: 'https://x/b.jpg' } }),
    card('c', { media: { type: 'video', blobId: 'v1' } }),
    card('d', { media: null }),
    card('e', { media: undefined }),
  ];
  assert.deepEqual(ids(playable(list)), ['a', 'b', 'c']);
});

test('gleiche Woerter kommen nur einmal vor, Akzente und Artikel sind dabei egal', () => {
  const list = [card('a', { pt: 'a maçã' }), card('b', { pt: 'Maca' }), card('c', { pt: 'o pão' })];
  assert.deepEqual(ids(playable(list)), ['a', 'c']);
});

test('gleiche Bilder kommen nur einmal vor: Emoji, url und blobId', () => {
  const list = [
    card('a', { media: { type: 'emoji', text: '🍎' } }),
    card('b', { media: { type: 'emoji', text: '🍎' } }),
    card('c', { media: { type: 'image', url: 'https://x/1.jpg' } }),
    card('d', { media: { type: 'image', url: 'https://x/1.jpg' } }),
    card('e', { media: { type: 'image', blobId: 'f1' } }),
    card('f', { media: { type: 'video', blobId: 'f1' } }),
  ];
  assert.deepEqual(ids(playable(list)), ['a', 'c', 'e']);
});

test('Auswahl: hoechstens die gewuenschte Zahl, bei 40 gewuenscht und 25 da spielen alle 25', () => {
  assert.equal(pickCards(cards(25), 40, seeded(3)).length, 25);
  assert.equal(pickCards(cards(25), 12, seeded(3)).length, 12);
  assert.equal(new Set(ids(pickCards(cards(25), 20, seeded(3)))).size, 20);
  assert.ok(pickCards(cards(3), 12, seeded(3)).length < MIN_CARDS);
  assert.equal(pickCards([], 12).length, 0);
});

test('Auswahl ist zufaellig, mit festem Zufall wiederholbar', () => {
  const all = cards(30);
  assert.deepEqual(ids(pickCards(all, 12, seeded(7))), ids(pickCards(all, 12, seeded(7))));
  assert.notDeepEqual(ids(pickCards(all, 12, seeded(7))), ids(pickCards(all, 12, seeded(8))));
  assert.deepEqual(ids(shuffle(all, keep)), ids(all));
  assert.deepEqual(ids(all), ids(cards(30))); // die Liste selbst bleibt, wie sie ist
});

test('Countdown: 10 Sekunden bis 12 Karten, 16 bis 20, 30 darueber', () => {
  assert.deepEqual([4, 12, 13, 20, 21, 40].map(countdown), [10, 10, 16, 16, 30, 30]);
});

test('die Reihenfolge der Woerter ist unabhaengig von den Plaetzen', () => {
  const all = cards(12);
  const game = createGame(all, seeded(5));
  assert.deepEqual(ids(game.cards), ids(all));
  const order = [];
  while (game.current) {
    order.push(game.current.id);
    game.tap(game.current.id);
  }
  assert.deepEqual([...order].sort(), ids(all).sort());
  assert.notDeepEqual(order, ids(all));
});

test('richtig: die Karte bleibt offen, die Serie waechst, am Ende ist alles offen', () => {
  const game = createGame(cards(4), keep);
  assert.equal(game.current.id, 'k0');
  assert.deepEqual(game.tap('k0'), { result: 'right', card: game.cards[0], target: game.cards[0] });
  assert.equal(game.open, 1);
  assert.equal(game.streak, 1);
  assert.equal(game.current.id, 'k1');
  for (const id of ['k1', 'k2', 'k3']) game.tap(id);
  assert.equal(game.current, null);
  assert.deepEqual(game.summary(), { total: 4, firstTry: 4, misses: 0, bestStreak: 4, missed: [] });
});

test('offene, unbekannte Karten und Griffe nach dem Ende zaehlen nicht', () => {
  const game = createGame(cards(4), keep);
  game.tap('k0');
  assert.equal(game.tap('k0'), null);
  assert.equal(game.tap('fremd'), null);
  assert.equal(game.summary().misses, 0);
  assert.equal(game.streak, 1);
  for (const id of ['k1', 'k2', 'k3']) game.tap(id);
  assert.equal(game.tap('k0'), null);
});

test('falsch: das gesuchte Wort bleibt, die Serie endet', () => {
  const game = createGame(cards(4), keep);
  game.tap('k0');
  const miss = game.tap('k3');
  assert.equal(miss.result, 'wrong');
  assert.equal(miss.card.id, 'k3');
  assert.equal(miss.target.id, 'k1');
  assert.equal(game.current.id, 'k1');
  assert.equal(game.open, 1);
  assert.equal(game.streak, 0);
  game.tap('k1');
  assert.equal(game.streak, 0); // nicht beim ersten Griff
  assert.equal(game.summary().firstTry, 1);
});

test('zweiter Fehlgriff: richtige Karte zeigen, Wort ans Ende, dort wieder zwei Versuche', () => {
  const game = createGame(cards(4), keep);
  assert.equal(game.tap('k1').result, 'wrong');
  const second = game.tap('k2');
  assert.equal(second.result, 'reveal');
  assert.equal(second.target.id, 'k0');
  assert.equal(game.current.id, 'k1');
  assert.equal(game.open, 0); // die gezeigte Karte ist wieder zu
  for (const id of ['k1', 'k2']) game.tap(id);
  assert.equal(game.tap('k0').result, 'wrong'); // k3 ist dran
  game.tap('k3');
  assert.equal(game.current.id, 'k0');
  game.tap('k0');
  assert.equal(game.current, null);
  const summary = game.summary();
  assert.equal(summary.firstTry, 2); // k1 und k2; k0 und k3 lagen einmal daneben
  assert.equal(summary.misses, 3);
  assert.equal(summary.bestStreak, 2);
  assert.deepEqual(ids(summary.missed), ['k0', 'k3']);
});

test('das zurueckgestellte Wort ist das letzte: beim ersten Griff zaehlt es trotzdem nicht', () => {
  const game = createGame(cards(4), keep);
  game.tap('k1');
  game.tap('k1'); // k0 zweimal daneben
  for (const id of ['k1', 'k2', 'k3']) game.tap(id);
  assert.equal(game.current.id, 'k0');
  assert.equal(game.streak, 3);
  // Nur noch eine Karte ist zu: daneben greifen geht nicht mehr.
  assert.equal(game.tap('k1'), null);
  assert.equal(game.tap('k0').result, 'right');
  assert.equal(game.streak, 0);
  assert.equal(game.current, null);
  assert.equal(game.summary().firstTry, 3);
});

test('letztes Wort der Reihe zweimal falsch: es kommt nach dem uebrigen wieder', () => {
  const game = createGame(cards(4), keep);
  for (const id of ['k0', 'k1']) game.tap(id);
  game.tap('k3');
  assert.equal(game.tap('k3').result, 'reveal'); // k2 ans Ende, hinter k3
  assert.equal(game.current.id, 'k3');
  game.tap('k2');
  assert.equal(game.tap('k2').result, 'reveal'); // k3 wieder hinter k2
  assert.equal(game.current.id, 'k2');
  assert.equal(game.tap('k2').result, 'right');
  assert.equal(game.tap('k3').result, 'right');
  assert.deepEqual(game.summary(), { total: 4, firstTry: 2, misses: 4, bestStreak: 2, missed: [game.cards[2], game.cards[3]] });
});

const state = () => ({
  version: 1, groups: [{ id: 'g', name: 'Essen' }],
  cards: [{ ...card('a'), groupId: 'g', level: 2, due: 100 }],
  log: [{ t: 1, cardId: 'a', answer: 'manzana', correct: false }],
});

test('logGame haengt an, auch bei alten Staenden ohne games, und aendert sonst nichts', () => {
  const draft = state();
  commands.logGame.run(draft, { cards: 12, firstTry: 9, missed: ['o garfo'] }, 500);
  assert.deepEqual(draft.games, [{ t: 500, cards: 12, firstTry: 9, missed: ['o garfo'] }]);
  const { games, ...rest } = draft;
  assert.deepEqual(rest, state()); // weder log noch Level noch Termine
});

test(`nur die letzten ${MAX_GAMES} Spiele bleiben, getGames liefert die neuesten zuerst`, () => {
  const draft = state();
  assert.deepEqual(commands.getGames.run(draft), []);
  for (let t = 1; t <= MAX_GAMES + 3; t += 1) commands.logGame.run(draft, { cards: 4, firstTry: 4, missed: [] }, t);
  assert.equal(draft.games.length, MAX_GAMES);
  assert.equal(draft.games[0].t, 4);
  assert.deepEqual(commands.getGames.run(draft, { limit: 2 }).map((g) => g.t), [MAX_GAMES + 3, MAX_GAMES + 2]);
});

test('Assistent: getGames liest die Spiele, die Anweisung nennt sie einen schwachen Hinweis', async () => {
  const draft = state();
  commands.logGame.run(draft, { cards: 12, firstTry: 9, missed: ['o garfo'] }, new Date(2027, 0, 5, 14, 30).getTime());
  const requests = [];
  const agent = createAgent({
    ask: async (request) => {
      requests.push(structuredClone(request));
      return requests.length === 1
        ? [{ type: 'function_call', namespace: 'trainer', name: 'getGames', call_id: 'c1', arguments: '{"limit":null}' }]
        : [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Ok.' }] }];
    },
    getState: () => draft,
    update: async () => assert.fail('nur gelesen'),
  });
  await agent.send('Wie lief das Memory?');
  const [output] = requests[1].input.filter((i) => i.type === 'function_call_output');
  assert.deepEqual(JSON.parse(output.output), [{ t: '2027-01-05 14:30', cards: 12, firstTry: 9, missed: ['o garfo'] }]);
  assert.match(requests[0].instructions, /getGames/);
  assert.match(requests[0].instructions, /schwacher Hinweis/);
  assert.equal(Object.hasOwn(tools, 'logGame'), false); // Spiele schreibt nur die App
});

test('Tagesplan: Fehlgriffe der letzten drei Spiele als Daten, als schwacher Hinweis benannt', async () => {
  const draft = state();
  draft.cards[0].due = 0;
  let request;
  const ask = async (sent) => {
    request = sent;
    return [{ type: 'function_call', namespace: 'trainer', name: 'plan', call_id: 'c1', arguments: JSON.stringify({ title: 'Heute', reason: 'Fällig.', cardIds: ['a'] }) }];
  };
  const sent = () => JSON.parse(request.input[0].content).memory_fehlgriffe;
  await makePlan(ask, draft, 1000);
  assert.deepEqual(sent(), []); // alter Stand ohne games
  for (const [t, missed] of [['alt'], ['eins', 'zwei'], [], ['zwei', 'drei']].entries()) {
    commands.logGame.run(draft, { cards: 4, firstTry: 2, missed }, t);
  }
  await makePlan(ask, draft, 1000);
  assert.deepEqual(sent(), ['zwei', 'drei', 'eins']);
  assert.match(request.instructions, /schwacher Hinweis/);
});
