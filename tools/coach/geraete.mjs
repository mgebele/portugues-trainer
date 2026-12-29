// Kopplung: Ein Geraet im Heimnetz bekommt erst nach Eingabe eines Codes vom PC einen eigenen Zugang.
// Der Code steht nur im Arbeitsspeicher, vom Zugang liegt nur der Hash auf der Platte.
import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import path from 'node:path';
import { createQueue, readJsonFile, writeSafely } from './datei.mjs';
import { CoachError } from './fehler.mjs';

const CODE_MINUTES = 10;
const DAY = 24 * 60 * 60_000;
const UNUSED_DAYS = 90; // so lange ohne Nutzung, dann braucht das Geraet einen neuen Code
const MAX_TRIES = 5; // je Code und fuer alle Geraete zusammen; einen neuen Code gibt es nur am PC

const sha256 = (text) => createHash('sha256').update(text).digest();
const isDevice = (d) => typeof d?.id === 'string' && typeof d.name === 'string' && Number.isFinite(d.added) && (d.seen === undefined || Number.isFinite(d.seen)) && /^[0-9a-f]{64}$/.test(d.hash);

// Nur zum Wiedererkennen in der Liste. Das Genauere steht vorn: Android nennt auch Linux, fast alle nennen Safari.
const SYSTEMS = { iPhone: 'iPhone', iPad: 'iPad', Android: 'Android', Windows: 'Windows', Macintosh: 'Mac', Linux: 'Linux' };
const BROWSERS = { SamsungBrowser: 'Samsung Internet', Edg: 'Edge', Firefox: 'Firefox', FxiOS: 'Firefox', CriOS: 'Chrome', Chrome: 'Chrome', Safari: 'Safari' };
function deviceName(userAgent = '') {
  const name = (names) => names[Object.keys(names).find((key) => userAgent.includes(key))];
  return [name(SYSTEMS) ?? 'Gerät', name(BROWSERS)].filter(Boolean).join(', ');
}

export function createDevices({ dir, now }) {
  const file = path.join(dir, 'geraete.json');
  const inTurn = createQueue();
  let devices = null; // [{ id, name, added, seen, hash }], seen: zuletzt benutzt, auf einen Tag genau
  let loading = null;
  let code = null; // { text, expires, left }

  async function load() {
    if (devices) return devices;
    loading ??= readJsonFile(file, (d) => Array.isArray(d) && d.every(isDevice), 'Bitte am PC löschen und die Geräte neu verbinden.')
      .then((saved) => { devices ??= saved ?? []; })
      .finally(() => { loading = null; });
    await loading;
    return devices;
  }
  async function save(next) {
    await writeSafely(file, JSON.stringify(next, null, 2));
    devices = next;
  }
  const lastUse = (d) => d.seen ?? d.added; // Geraete von frueher haben noch kein seen
  const stale = (d) => Math.abs(now() - lastUse(d)) >= DAY; // abs: Eine Zeit in der Zukunft (Uhr ging vor) wird berichtigt
  const valid = (d) => now() - lastUse(d) < UNUSED_DAYS * DAY;

  const currentCode = () => {
    if (code && code.expires <= now()) code = null;
    return code && { text: code.text, expires: code.expires };
  };

  return {
    currentCode,
    newCode() {
      code = { text: String(randomInt(1e8)).padStart(8, '0'), expires: now() + CODE_MINUTES * 60_000, left: MAX_TRIES };
      return currentCode();
    },

    async list() {
      return (await load()).filter(valid).map(({ id, name, added }) => ({ id, name, added }));
    },

    // Liefert den Zugang fuer das neue Geraet. Er wird nur dieses eine Mal herausgegeben.
    async pair(given, userAgent) {
      await load(); // beschaedigte Datei melden, bevor der Code verbraucht ist
      // Ab hier bis zum Verbrauch des Codes ohne await: Gleichzeitige Versuche zaehlen einzeln.
      if (!currentCode()) throw new CoachError('Gerade gilt kein Code. Bitte am PC einen neuen Code anzeigen.', { status: 403, code: 'no_code' });
      code.left -= 1;
      if (!timingSafeEqual(sha256(String(given ?? '').replace(/\D/g, '')), sha256(code.text))) {
        if (code.left > 0) throw new CoachError('Der Code stimmt nicht.', { status: 403, code: 'wrong_code' });
        code = null;
        throw new CoachError('Zu viele falsche Eingaben. Bitte am PC einen neuen Code anzeigen.', { status: 429, code: 'locked' });
      }
      code = null;
      const token = randomBytes(32).toString('base64url');
      const device = { id: randomUUID(), name: deviceName(userAgent), added: now(), hash: sha256(token).toString('hex') };
      await inTurn(() => save([...devices.filter(valid), device]));
      return token;
    },

    async isPaired(token) {
      if (!/^[\w-]{43}$/.test(token ?? '')) return false;
      const hash = sha256(token);
      let found = null;
      for (const device of await load()) if (timingSafeEqual(Buffer.from(device.hash, 'hex'), hash)) found = device;
      if (!found || !valid(found)) return false;
      if (stale(found)) {
        // Scheitert das Merken, bleibt das Geraet trotzdem verbunden. Der naechste Zugriff versucht es wieder.
        // In der Warteschlange neu ansehen: Eine gleichzeitige Anfrage kann es schon gemerkt haben.
        await inTurn(async () => {
          if (devices.some((d) => d.id === found.id && stale(d))) await save(devices.map((d) => (d.id === found.id ? { ...d, seen: now() } : d)));
        })
          .catch((error) => console.error(`Nutzung nicht gemerkt: ${error.code ?? error.name}`));
      }
      return true;
    },

    async remove(id) {
      await load();
      await inTurn(() => save(devices.filter((d) => d.id !== id)));
    },
  };
}
