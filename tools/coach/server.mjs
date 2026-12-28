// Lokales Programm: liefert die App aus app/, bewahrt den gemeinsamen Lernstand auf und spricht mit OpenAI.
// Start: node tools/coach/server.mjs             nur an diesem PC
//        node tools/coach/server.mjs --heimnetz  zusaetzlich fuer verbundene Geraete im eigenen WLAN
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { createAna } from './ana.mjs';
import { createSignIn } from './anmeldung.mjs';
import { checkRequest, createModel } from './modell.mjs';
import { CoachError } from './fehler.mjs';
import { createDevices } from './geraete.mjs';
import { chooseAddress, privateAddresses } from './netz.mjs';
import { createStand } from './stand.mjs';

const APP = path.resolve(import.meta.dirname, '../../app');
const PORT = 8765; // fest, weil der Browser den Lernstand je Adresse speichert
const MB = 1024 * 1024;
const MAX_BODY = 2 * MB;
const MAX_STATE = 20 * MB;
const MAX_MEDIA = 40 * MB; // als Base64, also Fotos und Videos bis 30 MB
const COOKIE = 'trainer';
const COOKIE_SECONDS = 400 * 24 * 60 * 60; // mehr erlauben Browser nicht; verlaengert sich bei jedem Oeffnen
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png',
};

async function sendFile(req, res, pathname) {
  let file, content;
  try {
    file = path.resolve(APP, `.${decodeURIComponent(pathname)}`, pathname.endsWith('/') ? 'index.html' : '');
    if (file.startsWith(APP + path.sep) && TYPES[path.extname(file)]) content = await readFile(file);
  } catch { /* gibt es nicht */ }
  if (!content) return res.writeHead(404).end('Nicht gefunden');
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)], 'cache-control': 'no-cache' });
  res.end(req.method === 'HEAD' ? undefined : content);
}

async function readJson(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size <= limit) chunks.push(chunk); // Rest verwerfen, damit die Meldung noch ankommt
  }
  if (size > limit) throw new CoachError('Die Anfrage ist zu groß.', { status: 413, code: 'size' });
  try {
    return JSON.parse(Buffer.concat(chunks));
  } catch {
    throw new CoachError('Ungültige Anfrage.', { status: 400, code: 'json' });
  }
}

const cookieOf = (req) => (req.headers.cookie ?? '').split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
const cookie = (token) => `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${COOKIE_SECONDS}`;

// homeAddress: private Adresse des PCs, unter der auch gekoppelte Geraete zugreifen duerfen. Ohne sie nur dieser PC.
export function createCoach({ fetch = globalThis.fetch, dir = path.join(homedir(), '.portugues-trainer'), now = Date.now, homeAddress = null, ana: anaOptions = {} } = {}) {
  const signIn = createSignIn({ fetch, dir, now });
  const respond = createModel({ fetch });

  const devices = createDevices({ dir, now });
  const stand = createStand({ dir, now });
  const ana = createAna({ fetch, dir, now, ...anaOptions });

  // Ohne Zusatz: dieser PC und gekoppelte Geraete. pc: nur dieser PC. open: auch ein fremdes Geraet im Heimnetz.
  const actions = {
    '/coach/access': { open: true, limit: 1024, run: (body, { local, paired }) => ({ local, paired }) },
    '/coach/pair': {
      open: true,
      limit: 1024,
      async run(body, { req, res }) {
        res.setHeader('set-cookie', cookie(await devices.pair(body?.code, req.headers['user-agent'])));
        return { paired: true };
      },
    },

    '/coach/status': { run: () => signIn.status() },
    '/coach/respond': {
      run: async (body, { signal }) => {
        const checked = checkRequest(body);
        return respond({ ...checked, token: await signIn.accessToken(), signal });
      },
    },
    '/coach/state': { run: (body) => stand.load(body?.known) },
    '/coach/save': {
      limit: MAX_STATE,
      run(body, { local }) {
        // Den ersten Stand bringt nur der PC mit, sonst ginge der im Browser dort vorhandene unter.
        if (!local && body?.version == null) throw new CoachError('Bitte die App zuerst einmal am PC öffnen.', { status: 403, code: 'pc_only' });
        return stand.save(body ?? {});
      },
    },
    '/coach/media': { limit: MAX_MEDIA, run: (body) => stand.saveMedia(body ?? {}) },

    '/coach/login': {
      pc: true,
      run: async (body, { origin, port }) => ({ url: await signIn.start(`http://127.0.0.1:${port}/auth/callback`, `${origin}/#coach`) }),
    },
    '/coach/logout': { pc: true, run: async () => { await signIn.signOut(); return signIn.status(); } },
    '/coach/devices': {
      pc: true,
      run: async (body, { port }) => ({ address: homeAddress && `http://${homeAddress}:${port}`, code: devices.currentCode(), devices: await devices.list() }),
    },
    '/coach/code': { pc: true, run: () => devices.newCode() },
    // Mikrofon gibt es nur am PC selbst: Im Heimnetz fehlt https.
    '/coach/ana-status': { pc: true, run: () => ana.status() },
    '/coach/ana-start': { pc: true, run: (body, { signal }) => ana.start(signal) },
    '/coach/ana-finish': { pc: true, run: (body) => ana.finish(body ?? {}) },
    '/coach/remove': { pc: true, run: async (body) => { await devices.remove(body?.id); return {}; } },
  };

  // Je Adresse ein eigener Server. local: kommt ueber 127.0.0.1, also von diesem PC. Dann muss auch der Host dazu passen.
  const listener = (local, names) => async (req, res) => {
    const port = req.socket.localPort;
    const { host, origin } = req.headers;
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('referrer-policy', 'no-referrer');
    res.setHeader('content-security-policy', "frame-ancestors 'none'");
    res.setHeader('cache-control', 'no-store');
    const json = (status, data) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(data));

    try {
      // Fremder Name im Host-Header: Eine Webseite versucht, ueber ihren Namen hierher zu kommen (DNS-Rebinding).
      if (!names.some((name) => host === `${name}:${port}`)) return res.writeHead(421).end('Falsche Adresse');
      if (!URL.canParse(req.url, `http://${host}`)) return res.writeHead(400).end('Ungültige Adresse');
      const url = new URL(req.url, `http://${host}`);
      const paired = async () => local || devices.isPaired(cookieOf(req));
      const notPaired = () => new CoachError('Dieses Gerät ist nicht mit dem PC verbunden.', { status: 401, code: 'pairing' });

      if (req.method === 'POST' && Object.hasOwn(actions, url.pathname)) {
        const action = actions[url.pathname];
        // Nur die eigene Seite darf etwas ausloesen.
        if (origin !== `http://${host}`) throw new CoachError('Nicht erlaubt.', { status: 403, code: 'origin' });
        if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') throw new CoachError('Nur JSON.', { status: 415, code: 'type' });
        const known = await paired();
        if (!known && !action.open) throw notPaired();
        if (!local && action.pc) throw new CoachError('Das geht nur am PC selbst.', { status: 403, code: 'pc_only' });
        const body = await readJson(req, action.limit ?? MAX_BODY);
        const abort = new AbortController();
        res.on('close', () => abort.abort()); // Seite geschlossen: Anfrage an OpenAI abbrechen
        if (known && !local) res.setHeader('set-cookie', cookie(cookieOf(req)));
        return json(200, await action.run(body, { req, res, origin, port, local, paired: known, signal: abort.signal }));
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405).end('Nicht erlaubt');
      if (url.pathname.startsWith('/coach/media/') && req.method === 'GET') {
        if (!await paired()) throw notPaired();
        const media = await stand.loadMedia(url.pathname.slice('/coach/media/'.length));
        if (!media) throw new CoachError('Das Foto gibt es nicht.', { status: 404, code: 'media' });
        res.setHeader('content-security-policy', "default-src 'none'; sandbox; frame-ancestors 'none'");
        res.setHeader('cross-origin-resource-policy', 'same-origin'); // nicht in fremde Seiten einbettbar
        return res.writeHead(200, { 'content-type': media.type }).end(media.bytes);
      }
      if (local && url.pathname === '/coach/gesicht.js' && req.method === 'GET') {
        const script = await ana.faceScript();
        if (!script) return res.writeHead(404).end('Nicht gefunden');
        return res.writeHead(200, { 'content-type': TYPES['.js'] }).end(script);
      }
      if (local && url.pathname === '/auth/callback' && req.method === 'GET') {
        const back = await signIn.callback(url.searchParams);
        if (!back) return res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' }).end('Diese Anmeldung ist abgelaufen oder ungültig. Bitte in der App neu starten.');
        return res.writeHead(303, { location: back }).end();
      }
      return await sendFile(req, res, url.pathname);
    } catch (error) {
      if (res.headersSent || res.destroyed) return res.destroy();
      if (error instanceof CoachError) return json(error.status, { error: error.message, code: error.code });
      console.error(`Unerwarteter Fehler: ${error.name} ${error.code ?? ''}`);
      return json(500, { error: 'Im Programm auf dem PC ist etwas schiefgegangen.' });
    }
  };

  return {
    server: createServer(listener(true, ['127.0.0.1', 'localhost'])),
    homeServer: homeAddress ? createServer(listener(false, [homeAddress])) : null,
    signIn,
    devices,
  };
}

const listen = (server, port, address) => new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(port, address, resolve);
});

// Startet das Programm wie auf der Kommandozeile. Liefert, was createCoach liefert.
export async function start(args, { port = PORT, ...options } = {}) {
  const [flag, ...rest] = args;
  const [name, wanted = ''] = flag?.split('=') ?? [];
  if (rest.length || (flag && name !== '--heimnetz')) throw new Error('Unbekannte Angabe. Möglich ist nur --heimnetz oder --heimnetz=<Adresse>.');
  const home = flag ? chooseAddress(privateAddresses(), wanted) : null;
  const coach = createCoach({ ...options, homeAddress: home?.address });
  try {
    await listen(coach.server, port, '127.0.0.1');
    if (home) await listen(coach.homeServer, port, home.address);
  } catch (error) {
    coach.server.close();
    throw error.code === 'EADDRINUSE' ? new Error(`Port ${port} ist belegt. Läuft der Trainer schon in einem anderen Fenster?`) : error;
  }
  console.log(`Trainer mit Assistent: http://localhost:${port}/  (Beenden mit Strg+C)`);
  if (home) {
    console.log(`
Am Handy im selben WLAN:

    Adresse:  http://${home.address}:${port}
    Code:     ${coach.devices.newCode().text.replace(/^.{4}/, '$& ')}

Den Code braucht ein Gerät nur beim ersten Mal. Er gilt 10 Minuten und nur einmal.
Neuer Code und verbundene Geräte: in der App am PC unter "Handy verbinden".`);
    if (home.others.length) {
      console.log(`Klappt die Adresse nicht, starte mit einer anderen, zum Beispiel --heimnetz=${home.others[0].address}\n${
        home.others.map((o) => `    ${o.address}  (${o.name})`).join('\n')}`);
    }
  }
  return coach;
}

if (import.meta.main) {
  try {
    const { server, homeServer, signIn } = await start(process.argv.slice(2));
    process.once('SIGINT', async () => {
      await signIn.signOut(); // Zugang bei OpenAI beenden, nicht nur vergessen
      const { message } = signIn.status();
      if (message) console.error(message);
      for (const s of [server, homeServer]) { // ohne process.exit: Das stuerzt unter Windows direkt nach fetch manchmal ab
        s?.close();
        s?.closeAllConnections();
      }
    });
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
