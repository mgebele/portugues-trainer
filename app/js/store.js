// Speicherung: ein Lernstand, eigene Bilder und Videos als Dateien. Normal auf dem Geraet (IndexedDB),
// mit dem Programm auf dem PC gemeinsam fuer PC und Handy (shared.js).
import seed from './seed.js';

let dbPromise;

function db() {
  dbPromise ??= new Promise((resolve, reject) => {
    const open = indexedDB.open('portugues-trainer', 1);
    open.onupgradeneeded = () => {
      open.result.createObjectStore('kv');
      open.result.createObjectStore('media');
    };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  return dbPromise;
}

// action(objectStore, stop) liefert die Anfrage mit dem Ergebnis. stop(error) bricht ab, dann wird nichts geschrieben.
async function transaction(store, mode, action) {
  const tx = (await db()).transaction(store, mode);
  return new Promise((resolve, reject) => {
    let reason = null;
    const request = action(tx.objectStore(store), (error) => { reason = error; tx.abort(); });
    tx.oncomplete = () => resolve(request.result);
    // Erst hier steht der Grund fest, bei onerror waere tx.error noch leer.
    tx.onabort = () => reject(reason ?? tx.error ?? request.error ?? new Error('Der Speicher des Browsers hat abgebrochen.'));
  });
}

// Die Startkarten beginnen alle in Level 1 und sind sofort faellig.
export function freshState() {
  const { groups, cards } = structuredClone(seed);
  return { version: 1, groups, cards: cards.map((c) => ({ ...c, level: 1, due: 0 })), log: [] };
}

// Der eigene Stand hat eine Nummer, die mit jedem Speichern steigt. So merkt eine Seite, dass eine zweite
// (Tab und installierte App) inzwischen gespeichert hat, statt deren Fortschritt zu ueberschreiben.
let seen = 0;

async function readOwn() {
  let number = 0;
  const saved = await transaction('kv', 'readonly', (s) => {
    const found = s.get('number');
    found.onsuccess = () => { number = found.result ?? 0; };
    return s.get('state');
  });
  return { saved, number };
}

// Speicher dieses Browsers.
export const own = {
  async load() {
    const { saved, number } = await readOwn();
    seen = number;
    return saved ?? freshState();
  },
  async loadIfChanged() {
    const { saved, number } = await readOwn();
    if (!saved || number === seen) return null;
    seen = number;
    return saved;
  },
  async save(next) {
    const number = seen + 1;
    await transaction('kv', 'readwrite', (s, stop) => {
      const found = s.get('number');
      found.onsuccess = () => {
        if ((found.result ?? 0) !== seen) {
          stop(Object.assign(new Error('Eine zweite offene Seite hat inzwischen gespeichert.'), { status: 409 }));
          return;
        }
        s.put(next, 'state');
        s.put(number, 'number');
      };
      return found;
    });
    seen = number;
  },
  getMedia: (id) => transaction('media', 'readonly', (s) => s.get(id)),
  putMedia: (id, blob) => transaction('media', 'readwrite', (s) => s.put(blob, id)),
  // moved: Dieser Browser nutzt den gemeinsamen Stand, der eigene ist nur noch Reserve.
  peek: async () => ({
    state: await transaction('kv', 'readonly', (s) => s.get('state')),
    moved: Boolean(await transaction('kv', 'readonly', (s) => s.get('moved'))),
  }),
  markMoved: () => transaction('kv', 'readwrite', (s) => s.put(true, 'moved')),
};

let backend = own;

// Der Lernstand. Nie direkt aendern, nur ueber update: Es arbeitet auf einer Kopie und setzt sie erst nach dem Speichern ein.
export let state;

export function use(nextBackend, nextState) {
  backend = nextBackend;
  state = nextState;
}

export const getMedia = (id) => backend.getMedia(id);
export const putMedia = (id, blob) => backend.putMedia(id, blob);

// Nacheinander: Zwei Aenderungen auf derselben Seite duerfen sich nicht ueberholen.
let last = Promise.resolve();
function inTurn(job) {
  const next = last.then(job);
  last = next.catch(() => {});
  return next;
}

const MAX_CONFLICTS = 10;

// make(state) liefert { next, result }. Hat inzwischen das andere Geraet oder eine zweite Seite gespeichert (409), laeuft make
// auf dem frischen Stand noch einmal. So geht keine der beiden Aenderungen verloren.
const write = (make, options) => inTurn(async () => {
  for (let conflicts = 0; ; conflicts += 1) {
    const { next, result } = make(state);
    try {
      await backend.save(next, options);
      state = next;
      return result;
    } catch (error) {
      if (error.status !== 409 || conflicts === MAX_CONFLICTS) throw error;
    }
    const fresh = await backend.load();
    if (!fresh) throw new Error('Der gemeinsame Lernstand fehlt auf dem PC. Bitte lade die Seite neu.');
    state = fresh;
  }
});

// action(draft) aendert die Kopie und liefert das Ergebnis. Wirft sie, bleibt alles, wie es ist.
export const update = (action) => write((current) => {
  const next = structuredClone(current);
  return { result: action(next), next };
});

// Ersetzt den ganzen Stand, beim gemeinsamen erst nach einer Sicherungskopie auf dem PC.
export const replace = (next) => write(() => ({ next }), { backup: true });

// Holt Aenderungen vom anderen Geraet oder einer zweiten Seite. Liefert, ob es welche gab.
export const sync = () => inTurn(async () => {
  const fresh = await backend.loadIfChanged();
  if (fresh) state = fresh;
  return Boolean(fresh);
});

// Legt Fotos ab: entries ist eine Liste aus [Kennung, Funktion, die den Blob liefert]. Immer vor dem Lernstand, damit
// keine Karte auf ein Foto zeigt, das noch fehlt. Liefert, wie viele das Programm auf dem PC nicht annimmt (Format, Groesse).
export async function putAll(target, entries) {
  let refused = 0;
  for (const [id, load] of entries) {
    const blob = await load();
    if (!blob) continue;
    try {
      await target.putMedia(id, blob);
    } catch (error) {
      if (!(error.status >= 400 && error.status < 500) || error.code === 'pairing') throw error;
      refused += 1;
    }
  }
  return refused;
}

const toDataUrl = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

export async function exportBackup() {
  const media = {};
  const saved = state;
  for (const card of saved.cards) {
    const id = card.media?.blobId;
    if (!id) continue;
    const blob = await getMedia(id);
    if (blob) media[id] = await toDataUrl(blob);
  }
  return new Blob([JSON.stringify({ app: 'portugues-trainer', state: saved, media })], { type: 'application/json' });
}

export async function readBackup(file) {
  const data = await file.text().then(JSON.parse).catch(() => null);
  const { state: saved, media } = data ?? {};
  // Auch die Eintraege pruefen: Mit einem kaputten koennte die App danach nicht mehr starten.
  const all = (list, texts) => Array.isArray(list) && list.every((item) => item && texts.every((key) => typeof item[key] === 'string'));
  if (data?.app !== 'portugues-trainer' || !all(saved?.groups, ['id', 'name']) || !all(saved.cards, ['id', 'groupId', 'pt', 'de'])
    || !all(saved.log, ['cardId'])) {
    throw new Error('Das ist keine Sicherung dieser App, oder die Datei ist beschädigt.');
  }
  return { state: saved, media: media ?? {} };
}

export async function restoreBackup({ state: saved, media }) {
  const refused = await putAll(backend, Object.entries(media)
    .filter(([, dataUrl]) => dataUrl.startsWith('data:'))
    .map(([id, dataUrl]) => [id, async () => (await fetch(dataUrl)).blob()]));
  await replace(saved);
  return refused;
}
