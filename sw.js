// Tiene il catalogo e le copertine nel telefono, così funziona anche senza internet.
const V = "catalogo-v3";
const SHELL = ["./", "index.html", "style.css", "app.js", "data.js", "manifest.webmanifest", "icon.svg", "icon-512.png"];
self.addEventListener("install", e => e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== V).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  const r = e.request;
  if (r.method !== "GET") return;
  const local = new URL(r.url).origin === location.origin;
  // file del sito: prima la rete (per gli aggiornamenti), poi la copia salvata
  if (local) return e.respondWith(fetch(r).then(res => { caches.open(V).then(c => c.put(r, res.clone())); return res; }).catch(() => caches.match(r)));
  // copertine e font: prima la copia salvata, poi la rete
  e.respondWith(caches.match(r).then(hit => hit || fetch(r).then(res => { caches.open(V).then(c => c.put(r, res.clone())); return res; })));
});
