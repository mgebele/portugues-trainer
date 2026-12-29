import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { watch } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createCoach, start } from '../tools/coach/server.mjs';
import { chooseAddress, privateAddresses } from '../tools/coach/netz.mjs';
import { mediaType } from '../tools/coach/stand.mjs';
import { createAgent } from '../app/js/agent.js';
import { applyChanges, diff } from '../app/js/changes.js';
import { coachAvailable } from '../app/js/coach.js';
import { commands } from '../app/js/commands.js';
import { createShared, moveIn, openShared } from '../app/js/shared.js';

const HOME = '127.0.0.2'; // steht fuer die Adresse im Heimnetz, ohne echtes Netz
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const PROTECTED = ['status', 'respond', 'state', 'save', 'media', 'login', 'logout', 'devices', 'code', 'remove',
  'ana-status', 'ana-start', 'ana-finish'];

const base = () => ({
  version: 1,
  groups: [{ id: 'g', name: 'Essen' }],
  cards: [
    { id: 'a', groupId: 'g', pt: 'a maçã', de: 'der Apfel', media: { type: 'image', blobId: 'foto-1' }, hint: true, level: 1, due: 0 },
    { id: 'b', groupId: 'g', pt: 'o pão', de: 'das Brot', media: null, hint: false, level: 1, due: 0 },
  ],
  log: [],
});

async function setup(t, { homeAddress = HOME } = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), 'heimnetz-'));
  const clock = { now: 1798400000000 };
  const coach = createCoach({ dir, now: () => clock.now, homeAddress, fetch: async () => { throw new Error('kein Netz im Test'); } });
  const listen = (server, port, address) => new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, address, resolve); });
  await listen(coach.server, 0, '127.0.0.1');
  const { port } = coach.server.address();
  if (coach.homeServer) await listen(coach.homeServer, port, homeAddress);
  t.after(async () => {
    for (const server of [coach.server, coach.homeServer]) { server?.closeAllConnections(); server?.close(); }
    await rm(dir, { recursive: true, force: true });
  });
  const logged = [];
  t.mock.method(console, 'error', (...args) => logged.push(args.join(' ')));

  // Ein Geraet mit eigenem Cookie. address: worueber es sich verbindet, name: was es als Host nennt.
  function device(address, name = address) {
    const jar = { cookie: '' };
    const send = (method, url, { headers = {}, body } = {}) => new Promise((resolve, reject) => {
      const all = { host: `${name}:${port}`, ...(jar.cookie ? { cookie: jar.cookie } : {}), ...headers };
      const req = request({ host: address, port, method, path: url, headers: all }, async (res) => {
        const chunks = [];
        for await (const chunk of res) chunks.push(chunk);
        const bytes = Buffer.concat(chunks);
        if (res.headers['set-cookie']) jar.cookie = res.headers['set-cookie'][0].split(';')[0];
        resolve({ status: res.statusCode, headers: res.headers, bytes, text: String(bytes), json: () => JSON.parse(bytes) });
      });
      req.on('error', reject);
      req.end(body);
    });
    const post = (action, data = {}, headers = {}) => send('POST', `/coach/${action}`, {
      headers: { origin: `http://${name}:${port}`, 'content-type': 'application/json', ...headers }, body: JSON.stringify(data),
    });
    // Wie callCoach in der App.
    const call = async (action, data) => {
      const res = await post(action, data);
      if (res.status !== 200) throw Object.assign(new Error(res.json().error), { status: res.status, code: res.json().code });
      return res.json();
    };
    return { jar, send, post, call };
  }
  const pc = device('127.0.0.1', 'localhost');
  const phone = device(HOME);
  const pair = async (who = phone) => {
    const { text } = (await pc.post('code')).json();
    const res = await who.post('pair', { code: text });
    assert.equal(res.status, 200);
    return text;
  };
  return { dir, clock, port, logged, coach, device, pc, phone, pair };
}

// Eine offene Seite: echtes store.js mit eigenem Zustand, verbunden mit dem echten Programm.
let pages = 0;
async function openPage(device, state) {
  const store = await import(`../app/js/store.js?seite=${pages += 1}`);
  const shared = createShared({ call: device.call });
  store.use(shared, state ?? await shared.load());
  return { store, shared, run: (name, args) => store.update((draft) => commands[name].run(draft, args)) };
}
const saved = async (dir) => JSON.parse(await readFile(path.join(dir, 'stand.json'), 'utf8'));

// Speicher des Browsers am PC, sonst IndexedDB.
function browser(state, photos = {}) {
  const box = { state, moved: false };
  return { box, peek: async () => ({ ...box }), markMoved: async () => { box.moved = true; }, getMedia: async (id) => photos[id] };
}
const fresh = () => ({ version: 1, groups: [], cards: [], log: [] });

test('Ohne Schalter gibt es keinen Zugang ueber die Heimnetz-Adresse', async (t) => {
  const { coach, phone, pc } = await setup(t, { homeAddress: null });
  assert.equal(coach.homeServer, null);
  assert.equal(coach.server.address().address, '127.0.0.1');
  await assert.rejects(phone.send('GET', '/'), { code: 'ECONNREFUSED' });
  assert.equal((await pc.send('GET', '/', { headers: { host: `${HOME}:${coach.server.address().port}` } })).status, 421);
  assert.equal((await pc.post('devices')).json().address, null);
});

test('Startschalter: nur --heimnetz, nur private Adressen dieses PCs', async () => {
  for (const args of [['--heimnet'], ['heimnetz'], ['--heimnetz', 'x'], ['--port=1']]) await assert.rejects(start(args), /Unbekannte Angabe/);
  for (const address of ['0.0.0.0', '8.8.8.8', '127.0.0.1', '::']) await assert.rejects(start([`--heimnetz=${address}`]), /keine private Adresse/);
});

test('Adresse waehlen: WSL, Hyper-V, VPN und oeffentliche Adressen nicht von selbst', () => {
  const v4 = (address, extra = {}) => [{ address, netmask: '255.255.255.0', family: 'IPv4', internal: false, ...extra }];
  const found = privateAddresses({
    'vEthernet (WSL (Hyper-V firewall))': v4('192.168.240.1'),
    Tailscale: v4('100.113.173.2'),
    'Firmen-VPN': v4('10.8.0.2'),
    'Unbekannter Tunnel': v4('10.9.0.2', { netmask: '255.255.255.255' }),
    Mobilfunk: v4('93.184.216.34'),
    'Falsch privat': v4('172.32.0.1'),
    Ethernet: v4('10.0.0.5'),
    WLAN: [{ address: 'fe80::1', family: 'IPv6', internal: false }, ...v4('192.168.178.20')],
    Loopback: v4('127.0.0.1', { internal: true }),
  });
  assert.deepEqual(found.map((f) => f.address), ['192.168.178.20', '10.0.0.5', '192.168.240.1', '10.8.0.2', '10.9.0.2']);
  assert.deepEqual(chooseAddress(found), { address: '192.168.178.20', others: [{ name: 'Ethernet', address: '10.0.0.5', virtual: false }] });
  assert.equal(chooseAddress(found, '192.168.240.1').address, '192.168.240.1');
  assert.throws(() => chooseAddress(found, '93.184.216.34'), /keine private Adresse/);
  assert.throws(() => chooseAddress(found.filter((f) => f.virtual)), /--heimnetz=<Adresse>[^]*192\.168\.240\.1/);
  assert.throws(() => chooseAddress([]), /Keine Adresse/);
});

test('Fremdes Geraet: nur die leere App, sonst ueberall 401', async (t) => {
  const { pc, phone, device } = await setup(t);
  await pc.post('media', { id: 'foto-1', data: JPEG.toString('base64') });
  await pc.post('save', { version: null, state: base() });
  const wrong = device(HOME);
  wrong.jar.cookie = `trainer=${'A'.repeat(43)}`;
  for (const stranger of [phone, wrong]) {
    assert.equal((await stranger.send('GET', '/')).status, 200);
    assert.deepEqual((await stranger.post('access')).json(), { local: false, paired: false });
    for (const action of PROTECTED) {
      const res = await stranger.post(action);
      assert.equal(res.status, 401, action);
      assert.deepEqual(Object.keys(res.json()), ['error', 'code']);
    }
    assert.equal((await stranger.send('GET', '/coach/media/foto-1')).status, 401);
    assert.equal((await stranger.send('GET', '/coach/media/gibt-es-nicht')).status, 401);
  }
  assert.deepEqual((await pc.post('access')).json(), { local: true, paired: true });
});

test('Kopplung: Code gilt einmal, Zugang als HttpOnly-Cookie, auf der Platte nur der Hash', async (t) => {
  const { pc, phone, pair, device, dir, logged } = await setup(t);
  await pc.post('save', { version: null, state: base() });
  const { text } = (await pc.post('code')).json();
  assert.match(text, /^\d{8}$/);
  const res = await phone.post('pair', { code: ` ${text.slice(0, 4)} ${text.slice(4)}` }, { 'user-agent': 'Mozilla/5.0 (Linux; Android 10; K) Chrome/143 Mobile Safari/537.36' });
  assert.equal(res.status, 200);
  const [cookie] = res.headers['set-cookie'];
  assert.match(cookie, /^trainer=[\w-]{43}; HttpOnly; SameSite=Strict; Path=\/; Max-Age=\d+$/);
  const token = phone.jar.cookie.split('=')[1];
  assert.deepEqual((await phone.post('access')).json(), { local: false, paired: true });
  assert.deepEqual((await phone.post('state')).json().state, base());

  assert.equal((await device(HOME).post('pair', { code: text })).status, 403); // schon benutzt
  const files = (await readdir(dir)).filter((name) => name.endsWith('.json'));
  for (const text2 of [res.text, ...logged, ...await Promise.all(files.map((name) => readFile(path.join(dir, name), 'utf8')))]) {
    assert.ok(!text2.includes(token) && !text2.includes(text));
  }

  // Am PC sehen und entfernen. Danach ist das Handy sofort draussen, das andere Geraet nicht.
  const other = device(HOME);
  await pair(other);
  const { devices } = (await pc.post('devices')).json();
  assert.deepEqual(devices.map((d) => d.name), ['Android, Chrome', 'Gerät']);
  assert.deepEqual(Object.keys(devices[0]), ['id', 'name', 'added']);
  await pc.post('remove', { id: devices[0].id });
  assert.equal((await phone.post('state')).status, 401);
  assert.equal((await other.post('state')).status, 200);
});

test('Kopplung uebersteht einen Neustart, der Code nicht', async (t) => {
  const { phone, pair, pc, dir, clock } = await setup(t);
  await pair();
  await pc.post('code');
  const again = createCoach({ dir, now: () => clock.now, homeAddress: HOME });
  assert.equal(await again.devices.isPaired(phone.jar.cookie.split('=')[1]), true);
  assert.equal(await again.devices.isPaired(undefined), false);
  assert.equal(again.devices.currentCode(), null);
});

test('Falscher und abgelaufener Code, Sperre ueber alle Geraete zusammen', async (t) => {
  const { pc, phone, device, clock } = await setup(t);
  const newCode = async () => (await pc.post('code')).json().text;
  const wrongFor = (code) => (code === '00000000' ? '11111111' : '00000000');
  assert.equal((await phone.post('pair', { code: '12345678' })).status, 403); // es gibt noch keinen

  const late = await newCode();
  clock.now += 10 * 60_000;
  assert.equal((await phone.post('pair', { code: late })).status, 403);

  // Gleichzeitig und von verschiedenen Geraeten: Es zaehlt jeder Versuch.
  const code = await newCode();
  const tries = await Promise.all(Array.from({ length: 8 }, () => device(HOME).post('pair', { code: wrongFor(code) })));
  assert.deepEqual(tries.map((r) => r.status).sort(), [403, 403, 403, 403, 403, 403, 403, 429]);
  assert.equal((await phone.post('pair', { code })).status, 403); // auch der richtige geht nicht mehr
  assert.equal((await pc.post('devices')).json().code, null);

  const next = await newCode();
  for (const bad of [undefined, null, {}, '']) assert.equal((await phone.post('pair', { code: bad })).status, 403);
  assert.equal((await phone.post('pair', { code: next })).status, 200); // beim fuenften Versuch richtig
  assert.equal((await phone.post('pair', { code: 'x'.repeat(5000) })).status, 413);
});

test('Anmelden, Abmelden und Geraete gehen nur am PC: Verbindung und Host zaehlen', async (t) => {
  const { phone, pair, pc, device } = await setup(t);
  await pair();
  for (const action of ['login', 'logout', 'devices', 'code', 'remove']) {
    const res = await phone.post(action);
    assert.equal(res.status, 403, action);
    assert.match(res.json().error, /nur am PC/);
  }
  assert.equal((await phone.send('GET', '/auth/callback?code=x&state=y')).status, 404);
  // Das Handy gibt sich als localhost aus, oder der PC nutzt die Heimnetz-Adresse.
  const liar = device(HOME, 'localhost');
  assert.equal((await liar.post('code')).status, 421);
  assert.equal((await device('127.0.0.1', HOME).post('code')).status, 421);
  assert.equal((await device(HOME).post('code')).status, 401);
  assert.equal((await pc.post('code')).status, 200);
});

test('Fremder Host und Origin werden auch im Heimnetz abgewiesen, mit gueltigem Cookie', async (t) => {
  const { phone, pair, pc, port } = await setup(t);
  await pc.post('save', { version: null, state: base() });
  await pair();
  assert.equal((await phone.post('state', {}, { host: `boese.example:${port}`, origin: `http://boese.example:${port}` })).status, 421);
  assert.equal((await phone.send('GET', '/coach/media/foto-1', { headers: { host: `boese.example:${port}` } })).status, 421);
  for (const origin of ['http://boese.example', 'null', `http://localhost:${port}`]) assert.equal((await phone.post('state', {}, { origin })).status, 403);
  assert.equal((await phone.post('state', {}, { 'content-type': 'text/plain' })).status, 415);
  assert.equal((await phone.send('GET', '/coach/state')).status, 404);
  assert.equal((await phone.post('state')).status, 200);
});

test('Gleichzeitige Antworten von zwei Geraeten gehen beide nicht verloren', async (t) => {
  const { pc, phone, pair, dir } = await setup(t);
  await pc.post('save', { version: null, state: base() });
  await pair();
  const [one, two] = [await openPage(pc), await openPage(phone)];
  const [first, second] = await Promise.all([
    one.run('submitAnswer', { cardId: 'a', answer: 'maçã' }),
    two.run('submitAnswer', { cardId: 'b', answer: 'pan' }),
  ]);
  assert.deepEqual([first.correct, second.correct], [true, false]);
  let { state } = await saved(dir);
  assert.deepEqual(state.log.map((e) => e.cardId).sort(), ['a', 'b']);
  assert.deepEqual(state.cards.map((c) => c.level), [2, 1]);

  // Viele auf einmal, auch auf derselben Seite.
  await Promise.all([one, two].flatMap((page, p) => Array.from({ length: 5 }, (_, i) => page.run('addGroup', { name: `${p}-${i}` }))));
  ({ state } = await saved(dir));
  assert.equal(state.groups.length, 11);
  assert.equal(state.log.length, 2);

  // Zurueck auf der Seite: neuer Stand ja, ohne Aenderung nicht noch einmal.
  assert.equal(await one.store.sync() || await two.store.sync(), true);
  assert.deepEqual(one.store.state, two.store.state);
  assert.deepEqual([await one.store.sync(), await two.store.sync()], [false, false]);

  // Karte ist am anderen Geraet weg: Fehler statt stiller Ueberschreibung.
  await one.run('removeCard', { id: 'b' });
  await assert.rejects(two.run('submitAnswer', { cardId: 'b', answer: 'pão' }), /nicht gefunden/);
  assert.equal(two.store.state.cards.length, 1);
});

test('Ohne passende Nummer wird nie geschrieben', async (t) => {
  const { pc, phone, pair, dir } = await setup(t);
  await pair();
  assert.equal((await phone.post('save', { version: null, state: base() })).status, 403); // den ersten bringt der PC
  const { version } = (await pc.post('save', { version: null, state: base() })).json();
  for (const wrong of [null, undefined, 'alt', 1]) assert.equal((await pc.post('save', { version: wrong, state: fresh() })).status, 409);
  for (const state of [null, [], {}, { groups: [], cards: [] }, { groups: [], cards: [null], log: [] }]) assert.equal((await pc.post('save', { version, state })).status, 400);
  assert.deepEqual((await saved(dir)).state, base());
  assert.deepEqual((await pc.post('state', { known: version })).json(), { version });
});

test('Auftrag des Agenten trotz Aenderung am anderen Geraet, samt Rueckgaengig', async (t) => {
  const { pc, phone, pair, dir } = await setup(t);
  await pc.post('save', { version: null, state: base() });
  await pair();
  const [desk, hand] = [await openPage(pc), await openPage(phone)];
  const call = (name, args) => ({ type: 'function_call', namespace: 'trainer', name, call_id: name, arguments: JSON.stringify(args) });
  const rounds = [
    async () => {
      await desk.run('submitAnswer', { cardId: 'b', answer: 'o pão' });
      await desk.run('saveCard', { id: 'a', groupId: 'g', pt: 'a maçã', de: 'Apfel (vom PC)', media: null, hint: true });
      return [
        call('saveCard', { id: 'b', groupId: 'g', pt: 'o pãozinho', de: 'das Brot', hint: null, image: null, emoji: null }),
        call('saveCard', { id: 'a', groupId: 'g', pt: 'a maçã', de: 'Apfel (vom Agenten)', hint: null, image: null, emoji: null }),
      ];
    },
    async () => [{ type: 'message', content: [{ text: 'Fertig.' }] }],
  ];
  const agent = createAgent({ ask: () => rounds.shift()(), findImages: async () => [], confirm: async () => true, getState: () => hand.store.state, update: hand.store.update });
  const { changes, skipped } = await agent.send('Ändere das.');
  let { state } = await saved(dir);
  assert.equal(skipped, 1); // dieselbe Stelle: der Nutzer gewinnt, der Chat meldet es
  assert.deepEqual(state.cards.map((c) => [c.pt, c.de, c.level]), [['a maçã', 'Apfel (vom PC)', 1], ['o pãozinho', 'das Brot', 2]]);
  assert.equal(state.log.length, 1);

  await desk.run('submitAnswer', { cardId: 'a', answer: 'x' });
  await agent.undo(changes);
  ({ state } = await saved(dir));
  assert.equal(state.cards[1].pt, 'o pão');
  assert.equal(state.log.length, 2);
});

test('Umzug: Stand und Fotos aus dem Browser am PC kommen in den gemeinsamen Stand', async (t) => {
  const { pc, phone, pair, dir } = await setup(t);
  await pair();
  const state = base();
  state.cards[1].media = { type: 'image', blobId: 'foto-2' };
  commands.submitAnswer.run(state, { cardId: 'a', answer: 'maçã' });
  const own = browser(state, { 'foto-1': new Blob([JPEG]), 'foto-2': new Blob(['<svg onload="alert(1)"/>'], { type: 'image/svg+xml' }) });

  // Das Handy darf nicht mit leeren Karten zuvorkommen.
  await assert.rejects(openShared({ shared: createShared({ call: phone.call }), fresh, local: false }), /zuerst einmal am PC/);
  const opened = await openShared({ shared: createShared({ call: pc.call }), own, fresh, local: true });
  assert.deepEqual(opened, { state, refused: 1 });
  assert.deepEqual(own.box, { state, moved: true }); // Reserve bleibt liegen
  assert.deepEqual((await saved(dir)).state, state);
  assert.deepEqual((await phone.send('GET', '/coach/media/foto-1')).bytes, JPEG);
  const [copy] = (await readdir(dir)).filter((name) => name.startsWith('sicherung-'));
  assert.deepEqual(JSON.parse(await readFile(path.join(dir, copy), 'utf8')).state, state);

  // Danach zaehlt nur noch der gemeinsame Stand.
  const page = await openPage(phone);
  await page.run('addGroup', { name: 'Vom Handy' });
  const again = await openShared({ shared: createShared({ call: pc.call }), own, fresh, local: true });
  assert.deepEqual(again, { state: page.store.state });

  // Weg, obwohl er schon da war: fragen statt still ersetzen.
  await rm(path.join(dir, 'stand.json'));
  await assert.rejects(page.run('addGroup', { name: 'x' }), /fehlt auf dem PC/);
  assert.deepEqual(await openShared({ shared: createShared({ call: pc.call }), own, fresh, local: true }), { missing: true, reserve: state });
});

test('Gibt es schon einen gemeinsamen Stand, wird der alte aus dem Browser nur angeboten', async (t) => {
  const { pc, dir } = await setup(t);
  await openShared({ shared: createShared({ call: pc.call }), own: browser(undefined), fresh, local: true });
  assert.deepEqual((await saved(dir)).state, fresh());
  const old = base();
  old.cards[0].media = null;
  const own = browser(old);
  const shared = createShared({ call: pc.call });
  assert.deepEqual(await openShared({ shared, own, fresh, local: true }), { state: fresh(), offer: old });
  assert.equal(own.box.moved, false);
  await moveIn({ shared, own, state: old });
  assert.deepEqual((await saved(dir)).state, old);
  assert.equal(own.box.moved, true);
});

test('Wiederherstellen ersetzt erst nach einer Sicherungskopie', async (t) => {
  const { pc, phone, pair, dir } = await setup(t);
  await pc.post('save', { version: null, state: base() });
  await pair();
  const [desk, hand] = [await openPage(pc), await openPage(phone)];
  await desk.run('submitAnswer', { cardId: 'a', answer: 'x' }); // kennt die Seite am Handy noch nicht
  const before = desk.store.state;
  const file = new Blob([JSON.stringify({ app: 'portugues-trainer', state: { ...fresh(), groups: [{ id: 'h', name: 'Handy' }] }, media: { 'foto-9': `data:image/jpeg;base64,${JPEG.toString('base64')}`, '../x': 'data:,x' } })]);
  assert.equal(await hand.store.restoreBackup(await hand.store.readBackup(file)), 1);
  assert.deepEqual((await saved(dir)).state.groups, [{ id: 'h', name: 'Handy' }]);
  assert.deepEqual((await phone.send('GET', '/coach/media/foto-9')).bytes, JPEG);
  const copies = await Promise.all((await readdir(dir)).filter((n) => n.startsWith('sicherung-')).map(async (n) => JSON.parse(await readFile(path.join(dir, n), 'utf8'))));
  assert.ok(copies.some(({ app, state }) => app === 'portugues-trainer' && JSON.stringify(state) === JSON.stringify(before)));
  // Der PC lernt weiter und landet auf dem neuen Stand.
  await desk.run('addGroup', { name: 'Neu' });
  assert.deepEqual((await saved(dir)).state.groups.map((g) => g.name), ['Handy', 'Neu']);
});

test('Einmal am Tag legt das Programm selbst eine Kopie an und behaelt die letzten 14', async (t) => {
  const { pc, clock, dir } = await setup(t);
  await writeFile(path.join(dir, 'sicherung-von-hand.json'), 'bleibt');
  const daily = async () => (await readdir(dir)).filter((name) => name.startsWith('sicherung-tag-')).sort();
  let { version } = (await pc.post('save', { version: null, state: base() })).json();
  const save = async (state) => { ({ version } = (await pc.post('save', { version, state })).json()); };
  await save({ ...base(), cards: [] }); // ein Geraet leert den Stand, ohne um eine Sicherung zu bitten
  const [first] = await daily();
  await save({ ...base(), groups: [] }); // zweite Aenderung am selben Tag ersetzt die Kopie nicht
  assert.deepEqual(await daily(), [first]);
  assert.deepEqual(JSON.parse(await readFile(path.join(dir, first), 'utf8')).state, base());
  for (let day = 0; day < 15; day += 1) {
    clock.now += 86400000;
    await save(base());
  }
  const names = await daily();
  assert.equal(names.length, 14);
  assert.ok(!names.includes(first));
  assert.equal(await readFile(path.join(dir, 'sicherung-von-hand.json'), 'utf8'), 'bleibt');
});

test('Beschaedigte Dateien: klare Meldung, nichts wird ueberschrieben', async (t) => {
  const { pc, phone, pair, dir } = await setup(t);
  await pair();
  for (const broken of ['', '{"app":"portugues-trainer","version":"1","sta', '{}', 'null', '{"version":"1","state":{"groups":[]}}']) {
    await writeFile(path.join(dir, 'stand.json'), broken);
    for (const res of [await pc.post('state'), await phone.post('state'), await pc.post('save', { version: null, state: base() }), await pc.post('save', { version: '1', state: base(), backup: true })]) {
      assert.equal(res.status, 500);
      assert.match(res.json().error, /stand\.json.*beschädigt.*nichts überschrieben/);
      assert.ok(!res.text.includes(path.basename(dir)));
    }
    assert.equal(await readFile(path.join(dir, 'stand.json'), 'utf8'), broken);
  }
  // Geraeteliste: niemand kommt hinein, auch nicht mit einem Code.
  await writeFile(path.join(dir, 'geraete.json'), '[{"id":1}]');
  const again = createCoach({ dir, homeAddress: HOME });
  await assert.rejects(again.devices.isPaired('A'.repeat(43)), { code: 'file' });
  await assert.rejects(again.devices.pair(again.devices.newCode().text), { code: 'file' });
  assert.ok(again.devices.currentCode());
});

test('Foto hin und zurueck, fester Typ aus dem Inhalt, keine fremden Pfade', async (t) => {
  const { pc, phone, pair, dir } = await setup(t);
  await pair();
  const put = (id, bytes) => phone.post('media', { id, data: Buffer.from(bytes).toString('base64') });
  assert.equal((await put('foto-1', JPEG)).status, 200);
  assert.equal((await put('foto-1', JPEG)).status, 200); // noch einmal dasselbe ist in Ordnung
  assert.equal((await put('foto-1', [...JPEG, 9])).status, 409);
  const res = await pc.send('GET', '/coach/media/foto-1');
  assert.deepEqual(res.bytes, JPEG);
  assert.equal(res.headers['content-type'], 'image/jpeg');
  assert.equal(res.headers['x-content-type-options'], 'nosniff');
  assert.match(res.headers['content-security-policy'], /default-src 'none'; sandbox/);
  assert.equal(res.headers['cross-origin-resource-policy'], 'same-origin');

  for (const active of ['<script>alert(1)</script>', '<svg xmlns="http://www.w3.org/2000/svg"/>', '']) assert.equal((await put('foto-2', active)).status, 415);
  for (const id of ['../stand', '..', '', 'a/b', 'a\\b', 'A', 'x'.repeat(41), 'a.json', null, ['a'], 'nul\0']) assert.equal((await put(id, JPEG)).status, 400, String(id));
  for (const id of ['..%2fstand.json', '..%5cstand.json', '%2e%2e', 'a/b', 'A']) assert.ok([400, 404].includes((await pc.send('GET', `/coach/media/${id}`)).status), id);
  assert.equal((await pc.send('GET', '/coach/media/gibt-es-nicht')).status, 404);
  assert.deepEqual(await readdir(path.join(dir, 'fotos')), ['foto-foto-1']);

  await mkdir(path.join(dir, 'fotos'), { recursive: true });
  await writeFile(path.join(dir, 'fotos', 'foto-fremd'), '<html>');
  assert.equal((await pc.send('GET', '/coach/media/fremd')).status, 404);
  assert.equal((await phone.post('media', { id: 'gross', data: 'A'.repeat(41 * 1024 * 1024) })).status, 413);
  const box = (brand) => Buffer.from(`\0\0\0\x18ftyp${brand}`, 'latin1');
  assert.deepEqual(['isom', 'qt  ', 'heic', 'mif1', 'avif'].map((b) => mediaType(box(b))), ['video/mp4', 'video/quicktime', 'image/heic', 'image/heic', 'image/avif']);
});

test('Foto ueber den Speicher der App', async (t) => {
  const { pc } = await setup(t);
  const { shared } = await openPage(pc, fresh());
  const large = Buffer.concat([JPEG, Buffer.alloc(200_000, 7)]);
  await shared.putMedia('gross-1', new Blob([large]));
  assert.deepEqual((await pc.send('GET', '/coach/media/gross-1')).bytes, large);
});

test('Nur PC und Heimnetz fragen nach dem Programm, die Seite im Internet nie', async (t) => {
  const asked = t.mock.method(globalThis, 'fetch', async () => Response.json({ local: false, paired: false }));
  for (const host of ['mgebele.github.io', '192.168.1.1.boese.example', '8.8.8.8', '172.32.0.1', '']) assert.equal(await coachAvailable(host), false);
  assert.equal(asked.mock.callCount(), 0);
  for (const host of ['localhost', '127.0.0.1', '192.168.178.20', '10.0.0.5', '172.16.0.1']) assert.deepEqual(await coachAvailable(host), { local: false, paired: false });
  asked.mock.mockImplementation(async () => { throw new TypeError('Failed to fetch'); });
  assert.deepEqual(await coachAvailable('localhost'), { gone: true });
  asked.mock.mockImplementation(async () => new Response('', { status: 501 }));
  assert.equal(await coachAvailable('192.168.178.20'), false);
  // Meldet das Programm selbst einen Fehler, darf die App nicht still mit eigenen Startkarten beginnen.
  asked.mock.mockImplementation(async () => Response.json({ error: 'geraete.json ist beschädigt.' }, { status: 500 }));
  await assert.rejects(coachAvailable('192.168.178.20'), /geraete\.json ist beschädigt/);
});

test('Geht nur die Antwort verloren, wird nichts doppelt angelegt', async (t) => {
  const { pc, dir } = await setup(t);
  await pc.post('save', { version: null, state: base() });
  let lose = true;
  const page = await openPage({ call: async (action, data) => {
    const answer = await pc.call(action, data);
    if (action === 'save' && lose) {
      lose = false;
      throw new Error('Das Programm auf dem PC antwortet nicht.');
    }
    return answer;
  } });
  await page.run('addGroup', { name: 'Rio' });
  await page.run('addGroup', { name: 'Salvador' });
  assert.deepEqual((await saved(dir)).state.groups.map((g) => g.name), ['Essen', 'Rio', 'Salvador']);

  // Kam die Aenderung nicht an, bleibt es beim Fehler.
  const cut = await openPage({ call: async (action, data) => {
    if (action === 'save') throw new Error('Das Programm auf dem PC antwortet nicht.');
    return pc.call(action, data);
  } });
  await assert.rejects(cut.run('addGroup', { name: 'Natal' }), /antwortet nicht/);
  assert.equal((await saved(dir)).state.groups.length, 3);
});

test('Gruppe loeschen nimmt keine Karte mit, die inzwischen woanders liegt', () => {
  const before = { ...base(), groups: [{ id: 'g', name: 'Essen' }, { id: 'h', name: 'Reise' }] };
  const after = structuredClone(before);
  commands.removeGroup.run(after, { groupId: 'g' });
  const now = structuredClone(before);
  now.cards[0].groupId = 'h';
  assert.equal(applyChanges(now, diff(before, after)), 1);
  assert.deepEqual([now.groups.map((g) => g.id), now.cards.map((c) => c.id)], [['h'], ['a']]);
});

test('Ein Geraet bleibt verbunden, solange man es benutzt, und braucht nach 90 Tagen Pause einen neuen Code', async (t) => {
  const { pc, phone, pair, clock, dir } = await setup(t);
  const DAY = 24 * 60 * 60_000;
  await pc.post('save', { version: null, state: base() });
  await pair();
  for (let i = 0; i < 3; i += 1) {
    clock.now += 89 * DAY;
    assert.equal((await phone.post('state')).status, 200);
  }
  const stored = async () => JSON.parse(await readFile(path.join(dir, 'geraete.json'), 'utf8'));
  assert.equal((await stored())[0].seen, clock.now);

  clock.now += 90 * DAY;
  assert.equal((await phone.post('state')).status, 401);
  assert.deepEqual((await phone.post('access')).json(), { local: false, paired: false });
  assert.deepEqual((await pc.post('devices')).json().devices, []);
  await pair();
  assert.equal((await phone.post('state')).status, 200);
  assert.equal((await stored()).length, 1); // das abgelaufene ist weg
});

test('Laesst sich die Nutzung nicht merken, bleibt das Geraet verbunden', async (t) => {
  const { phone, pair, clock, dir } = await setup(t);
  await pair();
  t.mock.method(console, 'error', () => {});
  await rm(dir, { recursive: true });
  await writeFile(dir, ''); // eine Datei statt des Ordners: Schreiben scheitert
  t.after(() => rm(dir, { force: true }));
  clock.now += 2 * 24 * 60 * 60_000;
  assert.deepEqual((await phone.post('access')).json(), { local: false, paired: true });
});

test('Die Nutzung wird je Tag einmal gemerkt, auch bei gleichzeitigen Anfragen und nach einer falschen Uhr', async (t) => {
  const { phone, pair, clock, dir } = await setup(t);
  const DAY = 24 * 60 * 60_000;
  await pair();
  const token = phone.jar.cookie.split('=')[1];
  const file = path.join(dir, 'geraete.json');
  const { devices } = createCoach({ dir, now: () => clock.now, homeAddress: HOME });
  clock.now += 2 * DAY;
  await devices.isPaired(token);
  await writeFile(file, 'unberuehrt');
  await Promise.all(Array.from({ length: 20 }, () => devices.isPaired(token)));
  assert.equal(await readFile(file, 'utf8'), 'unberuehrt');

  // Mehrere zugleich nach einem Tag: Nur die erste schreibt, die anderen sehen ihren Eintrag.
  let reads = 0;
  const counted = createCoach({ dir, now: () => clock.now, homeAddress: HOME }).devices;
  await writeFile(file, JSON.stringify([{ id: 'x', name: 'Handy', added: clock.now - 5 * DAY, hash: createHash('sha256').update(token).digest('hex') }]));
  const watcher = watch(dir, (event, name) => { if (name?.startsWith('geraete.json') && event === 'rename') reads += 1; });
  assert.ok((await Promise.all(Array.from({ length: 20 }, () => counted.isPaired(token)))).every(Boolean));
  await new Promise((resolve) => { setTimeout(resolve, 200); });
  watcher.close();
  assert.ok(reads <= 4, `${reads} Dateiereignisse`);

  // Uhr ging 79 Tage vor und wird gestellt: Die naechste Nutzung berichtigt den Wert.
  clock.now -= 79 * DAY;
  assert.equal(await counted.isPaired(token), true);
  assert.equal(JSON.parse(await readFile(file, 'utf8'))[0].seen, clock.now);
});
