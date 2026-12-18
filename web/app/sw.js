// Service worker de l'application Elite Job (PWA, 18/12/2026) : garde les fichiers de
// l'application pour qu'elle s'ouvre sans réseau. Les appels à l'API (POST) ne passent jamais par
// le cache : aucune donnée de compte n'est gardée ici.
const VERSION = 'elitejob-app-v2';
const FICHIERS = [
  './',
  'index.html',
  'app.js',
  'app.css',
  'manifest.webmanifest',
  'icones/icone-192.png',
  'icones/icone-512.png',
  'icones/icone-masquable-512.png',
  '../style.css',
  '../espaces-outils.js',
  '../offres-publiques.js',
  '../chat-aide.js',
  '../polices/inter.woff2',
  '../images/candidate.jpg',
  '../images/candidat.jpg',
  '../images/entretien.jpg',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FICHIERS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((cles) => Promise.all(cles.filter((c) => c.startsWith('elitejob-app-') && c !== VERSION).map((c) => caches.delete(c))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  // Seulement les fichiers du site lus en GET ; jamais l'API ni un autre site.
  if (req.method !== 'GET' || url.origin !== self.location.origin || url.pathname.includes('/api/')) return;
  e.respondWith(
    caches.open(VERSION).then(async (cache) => {
      const garde = await cache.match(req, { ignoreSearch: req.mode === 'navigate' });
      const reseau = fetch(req)
        .then((rep) => {
          if (rep.ok && rep.type === 'basic') cache.put(req, rep.clone());
          return rep;
        })
        .catch(() => null);
      if (garde) {
        e.waitUntil(reseau);
        return garde;
      }
      const rep = await reseau;
      if (rep) return rep;
      if (req.mode === 'navigate') return (await cache.match('index.html')) ?? Response.error();
      return Response.error();
    }),
  );
});
