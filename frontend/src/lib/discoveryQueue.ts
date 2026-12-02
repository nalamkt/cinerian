import type { DiscoveryItem, MediaDetails, MediaType } from "../types";
import type { TitleAvailability, WatchOptions } from "./tmdb";
import type { TrailerProgress } from "./trailerProgress";
import { RECOMMENDATION_ALGORITHM_VERSION } from "./discoveryAffinity";

const DATABASE = "cinerian-discovery-cache";
const STORE = "queues";
const VERSION = 2;
const MAX_ITEMS = 10;
const FULL_ITEMS = 3;
const LEGACY_MAX_AGE_MS = 30 * 60 * 1000;
const ITEM_KEY = /^(movie|tv)-[1-9]\d*$/;

// The queue does not expire as a unit; data with different volatility does.
export const DISCOVERY_CACHE_AGE = {
  availability: 6 * 60 * 60 * 1000,
  details: 24 * 60 * 60 * 1000,
  watchOptions: 6 * 60 * 60 * 1000
} as const;

export type CachedTitleKey = { id: number; mediaType: MediaType };
export type PreparedQueueEntry = {
  key: string;
  verifiedAt: number;
  providerIds: number[];
  genreIds: number[];
  originalLanguage: string | null;
  seriesType: string | null;
  item?: DiscoveryItem;
  details?: MediaDetails;
  detailsAt?: number;
  watchOptions?: WatchOptions;
  watchOptionsAt?: number;
};
export type PreparedQueue = { entries: PreparedQueueEntry[]; cursor: number; progress: TrailerProgress | null; algorithmVersion: number };
export type PreparedQueueInput = {
  item: DiscoveryItem;
  availability: TitleAvailability | null;
  details?: MediaDetails | null;
  watchOptions?: WatchOptions | null;
};
type QueueRecord = PreparedQueue & {
  key: string;
  version: number;
  userId: string;
  scope: string;
  updatedAt: number;
  excludedKeys: string[];
};

let databasePromise: Promise<IDBDatabase> | null = null;

function queueKey(userId: string, scope: string) { return userId + ":" + scope; }
function titleKey(item: CachedTitleKey) { return item.mediaType + "-" + item.id; }
function emptyQueue(): PreparedQueue { return { entries: [], cursor: 0, progress: null, algorithmVersion: RECOMMENDATION_ALGORITHM_VERSION }; }

function openDatabase(): Promise<IDBDatabase> {
  if (databasePromise) return databasePromise;
  databasePromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === "undefined") { reject(new Error("IndexedDB no disponible")); return; }
    const request = indexedDB.open(DATABASE, VERSION);
    request.onupgradeneeded = () => {
      // v1 records remain intact and are converted lazily on first write.
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE, { keyPath: "key" });
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => { db.close(); databasePromise = null; };
      resolve(db);
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("IndexedDB bloqueada por otra pestaña"));
  }).catch((error) => { databasePromise = null; throw error; });
  return databasePromise;
}

export function isFreshTimestamp(value: number | undefined, maxAge: number, now = Date.now()) {
  return typeof value === "number" && Number.isFinite(value) && value <= now && now - value <= maxAge;
}

export function parseCachedQueue(value: unknown, userId: string, scope: string, now = Date.now()): PreparedQueue {
  if (!value || typeof value !== "object") return emptyQueue();
  const record = value as Record<string, unknown>;
  if (record.userId !== userId || record.scope !== scope) return emptyQueue();
  if (record.version === 1) {
    if (!isFreshTimestamp(record.verifiedAt as number, LEGACY_MAX_AGE_MS, now) ||
        !Array.isArray(record.keys) || record.keys.length > MAX_ITEMS ||
        !record.keys.every((key) => typeof key === "string" && ITEM_KEY.test(key))) return emptyQueue();
    return {
      entries: [...new Set(record.keys as string[])].map((key) => ({
        key, verifiedAt: 0, providerIds: [], genreIds: [], originalLanguage: null, seriesType: null
      })),
      cursor: 0, progress: null, algorithmVersion: 1
    };
  }
  if (record.version !== VERSION || !Array.isArray(record.entries) || record.entries.length > MAX_ITEMS ||
      !record.entries.every((entry: PreparedQueueEntry) => entry && typeof entry.key === "string" &&
        ITEM_KEY.test(entry.key) && typeof entry.verifiedAt === "number" &&
        Array.isArray(entry.providerIds) && Array.isArray(entry.genreIds))) return emptyQueue();
  const entries = (record.entries as PreparedQueueEntry[]).filter(
    (entry, index, all) => all.findIndex((other) => other.key === entry.key) === index
  );
  const progress = record.progress as TrailerProgress | null;
  return {
    entries,
    algorithmVersion: typeof record.algorithmVersion === "number" ? record.algorithmVersion : 1,
    cursor: typeof record.cursor === "number" && Number.isInteger(record.cursor) && record.cursor >= 0
      ? Math.min(record.cursor, entries.length) : 0,
    progress: progress && Array.isArray(progress.visitedKeys) && Array.isArray(progress.historyKeys) ? progress : null
  };
}

async function readRecord(userId: string, scope: string): Promise<QueueRecord | null> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE, "readonly").objectStore(STORE).get(queueKey(userId, scope));
    request.onsuccess = () => resolve(request.result ?? null);
    request.onerror = () => reject(request.error);
  });
}

export async function readPreparedDiscoveryQueue(userId: string, scope: string): Promise<PreparedQueue> {
  try { return parseCachedQueue(await readRecord(userId, scope), userId, scope); }
  catch { return emptyQueue(); }
}

export async function readDiscoveryQueue(userId: string, scope: string): Promise<CachedTitleKey[]> {
  const queue = await readPreparedDiscoveryQueue(userId, scope);
  return queue.entries.map((entry) => ({
    mediaType: entry.key.startsWith("movie-") ? "movie" : "tv",
    id: Number(entry.key.split("-")[1])
  }));
}

function mutateQueue(userId: string, scope: string, update: (current: QueueRecord) => QueueRecord): Promise<boolean> {
  return openDatabase().then((db) => new Promise<boolean>((resolve, reject) => {
    const transaction = db.transaction(STORE, "readwrite");
    const key = queueKey(userId, scope);
    const request = transaction.objectStore(STORE).get(key);
    request.onsuccess = () => {
      const raw = request.result as QueueRecord | undefined;
      const current: QueueRecord = {
        key, version: VERSION, userId, scope, updatedAt: Date.now(),
        ...parseCachedQueue(raw, userId, scope),
        excludedKeys: raw?.version === VERSION && Array.isArray(raw.excludedKeys)
          ? raw.excludedKeys.filter((item) => ITEM_KEY.test(item)) : []
      };
      transaction.objectStore(STORE).put(update(current));
    };
    request.onerror = () => reject(request.error);
    transaction.oncomplete = () => resolve(true);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  })).catch(() => false);
}

export async function writePreparedDiscoveryQueue(userId: string, scope: string, items: PreparedQueueInput[]): Promise<boolean> {
  const now = Date.now();
  return mutateQueue(userId, scope, (current) => {
    // A write queued before a swipe must not restore the old cursor or order.
    if (current.progress?.currentKey && items[0] && titleKey(items[0].item) !== current.progress.currentKey) return current;
    const old = new Map(current.entries.map((entry) => [entry.key, entry]));
    const seen = new Set<string>();
    const excluded = new Set(current.excludedKeys);
    const entries: PreparedQueueEntry[] = [];
    for (const input of items) {
      const key = titleKey(input.item);
      if (!ITEM_KEY.test(key) || seen.has(key) || excluded.has(key) || entries.length >= MAX_ITEMS) continue;
      seen.add(key);
      const previous = old.get(key);
      const availability = input.availability;
      if (!availability && !previous) continue;
      const full = entries.length < FULL_ITEMS;
      entries.push({
        key,
        verifiedAt: availability ? now : previous!.verifiedAt,
        providerIds: availability?.providerIds ?? previous!.providerIds,
        genreIds: availability?.genreIds ?? previous!.genreIds,
        originalLanguage: availability ? availability.originalLanguage : previous!.originalLanguage,
        seriesType: availability ? availability.seriesType : previous!.seriesType,
        ...(full ? {
          item: availability?.item ?? previous?.item ?? input.item,
          ...(previous?.details && isFreshTimestamp(previous.detailsAt, DISCOVERY_CACHE_AGE.details, now)
            ? { details: previous.details, detailsAt: previous.detailsAt }
            : input.details ? { details: input.details, detailsAt: now } : {}),
          ...(previous?.watchOptions && isFreshTimestamp(previous.watchOptionsAt, DISCOVERY_CACHE_AGE.watchOptions, now)
            ? { watchOptions: previous.watchOptions, watchOptionsAt: previous.watchOptionsAt }
            : input.watchOptions ? { watchOptions: input.watchOptions, watchOptionsAt: now } : {})
        } : {})
      });
    }
    return {
      ...current, entries, updatedAt: now,
      algorithmVersion: RECOMMENDATION_ALGORITHM_VERSION,
      cursor: Math.max(0, entries.findIndex((entry) => entry.key === current.progress?.currentKey))
    };
  });
}

export async function writeDiscoveryQueue(userId: string, scope: string, items: CachedTitleKey[]): Promise<boolean> {
  return mutateQueue(userId, scope, (current) => {
    const old = new Map(current.entries.map((entry) => [entry.key, entry]));
    const keys = [...new Set(items.map(titleKey).filter((key) => ITEM_KEY.test(key) &&
      !current.excludedKeys.includes(key)))].slice(0, MAX_ITEMS);
    return {
      ...current, updatedAt: Date.now(),
      entries: keys.map((key) => old.get(key) ?? {
        key, verifiedAt: 0, providerIds: [], genreIds: [], originalLanguage: null, seriesType: null
      })
    };
  });
}

export async function saveDiscoveryQueueProgress(userId: string, scope: string, progress: TrailerProgress): Promise<boolean> {
  return mutateQueue(userId, scope, (current) => ({
    ...current, progress, updatedAt: Date.now(),
    cursor: Math.max(0, current.entries.findIndex((entry) => entry.key === progress.currentKey))
  }));
}

export async function removeDiscoveryQueueItem(userId: string, scope: string, item: CachedTitleKey) {
  const key = titleKey(item);
  await mutateQueue(userId, scope, (current) => ({
    ...current,
    entries: current.entries.filter((entry) => entry.key !== key),
    excludedKeys: [...new Set([...current.excludedKeys, key])].slice(-1000),
    updatedAt: Date.now()
  }));
}

export async function discoveryQueueSize(userId: string, scope: string): Promise<{ entries: number; prepared: number; bytes: number }> {
  try {
    const raw = await readRecord(userId, scope);
    const queue = parseCachedQueue(raw, userId, scope);
    return {
      entries: queue.entries.length,
      prepared: queue.entries.filter((entry) => entry.item && entry.details).length,
      bytes: raw ? new TextEncoder().encode(JSON.stringify(raw)).length : 0
    };
  } catch { return { entries: 0, prepared: 0, bytes: 0 }; }
}

export async function clearDiscoveryQueues(userId: string) {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(STORE, "readwrite");
      const request = transaction.objectStore(STORE).openCursor();
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return;
        if (String(cursor.key).startsWith(userId + ":")) cursor.delete();
        cursor.continue();
      };
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  } catch { /* Safari can evict the database. */ }
}
