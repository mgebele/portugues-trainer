// Gemeinsamer Lernstand fuer PC und Handy samt eigenen Fotos, als Dateien auf dem PC.
import { randomUUID } from 'node:crypto';
import { access, readdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { createQueue, readJsonFile, writeSafely } from './datei.mjs';
import { CoachError } from './fehler.mjs';

const DAILY = /^sicherung-tag-\d{4}-\d{2}-\d{2}\.json$/;
const DAYS_KEPT = 14;
const MEDIA_ID = /^[a-z0-9-]{1,40}$/;
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isState = (state) => isObject(state) && ['groups', 'cards', 'log'].every((list) => Array.isArray(state[list]) && state[list].every(isObject));

// Der Typ kommt aus dem Inhalt, nie vom Geraet. So wird nie etwas ausgeliefert, das der Browser ausfuehrt (HTML, SVG).
export function mediaType(bytes) {
  const text = (from, to) => bytes.toString('latin1', from, to);
  if (text(0, 3) === '\xff\xd8\xff') return 'image/jpeg';
  if (text(0, 8) === '\x89PNG\r\n\x1a\n') return 'image/png';
  if (/^GIF8[79]a/.test(text(0, 6))) return 'image/gif';
  if (text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP') return 'image/webp';
  if (text(0, 4) === '\x1a\x45\xdf\xa3') return 'video/webm';
  if (text(4, 8) !== 'ftyp') return null;
  const brand = text(8, 12);
  if (/^avi[fs]$/.test(brand)) return 'image/avif';
  if (/^(hei|hev|mif|msf)/.test(brand)) return 'image/heic';
  return brand === 'qt  ' ? 'video/quicktime' : 'video/mp4';
}

export function createStand({ dir, now }) {
  const file = path.join(dir, 'stand.json');
  const inTurn = createQueue(); // Lesen und Schreiben nie gleichzeitig
  const backupFile = () => path.join(dir, `sicherung-${new Date(now()).toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 4)}.json`);

  // Einmal am Tag der Stand vor der ersten Aenderung, ohne dass ein Geraet darum bittet. Nur diese Kopien werden aufgeraeumt.
  async function backupDaily(old) {
    const today = new Date(now());
    const day = [today.getFullYear(), today.getMonth() + 1, today.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
    const target = path.join(dir, `sicherung-tag-${day}.json`);
    if (await access(target).then(() => true, () => false)) return;
    await writeSafely(target, JSON.stringify(old));
    const outdated = (await readdir(dir)).filter((name) => DAILY.test(name)).sort().slice(0, -DAYS_KEPT);
    await Promise.all(outdated.map((name) => rm(path.join(dir, name), { force: true }).catch(() => {})));
  }

  const read = async () => await readJsonFile(
    file,
    (d) => typeof d?.version === 'string' && isState(d.state),
    'Es wurde nichts überschrieben. So geht es weiter: Programm beenden, die Datei umbenennen, die neueste Datei sicherung-….json in stand.json umbenennen, neu starten.',
  ) ?? { version: null, state: null };

  const mediaFile = (id) => {
    if (typeof id !== 'string' || !MEDIA_ID.test(id)) throw new CoachError('Ungültige Kennung für ein Foto.', { status: 400, code: 'media_id' });
    return path.join(dir, 'fotos', `foto-${id}`);
  };
  const readMedia = (id) => readFile(mediaFile(id)).catch((error) => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });

  return {
    // Liefert { version, state }, beides null, solange es keinen Stand gibt.
    // known: Nummer, die das Geraet schon hat. Ist sie aktuell, kommt nur { version }.
    load: (known) => inTurn(async () => {
      const { version, state } = await read();
      return version && version === known ? { version } : { version, state };
    }),

    // Schreibt nur, wenn das Geraet den aktuellen Stand kannte. Sonst hat inzwischen ein anderes geschrieben.
    // Die Nummer ist zufaellig: So passt sie auch nach einem Tausch der Datei von Hand nie versehentlich.
    save: ({ version = null, state, backup = false }) => inTurn(async () => {
      if (!isState(state)) throw new CoachError('Der Lernstand hat ein unbekanntes Format.', { status: 400, code: 'state' });
      const old = await read();
      if (version !== old.version) throw new CoachError('Der Lernstand wurde inzwischen auf einem anderen Gerät geändert.', { status: 409, code: 'conflict' });
      // Gleiches Format wie "Sichern" in der App, damit man jede dieser Dateien dort wiederherstellen kann.
      const next = { app: 'portugues-trainer', version: randomUUID(), state };
      // Vor dem Ersetzen den alten Stand sichern, beim ersten Umzug den mitgebrachten.
      if (backup || !old.state) await writeSafely(backupFile(), JSON.stringify(old.state ? old : next));
      if (old.state) await backupDaily(old);
      await writeSafely(file, JSON.stringify(next));
      return { version: next.version };
    }),

    // Eine Kennung gehoert fuer immer zu einem Foto, deshalb wird nie eines ueberschrieben.
    saveMedia: ({ id, data }) => inTurn(async () => {
      const target = mediaFile(id);
      const bytes = Buffer.from(typeof data === 'string' ? data : '', 'base64');
      if (!mediaType(bytes)) throw new CoachError('Dieses Format geht nicht. Möglich sind JPEG, PNG, GIF, WebP, HEIC, AVIF, MP4, MOV und WebM.', { status: 415, code: 'media_type' });
      const old = await readMedia(id);
      if (old && !old.equals(bytes)) throw new CoachError('Diese Kennung gehört schon zu einem anderen Foto.', { status: 409, code: 'media_taken' });
      if (!old) await writeSafely(target, bytes);
      return { id };
    }),

    // Liefert { bytes, type } oder null.
    async loadMedia(id) {
      const bytes = await readMedia(id);
      const type = bytes && mediaType(bytes);
      return type ? { bytes, type } : null;
    },
  };
}
