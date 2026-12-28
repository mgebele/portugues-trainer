// Testversion des Coachs mit Stimme (Gemini Live) und Gesicht (Simli). Getrennt vom Trainer, nur an diesem PC.
// Start: siehe README.md in diesem Ordner. Die Schluessel bleiben hier, die Seite bekommt nur kurzlebige Zugaenge.
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';

const PORT = 8770;
export const MINUTES = 5; // je Gespraech, damit die Gratis-Minuten beim Gesicht reichen
// Nutzerentscheidung 2026-12-28: hoechstens 2 USD Guthaben. Aus einem echten Gespraech hochgerechnet kosten volle
// 5 Minuten rund 0,25 USD, weil Gemini den Verlauf bei jeder Antwort neu berechnet. Gezaehlt wird hier, nicht bei Google.
export const MAX_TALKS = 7;
const FACE = '14c60d62-6ebf-424d-b626-1f4f91c33b04'; // Anna, fertige Figur von Simli
const FILES = { '/': ['index.html', 'text/html'], '/mikro.js': ['mikro.js', 'text/javascript'] };

const COACH = `Du bist Ana, eine herzliche Sprachlehrerin aus Brasilien. Du sprichst mit einem Deutschen, der brasilianisches Portugiesisch lernt, um mit der Familie in Brasilien zu reden.
- Führe ein normales Gespräch über den Alltag. Stell immer nur eine Frage auf einmal.
- Sprich langsam und in einfachen, kurzen Sätzen, höchstens zwei am Stück. Beginne auf dem Niveau eines Anfängers und passe dich an.
- Sprich Portugiesisch. Hilf auf Deutsch, wenn er Deutsch spricht, nicht weiterweiß oder darum bittet, und geh dann zurück ins Portugiesische.
- Gib ab und zu eine kleine Aufgabe, zum Beispiel: "Bestell bei mir einen Kaffee."
- Bei einem Fehler: Lob kurz den Inhalt, sag den richtigen Satz einmal vor und lass ihn nachsprechen. Höchstens ein Fehler auf einmal. Kleinigkeiten übergehst du.
- Hast du ihn nicht verstanden, sag das und frag nach. Rate nicht.
- Sagt er, dass er aufhören will, nenne ihm auf Deutsch einen Tipp zum heutigen Gespräch und verabschiede dich.`;

export const SETUP = {
  model: 'models/gemini-live-1',
  generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } } } },
  systemInstruction: { parts: [{ text: COACH }] },
  inputAudioTranscription: {},
  outputAudioTranscription: {},
};

class Problem extends Error {}

async function post(fetch, what, url, headers, body) {
  const response = await fetch(url, {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000),
  }).catch(() => { throw new Problem(`${what} ist nicht erreichbar.`); });
  const data = await response.json().catch(() => ({}));
  if (response.ok) return data;
  const reason = data.error?.message ?? data.detail;
  throw new Problem(`${what} lehnt ab (${response.status}): ${typeof reason === 'string' ? reason : JSON.stringify(reason ?? '')}`.slice(0, 300));
}

// env: GEMINI_GRATIS_KEY, SIMLI_API_KEY (ohne ihn nur Stimme). script: die gebuendelte Seite.
export function createTest({ env = process.env, fetch = globalThis.fetch, dir = path.join(homedir(), '.portugues-trainer'), now = Date.now, script = '' } = {}) {
  // Zaehlt vor der Anfrage. Ist die Datei beschaedigt, wird nichts gestartet, sonst finge die Zaehlung von vorn an.
  function reserve() {
    const file = path.join(dir, 'coach-test.json');
    let talks = 0;
    try {
      ({ talks } = JSON.parse(readFileSync(file, 'utf8')));
    } catch (error) {
      if (error.code !== 'ENOENT') throw new Problem(`Der Zähler ${file} ist nicht lesbar. Es wurde nichts gestartet.`);
    }
    if (!Number.isInteger(talks) || talks < 0) throw new Problem(`Der Zähler ${file} ist beschädigt. Es wurde nichts gestartet.`);
    if (talks >= MAX_TALKS) throw new Problem(`Die ${MAX_TALKS} Testgespräche sind verbraucht. Damit bleibt der Test unter 2 USD.`);
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, JSON.stringify({ talks: talks + 1 }));
    return MAX_TALKS - talks - 1;
  }

  async function begin() {
    const key = env.GEMINI_GRATIS_KEY;
    if (!key) throw new Problem('Es fehlt GEMINI_GRATIS_KEY. Wie du ihn anlegst, steht in tools/gesicht/README.md.');
    const left = reserve();
    const at = (minutes) => new Date(now() + minutes * 60_000).toISOString();
    const voice = await post(fetch, 'Gemini', 'https://generativelanguage.googleapis.com/v1beta/auth_tokens', { 'x-goog-api-key': key },
      { uses: 1, newSessionExpireTime: at(2), expireTime: at(MINUTES + 3) });
    if (!voice.name) throw new Problem('Gemini hat keinen Zugang geliefert.');
    const face = env.SIMLI_API_KEY
      ? await post(fetch, 'Simli', 'https://api.simli.ai/compose/token', { 'x-simli-api-key': env.SIMLI_API_KEY },
        { faceId: FACE, apiVersion: 'v2', handleSilence: true, maxSessionLength: MINUTES * 60 + 30, maxIdleTime: 120 })
      : null;
    return { voice: voice.name, face: face?.session_token ?? null, setup: SETUP, minutes: MINUTES, left };
  }

  return createServer(async (req, res) => {
    const { host, origin } = req.headers;
    const port = req.socket.localPort;
    const send = (status, type, body) => res.writeHead(status, {
      'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-security-policy': "frame-ancestors 'none'",
    }).end(body);
    // Wie beim Trainer: kein fremder Name im Host-Header, und nur die eigene Seite startet ein Gespraech.
    if (host !== `localhost:${port}` && host !== `127.0.0.1:${port}`) return send(421, 'text/plain', 'Falsche Adresse');
    if (req.method === 'POST' && req.url === '/start') {
      if (origin !== `http://${host}`) return send(403, 'text/plain', 'Nicht erlaubt');
      try {
        return send(200, 'application/json', JSON.stringify(await begin()));
      } catch (error) {
        if (!(error instanceof Problem)) console.error(error);
        return send(502, 'application/json', JSON.stringify({ error: error instanceof Problem ? error.message : 'Im Testprogramm ist etwas schiefgegangen.' }));
      }
    }
    if (req.method !== 'GET') return send(405, 'text/plain', 'Nicht erlaubt');
    if (req.url === '/seite.js') return send(200, 'text/javascript', script);
    if (!Object.hasOwn(FILES, req.url)) return send(404, 'text/plain', 'Nicht gefunden');
    const [file, type] = FILES[req.url];
    return send(200, type, await readFile(path.join(import.meta.dirname, file)));
  });
}

if (import.meta.main) {
  // simli-client laeuft nicht direkt im Browser, deshalb wird die Seite beim Start gebuendelt.
  const { build } = await import('esbuild');
  const { outputFiles } = await build({ entryPoints: [path.join(import.meta.dirname, 'seite.js')], bundle: true, format: 'esm', target: 'es2022', write: false });
  createTest({ script: outputFiles[0].text })
    .on('error', (error) => { console.error(error.code === 'EADDRINUSE' ? `Port ${PORT} ist belegt. Läuft der Test schon?` : error.message); process.exitCode = 1; })
    .listen(PORT, '127.0.0.1', () => console.log(`Coach-Test: http://localhost:${PORT}/  (Beenden mit Strg+C)
Stimme: ${process.env.GEMINI_GRATIS_KEY ? 'bereit' : 'GEMINI_GRATIS_KEY fehlt'}, Gesicht: ${process.env.SIMLI_API_KEY ? 'bereit' : 'SIMLI_API_KEY fehlt, nur Stimme'}`));
}
