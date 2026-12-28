// Verbindung fuer "Mit Ana reden": Mikrofon -> Gemini Live -> Gesicht bei Simli. Ohne Gesicht spielt die Seite die Stimme ab.
// Einzige Stelle in der App, die Gemini kennt. Was Ana weiss, steht in talk.js, die Schluessel in tools/coach/ana.mjs.
import { createDownsampler, fromBase64, toBase64 } from './sound.js';
import { addUsage, CLOSING, costOf, NO_USAGE, OPENING } from './talk.js';

const SERVICE = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained';
const RATE = 24000; // so liefert Gemini
const GOODBYE = 25_000; // so lange vor dem Ende verabschiedet sich Ana
const FACE_WAIT = 15_000; // danach geht es nur mit der Stimme weiter, ihr Zugang gilt nur zwei Minuten
const ENOUGH = 0.8; // Anteil des Geldes fuer ein Gespraech, ab dem sie das auch tut

// Ohne Gesicht: Stuecke lueckenlos hintereinander abspielen.
function createPlayer() {
  const context = new AudioContext({ sampleRate: RATE });
  let playing = [];
  let end = 0;
  return {
    rate: RATE,
    play(samples) {
      const buffer = context.createBuffer(1, samples.length, RATE);
      buffer.copyToChannel(Float32Array.from(samples, (s) => s / 32768), 0);
      const source = new AudioBufferSourceNode(context, { buffer });
      source.connect(context.destination);
      end = Math.max(end, context.currentTime + 0.05);
      source.start(end);
      end += buffer.duration;
      playing.push(source);
      source.onended = () => { playing = playing.filter((s) => s !== source); };
    },
    clear() { playing.forEach((s) => s.stop()); playing = []; end = 0; },
    stop: () => context.close(),
  };
}

// Liefert die Funktion zum Aufraeumen.
async function openMicrophone(onChunk) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } })
    .catch(() => { throw new Error('Das Mikrofon ist nicht freigegeben oder nicht angeschlossen.'); });
  const context = new AudioContext({ sampleRate: 16000 });
  const stop = () => { stream.getTracks().forEach((track) => track.stop()); return context.close(); };
  try {
    await context.audioWorklet.addModule(new URL('./microphone.js', import.meta.url));
    const node = new AudioWorkletNode(context, 'microphone');
    node.port.onmessage = ({ data }) => onChunk(data);
    context.createMediaStreamSource(stream).connect(node);
  } catch (error) {
    await stop();
    throw error;
  }
  return stop;
}

// start(): holt die Zugaenge vom Programm auf dem PC, siehe tools/coach/ana.mjs. setup: siehe talkSetup.
// on: { status(text), face(zu sehen?), said(wer, text), turnOver(), corrected(args), over({ access, ready, usage, problem }) }.
//   over kommt genau einmal. Liefert { stop } zum Beenden.
export function openTalk({ start, setup, video, audio, on }) {
  const cleanups = [];
  let over = false;
  let access = null;
  let ready = false;
  let usage = NO_USAGE;
  let output = null;
  let leaving = false;

  const clean = (cleanup) => Promise.resolve().then(cleanup).catch(console.warn);
  // Waehrend des Aufbaus beendet: was danach noch aufgeht, gleich wieder schliessen.
  const keep = (cleanup) => {
    if (over) { clean(cleanup); throw new Error('beendet'); }
    cleanups.push(cleanup);
  };
  function finish(problem = '') {
    if (over) return;
    over = true;
    cleanups.reverse().forEach(clean);
    on.over({ access, ready, usage, problem });
  }

  function voiceOnly(reason) {
    if (over) return;
    output = createPlayer();
    keep(output.stop);
    on.face(false);
    on.status(`Ana ist nur zu hören. ${reason}`.trim());
  }
  async function showFace() {
    on.status('Ana kommt gleich…');
    let stopFace = () => {};
    let given = false; // das Gesicht ist ausgefallen oder kam zu spaet
    let timer;
    const giveUp = (reason) => {
      if (given) return;
      given = true;
      clean(stopFace);
      voiceOnly(reason);
    };
    try {
      const { createFace } = await import(new URL('../coach/gesicht.js', import.meta.url));
      const late = new Promise((resolve, reject) => { timer = setTimeout(reject, FACE_WAIT, new Error('Das Gesicht braucht zu lange')); });
      const face = await Promise.race([late, createFace({
        token: access.face, video, audio, keep: (stop) => { stopFace = stop; keep(stop); },
        lost: () => giveUp('Die Verbindung zum Gesicht ist abgebrochen.'),
      })]);
      if (over) return;
      const down = createDownsampler();
      output = face.rate === RATE ? face : { ...face, play: (samples) => face.play(down(samples)) };
      on.face(true);
      on.status('');
    } catch (error) {
      console.warn(error);
      giveUp('Das Gesicht startet gerade nicht.');
    } finally {
      clearTimeout(timer);
    }
  }

  function goodbye(send) {
    if (leaving || over) return;
    leaving = true;
    send({ realtimeInput: { text: CLOSING } });
    const timer = setTimeout(finish, GOODBYE);
    keep(() => clearTimeout(timer));
  }

  function receive(message, send) {
    if (message.setupComplete) {
      ready = true;
      const timer = setTimeout(goodbye, access.minutes * 60_000 - GOODBYE, send);
      keep(() => clearTimeout(timer));
      send({ realtimeInput: { text: OPENING } });
    }
    if (message.usageMetadata) {
      usage = addUsage(usage, message.usageMetadata);
      if (costOf(usage, access.voice.prices) > access.budget * ENOUGH) goodbye(send);
    }
    // Ana wartet auf diese Antwort und spricht dann weiter.
    const calls = message.toolCall?.functionCalls ?? [];
    if (calls.length) {
      calls.filter((call) => call.name === 'korrektur').forEach((call) => on.corrected(call.args));
      send({ toolResponse: { functionResponses: calls.map(({ id, name }) => ({ id, name, response: { result: 'angezeigt' } })) } });
    }
    const content = message.serverContent;
    if (!content) return;
    if (content.interrupted) output.clear();
    if (content.inputTranscription?.text) on.said('ich', content.inputTranscription.text);
    if (content.outputTranscription?.text) on.said('ana', content.outputTranscription.text);
    for (const part of content.modelTurn?.parts ?? []) if (part.inlineData?.data) output.play(fromBase64(part.inlineData.data));
    if (content.turnComplete) on.turnOver();
  }

  async function open() {
    let socket = null;
    const send = (data) => { if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(data)); };
    on.status('Verbinde…');
    // Erst das Mikrofon: Ohne Freigabe soll kein Gespraech gezaehlt werden.
    keep(await openMicrophone((chunk) => {
      if (ready) send({ realtimeInput: { audio: { data: toBase64(new Uint8Array(chunk.buffer)), mimeType: 'audio/pcm;rate=16000' } } });
    }));
    access = await start();
    if (over) return;
    if (access.face) await showFace();
    else voiceOnly(access.problem);
    if (over) return;

    const { token, model, name, memory } = access.voice;
    socket = new WebSocket(`${SERVICE}?access_token=${encodeURIComponent(token)}`);
    socket.binaryType = 'arraybuffer';
    keep(() => socket.close());
    socket.onopen = () => send({
      setup: {
        model: `models/${model}`,
        generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: name } } } },
        contextWindowCompression: { triggerTokens: String(memory.trigger), slidingWindow: { targetTokens: String(memory.target) } },
        ...setup,
      },
    });
    socket.onclose = ({ code, reason }) => {
      console.warn(`Gemini: ${code} ${reason}`);
      finish(`Die Verbindung zu Ana ist abgebrochen (${code}).`);
    };
    socket.onmessage = ({ data }) => {
      if (over) return;
      try {
        receive(JSON.parse(typeof data === 'string' ? data : new TextDecoder().decode(data)), send);
      } catch (error) {
        console.warn(error);
        finish('Anas Antwort war nicht lesbar.');
      }
    };
  }

  open().catch((error) => finish(error.message));
  return { stop: () => finish() };
}
