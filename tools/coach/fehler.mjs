// Fehler mit einem Text, den die Oberflaeche zeigen darf. Nie Tokens, Codes oder Antworttexte von OpenAI hineinschreiben.
export class CoachError extends Error {
  constructor(message, { status = 502, code = '' } = {}) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// Alle Aufrufe nach aussen: keine Weiterleitungen (sie koennten das Token mitnehmen), feste Zeitgrenze.
export async function request(fetch, url, options = {}, ms = 20_000) {
  const signals = [AbortSignal.timeout(ms), options.signal].filter(Boolean);
  try {
    return await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.any(signals) });
  } catch {
    throw new CoachError('OpenAI ist gerade nicht erreichbar. Bitte später noch einmal versuchen.', { status: 503, code: 'network' });
  }
}

const safe = (value) => (/^[\w-]{1,100}$/.test(value ?? '') ? value : '');

// Fehlerkennung aus einer Antwort: { error: "code" } (Anmeldung) oder { error: { code } } (Responses API).
export function errorCode(body) {
  const error = body?.error;
  return safe(typeof error === 'string' ? error : error?.code);
}

// Status, Kennung und Anfrage-ID helfen bei der Fehlersuche und sind nicht geheim.
export function logFailure(what, response, code) {
  console.error(`${what}: HTTP ${response.status} ${code} ${safe(response.headers.get('x-request-id'))}`.trim());
}
