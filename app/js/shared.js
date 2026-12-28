// Gemeinsamer Lernstand beim Programm auf dem PC (tools/coach). Wird nur geladen, wenn die App von dort kommt.
import { callCoach, coachMedia } from './coach.js';
import { putAll } from './store.js';

const SHORT = 20_000; // ms, danach gilt der PC als nicht erreichbar
const LONG = 180_000; // Fotos und Videos

async function toBase64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

// Speicher fuer store.js. Geschrieben wird nur mit der Nummer des zuletzt gelesenen Stands; passt sie nicht mehr,
// lehnt das Programm ab (Status 409).
export function createShared({ call = callCoach, media = coachMedia } = {}) {
  let version = null;
  const ask = (action, data, ms = SHORT) => call(action, data, AbortSignal.timeout(ms));

  return {
    // null: Es gibt noch keinen gemeinsamen Stand.
    async load() {
      const found = await ask('state');
      version = found.version;
      return found.state;
    },
    // Der Stand, falls er sich seit dem letzten Lesen oder Schreiben geaendert hat, sonst null.
    async loadIfChanged() {
      const found = await ask('state', { known: version });
      if (!found.state) return null;
      version = found.version;
      return found.state;
    },
    async save(state, { backup = false } = {}) {
      try {
        ({ version } = await ask('save', { version, state, backup }));
      } catch (error) {
        if (error.status) throw error;
        // Keine Antwort: Vielleicht ist trotzdem gespeichert. Sonst entstuende beim Wiederholen alles doppelt.
        const found = await ask('state').catch(() => null);
        if (!found?.state || JSON.stringify(found.state) !== JSON.stringify(state)) throw error;
        version = found.version;
      }
    },
    getMedia: (id) => media(id, AbortSignal.timeout(LONG)),
    async putMedia(id, blob) {
      await ask('media', { id, data: await toBase64(blob) }, LONG);
    },
  };
}

// Was ist beim Oeffnen zu tun? own ist der Speicher dieses Browsers, fresh liefert die Startkarten.
// { state }                  gemeinsamer Stand ist da
// { state, refused }         eben aus diesem Browser uebernommen, refused Fotos gingen nicht
// { state, offer }           dazu liegt in diesem Browser noch ein eigener Stand, der nie uebernommen wurde
// { missing: true, reserve } der gemeinsame Stand war schon da und fehlt jetzt
export async function openShared({ shared, own, fresh, local }) {
  const state = await shared.load();
  if (!local) {
    if (!state) throw new Error('Auf dem PC gibt es noch keinen Lernstand. Öffne die App bitte zuerst einmal am PC.');
    return { state };
  }
  const mine = await own.peek(); // { state, moved }
  if (state) {
    if (mine.state && !mine.moved) return { state, offer: mine.state };
    await own.markMoved();
    return { state };
  }
  if (mine.moved) return { missing: true, reserve: mine.state };
  try {
    return await moveIn({ own, shared, state: mine.state ?? fresh() });
  } catch (error) {
    if (error.status !== 409) throw error;
    return openShared({ shared, own, fresh, local }); // eine zweite Seite war schneller
  }
}

// Uebernimmt einen Stand aus diesem Browser samt Fotos. Er bleibt hier als Reserve liegen.
export async function moveIn({ shared, own, state, save = (next) => shared.save(next, { backup: true }) }) {
  const ids = new Set(state.cards.map((card) => card.media?.blobId).filter(Boolean));
  const refused = await putAll(shared, [...ids].map((id) => [id, () => own.getMedia(id)]));
  await save(state);
  await own.markMoved();
  return { state, refused };
}
