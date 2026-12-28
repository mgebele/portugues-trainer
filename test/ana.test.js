import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createAna, LIMIT, readKeys, RESERVED, VOICE } from '../tools/coach/ana.mjs';
import { costOf } from '../app/js/talk.js';
import { createCoach } from '../tools/coach/server.mjs';

const KEYS = { GEMINI_GRATIS_KEY: 'geheim-gemini', SIMLI_API_KEY: 'geheim-simli' };
const NONE = { textIn: 0, audioIn: 0, textOut: 0, audioOut: 0 };

async function setup(t, { keys = KEYS, bundle = async () => 'export {}', dir, ...answers } = {}) {
  dir ??= await mkdtemp(path.join(tmpdir(), 'ana-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  t.mock.method(console, 'error', () => {});
  const fake = { now: new Date(2026, 11, 28, 12).getTime(), calls: [], ...answers };
  const fetchFake = async (url, options) => {
    assert.equal(options.redirect, 'error');
    fake.calls.push({ url, headers: options.headers, body: JSON.parse(options.body) });
    const [status, body] = url.includes('simli') ? fake.simli ?? [200, { session_token: 'gesicht-1' }] : fake.gemini ?? [200, { name: 'auth_tokens/1' }];
    return new Response(JSON.stringify(body), { status });
  };
  const options = { fetch: fetchFake, dir, now: () => fake.now, keys: async () => keys, bundle };
  return { dir, fake, options, ana: createAna(options) };
}

test('Start liefert kurzlebige Zugänge und nie die Schlüssel', async (t) => {
  const { ana, fake } = await setup(t);
  const access = await ana.start();
  assert.doesNotMatch(JSON.stringify(access), /geheim/);
  assert.equal(access.voice.token, 'auth_tokens/1');
  assert.equal(access.face, 'gesicht-1');
  const [gemini, simli] = fake.calls;
  assert.equal(gemini.headers['x-goog-api-key'], KEYS.GEMINI_GRATIS_KEY);
  assert.equal(gemini.body.uses, 1);
  assert.ok(Date.parse(gemini.body.expireTime) - fake.now <= (LIMIT.minutes + 3) * 60_000);
  assert.ok(simli.body.maxSessionLength <= LIMIT.minutes * 60 + 30);
});

test('Ohne Gesicht geht es mit der Stimme weiter, mit Grund', async (t) => {
  const cases = [
    [{ keys: { ...KEYS, SIMLI_API_KEY: '' } }, /SIMLI_API_KEY/],
    [{ bundle: async () => { throw new Error('fehlt'); } }, /npm ci/],
    [{ simli: [429, {}] }, /Kontingent/],
  ];
  for (const [options, reason] of cases) {
    const { ana } = await setup(t, options);
    const access = await ana.start();
    assert.equal(access.face, null);
    assert.match(access.problem, reason);
    assert.equal(access.voice.token, 'auth_tokens/1');
  }
});

test('Ohne Stimme beginnt nichts, und es wird nichts gezählt', async (t) => {
  const none = await setup(t, { keys: { GEMINI_GRATIS_KEY: '', SIMLI_API_KEY: '' } });
  assert.deepEqual(await none.ana.status(), { voice: false, face: false, left: 8, usd: 0, limit: LIMIT });
  await assert.rejects(none.ana.start(), /GEMINI_GRATIS_KEY/);
  assert.equal(none.fake.calls.length, 0);

  const refused = await setup(t, { gemini: [403, {}] });
  await assert.rejects(refused.ana.start(), /Gemini lehnt ab \(403\)/);
  assert.equal((await refused.ana.status()).usd, 0);
});

test('Grenze: ohne gemeldeten Verbrauch stoppt das Geld, mit Verbrauch die Zahl der Gespräche', async (t) => {
  const lost = await setup(t);
  const most = Math.floor(LIMIT.usd / RESERVED);
  for (let i = 0; i < most; i += 1) await lost.ana.start();
  await assert.rejects(lost.ana.start(), { code: 'limit' });
  assert.ok((await lost.ana.status()).usd <= LIMIT.usd);
  // Auch nach einem Neustart.
  await assert.rejects(createAna(lost.options).start(), { code: 'limit' });

  const cheap = await setup(t);
  for (let i = 0; i < LIMIT.talks; i += 1) {
    const { id } = await cheap.ana.start();
    await cheap.ana.finish({ id, usage: { ...NONE, audioOut: 1000 } });
  }
  assert.equal((await cheap.ana.status()).left, 0);
  await assert.rejects(cheap.ana.start(), { code: 'limit' });
  cheap.fake.now = new Date(2027, 0, 1, 12).getTime();
  assert.ok((await cheap.ana.status()).left > 0, 'im neuen Monat geht es weiter');
});

test('Gleichzeitige Starts kommen nicht über die Grenze', async (t) => {
  const { ana } = await setup(t);
  const results = await Promise.allSettled(Array.from({ length: 20 }, () => ana.start()));
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, Math.floor(LIMIT.usd / RESERVED));
});

test('Verbrauch: Preise je Art, nur einmal je Gespräch, Unsinn wird abgelehnt', async (t) => {
  assert.equal(costOf({ textIn: 1e6, audioIn: 1e6, textOut: 1e6, audioOut: 1e6 }, VOICE.prices), 0.75 + 3 + 4.5 + 12);
  const { ana } = await setup(t);
  const { id } = await ana.start();
  for (const usage of [undefined, {}, { ...NONE, audioIn: -1 }, { ...NONE, audioIn: 0.5 }, { ...NONE, audioIn: '1' }]) {
    await assert.rejects(ana.finish({ id, usage }), { code: 'input' });
  }
  assert.equal((await ana.status()).usd, RESERVED);
  await ana.finish({ id, usage: { ...NONE, audioOut: 10_000 } });
  await ana.finish({ id, usage: NONE });
  assert.equal((await ana.status()).usd, 0.12);
});

test('Nie begonnen: zählt nicht, ein abgeschlossenes Gespräch lässt sich so nicht löschen', async (t) => {
  const { ana } = await setup(t);
  const { id } = await ana.start();
  await ana.finish({ id, unused: true });
  assert.equal((await ana.status()).usd, 0);
  const real = await ana.start();
  await ana.finish({ id: real.id, usage: { ...NONE, audioOut: 10_000 } });
  await ana.finish({ id: real.id, unused: true });
  assert.equal((await ana.status()).usd, 0.12);
});

test('Ein beschädigter Zähler wird gemeldet, nicht von vorn begonnen', async (t) => {
  const { ana, dir, fake } = await setup(t);
  await ana.start();
  const file = path.join(dir, 'ana.json');
  for (const broken of ['{"month":', '{}', (await readFile(file, 'utf8')).replace(String(RESERVED), '-1')]) {
    await writeFile(file, broken);
    await assert.rejects(ana.start(), /ana\.json.*beschädigt/);
  }
  assert.equal(fake.calls.length, 2);
});

test('Schlüssel: Umgebung vor Datei, sonst leer', async (t) => {
  const { dir } = await setup(t);
  const file = path.join(dir, '.env');
  assert.deepEqual(await readKeys({}, file), { GEMINI_GRATIS_KEY: '', SIMLI_API_KEY: '' });
  await writeFile(file, 'ANDERES=x\nGEMINI_GRATIS_KEY=aus-datei\nSIMLI_API_KEY="auch"\n');
  assert.deepEqual(await readKeys({ GEMINI_GRATIS_KEY: 'aus-umgebung' }, file), { GEMINI_GRATIS_KEY: 'aus-umgebung', SIMLI_API_KEY: 'auch' });
});

test('Nur dieser PC und nur die eigene Seite kommen an Ana', async (t) => {
  const { options, fake } = await setup(t);
  const { bundle, keys, ...rest } = options;
  const { server, homeServer, devices } = createCoach({ ...rest, homeAddress: '127.0.0.2', ana: { bundle, keys } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  await new Promise((resolve) => homeServer.listen(port, '127.0.0.2', resolve));
  t.after(() => [server, homeServer].forEach((s) => { s.closeAllConnections(); s.close(); }));
  const post = (host, action, headers = {}) => fetch(`http://${host}:${port}/coach/${action}`, {
    method: 'POST', headers: { origin: `http://${host}:${port}`, 'content-type': 'application/json', ...headers }, body: '{}',
  });
  const cookie = `trainer=${await devices.pair(devices.newCode().text, '')}`;
  for (const action of ['ana-status', 'ana-start', 'ana-finish']) {
    assert.equal((await post('127.0.0.2', action, { cookie })).status, 403, action);
    assert.equal((await post('127.0.0.1', action, { origin: 'https://fremd.example' })).status, 403, action);
  }
  assert.equal((await fetch(`http://127.0.0.2:${port}/coach/gesicht.js`, { headers: { cookie } })).status, 404);
  assert.equal(fake.calls.length, 0);
  assert.equal((await post('127.0.0.1', 'ana-start')).status, 200);
  assert.match((await fetch(`http://127.0.0.1:${port}/coach/gesicht.js`)).headers.get('content-type'), /javascript/);
});
