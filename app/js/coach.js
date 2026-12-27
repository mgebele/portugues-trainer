// Verbindung zum lokalen Programm (tools/coach). Das gibt es nur, wenn die App von dort kommt.

// Immer POST: So kommt nie eine Antwort aus dem Speicher des Service Workers.
export async function callCoach(action, data = {}, signal) {
  let response;
  try {
    response = await fetch(`./coach/${action}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data), signal,
    });
  } catch {
    signal?.throwIfAborted();
    throw new Error('Das Programm auf dem PC antwortet nicht. Läuft es noch?');
  }
  const result = await response.json().catch(() => ({}));
  signal?.throwIfAborted();
  if (!response.ok) throw Object.assign(new Error(result.error ?? 'Das Programm auf dem PC antwortet nicht.'), { status: response.status });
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
