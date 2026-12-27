// "Sign in with ChatGPT" fuer lokale Projekte, nach
// https://developers.openai.com/siwc/token-sharing-open-source/sign-in
// Tokens bleiben im Arbeitsspeicher. In der Datei stehen nur hostId, clientId und sub (nicht geheim).
import { createHash, createPublicKey, randomBytes, randomUUID, timingSafeEqual, verify } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { CoachError, errorCode, logFailure, request } from './fehler.mjs';

const ISSUER = 'https://auth.openai.com';
const RESOURCE = 'https://api.openai.com/v1';
const PLAN_SCOPE = 'chatgpt.tokens.use.direct';
const SCOPES = `openid profile email offline_access resource.invoke ${PLAN_SCOPE}`;
const FIRST_CLIENT = 'dynamic_agent_client';
const LOGIN_MINUTES = 15;
const CLOCK_SKEW = 60; // Sekunden
// Diese Kennungen machen das Refresh-Token endgueltig unbrauchbar (errors-and-recovery).
const DEAD_REFRESH = ['invalid_grant', 'invalid_refresh_token', 'token_expired', 'refresh_token_expired',
  'refresh_token_invalidated', 'refresh_token_reused'];

const random = () => randomBytes(32).toString('base64url');
const sha256 = (text) => createHash('sha256').update(text).digest();
const same = (a, b) => timingSafeEqual(sha256(String(a)), sha256(String(b)));
const signInAgain = (text, code) => new CoachError(`${text} Bitte neu anmelden.`, { status: 401, code });

export function verifyIdToken(token, { keys, clientId, nonce, now }) {
  const bad = (code) => signInAgain('Die Anmeldung konnte nicht geprüft werden.', code);
  let header, claims, signature, key;
  const parts = String(token ?? '').split('.');
  if (parts.length !== 3) throw bad('id_token_format');
  try {
    [header, claims] = parts.slice(0, 2).map((part) => JSON.parse(Buffer.from(part, 'base64url')));
    signature = Buffer.from(parts[2], 'base64url');
    const jwk = keys.find((k) => k.kid === header.kid && k.kty === 'RSA' && (k.use ?? 'sig') === 'sig');
    key = createPublicKey({ key: jwk, format: 'jwk' });
  } catch {
    throw bad('id_token_key');
  }
  if (header.alg !== 'RS256' || !verify('RSA-SHA256', Buffer.from(`${parts[0]}.${parts[1]}`), key, signature)) throw bad('id_token_signature');
  const seconds = now / 1000;
  const audience = [claims?.aud].flat();
  if (claims?.iss !== ISSUER) throw bad('id_token_issuer');
  if (!audience.includes(clientId) || (audience.length > 1 && !claims.azp) || (claims.azp ?? clientId) !== clientId) throw bad('id_token_audience');
  if (!(claims.exp > seconds - CLOCK_SKEW) || !(claims.iat < seconds + CLOCK_SKEW) || (claims.nbf ?? 0) > seconds + CLOCK_SKEW) throw bad('id_token_time');
  if (typeof claims.nonce !== 'string' || !same(claims.nonce, nonce)) throw bad('id_token_nonce');
  if (typeof claims.sub !== 'string' || !claims.sub) throw bad('id_token_subject');
  return claims;
}

export function createSignIn({ fetch, dir, now = Date.now }) {
  const file = path.join(dir, 'coach.json');
  let endpoints = null;
  let pending = null; // laufende Anmeldung
  let session = null; // { accessToken, refreshToken, expires, clientId, plan }
  let refreshing = null;
  let message = '';

  async function readSaved() {
    let text;
    try {
      text = await readFile(file, 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT') return {};
      throw error;
    }
    try {
      return JSON.parse(text);
    } catch {
      throw new CoachError(`Die Datei ${file} ist beschädigt. Bitte löschen und neu anmelden.`, { status: 500, code: 'file' });
    }
  }

  async function save(data) {
    await mkdir(dir, { recursive: true, mode: 0o700 });
    await writeFile(`${file}.tmp`, JSON.stringify(data, null, 2), { mode: 0o600 });
    await rename(`${file}.tmp`, file);
    return data;
  }

  async function getJson(url) {
    const response = await request(fetch, url);
    const body = await response.json().catch(() => null);
    if (response.ok && body) return body;
    logFailure('Anmeldedaten von OpenAI', response, errorCode(body));
    throw new CoachError('OpenAI ist gerade nicht erreichbar. Bitte später noch einmal versuchen.', { status: 503, code: 'discovery' });
  }

  async function discover() {
    if (endpoints) return endpoints;
    const found = await getJson(`${ISSUER}/.well-known/openid-configuration`);
    const urls = [found.authorization_endpoint, found.token_endpoint, found.revocation_endpoint, found.jwks_uri];
    if (found.issuer !== ISSUER || !urls.every((url) => URL.canParse(url) && new URL(url).origin === ISSUER)) {
      throw new CoachError('Die Anmeldeadresse von OpenAI konnte nicht bestätigt werden.', { code: 'discovery' });
    }
    endpoints = found;
    return found;
  }

  const post = (url, fields) => request(fetch, url, { method: 'POST', body: new URLSearchParams(fields) });

  async function requestTokens(fields) {
    const response = await post((await discover()).token_endpoint, { ...fields, resource: RESOURCE });
    const body = await response.json().catch(() => null);
    if (!response.ok) {
      const code = errorCode(body);
      logFailure('Token-Abruf', response, code);
      throw new CoachError('OpenAI hat die Anmeldung nicht angenommen. Bitte noch einmal versuchen.', { code });
    }
    if (!body?.access_token || !body.refresh_token || body.token_type?.toLowerCase() !== 'bearer' || !(body.expires_in > 0)) {
      throw signInAgain('OpenAI hat unvollständige Zugangsdaten geschickt.', 'token_response');
    }
    return body;
  }

  const toSession = (tokens, clientId, scope) => ({
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
    expires: now() + tokens.expires_in * 1000,
    clientId,
    plan: String(scope ?? '').split(/\s+/).includes(PLAN_SCOPE),
  });

  // Meldet die Sitzung bei OpenAI ab. Liefert false, wenn das nicht bestaetigt wurde.
  async function revoke({ refreshToken, clientId }) {
    try {
      const { revocation_endpoint: url } = await discover();
      const response = await post(url, { token: refreshToken, token_type_hint: 'refresh_token', client_id: clientId });
      return response.ok;
    } catch {
      return false;
    }
  }

  async function refresh(old) {
    let next;
    try {
      const tokens = await requestTokens({ grant_type: 'refresh_token', client_id: old.clientId, refresh_token: old.refreshToken });
      next = toSession(tokens, old.clientId, tokens.scope ?? (old.plan ? PLAN_SCOPE : ''));
    } catch (error) {
      if (!DEAD_REFRESH.includes(error.code)) throw error;
      if (session === old) session = null;
      throw signInAgain('Die Anmeldung ist abgelaufen.', error.code);
    }
    if (session !== old) { // inzwischen abgemeldet
      await revoke(next);
      throw signInAgain('Du bist abgemeldet.', 'signed_out');
    }
    session = next;
  }

  async function finish(params, attempt) {
    if (params.has('iss') && params.get('iss') !== ISSUER) throw signInAgain('Die Antwort kam nicht von OpenAI.', 'issuer');
    if (params.get('error') === 'access_denied') throw new CoachError('Du hast die Anmeldung abgelehnt. Es wurde nichts verbunden.', { code: 'access_denied' });
    if (params.has('error')) throw signInAgain('OpenAI hat die Anmeldung abgebrochen.', errorCode({ error: params.get('error') }));

    let saved = await readSaved();
    const code = params.get('code');
    const clientId = params.get('client_id') ?? attempt.clientId;
    if (!code || !/^[\w-]{1,200}$/.test(clientId ?? '') || clientId === FIRST_CLIENT) throw signInAgain('Die Anmeldung kam unvollständig zurück.', 'callback');
    if (attempt.clientId && clientId !== attempt.clientId) throw signInAgain('Die Antwort gehört zu einer anderen Verbindung.', 'client_id');
    // Vor dem Einloesen sichern: Scheitert es, wird beim naechsten Mal keine zweite Verbindung angelegt.
    if (!attempt.clientId) saved = await save({ hostId: saved.hostId, clientId });

    const tokens = await requestTokens({
      grant_type: 'authorization_code', client_id: clientId, code, code_verifier: attempt.verifier, redirect_uri: attempt.redirectUri,
    });
    const next = toSession(tokens, clientId, tokens.scope);
    try {
      const { keys } = await getJson((await discover()).jwks_uri);
      const { sub } = verifyIdToken(tokens.id_token, { keys, clientId, nonce: attempt.nonce, now: now() });
      if (saved.sub && saved.sub !== sub) throw signInAgain('Das ist ein anderes ChatGPT-Konto als beim ersten Mal.', 'account');
      if (!saved.sub) await save({ ...saved, sub });
    } catch (error) {
      await revoke(next);
      throw error;
    }
    const old = session;
    session = next;
    if (old) await revoke(old);
  }

  return {
    // Liefert die Adresse der offiziellen Anmeldung. returnTo: Seite, zu der es danach zurueckgeht.
    async start(redirectUri, returnTo) {
      const { authorization_endpoint: endpoint } = await discover();
      let saved = await readSaved();
      if (!saved.hostId) saved = await save({ ...saved, hostId: `urn:uuid:${randomUUID()}` });
      const attempt = {
        state: random(), nonce: random(), verifier: random(),
        clientId: saved.clientId, redirectUri, returnTo, expires: now() + LOGIN_MINUTES * 60_000,
      };
      const url = new URL(endpoint);
      url.search = new URLSearchParams({
        client_id: saved.clientId ?? FIRST_CLIENT,
        ...(saved.clientId ? {} : { agent_name_hint: 'Português Trainer' }),
        ext_agent_host_id: saved.hostId,
        response_type: 'code',
        redirect_uri: redirectUri,
        scope: SCOPES,
        resource: RESOURCE,
        state: attempt.state,
        nonce: attempt.nonce,
        code_challenge_method: 'S256',
        code_challenge: sha256(attempt.verifier).toString('base64url'),
        // Angemeldet, aber Abo-Nutzung nicht erlaubt: OpenAI soll erneut fragen.
        ...(session && !session.plan ? { prompt: 'consent' } : {}),
      });
      pending = attempt;
      message = '';
      return url.href;
    },

    // Rueckruf von OpenAI. Liefert die Seite, zu der es zurueckgeht, oder null bei falschem state.
    async callback(params) {
      const attempt = pending;
      if (!attempt || attempt.expires < now() || params.getAll('state').length !== 1 || !same(params.get('state'), attempt.state)) return null;
      pending = null; // jeder Versuch gilt nur einmal
      try {
        await finish(params, attempt);
      } catch (error) {
        console.error(`Anmeldung gescheitert: ${error.code || error.name}`);
        message = error instanceof CoachError ? error.message : 'Die Anmeldung ist gescheitert. Bitte noch einmal versuchen.';
      }
      return attempt.returnTo;
    },

    status: () => ({ signedIn: Boolean(session), plan: Boolean(session?.plan), message }),

    async accessToken() {
      if (!session) throw signInAgain('Du bist nicht angemeldet.', 'signed_out');
      if (!session.plan) throw new CoachError('Du hast die Nutzung deines ChatGPT-Abos nicht erlaubt.', { status: 403, code: 'scope' });
      if (session.expires < now() + 60_000) {
        // Nur ein Erneuern zur Zeit: Jedes Refresh-Token gilt nur einmal.
        refreshing ??= refresh(session).finally(() => { refreshing = null; });
        await refreshing;
      }
      return session.accessToken;
    },

    async signOut() {
      const old = session;
      session = null;
      pending = null;
      message = '';
      if (old && !await revoke(old)) message = 'Hier abgemeldet. OpenAI hat es nicht bestätigt. Du kannst die Verbindung in den ChatGPT-Einstellungen trennen.';
    },
  };
}
