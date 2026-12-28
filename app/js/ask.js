// Strukturierte Antworten vom Modell: ein Werkzeug je Anfrage, alles pruefen, einmal wiederholen. Ohne DOM.
// ask({ instructions, input, tools }, signal) liefert die Ausgabe des Modells als Liste, wie in agent.js.
import { NAMESPACE } from './agent.js';

// Schema fuer das Modell: wie in agent.js sind alle Felder Pflicht.
export const object = (properties) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
export const array = (items) => ({ type: 'array', items });
export const string = { type: 'string' };
export const boolean = { type: 'boolean' };
export const number = { type: 'number' };

export function need(ok) {
  if (!ok) throw new Error('Antwort passt nicht');
}
export const text = (value, max = 300) => {
  need(typeof value === 'string' && value.trim() && value.length <= max);
  return value.trim();
};
export const list = (value) => {
  need(Array.isArray(value));
  return value;
};

// Fuer freiwillige Listen: Was nicht passt, faellt weg, statt die ganze gute Antwort zu verwerfen.
export const usable = (values, read) => list(values).flatMap((value) => {
  try { return [read(value)]; } catch { return []; }
});
// Text, der laenger sein darf als sein Platz in der App: wird gekuerzt.
export const short = (value, max) => {
  const whole = text(value, 2000).replace(/\s+/g, ' ');
  return whole.length <= max ? whole : `${whole.slice(0, max - 1).trimEnd()}…`;
};

// Das Modell kann alles schicken: erst pruefen. Fehlt der Aufruf oder passt er nicht, wird einmal neu gefragt.
// Netzfehler und Abbruch gehen direkt weiter. image: freiwillig ein Bild als data-URL, das mit der Frage mitgeht.
export async function askTool(ask, instructions, data, tool, read, signal, image) {
  const content = image
    ? [{ type: 'input_text', text: JSON.stringify(data) }, { type: 'input_image', image_url: image, detail: 'low' }]
    : JSON.stringify(data);
  const request = { instructions, input: [{ role: 'user', content }], tools: [tool] };
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const output = await ask(request, signal);
    signal?.throwIfAborted();
    const call = output.find((item) => item.type === 'function_call' && item.name === tool.name && (item.namespace ?? NAMESPACE) === NAMESPACE);
    try {
      return read(JSON.parse(call.arguments));
    } catch { /* noch einmal */ }
  }
  throw new Error('ChatGPT hat keine brauchbare Antwort gegeben. Bitte versuche es noch einmal.');
}
