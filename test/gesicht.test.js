import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createTest, MAX_TALKS, MINUTES } from '../tools/gesicht/server.mjs';
import { createDownsampler, fromBase64, loudness, toBase64 } from '../tools/gesicht/ton.js';

const KEYS = { GEMINI_GRATIS_KEY: 'gratis-geheim', SIMLI_API_KEY: 'simli-geheim' };

async function setup(t, env, answers = {}) {
  const calls = [];
  const dir = answers.dir ?? await mkdtemp(path.join(tmpdir(), 'gesicht-'));
  const fetchStub = async (url, options) => {
    calls.push({ url, headers: options.headers, body: JSON.parse(options.body) });
    const [status, body] = url.includes('simli') ? answers.simli ?? [200, { session_token: 'gesicht-1' }] : answers.gemini ?? [200, { name: 'auth_tokens/1' }];
    return new Response(JSON.stringify(body), { status });
  };
  const server = createTest({ env, fetch: fetchStub, dir, now: () => 0 });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  t.after(async () => { server.close(); await rm(dir, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const begin = (origin = base) => fetch(`${base}/start`, { method: 'POST', headers: { origin } });
  return { base, begin, calls };
}

test('Start liefert nur kurzlebige Zugänge, nie die Schlüssel', async (t) => {
  const { begin, calls } = await setup(t, KEYS);
  const response = await begin();
  const text = await response.text();
  assert.equal(response.status, 200);
  assert.doesNotMatch(text, /geheim/);
  const { voice, face, minutes } = JSON.parse(text);
  assert.deepEqual({ voice, face, minutes }, { voice: 'auth_tokens/1', face: 'gesicht-1', minutes: MINUTES });
  const [gemini, simli] = calls;
  assert.equal(gemini.headers['x-goog-api-key'], 'gratis-geheim');
  assert.equal(gemini.body.uses, 1);
  assert.equal(simli.headers['x-simli-api-key'], 'simli-geheim');
  assert.ok(simli.body.maxSessionLength <= MINUTES * 60 + 30, 'die Gratis-Minuten sind begrenzt');
});

test('Ohne Simli-Schlüssel nur Stimme, ohne Gemini-Schlüssel eine klare Meldung', async (t) => {
  const voiceOnly = await setup(t, { GEMINI_GRATIS_KEY: 'gratis-geheim' });
  assert.equal((await (await voiceOnly.begin()).json()).face, null);
  assert.equal(voiceOnly.calls.length, 1);

  const none = await setup(t, { SIMLI_API_KEY: 'simli-geheim' });
  const response = await none.begin();
  assert.equal(response.status, 502);
  assert.match((await response.json()).error, /GEMINI_GRATIS_KEY/);
  assert.equal(none.calls.length, 0);
});

test('Nach der Höchstzahl an Gesprächen ist Schluss, auch nach einem Neustart und bei beschädigtem Zähler', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'gesicht-'));
  const first = await setup(t, KEYS, { dir });
  assert.equal((await (await first.begin()).json()).left, MAX_TALKS - 1);
  for (let i = 1; i < MAX_TALKS; i += 1) assert.equal((await first.begin()).status, 200);
  const again = await setup(t, KEYS, { dir });
  assert.match((await (await again.begin()).json()).error, /verbraucht/);
  await writeFile(path.join(dir, 'coach-test.json'), '{"talks":');
  assert.match((await (await again.begin()).json()).error, /nicht lesbar/);
  await writeFile(path.join(dir, 'coach-test.json'), '{}');
  assert.match((await (await again.begin()).json()).error, /beschädigt/);
  assert.equal(again.calls.length, 0);
});

test('Eine Absage des Dienstes kommt mit Grund an', async (t) => {
  const { begin } = await setup(t, KEYS, { simli: [403, { detail: 'FACE_NOT_ALLOWED' }] });
  assert.match((await (await begin()).json()).error, /Simli.*403.*FACE_NOT_ALLOWED/);
});

test('Fremde Seiten starten nichts, andere Dateien gibt es nicht', async (t) => {
  const { base, begin, calls } = await setup(t, KEYS);
  assert.equal((await begin('https://fremd.example')).status, 403);
  assert.equal(calls.length, 0);
  assert.equal((await fetch(`${base}/`)).status, 200);
  assert.equal((await fetch(`${base}/server.mjs`)).status, 404);
});

test('24 auf 16 kHz: gleiche Ausgabe, egal wie der Ton zerteilt ist', () => {
  const tone = Int16Array.from({ length: 2400 }, (_, i) => Math.round(8000 * Math.sin((2 * Math.PI * 300 * i) / 24000)));
  const whole = createDownsampler()(tone);
  assert.equal(whole.length, 1600);
  const down = createDownsampler();
  const parts = [tone.slice(0, 700), tone.slice(700, 701), tone.slice(701)].flatMap((part) => [...down(part)]);
  assert.deepEqual(parts, [...whole]);
  whole.forEach((value, i) => assert.ok(Math.abs(value - 8000 * Math.sin((2 * Math.PI * 300 * i) / 16000)) < 40, `Wert ${i}`));
});

test('Base64 hin und zurück, Lautstärke', () => {
  const samples = Int16Array.of(0, 1, -1, 32767, -32768);
  assert.deepEqual(fromBase64(toBase64(new Uint8Array(samples.buffer))), samples);
  assert.equal(loudness(new Int16Array(100)), 0);
  assert.equal(loudness(new Int16Array(100).fill(16384)), 0.5);
});
