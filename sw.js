"use strict";

// Bump this version whenever a cached app asset changes.
const VERSION = "v8";
const CACHE_PREFIX = `chordroom:${self.registration.scope}:`;
const CACHE_NAME = CACHE_PREFIX + VERSION;
const ASSETS = [
  "./", "./index.html", "./styles.css", "./music.js", "./session.js", "./audio.js", "./vocals.js", "./app.js", "./pwa.js",
  "./manifest.webmanifest", "./icons/apple-touch-icon.png", "./icons/icon-192.png", "./icons/icon-512.png",
].map((asset) => new URL(asset, self.registration.scope).href);

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    try {
      const cache = await caches.open(CACHE_NAME);
      await cache.addAll(ASSETS.map((url) => new Request(url, { cache: "reload" })));
    } catch (error) {
      await caches.delete(CACHE_NAME);
      console.error("Chordroom: could not cache the complete app:", error);
      throw error;
    }
    // Let existing tabs finish with their current version; never reload a song in progress.
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  url.search = "";
  if (!ASSETS.includes(url.href)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(url.href);
    if (cached) return cached;
    console.error("Chordroom: a downloaded app file is missing:", url.pathname);
    return fetch(event.request);
  })());
});
