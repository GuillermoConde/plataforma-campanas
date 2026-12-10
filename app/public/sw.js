/**
 * Service worker: la app abre y funciona SIN conexión.
 *  - Precarga todos los archivos de la compilación (asset-manifest.json).
 *  - Navegación: sirve index.html desde caché si no hay red.
 *  - Mosaicos del mapa (OpenStreetMap): caché limitada de lo ya visto.
 *  - Las llamadas a la API (script.google.com) NUNCA se guardan aquí: los
 *    datos offline viven en IndexedDB y se sincronizan desde la app.
 */
const VERSION_CACHE = 'app-v__VERSION__';
const CACHE_MAPA = 'mapa-v1';
const MAX_MOSAICOS = 1500;

self.addEventListener('install', (evento) => {
  evento.waitUntil((async () => {
    const cache = await caches.open(VERSION_CACHE);
    let archivos = ['./', './index.html', './manifest.webmanifest'];
    try {
      const m = await (await fetch('./asset-manifest.json', { cache: 'no-store' })).json();
      archivos = archivos.concat(m.archivos.map((f) => './' + f));
    } catch (e) { /* desarrollo */ }
    await cache.addAll([...new Set(archivos)]);
  })());
});

self.addEventListener('activate', (evento) => {
  evento.waitUntil((async () => {
    const claves = await caches.keys();
    await Promise.all(claves.filter((k) => k !== VERSION_CACHE && k !== CACHE_MAPA).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (e) => { if (e.data && e.data.tipo === 'SALTAR_ESPERA') self.skipWaiting(); });

async function recortar(nombre, max) {
  const c = await caches.open(nombre);
  const claves = await c.keys();
  for (let i = 0; i < claves.length - max; i++) await c.delete(claves[i]);
}

self.addEventListener('fetch', (evento) => {
  const req = evento.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (/\.tile\.openstreetmap\.org$/.test(url.hostname)) {
    evento.respondWith((async () => {
      const c = await caches.open(CACHE_MAPA);
      const enCache = await c.match(req);
      if (enCache) return enCache;
      try {
        const r = await fetch(req);
        if (r.ok || r.type === 'opaque') { c.put(req, r.clone()); recortar(CACHE_MAPA, MAX_MOSAICOS); }
        return r;
      } catch (e) { return new Response('', { status: 504 }); }
    })());
    return;
  }

  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    evento.respondWith(fetch(req).catch(async () => (await caches.match('./index.html')) || Response.error()));
    return;
  }
  evento.respondWith((async () => {
    const enCache = await caches.match(req);
    if (enCache) return enCache;
    const r = await fetch(req);
    if (r.ok) (await caches.open(VERSION_CACHE)).put(req, r.clone());
    return r;
  })());
});
