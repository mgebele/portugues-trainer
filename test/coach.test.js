import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { createCoach } from '../tools/coach/server.mjs';
import { verifyIdToken } from '../tools/coach/anmeldung.mjs';
import { checkRequest } from '../tools/coach/modell.mjs';
import { callCoach, coachAvailable } from '../app/js/coach.js';
import { toolList } from '../app/js/agent.js';

// Testschluessel, nur fuer diesen Lauf erzeugt.
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'test', use: 'sig', alg: 'RS256' };
const encode = (data) => Buffer.from(JSON.stringify(data)).toString('base64url');
function idToken(claims, header = { alg: 'RS256', kid: 'test' }) {
  const head = `${encode(header)}.${encode(claims)}`;
  return `${head}.${sign('RSA-SHA256', Buffer.from(head), privateKey).toString('base64url')}`;
}

const AUTH = 'https://auth.openai.com';
const PLAN = 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct';
const question = { instructions: 'Hilf beim Lernen.', input: [{ role: 'user', content: 'Was war falsch?' }], tools: toolList() };
const reasoning = { type: 'reasoning', id: 'rs_1', summary: [], encrypted_content: 'xyz' };
const call = { type: 'function_call', id: 'fc_1', call_id: 'call_1', name: 'getMistakes', namespace: 'trainer', arguments: '{"limit":null}' };
const sse = (...events) => events.map((e) => `event: ${e.type}\r\ndata: ${JSON.stringify(e)}\r\n\r\n`).join('');
const done = (item, index) => ({ type: 'response.output_item.done', output_index: index, item });
const streamed = (...items) => sse(...items.map(done), { type: 'response.completed' });

// Attrappe fuer OpenAI. `fake` laesst sich je Test verstellen.
async function setup(t, dir, { homeAddress } = {}) {
  dir ??= await mkdtemp(path.join(tmpdir(), 'coach-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const fake = { now: 1798400000000, calls: [], claims: {}, scope: PLAN, stream: streamed(reasoning, call), tokens: 0 };
  const fetchFake = async (url, options = {}) => {
    assert.equal(options.redirect, 'error');
    const body = options.body instanceof URLSearchParams ? Object.fromEntries(options.body) : options.body && JSON.parse(options.body);
    fake.calls.push({ url, body, auth: options.headers?.authorization });
    if (fake.override?.[url]) return fake.override[url](body);
    switch (url) {
      case `${AUTH}/.well-known/openid-configuration`: return Response.json({
        issuer: AUTH, authorization_endpoint: `${AUTH}/api/accounts/authorize`, token_endpoint: `${AUTH}/api/accounts/oauth/token`,
        revocation_endpoint: `${AUTH}/api/accounts/oauth/revoke`, jwks_uri: `${AUTH}/.well-known/jwks.json`,
      });
      case `${AUTH}/.well-known/jwks.json`: return Response.json({ keys: [jwk] });
      case `${AUTH}/api/accounts/oauth/revoke`: return new Response('');
      case `${AUTH}/api/accounts/oauth/token`: {
        const n = ++fake.tokens;
        const seconds = fake.now / 1000;
        return Response.json({
          access_token: `GEHEIM-access-${n}`, refresh_token: `GEHEIM-refresh-${n}`, token_type: 'Bearer', expires_in: 3600, scope: fake.scope,
          id_token: idToken({ iss: AUTH, aud: body.client_id, sub: 'konto-1', nonce: fake.nonce, iat: seconds, exp: seconds + 3600, ...fake.claims }),
        });
      }
      case 'https://api.openai.com/v1/models': return Response.json({ models: [
        { slug: 'gpt-6.3-astra', display_name: 'GPT-6.3-Astra', visibility: 'list' },
        { slug: 'gpt-6-luna', display_name: 'GPT-6-Luna', visibility: 'list' }] });
      case 'https://api.openai.com/v1/responses': return new Response(fake.stream);
      default: throw new Error(`Unerwarteter Aufruf: ${url}`);
    }
  };
  const { server, homeServer } = createCoach({ fetch: fetchFake, dir, now: () => fake.now, homeAddress });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const { port, address } = server.address();
  assert.equal(address, '127.0.0.1');
  if (homeServer) {
    await new Promise((resolve) => homeServer.listen(port, homeAddress, resolve));
    t.after(() => { homeServer.closeAllConnections(); homeServer.close(); });
  }
  const home = `http://localhost:${port}`;

  const logged = [];
  t.mock.method(console, 'error', (...args) => logged.push(args.join(' ')));

  // node:http statt fetch, damit Host, Origin und roher Pfad frei waehlbar sind.
  const send = (method, url, { headers = {}, body, address: host = '127.0.0.1' } = {}) => new Promise((resolve, reject) => {
    const req = request({ host, port, method, path: url, headers: { host: `localhost:${port}`, ...headers } }, async (res) => {
      let text = '';
      for await (const chunk of res) text += chunk;
      resolve({ status: res.statusCode, headers: res.headers, text, json: () => JSON.parse(text) });
    });
    req.on('error', reject);
    req.end(body);
  });
  const post = (action, data = {}, headers = {}) => send('POST', `/coach/${action}`, {
    headers: { origin: home, 'content-type': 'application/json', ...headers }, body: JSON.stringify(data),
  });
  const callback = (query) => send('GET', `/auth/callback?${new URLSearchParams(query)}`, { headers: { host: `127.0.0.1:${port}` } });
  const start = async () => {
    const url = new URL((await post('login')).json().url);
    fake.nonce = url.searchParams.get('nonce');
    return url;
  };
  const login = async (extra = { client_id: 'oaiapp_1' }) => {
    const url = await start();
    return callback({ code: 'GEHEIM-code', state: url.searchParams.get('state'), ...extra });
  };
  const status = async () => (await post('status')).json();
  const called = (end) => fake.calls.filter((c) => c.url.endsWith(end));
  return { dir, fake, home, port, logged, send, post, callback, start, login, status, called };
}

test('Server liefert die App, aber nichts ausserhalb von app/', async (t) => {
  const { send } = await setup(t);
  const page = await send('GET', '/');
  assert.equal(page.status, 200);
  assert.match(page.text, /<main>/);
  assert.match((await send('GET', '/js/app.js')).headers['content-type'], /javascript/);
  for (const url of ['/../package.json', '/..%2fpackage.json', '/..%5cREADME.md', '/%2e%2e/tools/coach/server.mjs', '/..%2ftest%2fcoach.test.js', '/%00', '/%', '/js/']) {
    assert.equal((await send('GET', url)).status, 404, url);
  }
});

test('Anfragen von fremden Seiten werden abgewiesen', async (t) => {
  const { send, post, port, fake } = await setup(t);
  assert.equal((await send('GET', '/', { headers: { host: `boese.example:${port}` } })).status, 421);
  assert.equal((await post('login', {}, { host: `boese.example:${port}`, origin: `http://boese.example:${port}` })).status, 421);
  assert.equal((await post('login', {}, { origin: 'https://boese.example' })).status, 403);
  assert.equal((await post('login', {}, { origin: 'null' })).status, 403);
  assert.equal((await send('POST', '/coach/login', { headers: { 'content-type': 'application/json' }, body: '{}' })).status, 403);
  assert.equal((await post('login', {}, { 'content-type': 'text/plain' })).status, 415);
  assert.equal((await send('GET', '/coach/login')).status, 404);
  assert.equal((await post('respond', { gross: 'x'.repeat(3 * 1024 * 1024) })).status, 413);
  assert.equal((await post('constructor')).status, 405);
  assert.equal(fake.calls.length, 0);
});

test('Anmeldung fuehrt mit den dokumentierten Parametern zu OpenAI', async (t) => {
  const { start, port, dir } = await setup(t);
  const url = await start();
  assert.equal(url.origin + url.pathname, 'https://auth.openai.com/api/accounts/authorize');
  const { state: st, nonce, code_challenge: challenge, ext_agent_host_id: host, ...rest } = Object.fromEntries(url.searchParams);
  assert.deepEqual(rest, {
    client_id: 'dynamic_agent_client', agent_name_hint: 'Português Trainer', response_type: 'code',
    redirect_uri: `http://127.0.0.1:${port}/auth/callback`, scope: PLAN, resource: 'https://api.openai.com/v1', code_challenge_method: 'S256',
  });
  assert.match(host, /^urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-4/);
  for (const value of [st, nonce, challenge]) assert.match(value, /^[\w-]{43}$/);
  const again = await start();
  assert.notEqual(again.searchParams.get('state'), st);
  assert.equal(again.searchParams.get('ext_agent_host_id'), host);
  assert.deepEqual(JSON.parse(await readFile(path.join(dir, 'coach.json'), 'utf8')), { hostId: host });
});

test('Vom Rueckruf bis zur Antwort des Modells, ohne Geheimnisse in Datei, Antwort oder Log', async (t) => {
  const { start, callback, post, status, called, home, port, dir, logged } = await setup(t);
  const url = await start();
  const back = await callback({ code: 'GEHEIM-code', state: url.searchParams.get('state'), client_id: 'oaiapp_1' });
  assert.equal(back.status, 303);
  assert.equal(back.headers.location, `${home}/#coach`);

  const exchange = called('/oauth/token')[0].body;
  assert.equal(createHash('sha256').update(exchange.code_verifier).digest('base64url'), url.searchParams.get('code_challenge'));
  delete exchange.code_verifier;
  assert.deepEqual(exchange, {
    grant_type: 'authorization_code', client_id: 'oaiapp_1', code: 'GEHEIM-code',
    redirect_uri: `http://127.0.0.1:${port}/auth/callback`, resource: 'https://api.openai.com/v1',
  });
  assert.deepEqual(await status(), { signedIn: true, plan: true, message: '' });

  const reply = await post('respond', { ...question, model: 'gpt-6.3-astra', reasoning: { effort: 'high' }, store: true });
  assert.equal(reply.status, 200);
  assert.deepEqual(reply.json(), { model: 'GPT-6-Luna', output: [reasoning, call] });
  const [{ body, auth }] = called('/v1/responses');
  assert.equal(auth, 'Bearer GEHEIM-access-1');
  // Modell, Aufwand und Speicherung legt nur das Programm fest, auch wenn die Seite etwas anderes schickt.
  const { tools, ...rest } = body;
  assert.deepEqual(rest, {
    model: 'gpt-6-luna', reasoning: { effort: 'low' }, instructions: question.instructions, input: question.input, store: false, stream: true,
  });
  assert.equal(tools.length, 1);
  assert.equal(tools[0].type, 'namespace');
  assert.equal(tools[0].name, 'trainer');
  assert.deepEqual(tools[0].tools[0], { type: 'function', ...question.tools[0] });

  // Naechster Schritt: reasoning und Aufruf gehen unveraendert zurueck, die Modell-Liste wird nicht neu geholt.
  const next = [...question.input, reasoning, call, { type: 'function_call_output', call_id: 'call_1', output: '[]' }];
  await post('respond', { ...question, input: next });
  assert.deepEqual(called('/v1/responses')[1].body.input, next);
  assert.equal(called('/v1/models').length, 1);

  assert.deepEqual(await readdir(dir), ['coach.json']);
  const file = await readFile(path.join(dir, 'coach.json'), 'utf8');
  assert.deepEqual(Object.keys(JSON.parse(file)), ['hostId', 'clientId', 'sub']);
  for (const text of [file, reply.text, JSON.stringify(back.headers), ...logged]) assert.doesNotMatch(text, /GEHEIM/);

  // Zweite Anmeldung: gleiche client_id, kein neuer Name.
  const second = (await start()).searchParams;
  assert.equal(second.get('client_id'), 'oaiapp_1');
  assert.equal(second.has('agent_name_hint'), false);
});

test('Falscher state und wiederholter Rueckruf werden abgelehnt', async (t) => {
  const { start, callback, status, called, fake } = await setup(t);
  assert.equal((await callback({ code: 'x', state: '' })).status, 400);
  const url = await start();
  const good = { code: 'x', state: url.searchParams.get('state'), client_id: 'oaiapp_1' };
  assert.equal((await callback({ ...good, state: 'falsch' })).status, 400);
  assert.equal(called('/oauth/token').length, 0);
  assert.equal((await callback(good)).status, 303); // der echte Versuch gilt noch
  assert.equal((await callback(good)).status, 400);
  assert.equal((await status()).signedIn, true);
  const late = await start();
  fake.now += 16 * 60_000;
  assert.equal((await callback({ ...good, state: late.searchParams.get('state') })).status, 400);
});

test('Unvollstaendige oder abgelehnte Rueckrufe loesen keinen Code ein', async (t) => {
  const { login, status, called } = await setup(t);
  for (const extra of [{}, { client_id: 'dynamic_agent_client' }, { error: 'access_denied' }, { client_id: 'oaiapp_1', iss: 'https://boese.example' }]) {
    await login(extra);
    const { signedIn, message } = await status();
    assert.equal(signedIn, false);
    assert.ok(message);
  }
  assert.equal(called('/oauth/token').length, 0);
  await login();
  await login({ client_id: 'oaiapp_2' }); // andere Verbindung als gespeichert
  assert.equal(called('/oauth/token').length, 1);
});

test('Falsches ID-Token oder anderes Konto: keine Anmeldung, Zugang wird widerrufen', async (t) => {
  const { login, status, called, fake, post, logged } = await setup(t);
  fake.claims = { nonce: 'falsch' };
  await login();
  assert.equal((await status()).signedIn, false);
  assert.equal(called('/oauth/revoke').length, 1);
  fake.claims = {};
  await login({});
  assert.equal((await status()).signedIn, true);
  await post('logout');
  fake.claims = { sub: 'konto-2' };
  await login({});
  assert.match((await status()).message, /anderes ChatGPT-Konto/);
  assert.equal((await status()).signedIn, false);
  assert.doesNotMatch(logged.join(), /GEHEIM/);
});

test('ID-Token: Signatur, Issuer, Audience, Ablauf und nonce', () => {
  const now = 1798400000000;
  const claims = { iss: AUTH, aud: 'c', sub: 's', nonce: 'n', iat: now / 1000, exp: now / 1000 + 60 };
  const check = (token) => () => verifyIdToken(token, { keys: [jwk], clientId: 'c', nonce: 'n', now });
  assert.equal(check(idToken(claims))().sub, 's');
  assert.equal(check(idToken({ ...claims, aud: ['c'] }))().sub, 's');
  const other = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
  const [head, body] = idToken(claims).split('.');
  const forged = sign('RSA-SHA256', Buffer.from(`${head}.${body}`), other).toString('base64url');
  const cases = {
    id_token_signature: [`${head}.${body}.${forged}`, `${head}.${body}.`, idToken(claims, { alg: 'none', kid: 'test' }), idToken(claims, { alg: 'HS256', kid: 'test' })],
    id_token_key: [idToken(claims, { alg: 'RS256', kid: 'fremd' })],
    id_token_format: [undefined, 'a.b'],
    id_token_issuer: [idToken({ ...claims, iss: 'https://boese.example' })],
    id_token_audience: [idToken({ ...claims, aud: 'x' }), idToken({ ...claims, aud: ['c', 'x'] }), idToken({ ...claims, azp: 'x' })],
    id_token_time: [idToken({ ...claims, exp: now / 1000 - 61 }), idToken({ ...claims, exp: undefined }), idToken({ ...claims, iat: now / 1000 + 61 })],
    id_token_nonce: [idToken({ ...claims, nonce: 'x' }), idToken({ ...claims, nonce: undefined })],
    id_token_subject: [idToken({ ...claims, sub: '' })],
  };
  for (const [code, tokens] of Object.entries(cases)) for (const token of tokens) assert.throws(check(token), { code });
});

test('Ohne Freigabe fuer das Abo keine Anfrage, danach erneut fragen', async (t) => {
  const { login, start, status, post, called, fake } = await setup(t);
  assert.equal((await post('respond', question)).status, 401);
  fake.scope = 'openid profile email offline_access';
  await login();
  assert.deepEqual(await status(), { signedIn: true, plan: false, message: '' });
  assert.equal((await post('respond', question)).status, 403);
  assert.equal(called('/v1/responses').length, 0);
  assert.equal((await start()).searchParams.get('prompt'), 'consent');
});

test('Abgelaufener Zugang wird einmal erneuert, ein totes Refresh-Token meldet ab', async (t) => {
  const { login, status, post, called, fake } = await setup(t);
  await login();
  fake.now += 3600_000;
  const both = await Promise.all([post('respond', question), post('respond', question)]);
  assert.deepEqual(both.map((r) => r.status), [200, 200]);
  assert.equal(called('/oauth/token').length, 2);
  assert.deepEqual(called('/oauth/token')[1].body, {
    grant_type: 'refresh_token', client_id: 'oaiapp_1', refresh_token: 'GEHEIM-refresh-1', resource: 'https://api.openai.com/v1',
  });
  assert.equal(called('/v1/responses').at(-1).auth, 'Bearer GEHEIM-access-2');

  fake.now += 3600_000;
  const url = `${AUTH}/api/accounts/oauth/token`;
  fake.override = { [url]: () => new Response('', { status: 503 }) };
  assert.equal((await post('respond', question)).status, 502);
  assert.equal((await status()).signedIn, true); // voruebergehende Stoerung
  fake.override = { [url]: () => Response.json({ error: 'invalid_grant' }, { status: 400 }) };
  assert.equal((await post('respond', question)).status, 401);
  assert.equal((await status()).signedIn, false);
});

test('Abmelden widerruft bei OpenAI und sagt, wenn das nicht klappt', async (t) => {
  const { login, post, called, fake } = await setup(t);
  await login();
  assert.deepEqual((await post('logout')).json(), { signedIn: false, plan: false, message: '' });
  assert.deepEqual(called('/oauth/revoke')[0].body, { token: 'GEHEIM-refresh-1', token_type_hint: 'refresh_token', client_id: 'oaiapp_1' });
  await login({});
  fake.override = { [`${AUTH}/api/accounts/oauth/revoke`]: () => { throw new TypeError('kein Netz'); } };
  const { signedIn, message } = (await post('logout')).json();
  assert.equal(signedIn, false);
  assert.match(message, /nicht bestätigt/);
});

test('Fehler vom Modell werden verstaendlich gemeldet', async (t) => {
  const { login, post, fake } = await setup(t);
  await login();
  const ask = async () => { const r = await post('respond', question); return [r.status, r.json().error]; };
  const limit = { type: 'response.failed', response: { error: { code: 'subscription_sharing_usage_limit_exceeded', message: 'GEHEIM' } } };
  const [status, error] = await (fake.stream = sse(limit), ask());
  assert.equal(status, 502);
  assert.match(error, /Nutzungslimit/);
  assert.doesNotMatch(error, /GEHEIM/);
  for (const stream of [
    sse(done(call, 0)), // bricht ohne response.completed ab
    sse(done(call, 0), { type: 'response.incomplete' }),
    'data: {kaputt\n\n',
  ]) {
    fake.stream = stream;
    assert.match((await ask())[1], /abgebrochen/);
  }
  fake.override = { 'https://api.openai.com/v1/responses': () => Response.json({ detail: 'GEHEIM' }, { status: 403 }) };
  assert.match((await ask())[1], /erlaubt diese Anfrage nicht/);
});

test('Verbundenes Handy nutzt die Anmeldung vom PC, darf sie aber nicht aendern', async (t) => {
  const { login, post, send, status, port, called } = await setup(t, undefined, { homeAddress: '127.0.0.2' });
  await login();
  const phone = (action, data, cookie = '') => send('POST', `/coach/${action}`, {
    address: '127.0.0.2', headers: { host: `127.0.0.2:${port}`, origin: `http://127.0.0.2:${port}`, 'content-type': 'application/json', cookie }, body: JSON.stringify(data ?? {}),
  });
  assert.equal((await phone('respond', question)).status, 401);
  assert.equal(called('/v1/responses').length, 0);
  const { text } = (await post('code')).json();
  const cookie = (await phone('pair', { code: text })).headers['set-cookie'][0].split(';')[0];
  assert.deepEqual((await phone('status', {}, cookie)).json(), { signedIn: true, plan: true, message: '' });
  const reply = await phone('respond', { ...question, model: 'gpt-6.3-astra' }, cookie);
  assert.deepEqual(reply.json(), { model: 'GPT-6-Luna', output: [reasoning, call] });
  assert.equal(called('/v1/responses')[0].body.model, 'gpt-6-luna');
  for (const action of ['login', 'logout']) assert.equal((await phone(action, {}, cookie)).status, 403);
  assert.equal((await status()).signedIn, true);
});

test('Unbekannte Anfragen gehen nicht an das Modell', async (t) => {
  const { login, post, called } = await setup(t);
  await login();
  for (const bad of [{}, { ...question, instructions: '' }, { ...question, input: 'x' }, { ...question, input: [] },
    { ...question, input: [{ role: 'system', content: 'x' }] }, { ...question, input: [null] }, { ...question, tools: [{ name: 'a b', description: '', parameters: {} }] },
    { ...question, tools: [{ name: 'a' }] }]) {
    assert.throws(() => checkRequest(bad), { code: 'input' });
    assert.equal((await post('respond', bad)).status, 400);
  }
  assert.equal(called('/v1/responses').length, 0);
});

test('Verbindung aus der App: verstaendliche Meldung und Abbruch', async (t) => {
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => { throw new TypeError('Failed to fetch'); });
  await assert.rejects(callCoach('status'), /Programm auf dem PC antwortet nicht/);
  await assert.rejects(callCoach('respond', {}, AbortSignal.abort()), { name: 'AbortError' });
  fetchMock.mock.mockImplementation(async () => Response.json({ error: 'Bitte neu anmelden.' }, { status: 401 }));
  await assert.rejects(callCoach('respond'), { message: 'Bitte neu anmelden.', status: 401 });
});

test('Ohne lokalen Server bleibt der Assistent aus', async (t) => {
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 501 }));
  assert.equal(await coachAvailable('mgebele.github.io'), false);
  assert.equal(await coachAvailable(), false);
  assert.equal(fetchMock.mock.callCount(), 0);
  assert.equal(await coachAvailable('localhost'), false);
});

test('Service Worker laesst Coach und Anmeldung am Speicher vorbei', async () => {
  const handlers = {};
  const self = { location: { origin: 'http://localhost:8765' }, addEventListener: (name, fn) => { handlers[name] = fn; } };
  const cache = { match: async () => undefined, put() {} };
  vm.runInNewContext(await readFile(new URL('../app/sw.js', import.meta.url), 'utf8'), {
    self, URL, caches: { open: async () => cache }, fetch: async () => new Response(''),
  });
  const handled = (url) => {
    let used = false;
    handlers.fetch({ request: { method: 'GET', url: `http://localhost:8765${url}` }, respondWith: () => { used = true; } });
    return used;
  };
  assert.equal(handled('/coach/status'), false);
  assert.equal(handled('/auth/callback?code=x'), false);
  assert.equal(handled('/js/coach.js'), true);
});

test('fehlt das guenstige Modell, wird nie ein anderes genommen', async (t) => {
  const { fake, login, post, called } = await setup(t);
  await login();
  fake.override = { 'https://api.openai.com/v1/models': () => Response.json({ models: [
    { slug: 'gpt-6.3-astra', display_name: 'GPT-6.3-Astra', visibility: 'list' }, { slug: 'gpt-6-luna', visibility: 'hide' }] }) };
  const result = await post('respond', question);
  assert.equal(result.status, 502);
  assert.match(result.json().error, /gpt-6-luna.*Angeboten: gpt-6\.3-astra/);
  assert.equal(called('/responses').length, 0);
});
