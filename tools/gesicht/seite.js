// Gespraech: Mikrofon -> Gemini Live -> Gesicht bei Simli. Ohne Gesicht spielt die Seite die Stimme selbst ab.
import { LogLevel, SimliClient } from 'simli-client';
import { createDownsampler, fromBase64, loudness, toBase64 } from './ton.js';

const VOICE = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained';
const SPEAKING = 0.02; // ab dieser Lautstaerke gilt das Mikrofon als gesprochen
const $ = (id) => document.getElementById(id);
const status = (text, problem = false) => { $('status').textContent = text; $('status').className = problem ? 'problem' : ''; };

let current = null; // das laufende Gespraech

// Ohne Gesicht: Stuecke lueckenlos hintereinander abspielen.
function createPlayer() {
  const context = new AudioContext({ sampleRate: 24000 });
  let playing = [];
  let end = 0;
  return {
    play(samples) {
      const buffer = context.createBuffer(1, samples.length, 24000);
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

// keep: meldet das Aufraeumen an, schon vor dem Start. Simli versucht es sonst nach "Beenden" weiter.
async function createFace(token, keep, onSpeaking, onLost) {
  const client = new SimliClient(token, $('video'), $('audio'), null, LogLevel.ERROR);
  let up = false;
  keep(() => { up = false; return client.stop(); });
  const lost = (reason) => { if (up) onLost(typeof reason === 'string' ? ` (${reason})` : ''); };
  client.on('speaking', onSpeaking);
  client.on('stop', () => lost());
  client.on('error', lost);
  try {
    await client.start();
  } catch (error) {
    throw new Error(`Das Gesicht startet nicht: ${error?.message ?? error}`);
  }
  up = true;
  const down = createDownsampler();
  const attempt = (send) => { try { send(); } catch { lost(); } }; // wirft, sobald die Verbindung zu ist
  return {
    play: (samples) => attempt(() => {
      const small = down(samples);
      for (let i = 0; i < small.length; i += 3000) client.sendAudioData(new Uint8Array(small.slice(i, i + 3000).buffer));
    }),
    clear: () => attempt(() => client.ClearBuffer()),
  };
}

function createTalk() {
  const open = {}; // je Sprecher die Zeile, an die weiterer Text kommt
  return {
    add(who, text) {
      if (!open[who]) {
        const name = document.createElement('strong');
        name.textContent = `${who}: `;
        open[who] = document.createElement('p');
        open[who].append(name);
        $('talk').append(open[who]);
      }
      open[who].append(text);
    },
    turnOver() { delete open.Ana; delete open.Du; },
  };
}

async function openMicrophone(onChunk) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } })
    .catch(() => { throw new Error('Das Mikrofon ist nicht freigegeben oder nicht angeschlossen.'); });
  const context = new AudioContext({ sampleRate: 16000 });
  const stop = () => { stream.getTracks().forEach((track) => track.stop()); return context.close(); };
  try {
    await context.audioWorklet.addModule('mikro.js');
    const node = new AudioWorkletNode(context, 'mikro');
    node.port.onmessage = ({ data }) => onChunk(data);
    context.createMediaStreamSource(stream).connect(node);
  } catch (error) {
    await stop();
    throw error;
  }
  return stop;
}

async function begin() {
  const cleanups = [];
  const call = { over: false };
  current = call;
  call.end = (text, problem) => {
    if (call.over) return;
    call.over = true;
    current = null;
    for (const cleanup of cleanups.reverse()) Promise.resolve().then(cleanup).catch(console.warn);
    $('video').hidden = true;
    $('initial').hidden = false;
    $('button').textContent = 'Gespräch starten';
    status(text, problem);
  };
  // Waehrend des Aufbaus beendet: was danach noch aufgeht, gleich wieder schliessen.
  const keep = (cleanup) => {
    cleanups.push(cleanup);
    if (call.over) { Promise.resolve().then(cleanup).catch(console.warn); throw new Error('beendet'); }
  };

  $('button').textContent = 'Beenden';
  $('talk').replaceChildren();
  $('times').textContent = '';
  status('Verbinde…');
  try {
    let socket = null;
    let ready = false;
    let lastSpoken = 0; // wann zuletzt gesprochen wurde, 0: diese Antwort ist schon gemessen
    let voiceTime = null;
    // Erst das Mikrofon: Ohne Freigabe soll keine Gratis-Minute verbraucht werden.
    keep(await openMicrophone((chunk) => {
      if (!ready || socket.readyState !== WebSocket.OPEN) return;
      if (loudness(chunk) > SPEAKING) lastSpoken = performance.now();
      socket.send(JSON.stringify({ realtimeInput: { audio: { data: toBase64(new Uint8Array(chunk.buffer)), mimeType: 'audio/pcm;rate=16000' } } }));
    }));

    const response = await fetch('/start', { method: 'POST' });
    const access = await response.json();
    if (!response.ok) throw new Error(access.error);

    const seconds = (from) => ((performance.now() - from) / 1000).toFixed(1).replace('.', ',');
    let spokenBefore = 0;
    const faceSpeaks = () => {
      if (!spokenBefore) return;
      $('times').textContent = `Wartezeit: Stimme ${voiceTime} s, Gesicht ${seconds(spokenBefore)} s`;
      spokenBefore = 0;
    };
    let output;
    if (access.face) {
      status('Ana kommt gleich…');
      output = await createFace(access.face, keep, faceSpeaks, (reason) => call.end(`Die Verbindung zum Gesicht ist abgebrochen${reason}.`, true));
      if (call.over) return;
      $('video').hidden = false;
      $('initial').hidden = true;
    } else {
      output = createPlayer();
      keep(output.stop);
    }

    const talk = createTalk();
    socket = new WebSocket(`${VOICE}?access_token=${encodeURIComponent(access.voice)}`);
    socket.binaryType = 'arraybuffer';
    keep(() => socket.close());
    socket.onopen = () => socket.send(JSON.stringify({ setup: access.setup }));
    socket.onclose = ({ code, reason }) => call.end(`Gemini hat das Gespräch beendet (${code}${reason ? `: ${reason}` : ''}).`, true);
    socket.onmessage = ({ data }) => {
      const message = JSON.parse(typeof data === 'string' ? data : new TextDecoder().decode(data));
      if (message.setupComplete) {
        ready = true;
        const timer = setTimeout(() => call.end(`Die ${access.minutes} Minuten für ein Gespräch sind um.`), access.minutes * 60_000);
        keep(() => clearTimeout(timer));
        $('left').textContent = `Noch ${access.left} Testgespräche übrig.`;
        status(access.face ? 'Ana hört zu. Sprich einfach los.' : 'Ana hört zu, nur mit Stimme. Für das Gesicht fehlt SIMLI_API_KEY.');
        socket.send(JSON.stringify({ realtimeInput: { text: 'Begrüße mich kurz auf Portugiesisch und stell mir eine einfache Frage.' } }));
      }
      const content = message.serverContent;
      if (!content) return;
      if (content.interrupted) output.clear();
      if (content.inputTranscription?.text) talk.add('Du', content.inputTranscription.text);
      if (content.outputTranscription?.text) talk.add('Ana', content.outputTranscription.text);
      for (const part of content.modelTurn?.parts ?? []) {
        if (!part.inlineData?.data) continue;
        if (lastSpoken) {
          voiceTime = seconds(lastSpoken);
          $('times').textContent = `Wartezeit: Stimme ${voiceTime} s`;
          spokenBefore = lastSpoken;
          lastSpoken = 0;
        }
        output.play(fromBase64(part.inlineData.data));
      }
      if (content.turnComplete) talk.turnOver();
    };
  } catch (error) {
    call.end(error.message, true);
  }
}

$('button').addEventListener('click', () => { if (current) current.end('Gespräch beendet.'); else begin(); });
addEventListener('pagehide', () => current?.end('Gespräch beendet.'));
