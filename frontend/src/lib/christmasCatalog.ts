import { fetchPreparedSocialSignals, passesFilters, type RankedRecommendation } from "./recommendations";
import { getChristmasPage, getTitleAvailability, type DiscoverFilters } from "./tmdb";
import type { StoredReaction } from "./reactions";

const BATCHES_PER_PAGE = 4;
export const CHRISTMAS_BATCH_LIMIT = 500 * BATCHES_PER_PAGE;

// Each instance belongs to one user/filter scope. Only TMDB keyword matches enter this queue.
export function christmasCatalog(userId: string, filters: DiscoverFilters) {
  const last = { movie: 500, tv: 500 };
  // One pair of TMDB pages can have 40 titles. Verify at most ten per refill.
  let cached: { page: number; items: Array<{ id: number; type: "movie" | "tv" }> } | undefined;
  async function readWindow(page: number) {
    if (cached?.page === page) return cached.items;
    const sources = await Promise.allSettled((["movie", "tv"] as const).map(async type => {
      if (page > last[type]) return [];
      const { ids, pages } = await getChristmasPage(type, page, filters);
      last[type] = pages;
      return ids.map((id, index) => ({ id, type, index }));
    }));
    const items = sources.flatMap(source => source.status === "fulfilled" ? source.value : [])
      .sort((a, b) => a.index - b.index);
    if (!items.length && sources.some(source => source.status === "rejected")) {
      throw new Error("No se pudo consultar el catálogo navideño");
    }
    cached = { page, items };
    return items;
  }
  return async (page: number, reactions: StoredReaction[], loaded: string[],
    publish?: (entries: RankedRecommendation[]) => void, current = () => true) => {
    const excluded = new Set([...loaded, ...reactions.map(r => r.mediaType + "-" + r.tmdbId)]);
    const sourcePage = Math.ceil(page / BATCHES_PER_PAGE);
    const start = ((page - 1) % BATCHES_PER_PAGE) * 10;
    const items = await readWindow(sourcePage);
    const candidates = items.slice(start, start + 10).filter(({ type, id }) => {
      const key = type + "-" + id;
      if (excluded.has(key)) return false;
      excluded.add(key);
      return true;
    });
    const entries: RankedRecommendation[] = [];
    let failed = false;
    for (let i = 0; current() && i < candidates.length; i += 5) {
      const batch = await Promise.allSettled(candidates.slice(i, i + 5).map(({ id, type }) => getTitleAvailability(id, type)));
      for (const result of batch) {
        if (result.status === "rejected") { failed = true; continue; }
        if (result.value && passesFilters(result.value, filters)) {
          entries.push({ item: result.value.item, rank: null, watchers: [] });
        }
      }
      if (entries.length && current()) publish?.([...entries]);
    }
    if (!entries.length && failed) throw new Error("No se pudo verificar el catálogo navideño");
    const signals = entries.length && current()
      ? await fetchPreparedSocialSignals(userId, entries.map(entry => entry.item)).catch(() => null) : null;
    return {
      entries: entries.map(entry => ({ ...entry, watchers: signals?.get(entry.item.mediaType + "-" + entry.item.id) ?? [] })),
      done: sourcePage >= Math.max(last.movie, last.tv) && start + 10 >= items.length
    };
  };
}
