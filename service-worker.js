const CACHE_NAME = "nexus-shell-v4";
const APP_FILES = [
  "./",
  "./index.html",
  "./manifest.json",
  "./css/desktop.css",
  "./js/storage.js",
  "./js/desktop.js",
  "./js/linux-worker.js",
  "./js/apps/files.js",
  "./js/apps/notes.js",
  "./js/apps/terminal.js",
  "./js/apps/calculator.js",
  "./js/apps/settings.js",
  "./js/apps/about.js",
  "./js/apps/browser.js",
  "./js/browser/webview.js",
  "./css/browser.css",
  "./vendor/v86/libv86.js",
  "./vendor/v86/v86.wasm",
  "./vendor/v86/v86-fallback.wasm",
  "./vendor/v86/seabios.bin",
  "./vendor/v86/vgabios.bin",
  "./vendor/linux/vmlinuz",
  "./vendor/linux/initrd.gz",
  "./vendor/xterm/xterm.js",
  "./vendor/xterm/xterm.css",
  "./vendor/xterm/addon-fit.js"
];

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(APP_FILES)));
  self.skipWaiting();
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(
      keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key))
    ))
  );
  self.clients.claim();
});

self.addEventListener("fetch", event => {
  if (event.request.method !== "GET") return;
  event.respondWith(
    caches.match(event.request).then(cached => cached || fetch(event.request).then(response => {
      const copy = response.clone();
      if (response.ok && new URL(event.request.url).origin === self.location.origin) {
        caches.open(CACHE_NAME).then(cache => cache.put(event.request, copy));
      }
      return response;
    }).catch(() => cached))
  );
});