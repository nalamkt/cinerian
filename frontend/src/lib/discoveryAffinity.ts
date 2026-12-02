import type { CurrentWatchingEntry } from "./auth";
import type { StoredReaction } from "./reactions";
import { weightedTmdbScore } from "./titleRanking";
import type { DiscoveryItem, MediaType } from "../types";

export const RECOMMENDATION_ALGORITHM_VERSION = 2;
export const NON_SOCIAL_MIX = { affinity: 0.7, exploration: 0.2, quality: 0.1 } as const;

export type PersonalSeed = { tmdbId: number; mediaType: MediaType; weight: number };
export type RelatedCandidate = { item: DiscoveryItem; seedWeight: number; kind: "recommendations" | "similar" };

function key(item: { mediaType: MediaType; id?: number; tmdbId?: number }) {
  return `${item.mediaType}-${item.id ?? item.tmdbId}`;
}

function timestamp(value: string | null | undefined) {
  const time = value ? Date.parse(value) : 0;
  return Number.isFinite(time) ? time : 0;
}

export function selectPersonalSeeds(reactions: StoredReaction[], watching: CurrentWatchingEntry[], page: number): PersonalSeed[] {
  const strong = reactions.filter((entry) => entry.reaction === "superliked" || entry.reaction === "liked")
    .map((entry) => ({ ...entry, weight: entry.reaction === "superliked" ? 5 : 3 }))
    .sort((a, b) => b.weight - a.weight || timestamp(b.createdAt) - timestamp(a.createdAt));
  const moderate = [
    ...reactions.filter((entry) => entry.reaction === "watchlist")
      .map((entry) => ({ ...entry, weight: 1.5 })),
    ...watching.map((entry) => ({ ...entry, reaction: "watching", createdAt: entry.addedAt, weight: 1.5 }))
  ].sort((a, b) => timestamp(b.createdAt) - timestamp(a.createdAt));
  const selected: PersonalSeed[] = [];
  const used = new Set<string>();
  const take = (pool: typeof strong | typeof moderate, count: number) => {
    if (!pool.length) return;
    const start = ((Math.max(1, page) - 1) * count) % pool.length;
    for (let offset = 0; offset < pool.length && selected.length < 3; offset += 1) {
      const entry = pool[(start + offset) % pool.length];
      const id = key(entry);
      if (used.has(id)) continue;
      used.add(id);
      selected.push({ tmdbId: entry.tmdbId, mediaType: entry.mediaType, weight: entry.weight });
      if (selected.length >= count) break;
    }
  };
  take(strong, 2);
  const beforeModerate = selected.length;
  take(moderate, beforeModerate + 1);
  if (selected.length < 3) take(strong, 3);
  if (selected.length < 3) take(moderate, 3);
  return selected;
}

function genreKeys(item: DiscoveryItem) {
  return item.genres.map((genre) => genre.trim().toLocaleLowerCase("es"));
}

function franchiseKey(item: DiscoveryItem) {
  const prefix = item.title.split(/[:–—]/, 1)[0].trim().toLocaleLowerCase("es");
  return prefix.length >= 5 && prefix.length < item.title.length ? prefix : null;
}

export function orderNonSocialCandidates(
  related: RelatedCandidate[],
  catalog: DiscoveryItem[],
  positiveGenres: Set<string>,
  negativeGenres: Set<string>,
  excluded: Set<string>
): { items: DiscoveryItem[]; affinityByKey: Map<string, number> } {
  const affinity = new Map<string, { item: DiscoveryItem; support: number; signals: number }>();
  for (const { item, seedWeight, kind } of related) {
    const id = key(item);
    if (excluded.has(id)) continue;
    const existing = affinity.get(id) ?? { item, support: 0, signals: 0 };
    existing.support += seedWeight * (kind === "recommendations" ? 1 : 0.8);
    existing.signals += 1;
    affinity.set(id, existing);
  }
  const affinityByKey = new Map([...affinity].map(([id, entry]) => [id, entry.support]));
  const catalogByKey = new Map(catalog.filter((item) => !excluded.has(key(item)) && !affinity.has(key(item)))
    .map((item) => [key(item), item]));
  const affinityPool = [...affinity.values()].map(({ item, support, signals }) => ({
    item, score: support + Math.max(0, signals - 1) * 0.8 + (weightedTmdbScore(item) - 6) * 0.25 +
      genreKeys(item).filter((genre) => positiveGenres.has(genre)).length * 0.35 -
      genreKeys(item).filter((genre) => negativeGenres.has(genre)).length * 0.3
  }));
  const qualityPool = [...catalogByKey.values()].map((item) => ({ item, score: weightedTmdbScore(item) }));
  const explorationPool = [...catalogByKey.values()].map((item) => ({
    item, score: weightedTmdbScore(item) * 0.3 +
      (positiveGenres.size ? Number(!genreKeys(item).some((genre) => positiveGenres.has(genre))) * 2 : 0)
  }));
  const pools = { affinity: affinityPool, exploration: explorationPool, quality: qualityPool };
  const counts = { affinity: 0, exploration: 0, quality: 0 };
  const selected: DiscoveryItem[] = [];
  const used = new Set<string>();
  const genreCounts = new Map<string, number>();
  const franchiseCounts = new Map<string, number>();
  const kinds = Object.keys(NON_SOCIAL_MIX) as Array<keyof typeof NON_SOCIAL_MIX>;

  while (kinds.some((kind) => pools[kind].some(({ item }) => !used.has(key(item))))) {
    const kind = kinds.filter((name) => pools[name].some(({ item }) => !used.has(key(item))))
      .sort((a, b) => NON_SOCIAL_MIX[b] * (selected.length + 1) - counts[b] -
        (NON_SOCIAL_MIX[a] * (selected.length + 1) - counts[a]))[0];
    const candidate = pools[kind].filter(({ item }) => !used.has(key(item)))
      .sort((a, b) => {
        const adjusted = (entry: typeof a) => entry.score -
          (genreCounts.get(genreKeys(entry.item)[0]) ?? 0) * 0.45 -
          (franchiseCounts.get(franchiseKey(entry.item) ?? "") ?? 0) * 1.2;
        return adjusted(b) - adjusted(a) || key(a.item).localeCompare(key(b.item));
      })[0];
    if (!candidate) break;
    selected.push(candidate.item);
    counts[kind] += 1;
    used.add(key(candidate.item));
    const mainGenre = genreKeys(candidate.item)[0];
    if (mainGenre) genreCounts.set(mainGenre, (genreCounts.get(mainGenre) ?? 0) + 1);
    const franchise = franchiseKey(candidate.item);
    if (franchise) franchiseCounts.set(franchise, (franchiseCounts.get(franchise) ?? 0) + 1);
  }
  return { items: selected, affinityByKey };
}
