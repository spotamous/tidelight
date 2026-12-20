// Tidelight offline support.
// - The app itself (HTML, JS, CSS, icons, fonts, libraries) is cached so it opens with no reception.
// - Forecast, tide and aurora data: network first, falling back to the last saved copy.
// - Map tiles you've viewed are kept for offline use; live radar is never cached.
// Bump VERSION with each release (matches APP_VERSION in js/version.js).
const VERSION = '8.24';
const SHELL = `tidelight-shell-${VERSION}`;
const DATA = 'tidelight-data';
const TILES = 'tidelight-tiles';
// Artwork has its own store that survives updates (8.11): each picture carries a ?v= tag, so a changed
// picture gets a new address and an unchanged one is never downloaded twice.
const IMG = 'tidelight-img';
const MAX_TILES = 600;

// The whole app, saved as soon as an update installs, so it all works offline even if you never
// reopened it on a connection. Add new js/ files here (the release check in README catches a missing one).
const CODE = ['app', 'core', 'journal', 'lightmap', 'share', 'ensemble', 'livesky', 'learn', 'stormradar', 'dreams', 'dreamsui', 'chase', 'bom', 'forecast', 'event', 'crews', 'plans', 'spots', 'field', 'here', 'planners', 'tools', 'you', 'welcome',
  'records', 'accuracy', 'report', 'version', 'skyar', 'seas', 'seasui', 'storms', 'stormsui', 'cloudmap', 'lightscene', 'sky3d', 'cloudsat', 'band', 'examples', 'stormcheck', 'ideas', 'api', 'scoring', 'hunts', 'storage', 'sync', 'photos', 'gear', 'ai', 'util', 'config'];
const STYLES = ['styles', 'glass', 'festive', 'v8'];
const SHELL_FILES = ['./', './index.html', './manifest.webmanifest', './icons/icon-180.png?v=3', './icons/icon-192.png?v=3',
  ...CODE.map(f => `./js/${f}.js?v=${VERSION}`), ...STYLES.map(f => `./css/${f}.css?v=${VERSION}`)];
// The app's artwork, saved after an update installs so every screen has its pictures offline.
const ART = [
  './img/v8/band-moon.webp?v=1',
  './img/v8/band-rain.webp?v=1',
  './img/v8/band-sun.webp?v=1',
  './img/v8/bg-sky.jpg?v=1',
  './img/v8/cloud-high.webp?v=1',
  './img/v8/cloud-low.webp?v=1',
  './img/v8/cloud-mid.webp?v=1',
  './img/v8/earth-dusk.jpg?v=1',
  './img/v8/fog-tex.webp?v=2',
  './img/v8/hunt-astro.webp?v=1',
  './img/v8/hunt-aurora.webp?v=1',
  './img/v8/hunt-colour.webp?v=1',
  './img/v8/hunt-fog.webp?v=1',
  './img/v8/hunt-forest.webp?v=1',
  './img/v8/hunt-lightning.webp?v=1',
  './img/v8/hunt-rainbow.webp?v=1',
  './img/v8/hunt-storm.webp?v=1',
  './img/v8/hunt-waterfall.webp?v=1',
  './img/v8/i3-cloud.webp?v=1',
  './img/v8/i3-drizzle.webp?v=1',
  './img/v8/i3-fog.webp?v=1',
  './img/v8/i3-mostly.webp?v=1',
  './img/v8/i3-night-cloud.webp?v=1',
  './img/v8/i3-night-partly.webp?v=1',
  './img/v8/i3-night-rain.webp?v=1',
  './img/v8/i3-night.webp?v=1',
  './img/v8/i3-overcast.webp?v=1',
  './img/v8/i3-partly.webp?v=1',
  './img/v8/i3-rain.webp?v=1',
  './img/v8/i3-storm.webp?v=1',
  './img/v8/i3-sun.webp?v=1',
  './img/v8/i3-sunset.webp?v=1',
  './img/v8/i3-thin.webp?v=1',
  './img/v8/i3-wind.webp?v=1',
  './img/v8/map-ac1.webp?v=1',
  './img/v8/map-band1.webp?v=1',
  './img/v8/map-band2.webp?v=1',
  './img/v8/map-ci1.webp?v=1',
  './img/v8/map-cu1.webp?v=1',
  './img/v8/map-cu2.webp?v=1',
  './img/v8/photographer.webp?v=1',
  './img/v8/scene-astro.webp?v=1',
  './img/v8/scene-aurora.webp?v=1',
  './img/v8/scene-coast.webp?v=1',
  './img/v8/scene-colour.webp?v=1',
  './img/v8/scene-fog.webp?v=1',
  './img/v8/scene-forest.webp?v=1',
  './img/v8/scene-lightning.webp?v=1',
  './img/v8/scene-rainbow.webp?v=1',
  './img/v8/scene-storm.webp?v=1',
  './img/v8/scene-waterfall.webp?v=1',
  './img/v8/sky-bluehour.jpg?v=1',
  './img/v8/sky-golden.jpg?v=1',
  './img/v8/sky-midday.jpg?v=1',
  './img/v8/sky-morning.jpg?v=1',
  './img/v8/sky-night.jpg?v=1',
  './img/v8/sky-predawn.jpg?v=1',
  './img/v8/sky-sunrise.jpg?v=1',
  './img/v8/sky-sunset.jpg?v=1',
  './img/v8/tex-low.png?v=1',
];
const DATA_HOSTS = ['open-meteo.com', 'services.swpc.noaa.gov', 'api.rainviewer.com'];
const LIB_HOSTS = ['cdnjs.cloudflare.com', 'cdn.jsdelivr.net', 'fonts.googleapis.com', 'fonts.gstatic.com', 'tysonwaldron.com'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(SHELL).then(c => c.addAll(SHELL_FILES)).then(() => self.skipWaiting()));
  // Pictures: fetch only the ones not already saved, in the background. A miss is fine; it's fetched when first shown.
  caches.open(IMG).then(async c => { for (const u of ART) { try { if (!(await c.match(u))) await c.add(u); } catch { /* try again next time */ } } });
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('tidelight-shell-') && k !== SHELL).map(k => caches.delete(k))))
      .then(() => caches.open(IMG)).then(async c => {   // drop artwork the app no longer uses (old versions)
        const keep = new Set(ART.map(u => new URL(u, self.location).href));
        for (const r of await c.keys()) if (r.url.includes('/img/v8/') && !keep.has(r.url)) await c.delete(r);
      }).catch(() => {})
      .then(() => self.clients.claim())
  );
});

const matches = (host, list) => list.some(h => host === h || host.endsWith('.' + h));

// Network first, but never wait forever: if a saved copy exists and the network hasn't answered
// within `timeout` ms, use the saved copy (the fresh response still updates the cache when it arrives).
async function networkFirst(req, cacheName, timeout = 0) {
  const cache = await caches.open(cacheName);
  const net = fetch(req).then(res => {
    if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone());
    return res;
  });
  const hit = await cache.match(req);
  if (!hit) return net;                       // nothing saved yet: the page's own time limit applies
  if (!timeout) { try { return await net; } catch { return hit; } }
  const slow = new Promise(resolve => setTimeout(() => resolve(null), timeout));
  try { return (await Promise.race([net, slow])) || hit; } catch { return hit; }
}

async function cacheFirst(req, cacheName, trim) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res && (res.ok || res.type === 'opaque')) {
    await cache.put(req, res.clone());
    if (trim) trimCache(cache, trim);
  }
  return res;
}

async function trimCache(cache, max) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - max; i++) await cache.delete(keys[i]);
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (url.hostname === 'api.anthropic.com' || url.hostname.includes('tilecache.rainviewer.com')) return; // live only

  if (url.origin === self.location.origin) {
    if (req.mode === 'navigate') {
      // Never let a weak signal hold up opening the app: after 2.5 s, open the saved copy (the fresh one is saved for next time).
      event.respondWith(networkFirst(req, SHELL, 2500).catch(() => caches.match('./index.html')));
    } else if (url.pathname.includes('/img/')) {
      event.respondWith(cacheFirst(req, IMG));   // pictures: their own store, kept across updates
    } else {
      // JS/CSS carry a ?v= version tag, so a cached copy is always the right one for that version.
      event.respondWith(cacheFirst(req, SHELL));
    }
    return;
  }
  if (matches(url.hostname, DATA_HOSTS)) { event.respondWith(networkFirst(req, DATA, 8000)); return; }
  if (url.hostname === 'tile.openstreetmap.org') { event.respondWith(cacheFirst(req, TILES, MAX_TILES)); return; }
  if (matches(url.hostname, LIB_HOSTS)) { event.respondWith(cacheFirst(req, SHELL)); return; }
});

/* ---------- Alerts: show push notifications and open the app when tapped ---------- */
self.addEventListener('push', event => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch { d = { body: event.data ? event.data.text() : '' }; }
  event.waitUntil(self.registration.showNotification(d.title || 'Tidelight', {
    body: d.body || '',
    tag: d.tag || undefined,
    icon: './icons/icon-192.png?v=3',
    badge: './icons/icon-192.png?v=3',
    data: { url: d.url || './' },
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || './', self.registration.scope).href;
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of wins) {
      if (w.url.startsWith(self.registration.scope)) {
        await w.focus();
        if (target.includes('#')) w.postMessage({ type: 'open', url: target });   // e.g. a crewmate's spot
        return;
      }
    }
    await self.clients.openWindow(target);
  })());
});
