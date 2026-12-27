// Fragt das Modell fuer den Agenten der App (app/js/agent.js), nach
// https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference und .../preview-limitations
import { CoachError, errorCode, logFailure, request } from './fehler.mjs';

const API = 'https://api.openai.com/v1';
// Fest das guenstigste Modell (Nutzerentscheidung 2026-12-27). Nie von selbst auf ein anderes ausweichen:
// GPT-6.3 Astra steht in der Liste von OpenAI vorn und kostet je Token das 80-fache.
const MODEL = 'gpt-6-luna';
const EFFORT = 'low';
const MAX_ANSWER = 1_000_000; // Zeichen, samt verschluesseltem reasoning
const NAMESPACE = { type: 'namespace', name: 'trainer', description: 'Werkzeuge des Vokabeltrainers: Karten, Gruppen, Antworten, Bilder, Lernrunden.' };

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// Nur diese drei Felder kommen aus der App. Modell, Aufwand und Speicherung legt allein dieses Programm fest.
export function checkRequest({ instructions, input, tools } = {}) {
  const ok = typeof instructions === 'string' && instructions
    && Array.isArray(input) && input.length && input.every((item) => isObject(item) && [undefined, 'user', 'assistant'].includes(item.role))
    && Array.isArray(tools) && tools.every((tool) => /^[\w-]{1,64}$/.test(tool?.name) && typeof tool.description === 'string' && isObject(tool.parameters));
  if (!ok) throw new CoachError('Die Anfrage hat ein unbekanntes Format.', { status: 400, code: 'input' });
  return { instructions, input, tools: tools.map(({ name, description, parameters }) => ({ type: 'function', name, description, parameters })) };
}

function apiError(code, status) {
  const messages = {
    subscription_sharing_usage_limit_exceeded: 'Das Nutzungslimit ist erreicht. Unter "Nutzung verwalten" siehst du mehr.',
    subscription_sharing_user_not_eligible: 'Dieses ChatGPT-Konto darf das Abo hier nicht nutzen.',
    subscription_sharing_unsupported_capability: 'ChatGPT unterstützt diese Anfrage nicht. Das Programm muss angepasst werden.',
  };
  const fallback = status === 401 ? 'ChatGPT hat die Anmeldung nicht angenommen. Bitte abmelden und neu anmelden.'
    : status === 403 ? 'ChatGPT erlaubt diese Anfrage nicht.'
      : 'ChatGPT antwortet gerade nicht. Bitte später noch einmal versuchen.';
  return new CoachError(`${messages[code] ?? fallback}${code ? ` (${code})` : ''}`, { code });
}

async function failed(what, response) {
  const code = errorCode(await response.json().catch(() => null));
  logFailure(what, response, code);
  return apiError(code, response.status);
}

// Zerlegt den Datenstrom (Server-Sent Events) in einzelne Ereignisse.
async function* events(body) {
  const decoder = new TextDecoder();
  let buffer = '';
  for await (const chunk of body) {
    buffer += decoder.decode(chunk, { stream: true });
    const blocks = buffer.split(/\r?\n\r?\n/);
    buffer = blocks.pop();
    for (const block of blocks) {
      const data = block.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trimStart()).join('\n');
      if (data && data !== '[DONE]') yield JSON.parse(data);
    }
  }
}

// Liefert alle Eintraege der Ausgabe in ihrer Reihenfolge: reasoning, function_call, message.
async function readOutput(response) {
  const items = [];
  let size = 0;
  try {
    for await (const event of events(response.body)) {
      if (event.type === 'response.output_item.done') {
        size += JSON.stringify(event.item).length;
        if (size > MAX_ANSWER) break;
        items[event.output_index] = event.item;
      }
      if (event.type === 'response.completed') return items.filter(Boolean); // erst jetzt ist die Antwort gueltig
      if (event.type === 'response.incomplete') break;
      if (event.type === 'response.failed' || event.type === 'error') {
        const code = errorCode(event.response ?? { error: event.error ?? event.code });
        logFailure('Antwort', response, code);
        throw apiError(code);
      }
    }
  } catch (error) {
    if (error instanceof CoachError) throw error;
  }
  throw new CoachError('Die Antwort von ChatGPT ist abgebrochen. Bitte noch einmal versuchen.', { code: 'stream' });
}

export function createModel({ fetch }) {
  let checked = null; // { token, name }: Modell-Liste nur einmal je Zugang abfragen, nicht bei jedem Schritt

  async function modelName(token, headers, signal) {
    if (checked?.token === token) return checked.name;
    const catalog = await request(fetch, `${API}/models`, { headers, signal });
    if (!catalog.ok) throw await failed('Modell-Liste', catalog);
    const { models } = await catalog.json().catch(() => ({}));
    const offered = (Array.isArray(models) ? models : []).filter((m) => m?.visibility === 'list' && typeof m.slug === 'string');
    const model = offered.find((m) => m.slug === MODEL);
    if (!model) {
      throw new CoachError(`Das günstige Modell ${MODEL} ist für dieses Konto nicht verfügbar. Es wurde nichts angefragt. Angeboten: ${offered.map((m) => m.slug).join(', ') || 'keins'}.`, { code: 'models' });
    }
    checked = { token, name: String(model.display_name ?? MODEL) };
    return checked.name;
  }

  return async function respond({ token, instructions, input, tools, signal }) {
    const headers = { authorization: `Bearer ${token}` };
    const model = await modelName(token, headers, signal);
    const response = await request(fetch, `${API}/responses`, {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({
        model: MODEL,
        reasoning: { effort: EFFORT },
        instructions,
        input,
        // Einzelne Funktionen nimmt OpenAI bei Abo-Nutzung nur gruppiert an (preview-limitations).
        ...(tools.length ? { tools: [{ ...NAMESPACE, tools }] } : {}),
        store: false,
        stream: true,
      }),
      signal,
    }, 180_000);
    if (!response.ok) throw await failed('Anfrage', response);
    return { model, output: await readOutput(response) };
  };
}
