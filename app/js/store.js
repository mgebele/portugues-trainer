// Speicherung auf dem Geraet (IndexedDB): ein Lernstand, eigene Bilder und Videos als Dateien.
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

async function transaction(store, mode, action) {
  const tx = (await db()).transaction(store, mode);
  const request = action(tx.objectStore(store));
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = tx.onerror = () => reject(tx.error);
  });
}

// Die Startkarten beginnen alle in Level 1 und sind sofort faellig.
export function freshState() {
  const { groups, cards } = structuredClone(seed);
  return { version: 1, groups, cards: cards.map((c) => ({ ...c, level: 1, due: 0 })), log: [] };
}

export async function loadState() {
  const saved = await transaction('kv', 'readonly', (s) => s.get('state'));
  return saved ?? freshState();
}

export const saveState = (state) => transaction('kv', 'readwrite', (s) => s.put(state, 'state'));
export const getMedia = (id) => transaction('media', 'readonly', (s) => s.get(id));
export const putMedia = (id, blob) => transaction('media', 'readwrite', (s) => s.put(blob, id));

const toDataUrl = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

export async function exportBackup(state) {
  const media = {};
  for (const card of state.cards) {
    const id = card.media?.blobId;
    if (!id) continue;
    const blob = await getMedia(id);
    if (blob) media[id] = await toDataUrl(blob);
  }
  return new Blob([JSON.stringify({ app: 'portugues-trainer', state, media })], { type: 'application/json' });
}

export async function readBackup(file) {
  const data = JSON.parse(await file.text());
  const { state, media = {} } = data;
  if (data.app !== 'portugues-trainer' || !Array.isArray(state?.groups) || !Array.isArray(state?.cards) || !Array.isArray(state?.log)) {
    throw new Error('Das ist keine Sicherung dieser App.');
  }
  return { state, media };
}

export async function restoreBackup({ state, media }) {
  for (const [id, dataUrl] of Object.entries(media)) {
    if (dataUrl.startsWith('data:')) await putMedia(id, await (await fetch(dataUrl)).blob());
  }
  await saveState(state);
}
