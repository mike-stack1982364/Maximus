const BUILD_FINGERPRINT = "__AXIARCH_BUILD_FINGERPRINT__";
const CACHE_PREFIX = "axiarch-shell-";
const META_CACHE = "axiarch-shell-metadata";
const ACTIVE_KEY = "./__axiarch_active_cache__";
const PENDING_KEY = "./__axiarch_pending_cache__";
const LEGACY_CACHES = new Set(["axiarch-v1"]);
const SHELL = [
  "./",
  "./manifest.webmanifest",
  "./precache-manifest.json",
  "./axiarch-mark.svg",
  "./THIRD_PARTY_NOTICES.txt",
];
let installedCacheName = null;

async function readCachePointer(key) {
  const response = await caches.open(META_CACHE).then((cache) => cache.match(key));
  return response ? response.text() : null;
}

async function writeCachePointer(key, value) {
  const cache = await caches.open(META_CACHE);
  await cache.put(key, new Response(value, { headers: { "content-type": "text/plain" } }));
}

async function contentHash(value) {
  const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)]
    .slice(0, 10)
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function currentCacheName() {
  if (installedCacheName) return installedCacheName;
  const active = await readCachePointer(ACTIVE_KEY);
  if (active && (await caches.has(active))) return active;
  const keys = (await caches.keys()).filter(
    (key) => key.startsWith(CACHE_PREFIX) && key !== META_CACHE,
  );
  return keys.at(-1) ?? null;
}

async function cacheApplicationShell() {
  const response = await fetch("./index.html", { cache: "no-store" });
  if (!response.ok) throw new Error(`Unable to fetch application shell (${response.status})`);
  const html = await response.clone().text();
  const assets = [...html.matchAll(/(?:src|href)="(\.\/[^\"]+)"/g)].map((match) => match[1]);
  const precacheResponse = await fetch("./precache-manifest.json", { cache: "no-store" });
  if (!precacheResponse.ok) {
    throw new Error(`Unable to fetch precache manifest (${precacheResponse.status})`);
  }
  const precacheManifest = await precacheResponse.json();
  if (precacheManifest?.buildFingerprint !== BUILD_FINGERPRINT) {
    throw new Error("Precache manifest does not match this service-worker generation");
  }
  const bundledAssets = Array.isArray(precacheManifest?.assets)
    ? precacheManifest.assets.filter(
        (url) => typeof url === "string" && /^\.\/assets\/[A-Za-z0-9_.-]+$/.test(url),
      )
    : [];
  if (bundledAssets.length === 0) throw new Error("Precache manifest contains no bundle assets");
  const resourceUrls = [
    ...new Set([...SHELL.filter((url) => url !== "./"), ...assets, ...bundledAssets]),
  ];
  const resources = await Promise.all(
    resourceUrls.map(async (url) => {
      const resource = await fetch(url, { cache: "no-store" });
      if (!resource.ok) throw new Error(`Unable to cache ${url} (${resource.status})`);
      const digest = await contentHash(await resource.clone().arrayBuffer());
      return { url, resource, digest };
    }),
  );
  const fingerprint = [
    BUILD_FINGERPRINT,
    await contentHash(html),
    ...resources.map(({ url, digest }) => `${url}:${digest}`),
  ]
    .sort()
    .join("\n");
  const cacheName = `${CACHE_PREFIX}${await contentHash(fingerprint)}`;
  const cache = await caches.open(cacheName);
  try {
    await Promise.all(
      resources.map(({ url, resource }) => cache.put(url, resource.clone())),
    );
    await cache.put("./", response.clone());
    await cache.put("./index.html", response.clone());
    await writeCachePointer(PENDING_KEY, cacheName);
    installedCacheName = cacheName;
  } catch (error) {
    await caches.delete(cacheName);
    throw error;
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(cacheApplicationShell());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      // Delete only prior Axiarch generations, and only after this generation's
      // install transaction completed. Unrelated origin caches are untouched.
      const pending = installedCacheName ?? (await readCachePointer(PENDING_KEY));
      if (pending && (await caches.has(pending))) {
        installedCacheName = pending;
        await writeCachePointer(ACTIVE_KEY, pending);
        await caches.open(META_CACHE).then((cache) => cache.delete(PENDING_KEY));
        const keys = await caches.keys();
        await Promise.all(
          keys
            .filter(
              (key) =>
                (key.startsWith(CACHE_PREFIX) && key !== pending && key !== META_CACHE) ||
                LEGACY_CACHES.has(key),
            )
            .map((key) => caches.delete(key)),
        );
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  if (event.request.mode === "navigate") {
    event.respondWith(
      fetch(event.request)
        .catch(async () => {
          const name = await currentCacheName();
          if (!name) throw new Error("No offline shell is installed");
          const fallback = await caches.open(name).then((cache) => cache.match("./index.html"));
          if (!fallback) throw new Error("Offline shell is incomplete");
          return fallback;
        }),
    );
    return;
  }
  event.respondWith(
    (async () => {
      const name = await currentCacheName();
      const cache = name ? await caches.open(name) : null;
      const cached = await cache?.match(event.request);
      if (cached) return cached;
      const response = await fetch(event.request);
      if (cache && response.ok && new URL(event.request.url).origin === self.location.origin) {
        await cache.put(event.request, response.clone());
      }
      return response;
    })(),
  );
});
