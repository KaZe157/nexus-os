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
  "./vendor/linux/repo/v3.25/shelf/x86/APKINDEX.tar.gz",
  "./vendor/linux/repo/v3.25/shelf/x86/brotli-libs-1.2.1-r0.apk",
  "./vendor/linux/repo/v3.25/shelf/x86/c-ares-1.34.9-r0.apk",
  "./vendor/linux/repo/v3.25/shelf/x86/curl-8.23.0-r0.apk",
  "./vendor/linux/repo/v3.25/shelf/x86/file-5.48-r0.apk",
  "./vendor/linux/repo/v3.25/shelf/x86/htop-3.5.3-r0.apk",
  "./vendor/linux/repo/v3.25/shelf/x86/less-710-r0.apk",
  "./vendor/linux/repo/v3.25/shelf/x86/libcurl-8.23.0-r0.apk",
  "./vendor/linux/repo/v3.25/shelf/x86/libidn2-2.3.8-r0.apk",
  "./vendor/linux/repo/v3.25/shelf/x86/libmagic-5.48-r0.apk",
  "./vendor/linux/repo/v3.25/shelf/x86/libncursesw-6.6_p20261114-r0.apk",
  "./vendor/linux/repo/v3.25/shelf/x86/libpsl-0.21.5-r3.apk",
  "./vendor/linux/repo/v3.25/shelf/x86/libunistring-1.4.2-r0.apk",
  "./vendor/linux/repo/v3.25/shelf/x86/lsof-4.99.7-r0.apk",
  "./vendor/linux/repo/v3.25/shelf/x86/nano-9.3-r0.apk",
  "./vendor/linux/repo/v3.25/shelf/x86/ncurses-terminfo-base-6.6_p20261114-r0.apk",
  "./vendor/linux/repo/v3.25/shelf/x86/nghttp2-libs-1.71.0-r0.apk",
  "./vendor/linux/repo/v3.25/shelf/x86/zstd-libs-1.6.0-r1.apk",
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