// Ton umrechnen: Gemini liefert 24 kHz, Simli will 16 kHz. Alles PCM, 16 Bit, mono. Ohne DOM.
export const toBase64 = (bytes) => {
  let text = '';
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
};

export const fromBase64 = (text) => {
  const bytes = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  return new Int16Array(bytes.buffer, 0, bytes.length >> 1);
};

// Aus je drei Werten werden zwei. Was am Ende eines Stuecks uebrig bleibt, kommt vor das naechste, sonst knackt es.
// ponytail: ohne Tiefpass, fuer Sprache reicht das. Klingt es blechern, hier einen Filter davor setzen.
export function createDownsampler() {
  let rest = new Int16Array(0);
  return (samples) => {
    const all = new Int16Array(rest.length + samples.length);
    all.set(rest);
    all.set(samples, rest.length);
    const groups = Math.floor(all.length / 3);
    const out = new Int16Array(groups * 2);
    for (let i = 0; i < groups; i += 1) {
      out[2 * i] = all[3 * i];
      out[2 * i + 1] = (all[3 * i + 1] + all[3 * i + 2]) >> 1;
    }
    rest = all.slice(groups * 3);
    return out;
  };
}

// Lautstaerke von 0 bis 1. Damit erkennt die Seite, wann zuletzt gesprochen wurde.
export const loudness = (samples) => Math.sqrt(samples.reduce((sum, s) => sum + s * s, 0) / (samples.length || 1)) / 32768;
