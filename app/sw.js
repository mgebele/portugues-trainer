// Offline: App-Dateien immer frisch aus dem Netz (sonst aus dem Speicher),
// einmal geladene Bilder von Wikimedia und ARASAAC direkt aus dem Speicher.
const CACHE = 'portugues-v1';
const PATIENCE = 4000; // ms ohne Antwort, dann gilt das Netz als schlecht
const PAUSE = 30_000; // so lange kommt danach alles gleich aus dem Speicher
let slowUntil = 0;
const SHELL = ['./', 'index.html', 'style.css', 'manifest.webmanifest', 'icons/icon-192.png',
  'js/theme.js', 'js/app.js', 'js/commands.js', 'js/learn.js', 'js/store.js', 'js/speech.js', 'js/seed.js', 'js/dictionary.js', 'js/coach.js',
  'js/dom.js', 'js/images.js', 'js/changes.js', 'js/record-view.js', 'js/memory.js', 'js/memory-view.js',
  'js/profile.js', 'js/placement-view.js',
  'js/progress-view.js', 'js/coverage.js', 'js/haeufig.js'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)));
});

// Gleich zustaendig sein, sonst fehlen die Bilder des ersten Besuchs offline.
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  const image = /^https:\/\/((upload|thumb)\.wikimedia|static\.arasaac)\.org$/.test(url.origin);
  // Das lokale Programm und seine Anmeldung laufen immer am Speicher vorbei.
  if (url.origin === self.location.origin && /^\/(coach|auth)\//.test(url.pathname)) return;
  if (request.method !== 'GET' || (!image && url.origin !== self.location.origin)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(request);
    if (cached && (image || Date.now() < slowUntil)) return cached;
    // App-Dateien beim Server nachfragen, damit Updates sofort ankommen.
    const fresh = fetch(request, image ? undefined : { cache: 'no-cache' }).then((response) => {
      if (response.ok) cache.put(request, response.clone());
      return response;
    });
    if (!cached) return fresh;
    const answer = fresh.then((response) => (response.status >= 500 ? cached : response), () => cached);
    // Nur die Seite selbst hat die Zeitgrenze, danach kommt alles aus dem Speicher. Mit einer Grenze je Datei
    // kaemen nach einem Update manche neu und manche alt, und die App startete nicht.
    if (request.mode !== 'navigate') return answer;
    let timer;
    const late = new Promise((resolve) => {
      timer = setTimeout(() => { slowUntil = Date.now() + PAUSE; resolve(cached); }, PATIENCE);
    });
    return Promise.race([answer, late]).finally(() => clearTimeout(timer));
  })());
});
