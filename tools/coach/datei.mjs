// Dateien im Ordner des Programms (~/.portugues-trainer): ganz schreiben oder gar nicht, Beschaedigtes nie als leer lesen.
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { CoachError } from './fehler.mjs';

// Erst daneben schreiben, dann umbenennen: Bei Absturz oder Stromausfall bleibt der alte Inhalt.
export async function writeSafely(file, data) {
  await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, data, { mode: 0o600, flush: true });
    await rename(temporary, file);
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => {});
    throw error;
  }
}

// Liefert den Inhalt oder null, wenn es die Datei nicht gibt. isValid prueft die Form.
export async function readJsonFile(file, isValid, help) {
  let data;
  try {
    data = JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    if (!(error instanceof SyntaxError)) throw error;
  }
  if (isValid(data)) return data;
  // Nur der Dateiname: Der ganze Pfad enthaelt den Benutzernamen und ginge auch an andere Geraete.
  throw new CoachError(`Die Datei ${path.basename(file)} im Ordner .portugues-trainer auf dem PC ist beschädigt. ${help}`, { status: 500, code: 'file' });
}

// Fuehrt Schritte nacheinander aus, auch wenn einer scheitert.
export function createQueue() {
  let last = Promise.resolve();
  return (job) => {
    const next = last.then(job);
    last = next.catch(() => {});
    return next;
  };
}
