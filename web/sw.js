// Code is network-first, so a new version shows up at once and the saved copy is
// only for being offline. Card art never changes under its name, so it is cache-first.
const SHELL = "signal-tarot-shell-v1";
const ART = "signal-tarot-art-v1"; // also named in app.js
const FILES = [
  "./", "style.css", "app.js", "controls.js", "layout.js", "speech.js", "session.js",
  "sha256.js", "senses.js", "interpretation.js", "data.json", "manifest.webmanifest", "icon-192.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(SHELL).then((cache) => cache.addAll(FILES.map((file) => new Request(file, { cache: "reload" })))).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith("signal-tarot-") && name !== SHELL && name !== ART) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== location.origin) return;
  event.respondWith(url.pathname.includes("/cards/") ? art(request) : shell(request));
});

async function art(request) {
  const cache = await caches.open(ART);
  const saved = await cache.match(request);
  if (saved) return saved;
  const response = await fetch(request);
  if (response.ok) await cache.put(request, response.clone());
  return response;
}

async function shell(request) {
  const cache = await caches.open(SHELL);
  try {
    // Ask past the browser's own cache, so an update never mixes old and new files.
    const response = await fetch(request, { cache: "no-cache" });
    if (response.ok) await cache.put(request, response.clone());
    return response;
  } catch (error) {
    const saved = await cache.match(request, { ignoreSearch: true });
    if (saved) return saved;
    throw error;
  }
}
