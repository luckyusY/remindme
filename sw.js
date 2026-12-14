// Service worker: offline support + report-day notifications.
importScripts('schedule.js');

const CACHE = 'remindme-v8';
const STATE_CACHE = 'remindme-state';
const ASSETS = [
  './', 'index.html', 'style.css', 'app.js', 'schedule.js', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== STATE_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Network first, fall back to cache (so updates arrive, offline still works).
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' })
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('index.html')))
  );
});

// The page mirrors its state here, because a service worker cannot read localStorage.
async function readState() {
  const c = await caches.open(STATE_CACHE);
  const r = await c.match('state.json');
  return r ? r.json() : null;
}
async function writeState(state) {
  const c = await caches.open(STATE_CACHE);
  await c.put('state.json', new Response(JSON.stringify(state), { headers: { 'Content-Type': 'application/json' } }));
}

async function checkAndNotify() {
  const state = await readState();
  if (!state || !state.notifications) return;
  const s = Schedule.shouldNotify(state.settings, state.submitted, state.lastNotified);
  if (!s) return;
  await self.registration.showNotification('Time for your weekly report 📝', {
    body: s.state === 'late'
      ? 'Your report is late. Take 5 minutes to send it now.'
      : `Your report is due ${Schedule.DAY_NAMES[s.due.getDay()]} at ${state.settings.time}.`,
    icon: 'icons/icon-192.png',
    badge: 'icons/icon-192.png',
    tag: 'weekly-report',
    renotify: true,
    requireInteraction: true,
    silent: false,
    vibrate: [400, 150, 400, 150, 800],
    data: { url: './#report' },
  });
  state.lastNotified = s.key;
  await writeState(state);
}

self.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'state') e.waitUntil(writeState(e.data.state).then(checkAndNotify));
  if (e.data && e.data.type === 'check') e.waitUntil(checkAndNotify());
});

// Installed apps on Chrome/Android wake us up about once an hour.
self.addEventListener('periodicsync', (e) => {
  if (e.tag === 'report-check') e.waitUntil(checkAndNotify());
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || './', self.registration.scope).href;
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if (c.url.startsWith(self.registration.scope)) { c.navigate(url); return c.focus(); }
      }
      return self.clients.openWindow(url);
    })
  );
});
