// Keuerleber CRM – App-Dateien fürs Öffnen ohne Netz (Handy im Funkloch, Zug, Keller).
// Immer zuerst frisch aus dem Netz; nur wenn kein Netz da ist (oder es länger als 4 s hängt), die zuletzt geladene Fassung.
// Daten (Supabase), Telegram usw. werden nie angefasst – die laufen über den Gerätespeicher der App.
const CACHE = 'kre-crm-app-v45';
const START = ['./', './index.html', './style.css', './css/social.css', './css/haptik.css', './css/fahrten.css', './css/politur.css', './css/anfragen.css', './css/dashboard.css', './css/expose.css', './css/unterlagen.css', './css/posteingang.css', './css/kundenlinks.css', './css/angebote.css', './css/kalender.css', './css/vorlagen.css', './css/assistent.css', './css/auswahl.css', './css/push.css', './css/board-neu.css', './css/kontakte-neu.css', './css/leads-neu.css', './css/termine-neu.css', './css/objekte-neu.css', './css/planer.css', './css/ablauf.css', './css/mappe.css', './css/wuensche.css', './css/vergleich.css', './css/ordner.css', './css/terminbest.css', './manifest.webmanifest', './vendor/supabase.js?v=2.45.4'];
const eigen = u => { try { return new URL(u, self.location.href).origin === self.location.origin; } catch { return false; } };

self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(START)).catch(() => {}));
});
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});
// Die App meldet nach dem Start, welche Dateien sie geladen hat (alle Module) → beim nächsten Öffnen ohne Netz vollständig
self.addEventListener('message', e => {
  const urls = (e.data?.cache || []).filter(eigen).slice(0, 200);
  if (urls.length) e.waitUntil(caches.open(CACHE).then(c => Promise.all(urls.map(u => c.match(u).then(hit => hit || c.add(u)).catch(() => {})))));
});
self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET' || !eigen(r.url)) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const alt = await c.match(r) || (r.mode === 'navigate' ? (await c.match('./index.html')) || (await c.match('./')) : null);
    // Programmdateien immer beim Server nachfragen (304, wenn unverändert): sonst mischen sich nach einem Update alte und neue Dateien
    const start = r.mode === 'navigate' && new URL(r.url).pathname === new URL(self.registration.scope).pathname, datei = r.mode !== 'navigate' && /\.(js|mjs|css)(\?|$)/.test(r.url);
    const netz = (start ? fetch(r.url, { cache: 'no-cache' }) : datei ? fetch(r, { cache: 'no-cache' }) : fetch(r)).then(res => { if (res.ok && res.type === 'basic') c.put(r, res.clone()).catch(() => {}); return res; });
    if (!alt) return netz;
    // Mit gespeicherter Fassung als Rückfall: Netz bevorzugen, bei Ausfall oder Hängen die gespeicherte nehmen
    e.waitUntil(netz.catch(() => {}));
    return Promise.race([netz.catch(() => alt), new Promise(res => setTimeout(() => res(alt), 4000))]);
  })());
});

// ---------- Mitteilungen (js/push.js, Server: supabase/functions/push) ----------
self.addEventListener('push', e => {
  let d = {}; try { d = e.data.json(); } catch { /* leer */ }
  e.waitUntil((async () => {
    await self.registration.showNotification(d.titel || 'Keuerleber CRM', { body: d.text || '', tag: d.tag || undefined, icon: '../icon-192.png', badge: '../icon-192.png', data: { url: d.url || '#/dashboard' }, requireInteraction: d.art === 'termin' });
    for (const c of await self.clients.matchAll({ type: 'window' })) c.postMessage({ push: d.art });
  })());
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const hash = /^#\//.test(e.notification.data?.url || '') ? e.notification.data.url : '#/dashboard';
  e.waitUntil((async () => {
    const L = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const c = L.find(x => x.url.startsWith(self.registration.scope));
    if (c) { await c.focus().catch(() => {}); c.postMessage({ oeffne: hash }); return; }
    await self.clients.openWindow(self.registration.scope + hash);
  })());
});
