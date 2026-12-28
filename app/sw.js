// Offline: App-Dateien immer frisch aus dem Netz (sonst aus dem Speicher),
// einmal geladene Bilder von Wikimedia und ARASAAC direkt aus dem Speicher.
const CACHE = 'portugues-v1';
const SHELL = ['./', 'index.html', 'style.css', 'manifest.webmanifest', 'icons/icon-192.png',
  'js/app.js', 'js/commands.js', 'js/learn.js', 'js/store.js', 'js/speech.js', 'js/seed.js', 'js/dictionary.js', 'js/coach.js',
  'js/dom.js', 'js/images.js', 'js/changes.js', 'js/record-view.js', 'js/memory.js', 'js/memory-view.js',
  'js/profile.js', 'js/placement-view.js',
  'js/progress-view.js', 'js/coverage.js', 'js/haeufig.js'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)));
});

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
    if (image && cached) return cached;
    try {
      // App-Dateien beim Server nachfragen, damit Updates sofort ankommen.
      const response = await fetch(request, image ? undefined : { cache: 'no-cache' });
      if (response.ok) cache.put(request, response.clone());
      return response;
    } catch (error) {
      if (cached) return cached;
      throw error;
    }
  })());
});
