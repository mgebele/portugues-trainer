// Lokaler Server fuer den Agenten: liefert die App aus app/ und spricht mit OpenAI.
// Start: node tools/coach/server.mjs
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { createSignIn } from './anmeldung.mjs';
import { checkRequest, createModel } from './modell.mjs';
import { CoachError } from './fehler.mjs';

const APP = path.resolve(import.meta.dirname, '../../app');
const PORT = 8765; // fest, weil der Browser den Lernstand je Adresse speichert
const MAX_BODY = 2 * 1024 * 1024;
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

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size <= MAX_BODY) chunks.push(chunk); // Rest verwerfen, damit die Meldung noch ankommt
  }
  if (size > MAX_BODY) throw new CoachError('Die Anfrage ist zu groß.', { status: 413, code: 'size' });
  try {
    return JSON.parse(Buffer.concat(chunks));
  } catch {
    throw new CoachError('Ungültige Anfrage.', { status: 400, code: 'json' });
  }
}

export function createCoach({ fetch = globalThis.fetch, dir = path.join(homedir(), '.portugues-trainer'), now = Date.now } = {}) {
  const signIn = createSignIn({ fetch, dir, now });
  const respond = createModel({ fetch });

  const actions = {
    '/coach/status': () => signIn.status(),
    '/coach/login': async (body, { origin, port }) => ({
      url: await signIn.start(`http://127.0.0.1:${port}/auth/callback`, `${origin}/#coach`),
    }),
    '/coach/logout': async () => { await signIn.signOut(); return signIn.status(); },
    '/coach/respond': async (body, { signal }) => {
      const checked = checkRequest(body);
      return respond({ ...checked, token: await signIn.accessToken(), signal });
    },
  };

  const server = createServer(async (req, res) => {
    const { port } = server.address();
    const { host, origin } = req.headers;
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('referrer-policy', 'no-referrer');
    res.setHeader('content-security-policy', "frame-ancestors 'none'");
    res.setHeader('cache-control', 'no-store');
    const json = (status, data) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(data));

    try {
      // Fremder Name im Host-Header: Eine Webseite versucht, ueber ihren Namen hierher zu kommen (DNS-Rebinding).
      if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return res.writeHead(421).end('Falsche Adresse');
      if (!URL.canParse(req.url, `http://${host}`)) return res.writeHead(400).end('Ungültige Adresse');
      const url = new URL(req.url, `http://${host}`);

      if (req.method === 'POST' && Object.hasOwn(actions, url.pathname)) {
        // Nur die eigene Seite darf etwas ausloesen.
        if (origin !== `http://${host}`) throw new CoachError('Nicht erlaubt.', { status: 403, code: 'origin' });
        if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') throw new CoachError('Nur JSON.', { status: 415, code: 'type' });
        const body = await readJson(req);
        const abort = new AbortController();
        res.on('close', () => abort.abort()); // Seite geschlossen: Anfrage an OpenAI abbrechen
        return json(200, await actions[url.pathname](body, { origin, port, signal: abort.signal }));
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405).end('Nicht erlaubt');
      if (url.pathname === '/auth/callback' && req.method === 'GET') {
        const back = await signIn.callback(url.searchParams);
        if (!back) return res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' }).end('Diese Anmeldung ist abgelaufen oder ungültig. Bitte in der App neu starten.');
        return res.writeHead(303, { location: back }).end();
      }
      return await sendFile(req, res, url.pathname);
    } catch (error) {
      if (res.headersSent || res.destroyed) return res.destroy();
      if (error instanceof CoachError) return json(error.status, { error: error.message });
      console.error(`Unerwarteter Fehler: ${error.name} ${error.code ?? ''}`);
      return json(500, { error: 'Im Programm auf dem PC ist etwas schiefgegangen.' });
    }
  });
  return { server, signIn };
}

if (import.meta.main) {
  const { server, signIn } = createCoach();
  server.on('error', (error) => {
    console.error(error.code === 'EADDRINUSE' ? `Port ${PORT} ist belegt. Läuft der Trainer schon in einem anderen Fenster?` : error.message);
    process.exit(1);
  });
  server.listen(PORT, '127.0.0.1', () => console.log(`Trainer mit Assistent: http://localhost:${PORT}/  (Beenden mit Strg+C)`));
  process.once('SIGINT', async () => {
    await signIn.signOut(); // Zugang bei OpenAI beenden, nicht nur vergessen
    const { message } = signIn.status();
    if (message) console.error(message);
    server.close(); // ohne process.exit: Das stuerzt unter Windows direkt nach fetch manchmal ab
    server.closeAllConnections();
  });
}
