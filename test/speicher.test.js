// Der Speicher dieses Browsers (ohne Programm auf dem PC), Sicherungen und der Service Worker.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { commands } from '../app/js/commands.js';

// Kleiner Ersatz fuer IndexedDB: Transaktionen laufen nacheinander, erst am Ende gilt das Geschriebene.
function fakeIndexedDB({ failPut = null } = {}) {
  const data = { kv: new Map(), media: new Map() };
  let queue = Promise.resolve();
  const tick = () => new Promise((resolve) => setImmediate(resolve));
  const database = {
    createObjectStore() {},
    transaction(name) {
      const draft = new Map(data[name]);
      const requests = [];
      const tx = { error: null, aborted: false, abort() { tx.aborted = true; } };
      const add = (work) => { const request = { work, result: undefined, error: null }; requests.push(request); return request; };
      tx.objectStore = () => ({
        get: (key) => add(() => structuredClone(draft.get(key))),
        put: (value, key) => add(() => { if (failPut) throw failPut; draft.set(key, structuredClone(value)); return key; }),
      });
      const mine = queue;
      queue = (async () => {
        await mine;
        // Wer hier liest, muss den Stand nach der vorigen Transaktion sehen.
        draft.clear();
        data[name].forEach((value, key) => draft.set(key, value));
        await tick();
        while (requests.length && !tx.aborted) {
          const request = requests.shift();
          try {
            request.result = request.work();
            request.onsuccess?.();
          } catch (error) {
            request.error = error;
            tx.onerror?.(); // wie im Browser: Der Grund steht hier noch nicht in tx.error
            tx.error = error;
            tx.aborted = true;
          }
        }
        if (tx.aborted) return tx.onabort?.();
        data[name] = draft;
        tx.oncomplete?.();
      })();
      return tx;
    },
  };
  return {
    data,
    open() {
      const request = { result: database };
      setImmediate(() => request.onsuccess());
      return request;
    },
  };
}

let pages = 0;
async function openPage() {
  const store = await import(`../app/js/store.js?eigen=${pages += 1}`);
  store.use(store.own, await store.own.load());
  return { store, run: (name, args) => store.update((draft) => commands[name].run(draft, args)) };
}
async function withDatabase(t, options) {
  const before = globalThis.indexedDB;
  globalThis.indexedDB = fakeIndexedDB(options);
  t.after(() => { globalThis.indexedDB = before; });
  return globalThis.indexedDB.data;
}

test('Zwei Seiten im selben Browser: keine ueberschreibt den Fortschritt der anderen', async (t) => {
  const data = await withDatabase(t);
  const [a, b] = [await openPage(), await openPage()];
  const card = a.store.state.cards[0];
  await a.run('submitAnswer', { cardId: card.id, answer: card.pt });
  await b.run('addGroup', { name: 'Rio' });
  const saved = data.kv.get('state');
  assert.equal(saved.log.length, 1);
  assert.equal(saved.cards[0].level, 2);
  assert.ok(saved.groups.some((g) => g.name === 'Rio'));
  assert.equal(b.store.state.cards[0].level, 2);

  // Die erste Seite holt sich das Neue, wenn der Nutzer zu ihr zurueckkommt.
  assert.equal(await a.store.sync(), true);
  assert.ok(a.store.state.groups.some((g) => g.name === 'Rio'));
  assert.equal(await a.store.sync(), false);
});

test('Ein Stand von vor der Nummer laeuft weiter', async (t) => {
  const data = await withDatabase(t);
  data.kv.set('state', { version: 1, groups: [{ id: 'g', name: 'Alt' }], cards: [], log: [] });
  const page = await openPage();
  assert.equal(await page.store.sync(), false);
  await page.run('addGroup', { name: 'Neu' });
  assert.deepEqual(data.kv.get('state').groups.map((g) => g.name), ['Alt', 'Neu']);
});

test('Scheitert das Speichern, kommt der echte Grund und der alte Stand bleibt', async (t) => {
  await withDatabase(t, { failPut: new Error('Speicher voll') });
  const page = await openPage();
  const before = page.store.state;
  await assert.rejects(page.run('addGroup', { name: 'Rio' }), /Speicher voll/);
  assert.equal(page.store.state, before);
});

test('Sicherung: Beschaedigtes wird abgelehnt, bevor es den Stand ersetzt', async () => {
  const { readBackup } = await import('../app/js/store.js');
  const good = { app: 'portugues-trainer', state: { version: 1, groups: [{ id: 'g', name: 'Essen' }], cards: [{ id: 'a', groupId: 'g', pt: 'o pão', de: 'das Brot', level: 1, due: 0 }], log: [] }, media: {} };
  const file = (value) => new Blob([typeof value === 'string' ? value : JSON.stringify(value)]);
  assert.deepEqual((await readBackup(file(good))).state, good.state);
  const broken = (extra) => ({ ...good, state: { ...good.state, ...extra } });
  for (const bad of ['kein JSON', 'null', '[]', { ...good, app: 'andere' }, { ...good, state: null }, broken({ cards: [null] }), broken({ cards: [{ id: 'a' }] }), broken({ groups: [7] }), broken({ log: [null] })]) {
    await assert.rejects(readBackup(file(bad)), /keine Sicherung dieser App/, JSON.stringify(bad));
  }
});

async function worker({ fetch, cached }) {
  const handlers = {};
  const kept = new Map();
  const timers = [];
  const self = { location: { origin: 'https://app.test' }, addEventListener: (name, fn) => { handlers[name] = fn; }, clients: { claim: async () => 'claimed' } };
  const cache = { match: async () => cached, put: (request, response) => kept.set(request.url, response) };
  vm.runInNewContext(await readFile(new URL('../app/sw.js', import.meta.url), 'utf8'), {
    self, URL, fetch, caches: { open: async () => cache }, setTimeout: (fn, ms) => timers.push({ fn, ms }), clearTimeout() {},
  });
  const get = (url, mode = 'cors') => {
    let answer;
    handlers.fetch({ request: { method: 'GET', url, mode }, respondWith: (promise) => { answer = promise; } });
    return answer;
  };
  return { handlers, kept, timers, get };
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

test('Offline: frisch aus dem Netz, sonst die gespeicherte Datei', async () => {
  const old = new Response('alt');
  const fresh = await worker({ cached: old, fetch: async () => new Response('neu') });
  assert.equal(await (await fresh.get('https://app.test/js/app.js')).text(), 'neu');
  assert.equal(fresh.kept.size, 1);
  for (const fetch of [async () => { throw new TypeError('offline'); }, async () => new Response('kaputt', { status: 503 })]) {
    assert.equal(await (await worker({ cached: old, fetch })).get('https://app.test/js/app.js'), old);
  }
  const nothing = await worker({ cached: undefined, fetch: async () => { throw new TypeError('offline'); } });
  await assert.rejects(nothing.get('https://app.test/js/app.js'), /offline/);
});

test('Haengt das Netz, kommt nach kurzer Zeit die gespeicherte Datei, und die naechsten sofort', async () => {
  const old = new Response('alt');
  let asked = 0;
  const { get, timers } = await worker({ cached: old, fetch: () => { asked += 1; return new Promise(() => {}); } });
  // Eine einzelne Datei wartet weiter, sonst mischten sich nach einem Update alte und neue.
  get('https://app.test/js/app.js');
  await settle();
  assert.equal(timers.length, 0);
  const answer = get('https://app.test/', 'navigate');
  await settle();
  assert.equal(timers.length, 1);
  assert.ok(timers[0].ms <= 5000);
  timers[0].fn();
  assert.equal(await answer, old);
  assert.equal(await get('https://app.test/js/learn.js'), old);
  assert.equal(asked, 2);
});
