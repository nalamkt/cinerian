import { useEffect, useRef, useState } from "react";
import { hydrateWatchedEpisodes, readEpisodeProgress, setEpisodeWatched, subscribeToConfirmedEpisodeProgress } from "../lib/episodeWatched";
import type { MarkedEpisode } from "../lib/resumeSeries";
import { seasonAvailabilityStatus } from "../lib/seasonProviders";
import { getSeasonEpisodes, getSeriesTrackingSeasons, getTitleById } from "../lib/tmdb";
import { argentinaToday, dayNumber } from "../lib/watchingOrder";
import type { EpisodeSummary } from "../types";
import { useMediaDetails } from "./MediaDetailsModal";
import { SeasonAvailability } from "./SeasonAvailability";
import "./ResumeSeries.css";
import "./ContinueWatching.css";

type Card = { id: number; title: string; last: MarkedEpisode; next: EpisodeSummary };
const code = (ep: MarkedEpisode) => "T" + ep.seasonNumber + "E" + String(ep.episodeNumber).padStart(2, "0");
const order = (a: MarkedEpisode, b: MarkedEpisode) => a.seasonNumber - b.seasonNumber || a.episodeNumber - b.episodeNumber;

async function resolveCard(id: number, marks: MarkedEpisode[], today: string, signal: AbortSignal,
  cache: Map<string, EpisodeSummary[]>): Promise<Card | null> {
  const regular = marks.filter(ep => ep.seasonNumber > 0 && ep.episodeNumber > 0).sort(order);
  const last = regular[regular.length - 1];
  if (!last) return null;
  const seen = new Set(regular.map(code));
  const seasons = await getSeriesTrackingSeasons(id, true);
  let gap: EpisodeSummary | undefined;
  let next: EpisodeSummary | undefined;
  // Look ahead first. Only revisit older seasons for holes if caught up.
  const candidates = seasons.filter(s => s.seasonNumber > 0 && (!s.airDate || s.airDate <= today))
    .sort((a, b) => Number(a.seasonNumber < last.seasonNumber) - Number(b.seasonNumber < last.seasonNumber)
      || a.seasonNumber - b.seasonNumber);
  for (const { seasonNumber, episodeCount } of candidates) {
    if (signal.aborted) return null;
    if (episodeCount > 0 && Array.from({ length: episodeCount }, (_, i) =>
      seen.has(code({ seasonNumber, episodeNumber: i + 1 }))).every(Boolean)) continue;
    const key = id + ":" + seasonNumber;
    const episodes = cache.get(key) ?? await getSeasonEpisodes(id, seasonNumber, true);
    if (!episodes.length) continue;
    cache.set(key, episodes);
    const pending = episodes.filter(ep => ep.airDate && dayNumber(ep.airDate) !== null &&
      ep.airDate <= today && !seen.has(code(ep))).sort(order);
    next = pending.find(ep => order(ep, last) > 0);
    if (next) break;
    if (pending.length && (!gap || order(pending[0], gap) < 0)) gap = pending[0];
    if (seasonNumber < last.seasonNumber && gap?.seasonNumber === seasonNumber) break;
  }
  next ??= gap;
  if (!next || signal.aborted) return null;
  const item = await getTitleById(id, "tv");
  if (!item) throw new Error("Serie no disponible");
  return { id, title: item.title, last, next };
}

type ProgressProps = { userId: string; excluded: ReadonlySet<number>; loadingReactions: boolean };

export default function ContinueWatching(props: ProgressProps) {
  const [open, setOpen] = useState(false);
  return <details className="resume-series watching-progress" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Seguir viendo</summary>
    {open && <Progress {...props} />}
  </details>;
}

function Progress({ userId, excluded, loadingReactions }: ProgressProps) {
  const { openMediaDetails } = useMediaDetails();
  const [revision, reload] = useState(0);
  const [cards, setCards] = useState<Card[]>([]);
  const [failure, setFailure] = useState("");
  const [hasUnlisted, setHasUnlisted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<number | null>(null);
  const [error, setError] = useState("");
  const seasons = useRef(new Map<string, EpisodeSummary[]>());
  useEffect(() => subscribeToConfirmedEpisodeProgress(userId, () => reload(n => n + 1)), [userId]);
  useEffect(() => {
    if (loadingReactions) return;
    const controller = new AbortController();
    const { signal } = controller;
    setFailure("");
    setHasUnlisted(false);
    setLoading(true);
    async function load() {
      const progress = await readEpisodeProgress(userId, null, signal);
      if (signal.aborted) return;
      const today = argentinaToday();
      setCards(old => old.filter(card => progress.has(card.id) && !excluded.has(card.id)));
      const queue = progress.entries();
      async function worker() {
        for (const [id, marks] of queue) {
          if (signal.aborted) return;
          if (excluded.has(id)) continue;
          try {
            const resolve = () => resolveCard(id, marks, today, signal, seasons.current);
            const card = await resolve().catch(() => signal.aborted ? null : resolve());
            if (signal.aborted) return;
            const status = card && await seasonAvailabilityStatus(id, card.title, card.next.seasonNumber, today);
            if (signal.aborted) return;
            if (status === "unknown") setFailure("No pudimos verificar algunas plataformas.");
            if (status === "unlisted") setHasUnlisted(true);
            setCards(old => {
              const updated = old.filter(c => c.id !== id);
              if (card && status === "available") updated.push(card);
              return updated.sort((a, b) => a.title.localeCompare(b.title, "es"));
            });
          } catch {
            if (!signal.aborted) {
              setCards(old => old.filter(card => card.id !== id));
              setFailure("Faltan datos de algunos episodios.");
            }
          }
        }
      }
      await Promise.all([worker(), worker(), worker()]);
    }
    void load().catch(() => {
      if (!signal.aborted) setFailure("No pudimos consultar tus episodios vistos.");
    }).finally(() => { if (!signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [userId, revision, excluded, loadingReactions]);

  async function mark({ id, next, title }: Card) {
    if (saving !== null) return;
    setSaving(id);
    setError("");
    try {
      await hydrateWatchedEpisodes(userId, id);
      if (!await setEpisodeWatched(userId, id, next.seasonNumber, next.episodeNumber, true)) throw new Error();
      // Do not leave a confirmed episode actionable while refreshing the next one.
      setCards(old => old.filter(card => card.id !== id || code(card.next) !== code(next)));
    } catch {
      setError("No se pudo marcar " + code(next) + " de " + title + ". Volvé a intentarlo.");
    } finally {
      setSaving(null);
    }
  }

  return <section className="continue-watching" aria-label="Seguir viendo">
    {!cards.length && !failure && <p role="status">{loading || loadingReactions ? "Buscando episodios…"
      : hasUnlisted ? "No encontramos dónde ver tus próximos episodios en Argentina. Tu progreso sigue guardado."
      : "No tenés episodios pendientes."}</p>}
    {error && <p role="alert">{error}</p>}
    <div aria-live="polite">
      {cards.filter(card => !excluded.has(card.id)).map(card => {
        const { id, title, last, next } = card;
        return <article key={id} className="media-modal__next-episode">
          <button type="button" className="continue-watching__open" onClick={() => openMediaDetails({ id, title, mediaType: "tv" })}>
            <strong>{title} · Te quedaste en {code(last)}</strong>
            {next.stillUrl && <img className="media-modal__next-episode-still" src={next.stillUrl} alt="" loading="lazy" />}
            <span className="media-modal__next-episode-copy">
              <span className="media-modal__next-episode-eyebrow">{order(next, last) > 0 ? "Siguiente episodio" : "Episodio pendiente"}</span>
              <strong>{code(next)} · {next.name}</strong>
              <span className="media-modal__next-episode-meta">{[next.airDateLabel, next.runtimeLabel].filter(Boolean).join(" · ")}</span>
            </span>
          </button>
          <button type="button" className="media-modal__next-episode-action"
            disabled={saving !== null}
            aria-label={`Marcar ${code(next)} de ${title} como visto`} onClick={() => void mark(card)}>{saving === id ? "…" : "✓"}</button>
          <SeasonAvailability showId={id} title={title} season={next.seasonNumber} />
        </article>;
      })}
    </div>
    {failure && <p role="status">{failure} <button type="button" className="media-linklike" onClick={() => reload(n => n + 1)}>Reintentar</button></p>}
  </section>;
}
