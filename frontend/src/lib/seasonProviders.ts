import { fetchTmdbWithRetry, mapProviders, WATCH_REGION } from "./tmdb";
import type { StreamingProvider } from "../types";

const modes = { flatrate: "", free: "Gratis", ads: "Con anuncios", rent: "Alquiler", buy: "Compra" };
type Mode = keyof typeof modes;
type Offer = Pick<StreamingProvider, "name" | "url" | "logoUrl"> & { mode: Mode; source?: string };
type Payload = { results?: Record<string, Partial<Record<Mode, unknown>> & { link?: string }> };
export type Availability = { season: number; offers: Offer[]; failed: boolean };
export const BATCH_SIZE = 6;
const TTL = 6 * 60 * 60 * 1000;
const cache = new Map<string, { until: number; data: Promise<Payload | null> }>();

// Only first-party confirmations. A channel subscription never implies direct access.
const confirmations = [{
  region: "AR", show: 124364, seasons: [1, 2, 3, 4], name: "Universal+",
  url: "https://universalplus.com/premiere/titulo/from",
  source: "https://universalplus.com/noticia/ya-viste-from-el-misterio-apenas-comienza",
  checked: "2026-12-26", expires: "2027-01-25"
}];

export function seasonOffers(show: number, title: string, season: number, data: Payload | null, today: string): Availability {
  const regional = data?.results?.[WATCH_REGION];
  const offers: Offer[] = [];
  for (const entry of confirmations) {
    if (entry.region === WATCH_REGION && entry.show === show && entry.seasons.includes(season)
      && entry.checked <= today && today < entry.expires) {
      offers.push({ name: entry.name, url: entry.url, source: entry.source, mode: "flatrate", logoUrl: null });
    }
  }
  for (const mode of Object.keys(modes) as Mode[]) {
    for (const provider of mapProviders(regional?.[mode], title, regional?.link ?? null)) {
      const name = provider.name.replace(/ Amazon Channel$/i, " vía Amazon").replace(/ Apple TV Channel$/i, " vía Apple TV");
      const existing = offers.find(item => item.name === name && item.mode === mode);
      if (existing) existing.logoUrl ??= provider.logoUrl;
      else offers.push({ ...provider, name, mode });
    }
  }
  return { season, offers, failed: !data?.results };
}

export function seasonRanges(numbers: number[]) {
  const ranges: string[] = [];
  const sorted = [...new Set(numbers)].sort((a, b) => a - b);
  for (let i = 0; i < sorted.length; i++) {
    const start = sorted[i];
    while (sorted[i + 1] === sorted[i] + 1) i++;
    ranges.push(start === sorted[i] ? "T" + start : "T" + start + "–T" + sorted[i]);
  }
  return ranges.join(", ");
}

export function groupOffers(rows: Availability[]) {
  const groups = new Map<string, Offer & { seasons: number[]; label: string }>();
  for (const { season, offers } of rows) {
    for (const offer of offers) {
      const key = offer.mode + ":" + offer.name;
      const existing = groups.get(key);
      if (existing) existing.seasons.push(season);
      else groups.set(key, { ...offer, seasons: [season], label: modes[offer.mode] });
    }
  }
  return [...groups.values()];
}

// Single season in Viendo; one batched request for the missing seasons in a sheet.
async function request(show: number, seasons: number[]): Promise<Record<number, Payload>> {
  const key = import.meta.env.VITE_TMDB_API_KEY;
  if (!key) return {};
  const path = (n: number) => "season/" + n + "/watch/providers";
  const single = seasons.length === 1;
  const url = new URL("https://api.themoviedb.org/3/tv/" + show + (single ? "/" + path(seasons[0]) : ""));
  url.searchParams.set("api_key", key);
  if (!single) url.searchParams.set("append_to_response", seasons.map(path).join(","));
  const response = await fetchTmdbWithRetry(url.toString());
  if (!response.ok) return {};
  const payload = await response.json();
  return Object.fromEntries(seasons.map(n => [n, single ? payload : payload[path(n)]]));
}

let active = 0;
const waiting: Array<() => void> = [];
async function limitedRequest(show: number, seasons: number[]) {
  if (active >= 3) await new Promise<void>(resolve => waiting.push(resolve));
  else active++;
  try {
    return await request(show, seasons);
  } finally {
    const next = waiting.shift();
    if (next) next();
    else active--;
  }
}

export async function loadAvailability(show: number, title: string, numbers: number[], today: string) {
  const key = (n: number) => WATCH_REGION + ":" + show + ":" + n;
  const now = Date.now();
  const missing = numbers.filter(n => (cache.get(key(n))?.until ?? 0) <= now);
  for (let i = 0; i < missing.length; i += BATCH_SIZE) {
    const batch = missing.slice(i, i + BATCH_SIZE);
    const pending = limitedRequest(show, batch).catch((): Record<number, Payload> => ({}));
    for (const n of batch) {
      const data = pending.then(result => {
        if (result[n]?.results) return result[n];
        if (cache.get(key(n))?.data === data) cache.delete(key(n));
        return null;
      });
      cache.set(key(n), { data, until: now + TTL });
    }
  }
  const rows = numbers.map(async n => seasonOffers(show, title, n, await cache.get(key(n))!.data, today));
  while (cache.size > 300) cache.delete(cache.keys().next().value!);
  return Promise.all(rows);
}

// A listing for the whole show is not evidence for the next season.
export async function seasonAvailabilityStatus(show: number, title: string, season: number, today: string) {
  const [row] = await loadAvailability(show, title, [season], today);
  if (row.offers.length) return "available";
  return row.failed ? "unknown" : "unlisted";
}
