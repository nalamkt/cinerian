import { useEffect, useMemo, useState } from "react";
import type { CurrentWatchingEntry } from "../lib/auth";
import { readEpisodeProgress, subscribeToConfirmedEpisodeProgress } from "../lib/episodeWatched";
import { isRatedReaction, type StoredReaction } from "../lib/reactions";
import { countReleasedUnwatched, findSeasonToResume } from "../lib/resumeSeries";
import { seasonAvailabilityStatus } from "../lib/seasonProviders";
import { getSeasonEpisodes, getSeriesTrackingSeasons, getTitleById } from "../lib/tmdb";
import { argentinaToday } from "../lib/watchingOrder";
import type { DiscoveryItem } from "../types";
import { SeasonAvailability } from "./SeasonAvailability";
import "./ResumeSeries.css";

type Suggestion = { item: DiscoveryItem; season: number; date: string; pending: number };

function readDismissed(key: string): string[] {
  try {
    const values: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(values) ? values.filter((value): value is string => typeof value === "string") : [];
  } catch {
    return [];
  }
}

export function ResumeSeries({ userId, reactions, watchingEntries, isBusy, onAdd }: {
  userId: string;
  reactions: StoredReaction[];
  watchingEntries: CurrentWatchingEntry[];
  isBusy: boolean;
  onAdd: (item: DiscoveryItem) => Promise<void>;
}) {
  const key = `cinerian:resume-dismissed:${userId}`;
  const [dismissed, setDismissed] = useState(() => readDismissed(key));
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [revision, setRevision] = useState(0);
  const [failed, setFailed] = useState(false);
  const watchingIds = useMemo(() => new Set(watchingEntries.map(({ tmdbId }) => tmdbId)), [watchingEntries]);
  const candidates = useMemo(() => reactions.filter(({ mediaType, reaction, tmdbId }) =>
    mediaType === "tv" && isRatedReaction(reaction) && reaction !== "disliked" && !watchingIds.has(tmdbId)
  ), [reactions, watchingIds]);
  const eligible = useMemo(() => new Set(candidates.map(({ tmdbId }) => tmdbId)), [candidates]);

  useEffect(() => subscribeToConfirmedEpisodeProgress(userId, () => {
    setSuggestions([]);
    setRevision((previous) => previous + 1);
  }), [userId]);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setFailed(false);
    if (!candidates.length) return;

    async function load() {
      const progress = await readEpisodeProgress(userId, candidates.map(({ tmdbId }) => tmdbId), signal);
      const today = argentinaToday();
      let cursor = 0;
      async function worker() {
        while (!signal.aborted && cursor < candidates.length) {
          const { tmdbId, createdAt } = candidates[cursor++];
          const watched = progress.get(tmdbId) ?? [];
          const ratedOn = createdAt && Number.isFinite(Date.parse(createdAt)) ? argentinaToday(new Date(createdAt)) : null;
          let suggestion: Suggestion | null = null;
          try {
            const seasons = await getSeriesTrackingSeasons(tmdbId);
            const season = findSeasonToResume(seasons, watched, ratedOn, today);
            if (season?.airDate && !signal.aborted) {
              const episodes = await getSeasonEpisodes(tmdbId, season.seasonNumber);
              const pending = countReleasedUnwatched(season.seasonNumber, episodes, watched, today);
              const item = pending && !signal.aborted ? await getTitleById(tmdbId, "tv") : null;
              if (item && !signal.aborted) {
                const status = await seasonAvailabilityStatus(tmdbId, item.title, season.seasonNumber, today);
                if (status === "available") suggestion = { item, season: season.seasonNumber, date: season.airDate, pending };
                if (status === "unknown" && !signal.aborted) setFailed(true);
              }
            }
          } catch {
            if (!signal.aborted) setFailed(true);
          }
          if (!signal.aborted) {
            const next = suggestion;
            setSuggestions((previous) => {
              const others = previous.filter(({ item }) => item.id !== tmdbId);
              return next ? [...others, next] : others;
            });
          }
        }
      }
      await Promise.all(Array.from({ length: Math.min(3, candidates.length) }, worker));
    }
    void load().catch(() => { if (!signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [candidates, revision, userId]);

  const visible = suggestions
    .filter(({ item, season }) => eligible.has(item.id) && !dismissed.includes(`${item.id}:${season}`))
    .sort((a, b) => b.date.localeCompare(a.date) || a.item.id - b.item.id);

  function dismiss(id: string) {
    const next = [...new Set([...dismissed, id])];
    setDismissed(next);
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* Can still dismiss for this visit. */ }
  }

  if (!visible.length && !failed) return null;
  return (
    <details className="resume-series resume-series--suggestions">
      <summary>Series para retomar {visible.length ? <span>· {visible.length}</span> : null}</summary>
      <ul>
        {visible.map(({ item, season, pending }) => (
          <li key={item.id}>
            <div>
              <strong>{item.title}</strong>
              <p>Temporada {season} · {pending === 1 ? "1 episodio pendiente" : `${pending} episodios pendientes`}</p>
              <SeasonAvailability showId={item.id} title={item.title} season={season} />
            </div>
            <div className="resume-series__actions">
              <button type="button" className="profile-follow-button" disabled={isBusy} onClick={() => void onAdd(item)}>Agregar a Viendo</button>
              <button type="button" className="profile-share-button" disabled={isBusy} onClick={() => dismiss(`${item.id}:${season}`)}>Eliminar sugerencia</button>
            </div>
          </li>
        ))}
      </ul>
      {failed ? <p>No pudimos revisar todas las series. <button type="button" className="media-linklike" onClick={() => setRevision((value) => value + 1)}>Reintentar</button></p> : null}
    </details>
  );
}
