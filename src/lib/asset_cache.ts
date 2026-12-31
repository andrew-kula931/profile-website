import { CHESS_DATA_URLS } from "./chess_assets";

const LEGACY_SW_CACHE_NAME = "game-png-assets-v1";
const LEGACY_IDB_NAME = "game_png_assets_db_v1";
const IDB_NAME = "game_png_assets_db_v2";
const IDB_STORE = "assets";

const CARD_SUITS = ["S", "H", "D", "C"] as const;
const CARD_RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"] as const;
const CHESS_COLORS = ["w", "b"] as const;
const CHESS_PIECES = ["K", "Q", "R", "B", "N", "P"] as const;

interface StoredAssetRecord {
  url: string;
  dataUrl: string;
}

interface GlobalCacheState {
  urlMap: Map<string, string>;
  inFlight: Map<string, Promise<string | null>>;
  readyByBase: Map<string, Promise<void>>;
}

function getCacheState(): GlobalCacheState {
  const g = globalThis as typeof globalThis & {
    __gameAssetCacheState?: GlobalCacheState;
  };
  if (!g.__gameAssetCacheState) {
    g.__gameAssetCacheState = {
      urlMap: new Map<string, string>(),
      inFlight: new Map<string, Promise<string | null>>(),
      readyByBase: new Map<string, Promise<void>>(),
    };
  }
  return g.__gameAssetCacheState;
}

export function getAllGameAssetUrls(baseUrl: string): string[] {
  const base = baseUrl.replace(/\/$/, "");
  const urls: string[] = [
    `${base}/cards/back.png`,
    `${base}/cards/JOKER_R.png`,
    `${base}/cards/JOKER_B.png`,
  ];

  for (const suit of CARD_SUITS) {
    for (const rank of CARD_RANKS) {
      urls.push(`${base}/cards/${rank}${suit}.png`);
    }
  }
  for (const color of CHESS_COLORS) {
    for (const piece of CHESS_PIECES) {
      urls.push(`${base}/chess/${color}${piece}.png`);
    }
  }
  return urls;
}

function normalizeAssetKey(url: string): string {
  if (typeof window === "undefined") return url;
  try {
    return new URL(url, window.location.origin).pathname;
  } catch {
    return url;
  }
}

/**
 * Returns an in-memory data:image/png;base64 URL when cached, or the original path as fallback.
 * Using data URLs guarantees zero HTTP requests and zero Service Worker involvement on reloads,
 * drags, flips, and rerenders, even with browser HTTP caching disabled.
 */
export function getAssetUrl(rawPath: string): string {
  const key = normalizeAssetKey(rawPath);
  const hit = getCacheState().urlMap.get(key);
  if (hit) return hit;

  const chessMatch = key.match(/\/chess\/([wb][KQRBNP]\.png)$/);
  if (chessMatch) {
    const inlineData = CHESS_DATA_URLS[chessMatch[1]];
    if (inlineData) return inlineData;
  }
  return rawPath;
}

function seedBuiltinChessAssets(base: string, urlMap: Map<string, string>): void {
  for (const [file, dataUrl] of Object.entries(CHESS_DATA_URLS)) {
    const key = `${base}/chess/${file}`;
    if (!urlMap.has(key)) {
      urlMap.set(key, dataUrl);
    }
  }
}

function hasMissingUrls(urls: string[], urlMap: Map<string, string>): boolean {
  return urls.some((u) => !urlMap.has(u));
}

function isPngBuffer(buffer: ArrayBuffer): boolean {
  if (buffer.byteLength < 8) return false;
  const b = new Uint8Array(buffer, 0, 4);
  return b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
}

export function arrayBufferToPngDataUrl(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x4000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const end = Math.min(i + chunkSize, bytes.length);
    parts.push(String.fromCharCode(...bytes.subarray(i, end)));
  }
  return `data:image/png;base64,${btoa(parts.join(""))}`;
}

function openAssetDB(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: "url" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function idbGetAll(db: IDBDatabase): Promise<StoredAssetRecord[]> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, "readonly");
      const req = tx.objectStore(IDB_STORE).getAll();
      req.onsuccess = () => resolve((req.result as StoredAssetRecord[]) ?? []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

function idbPut(db: IDBDatabase, item: StoredAssetRecord): Promise<void> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function unregisterLegacyGameServiceWorkers(): Promise<void> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  try {
    const regs = await navigator.serviceWorker.getRegistrations();
    await Promise.all(
      regs
        .filter((reg) => {
          const urls = [
            reg.active?.scriptURL,
            reg.waiting?.scriptURL,
            reg.installing?.scriptURL,
          ];
          return urls.some((u) => Boolean(u && u.includes("game-assets-sw.js")));
        })
        .map((reg) => reg.unregister().catch(() => false)),
    );
  } catch {
    // Ignore Service Worker cleanup errors
  }
}

async function migrateFromLegacyCacheStorage(
  urls: string[],
  urlMap: Map<string, string>,
  db: IDBDatabase | null,
): Promise<void> {
  if (typeof window === "undefined" || !("caches" in window)) return;
  try {
    const hasLegacy = await caches.has(LEGACY_SW_CACHE_NAME);
    if (!hasLegacy) return;
    const cache = await caches.open(LEGACY_SW_CACHE_NAME);
    for (const url of urls) {
      if (urlMap.has(url)) continue;
      const hit = await cache.match(url);
      if (hit && hit.ok) {
        const buf = await hit.arrayBuffer();
        if (isPngBuffer(buf)) {
          const dataUrl = arrayBufferToPngDataUrl(buf);
          urlMap.set(url, dataUrl);
          if (db) await idbPut(db, { url, dataUrl });
        }
      }
    }
    await caches.delete(LEGACY_SW_CACHE_NAME);
  } catch {
    // Ignore CacheStorage cleanup/migration errors
  }
}

async function fetchAndPersistAsset(
  url: string,
  urlMap: Map<string, string>,
  inFlight: Map<string, Promise<string | null>>,
  db: IDBDatabase | null,
): Promise<string | null> {
  const cached = urlMap.get(url);
  if (cached) return cached;

  const existing = inFlight.get(url);
  if (existing) return existing;

  const task = (async (): Promise<string | null> => {
    const controller =
      typeof AbortController !== "undefined" ? new AbortController() : null;
    const timeoutId =
      controller !== null
        ? window.setTimeout(() => controller.abort(), 6000)
        : null;
    try {
      const res = await fetch(url, {
        cache: "force-cache",
        signal: controller?.signal,
      });
      if (!res.ok) return null;
      const buf = await res.arrayBuffer();
      if (!isPngBuffer(buf)) return null;
      const dataUrl = arrayBufferToPngDataUrl(buf);
      urlMap.set(url, dataUrl);
      if (db) {
        await idbPut(db, { url, dataUrl });
      }
      return dataUrl;
    } catch {
      return null;
    } finally {
      if (timeoutId !== null) window.clearTimeout(timeoutId);
      inFlight.delete(url);
    }
  })();

  inFlight.set(url, task);
  return task;
}

async function hydrateMissingAssets(
  urls: string[],
  db: IDBDatabase | null,
): Promise<void> {
  const { urlMap, inFlight } = getCacheState();
  const missing = urls.filter((u) => !urlMap.has(u));
  if (missing.length === 0) return;

  const CONCURRENCY = 8;
  let cursor = 0;

  const worker = async () => {
    while (cursor < missing.length) {
      const url = missing[cursor++];
      await fetchAndPersistAsset(url, urlMap, inFlight, db);
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, missing.length) }, worker),
  );
}

/**
 * Hydrates all 67 card and chess PNGs from IndexedDB into in-memory data URLs
 * before any game board renders, fetching missing assets at most once and retiring
 * any legacy Service Worker so reloads and rerenders issue zero PNG requests.
 */
export function initGameAssetCache(baseUrl = "/profile-website"): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();

  const base = baseUrl.replace(/\/$/, "");
  const state = getCacheState();
  const existing = state.readyByBase.get(base);
  if (existing) return existing;

  const ready = (async () => {
    const urls = getAllGameAssetUrls(base);
    seedBuiltinChessAssets(base, state.urlMap);

    // Retire any previously registered game-assets-sw.js without throwing GETs
    await Promise.race([
      unregisterLegacyGameServiceWorkers(),
      new Promise<void>((resolve) => window.setTimeout(resolve, 1000)),
    ]);

    // Remove legacy Blob-based IDB store if present
    if (typeof indexedDB !== "undefined") {
      try {
        indexedDB.deleteDatabase(LEGACY_IDB_NAME);
      } catch {
        // Ignore legacy DB deletion errors
      }
    }

    // 1. Load cached PNG data URLs from IndexedDB (zero network requests)
    const db = await openAssetDB();
    if (db) {
      const cachedRows = await idbGetAll(db);
      for (const row of cachedRows) {
        if (row.dataUrl && !state.urlMap.has(row.url)) {
          state.urlMap.set(row.url, row.dataUrl);
        }
      }
    }

    // 2. Migrate any leftover entries from legacy CacheStorage before deleting it
    if (hasMissingUrls(urls, state.urlMap)) {
      await migrateFromLegacyCacheStorage(urls, state.urlMap, db);
    }

    // 3. Download any still-missing PNGs once (deduplicated) before boards render,
    // bounded by an 8s safety timeout so offline sessions remain playable.
    if (hasMissingUrls(urls, state.urlMap)) {
      await Promise.race([
        hydrateMissingAssets(urls, db),
        new Promise<void>((resolve) => window.setTimeout(resolve, 8000)),
      ]);
    }
  })();

  state.readyByBase.set(base, ready);
  return ready;
}

export function whenGameAssetsReady(baseUrl = "/profile-website"): Promise<void> {
  return initGameAssetCache(baseUrl);
}
