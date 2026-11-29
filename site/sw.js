// Repo Viewer service worker: network first, cached copy when offline.
// The Pages workflow puts the deployed commit in the cache name, so every deploy starts a fresh offline copy.
const CACHE = 'rv-dev';
/* names the deployed build; always asked of the network, never answered from the cache */
const BUILD_JSON = new URL('build.json', location).pathname;
const SHELL = [
  './',
  'index.html',
  'manifest.webmanifest',
  'app/style.css',
  'app/hl.css',
  'app/md.css',
  'lib/fflate.js',
  'lib/marked.js',
  'lib/purify.js',
  'lib/highlight.min.js',
  'app/core.js',
  'app/state.js',
  'app/types.js',
  'app/repos.js',
  'app/views.js',
  'app/outline.js',
  'app/claude.js',
  'app/code.js',
  'app/file.js',
  'app/translate.js',
  'app/route.js',
  'app/finder.js',
  'app/layers.js',
  'app/diag.js',
  'app/start.js',
  'app/build.js',
  'icons/icon-180.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
];
self.addEventListener('install', e => {
  e.waitUntil(
    caches
      .open(CACHE)
      .then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});
self.addEventListener('activate', e => {
  e.waitUntil(
    caches
      .keys()
      .then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname === BUILD_JSON) return;
  e.respondWith(
    fetch(e.request)
      .then(r => {
        if (r.ok) {
          const c = r.clone();
          caches.open(CACHE).then(x => x.put(e.request, c));
        }
        return r;
      })
      .catch(() =>
        caches
          .match(e.request, { ignoreSearch: true })
          .then(r => r || (e.request.mode === 'navigate' ? caches.match('index.html') : Response.error())),
      ),
  );
});
