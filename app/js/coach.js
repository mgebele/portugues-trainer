// Verbindung zum lokalen Programm (tools/coach). Das gibt es nur, wenn die App von dort kommt.
const GONE = 'Das Programm auf dem PC antwortet nicht. Läuft es noch?';

// Abbruch durch den Nutzer weitergeben, Zeitablauf verstaendlich melden.
function throwIfStopped(signal) {
  if (signal?.reason?.name === 'TimeoutError') throw new Error(GONE);
  signal?.throwIfAborted();
}

async function send(url, options) {
  try {
    return await fetch(url, options);
  } catch {
    throwIfStopped(options.signal);
    throw new Error(GONE);
  }
}

// Der Chat zeigt daraufhin die Anmeldung, auch wenn der Fehler woanders auftrat.
const signInNeeded = () => globalThis.dispatchEvent?.(new Event('sign-in-needed'));

async function failed(response) {
  const { error, code } = await response.json().catch(() => ({}));
  // Das Geraet wurde am PC entfernt: Die neu geladene Seite fragt nach einem Code.
  if (code === 'pairing') globalThis.location?.reload();
  else if (response.status === 401) signInNeeded();
  return Object.assign(new Error(error ?? 'Das Programm auf dem PC antwortet nicht.'), { status: response.status, code });
}

// Immer POST: So kommt nie eine Antwort aus dem Speicher des Service Workers.
export async function callCoach(action, data = {}, signal) {
  const response = await send(`./coach/${action}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data), signal,
  });
  const result = response.ok ? await response.json().catch(() => null) : await failed(response);
  throwIfStopped(signal);
  if (!result) throw new Error(GONE); // Verbindung mitten in der Antwort weg
  if (result instanceof Error) throw result;
  return result;
}

// Eine Anfrage an das Modell, siehe ask.js.
export const ask = async (request, signal) => (await callCoach('respond', request, signal)).output;

// Fuer Ansichten, die ohne Anmeldung nichts tun koennen.
export async function needSignIn(signal) {
  const status = await callCoach('status', {}, signal);
  if (!status.signedIn || !status.plan) {
    signInNeeded();
    throw new Error('Du bist noch nicht bei ChatGPT angemeldet. Öffne den Assistenten (breit rechts, schmal über den Knopf "Assistent") und folge dort der Anmeldung.');
  }
}

// Eigenes Foto vom PC, null wenn es fehlt.
export async function coachMedia(id, signal) {
  const response = await send(`./coach/media/${encodeURIComponent(id)}`, { signal });
  if (response.ok) return response.blob().catch(() => { throw new Error(GONE); });
  if (response.status === 404 || response.status === 400) return null;
  throw await failed(response);
}

// Nur diese Adressen koennen das Programm sein: der PC selbst oder ein privates Netz. Die Seite im Internet fragt nie.
const isNear = (hostname) => /^(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)$/.test(hostname ?? '');

// false: kein Programm. { gone }: nicht erreichbar, die Seite kam aus dem Speicher des Browsers.
// Sonst { local, paired }: am PC selbst? mit dem PC verbunden? Meldet das Programm einen Fehler, wirft es ihn weiter:
// Mit eigenen Startkarten weiterzumachen, gaebe unbemerkt zwei Staende.
export async function coachAvailable(hostname = globalThis.location?.hostname) {
  if (!isNear(hostname)) return false;
  try {
    const access = await callCoach('access', {}, AbortSignal.timeout(10_000)); // sonst bliebe die Seite leer, wenn das Netz haengt
    return typeof access.local === 'boolean' && access;
  } catch (error) {
    if (error.message === GONE) return { gone: true };
    if ([404, 405, 501].includes(error.status)) return false; // ein anderer Webserver, z. B. beim Entwickeln
    throw error;
  }
}
