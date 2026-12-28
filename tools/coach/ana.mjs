// Zugaenge fuer "Mit Ana reden": Stimme von Gemini Live, Gesicht von Simli. Die Schluessel bleiben hier, die Seite
// bekommt je Gespraech nur kurzlebige Zugaenge. Hier steht auch die Grenze fuer Zahl und Kosten.
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseEnv } from 'node:util';
import { costOf } from '../../app/js/talk.js';
import { createQueue, readJsonFile, writeSafely } from './datei.mjs';
import { CoachError } from './fehler.mjs';

// Bessere Stimme oder anderes Modell: nur hier aendern, die Preise gehoeren dazu.
// Ein anderer Anbieter braucht dazu die Verbindung in app/js/voice.js, ein anderes Gesicht tools/gesicht/gesicht.js.
export const VOICE = {
  model: 'gemini-live-1',
  name: 'Kore',
  // USD je Million Token, Preisliste vom 28.12.2026
  prices: { textIn: 0.75, audioIn: 3, textOut: 4.5, audioOut: 12 },
  // Gedaechtnis in Token: Jede Antwort berechnet es neu. Ohne Grenze wird ein Gespraech mit jeder Minute teurer.
  memory: { trigger: 3000, target: 2200 },
};
const FACE = '14c60d62-6ebf-424d-b626-1f4f91c33b04'; // Anna, fertige Figur von Simli

// Nutzerentscheidung 2026-12-28: je Kalendermonat hoechstens 10 Gespraeche und 3 USD.
export const LIMIT = { talks: 10, usd: 3, minutes: 5 };
// So viel ist fuer ein Gespraech vorgemerkt, bis die Seite den Verbrauch meldet. Vorher verabschiedet sich Ana, siehe voice.js.
export const RESERVED = 0.35;

const KEYS = ['GEMINI_GRATIS_KEY', 'SIMLI_API_KEY'];
const PACKAGES = path.resolve(import.meta.dirname, '../gesicht');

// Schluessel aus der Umgebung, sonst aus der .env neben dem Ordner dieses Repos. Andere Eintraege dort bleiben ungenutzt.
export async function readKeys(env = process.env, file = path.resolve(import.meta.dirname, '../../../.env')) {
  const saved = parseEnv(await readFile(file, 'utf8').catch(() => ''));
  return Object.fromEntries(KEYS.map((name) => [name, env[name] || saved[name] || '']));
}

// Das Gesicht braucht Pakete, die nicht direkt im Browser laufen. Ohne "npm ci" in tools/gesicht gibt es nur die Stimme.
async function bundleFace() {
  const { build } = await import(pathToFileURL(createRequire(path.join(PACKAGES, 'package.json')).resolve('esbuild')));
  const { outputFiles } = await build({
    entryPoints: [path.join(PACKAGES, 'gesicht.js')], bundle: true, format: 'esm', target: 'es2022', write: false, logLevel: 'silent',
  });
  return outputFiles[0].text;
}

async function post(fetch, name, url, headers, body, signal) {
  let response;
  try {
    response = await fetch(url, {
      method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body),
      redirect: 'error', signal: AbortSignal.any([AbortSignal.timeout(15_000), signal].filter(Boolean)),
    });
  } catch {
    throw new CoachError(`${name} ist gerade nicht erreichbar.`, { status: 503, code: 'network' });
  }
  if (response.ok) return response.json().catch(() => ({}));
  console.error(`${name}: HTTP ${response.status}`);
  const why = { 400: 'Der Schlüssel oder die Anfrage passt nicht.', 401: 'Der Schlüssel passt nicht.', 403: 'Der Schlüssel darf das nicht.', 429: 'Das Kontingent ist verbraucht.' };
  throw new CoachError(`${name} lehnt ab (${response.status}). ${why[response.status] ?? 'Bitte später noch einmal versuchen.'}`, { code: 'ana' });
}

const isUsage = (usage) => Object.keys(VOICE.prices).every((kind) => Number.isSafeInteger(usage?.[kind]) && usage[kind] >= 0);

const isCount = (d) => /^\d{4}-\d{2}$/.test(d?.month) && Array.isArray(d.talks)
  && d.talks.every((talk) => typeof talk?.id === 'string' && Number.isFinite(talk.usd) && talk.usd >= 0 && typeof talk.open === 'boolean');

export function createAna({ fetch, dir, now, keys = readKeys, bundle = bundleFace }) {
  const file = path.join(dir, 'ana.json'); // { month, talks: [{ id, usd, open }] }
  const inTurn = createQueue();
  let script = null;

  // Die Gespraeche dieses Monats. Eine beschaedigte Datei wird gemeldet, sonst finge die Zaehlung von vorn an.
  async function load() {
    const today = new Date(now());
    const month = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
    const saved = await readJsonFile(file, isCount, 'Sie zählt die Gespräche mit Ana. Lösche sie nur, wenn die Zählung neu beginnen darf.');
    return saved?.month === month ? saved : { month, talks: [] };
  }
  const save = (count) => writeSafely(file, JSON.stringify(count));
  const spent = (count) => count.talks.reduce((sum, talk) => sum + talk.usd, 0);
  const rest = (count) => Math.max(0, Math.min(LIMIT.talks - count.talks.length, Math.floor((LIMIT.usd - spent(count)) / RESERVED + 1e-9)));

  const reserve = () => inTurn(async () => {
    const count = await load();
    if (!rest(count)) {
      throw new CoachError(`Für diesen Monat ist Schluss: höchstens ${LIMIT.talks} Gespräche und ${LIMIT.usd} USD. Im nächsten Monat geht es weiter.`, { status: 429, code: 'limit' });
    }
    const id = randomUUID();
    count.talks.push({ id, usd: RESERVED, open: true });
    await save(count);
    return id;
  });
  const release = (id) => inTurn(async () => {
    const count = await load();
    await save({ ...count, talks: count.talks.filter((talk) => talk.id !== id || !talk.open) });
  });

  // Gebuendelt wird nur einmal. Nach einem Fehlschlag beim naechsten Mal neu, vielleicht sind die Pakete inzwischen da.
  const faceScript = () => (script ??= bundle().catch((error) => {
    script = null;
    console.error(`Gesicht nicht gebündelt: ${error.code ?? error.name}`);
    return null;
  }));

  return {
    faceScript,

    async status() {
      const { GEMINI_GRATIS_KEY: voice, SIMLI_API_KEY: face } = await keys();
      const count = await load();
      return { voice: Boolean(voice), face: Boolean(face), left: rest(count), usd: spent(count), limit: LIMIT };
    },

    async start(signal) {
      const { GEMINI_GRATIS_KEY: voiceKey, SIMLI_API_KEY: faceKey } = await keys();
      if (!voiceKey) throw new CoachError('Für Anas Stimme fehlt der Schlüssel GEMINI_GRATIS_KEY. Wie das geht, steht in der README.', { status: 503, code: 'key' });
      const id = await reserve();
      let voice;
      try {
        const at = (minutes) => new Date(now() + minutes * 60_000).toISOString();
        voice = await post(fetch, 'Gemini', 'https://generativelanguage.googleapis.com/v1beta/auth_tokens', { 'x-goog-api-key': voiceKey },
          { uses: 1, newSessionExpireTime: at(2), expireTime: at(LIMIT.minutes + 3) }, signal);
        if (typeof voice.name !== 'string') throw new CoachError('Gemini hat keinen Zugang geliefert.', { code: 'ana' });
      } catch (error) {
        await release(id); // ohne Zugang entstehen keine Kosten
        throw error;
      }
      // Ohne Gesicht geht es mit der Stimme weiter, etwa wenn die Gratis-Minuten bei Simli verbraucht sind.
      let face = null;
      let problem = '';
      if (!faceKey) problem = 'Für das Gesicht fehlt der Schlüssel SIMLI_API_KEY.';
      else if (!await faceScript()) problem = 'Für das Gesicht fehlen die Pakete. Führe in tools/gesicht einmal "npm ci --ignore-scripts" aus.';
      else {
        try {
          const made = await post(fetch, 'Simli', 'https://api.simli.ai/compose/token', { 'x-simli-api-key': faceKey },
            { faceId: FACE, apiVersion: 'v2', handleSilence: true, maxSessionLength: LIMIT.minutes * 60 + 30, maxIdleTime: 120 }, signal);
          face = typeof made.session_token === 'string' ? made.session_token : null;
          if (!face) problem = 'Simli hat keinen Zugang geliefert.';
        } catch (error) {
          problem = error.message;
        }
      }
      return { id, voice: { ...VOICE, token: voice.name }, face, problem, minutes: LIMIT.minutes, budget: RESERVED };
    },

    // Der echte Verbrauch ersetzt den vorgemerkten, einmal je Gespraech. Fehlt die Meldung, bleibt es beim vorgemerkten.
    // unused: Das Gespraech hat nie begonnen, dann zaehlt es nicht.
    finish: ({ id, usage, unused }) => (unused === true ? release(id).then(() => ({})) : inTurn(async () => {
      if (!isUsage(usage)) throw new CoachError('Der Verbrauch hat ein unbekanntes Format.', { status: 400, code: 'input' });
      const usd = costOf(usage, VOICE.prices);
      const count = await load();
      const talk = count.talks.find((t) => t.id === id && t.open);
      if (talk) {
        Object.assign(talk, { usd, open: false });
        await save(count);
      }
      return { usd, left: rest(count) };
    })),
  };
}
