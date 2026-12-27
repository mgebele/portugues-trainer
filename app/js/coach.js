// Verbindung zum Coach (tools/coach). Den gibt es nur, wenn die App vom lokalen Programm kommt.
import { commands } from './commands.js';

const MAX_LOG = 200;

// Immer POST: So kommt nie eine Antwort aus dem Speicher des Service Workers.
export async function callCoach(action, data = {}) {
  const response = await fetch(`./coach/${action}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error ?? 'Der Coach antwortet nicht.');
  return result;
}

export async function coachAvailable(hostname = globalThis.location?.hostname) {
  if (hostname !== 'localhost' && hostname !== '127.0.0.1') return false;
  try {
    return typeof (await callCoach('status')).signedIn === 'boolean';
  } catch {
    return false;
  }
}

export const coachInput = (state) => ({ snapshot: commands.snapshot.run(state), log: state.log.slice(-MAX_LOG) });
