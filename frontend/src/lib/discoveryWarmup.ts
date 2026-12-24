import { christmasDefault } from "../hooks/useChristmas";
import { readConfirmedCachedDiscoverFilters } from "./discoverFilters";
import { readPreparedDiscoveryQueue, type PreparedQueue } from "./discoveryQueue";
import { fetchReactionsForQueuedTitles, type StoredReaction } from "./reactions";
import { trailerProgressStorageKey } from "./trailerProgress";

type WarmedQueue = { queue: PreparedQueue; reactions: StoredReaction[] };
const pending = new Map<string, Promise<WarmedQueue>>();

function keyFor(userId: string, scope: string) { return `${userId}:${scope}`; }

export function warmDiscoveryQueue(userId: string) {
  const filters = readConfirmedCachedDiscoverFilters(userId);
  if (!filters) return;
  const scope = trailerProgressStorageKey(userId, filters.contentType, filters.providerIds, filters.genreIds, filters.originalLanguages, christmasDefault(userId));
  const key = keyFor(userId, scope);
  if (pending.has(key)) return;
  const request = readPreparedDiscoveryQueue(userId, scope).then(async (queue) => ({
    queue,
    reactions: queue.entries.length
      ? await fetchReactionsForQueuedTitles(userId, queue.entries.map((entry) => entry.key)) : []
  }));
  pending.set(key, request);
  void request.catch(() => { if (pending.get(key) === request) pending.delete(key); });
}

export function consumeWarmedDiscoveryQueue(userId: string, scope: string): Promise<WarmedQueue> | null {
  const key = keyFor(userId, scope);
  const request = pending.get(key) ?? null;
  pending.delete(key);
  return request;
}

export function clearDiscoveryWarmup() { pending.clear(); }
