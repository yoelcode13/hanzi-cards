const CACHE = 'hanzi-cards-v44';
const ASSETS = ['./index.html', './loading.js', './flashcards-data.js', './timing.js', './deck-pics.js', './english-lookup.js', './dictionary.txt', './pitch.js', './tone-model.js', './pronounce.js', './native.js', './celebrate.js', './audio/index.json', './support.js', './manifest.json', './fonts/nunito-pinyin-500.woff2', './fonts/nunito-pinyin-600.woff2', './fonts/nunito-pinyin-700.woff2', './fonts/nunito-pinyin-800.woff2', './icons/zailai-180.png', './icons/zailai-192.png', './icons/zailai-512.png', './icons/zailai-maskable-512.png'];

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS)));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
  );
  self.clients.claim();
});

// Network-first: always try to fetch fresh files when online; fall back to cache offline.
self.addEventListener('fetch', (e) => {
  // Only handle same-origin app files; let cross-origin requests (e.g. TTS audio) go straight to the network.
  if(new URL(e.request.url).origin !== self.location.origin) return;
  e.respondWith(
    fetch(e.request).then(res => {
      const resClone = res.clone();
      caches.open(CACHE).then(cache => cache.put(e.request, resClone));
      return res;
    }).catch(() => caches.match(e.request))
  );
});
