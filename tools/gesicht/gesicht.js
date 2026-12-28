// Das Gesicht bei Simli. Einzige Stelle, die den Anbieter kennt. Wird vom Programm auf dem PC gebuendelt (tools/coach/ana.mjs).
import { LogLevel, SimliClient } from 'simli-client';

const CHUNK = 3000; // Werte je Stueck, von Simli empfohlen

// keep(stop): meldet das Aufraeumen schon vor dem Start an, sonst versucht Simli es nach dem Beenden weiter.
// lost(grund): die Verbindung ist mitten im Gespraech weg. Liefert { rate, play(samples), clear() }.
export async function createFace({ token, video, audio, keep, lost }) {
  const client = new SimliClient(token, video, audio, null, LogLevel.ERROR);
  let up = false;
  let stopped = false;
  keep(() => { stopped = true; up = false; return client.stop(); });
  const gone = (reason) => {
    if (!up) return;
    up = false;
    lost(typeof reason === 'string' ? reason : '');
  };
  client.on('stop', () => gone());
  client.on('error', gone);
  try {
    await client.start();
  } catch (error) {
    await client.stop(); // zwischen zwei Versuchen beendet, oeffnet Simli sonst noch eine Verbindung
    throw new Error(String(error?.message ?? error));
  }
  if (stopped) { // Simli versucht es zwischendurch neu und merkt das Beenden nicht
    await client.stop();
    throw new Error('beendet');
  }
  up = true;
  const attempt = (send) => { try { send(); } catch { gone(); } }; // wirft, sobald die Verbindung zu ist
  return {
    rate: 16000,
    play: (samples) => attempt(() => {
      for (let i = 0; i < samples.length; i += CHUNK) client.sendAudioData(new Uint8Array(samples.slice(i, i + CHUNK).buffer));
    }),
    clear: () => attempt(() => client.ClearBuffer()),
  };
}
