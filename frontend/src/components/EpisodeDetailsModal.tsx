import { useEffect, useMemo, useState } from "react";
import { getEpisodeDetails } from "../lib/tmdb";
import { shareEpisodeLink } from "../lib/share";
import {
  getEpisodeWatchedAt,
  hydrateWatchedEpisodes,
  setEpisodeWatched,
  subscribeToWatchedEpisodes
} from "../lib/episodeWatched";
import type { EpisodeReference, MediaDetails } from "../types";
import { ModalBackdrop } from "./ModalBackdrop";
import { SeasonAvailability } from "./SeasonAvailability";

type EpisodeDetailsModalProps = {
  reference: EpisodeReference | null;
  series: MediaDetails | null;
  userId: string | null;
  onClose: () => void;
};

function formatWatchedShort(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const day = String(date.getDate()).padStart(1, "0");
  const month = String(date.getMonth() + 1).padStart(1, "0");
  const year = String(date.getFullYear()).slice(-2);
  return `${day}/${month}/${year}`;
}

export function EpisodeDetailsModal({ reference, series, userId, onClose }: EpisodeDetailsModalProps) {
  const [shareStatus, setShareStatus] = useState("");
  const [details, setEpisode] = useState<Awaited<ReturnType<typeof getEpisodeDetails>>>(null);
  const episode = details ?? reference?.summary;
  const [loading, setLoading] = useState(false);
  const [watchedAt, setWatchedAt] = useState<string | null>(null);

  useEffect(() => {
    setShareStatus("");
    if (!reference) {
      setEpisode(null);
      setWatchedAt(null);
      return;
    }

    let isMounted = true;
    setLoading(true);
    setEpisode(null);

    const controller = new AbortController();
    getEpisodeDetails(reference, controller.signal)
      .then((result) => {
        if (isMounted) setEpisode(result);
      })
      .catch(() => {
        if (isMounted) setEpisode(null);
      })
      .finally(() => {
        if (isMounted) setLoading(false);
      });

    if (userId) {
      void hydrateWatchedEpisodes(userId, reference.showId);
    }
    setWatchedAt(
      getEpisodeWatchedAt(userId, reference.showId, reference.seasonNumber, reference.episodeNumber)
    );
    const unsubscribe = subscribeToWatchedEpisodes(() => {
      if (!isMounted || !reference) return;
      setWatchedAt(
        getEpisodeWatchedAt(userId, reference.showId, reference.seasonNumber, reference.episodeNumber)
      );
    });

    return () => {
      isMounted = false;
      controller.abort();
      unsubscribe();
    };
  }, [reference, userId]);

  const isPilot = reference?.seasonNumber === 1 && reference?.episodeNumber === 1;
  const metaParts = useMemo(() => {
    if (!episode) return [] as string[];
    const items: string[] = [];
    if (episode.airDateLabel) items.push(episode.airDateLabel);
    if (episode.runtimeLabel) items.push(episode.runtimeLabel);
    if (isPilot) items.push("ESTRENO");
    return items;
  }, [episode, isPilot]);

  if (!reference) {
    return null;
  }

  const show = series?.id === reference.showId ? series : null;
  const facts = [
    ["Dirección", details?.direction],
    ["Guion", details?.screenplay],
    ["Serie creada por", show?.directorLabel],
    ["País de la serie", show?.countryLabel],
    ["Idioma original", show?.languageLabel],
    ["Código de producción", details?.productionCode]
  ].filter(([, value]) => value);

  async function handleShare() {
    if (!reference || !episode) return;
    setShareStatus("");
    const result = await shareEpisodeLink(reference, episode.name);
    if (result === "copied") setShareStatus("Enlace copiado");
  }

  function handleToggleWatched() {
    if (!reference || !userId) return;
    const nowWatched = !watchedAt;
    void setEpisodeWatched(
      userId,
      reference.showId,
      reference.seasonNumber,
      reference.episodeNumber,
      nowWatched
    );
  }

  return (
    <ModalBackdrop
      className="media-modal__backdrop episode-modal__backdrop"
      label="Detalle del episodio"
      onClose={onClose}
    >
      <div
        className="media-modal__frame"
        role="presentation"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) {
            onClose();
          }
        }}
      >
        <div
          className="media-modal__panel episode-modal__panel"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              onClose();
              return;
            }
            event.stopPropagation();
          }}
        >
          <button
            type="button"
            className="episode-modal__close"
            onClick={onClose}
            aria-label="Cerrar"
          >
            ×
          </button>
          {episode?.stillUrl ? <img className="episode-modal__hero" src={episode.stillUrl} alt="" /> : null}
          <div className="episode-modal__body">
            <button type="button" className="episode-modal__breadcrumb" onClick={onClose}>
              {reference.showTitle.toUpperCase()}
              <span aria-hidden="true"> ›</span>
            </button>

            {loading && !episode ? (
              <p className="media-modal__loading">Cargando episodio…</p>
            ) : episode ? (
              <>
                <h2 className="episode-modal__title">
                  {episode.seasonNumber}x{String(episode.episodeNumber).padStart(2, "0")}: {episode.name}
                </h2>
                {metaParts.length ? (
                  <p className="episode-modal__meta">{metaParts.join(" • ")}</p>
                ) : null}
                {episode.score > 0 && details?.votes !== 0 ? (
                  <div className="media-modal__score-card is-accent episode-modal__rating">
                    <strong>{episode.score.toFixed(1)}</strong>
                    <span>TMDB{details?.votes ? ` · ${details.votes} ${details.votes === 1 ? "voto" : "votos"}` : ""}</span>
                  </div>
                ) : null}
                {episode.overview ? (
                  <p className="episode-modal__overview">{details?.inEnglish ? "En inglés: " : ""}{episode.overview}</p>
                ) : null}

                <div className="episode-modal__actions">
                  <button
                    type="button"
                    className={`episode-modal__action ${watchedAt ? "is-primary" : ""}`}
                    onClick={handleToggleWatched}
                    disabled={!userId}
                  >
                    {watchedAt ? `Vista ${formatWatchedShort(watchedAt)}` : "Marcar vista"}
                  </button>
                  <button type="button" className="episode-modal__action is-outline" onClick={handleShare}>
                    Compartir
                  </button>
                </div>
                {shareStatus ? <span role="status">{shareStatus}</span> : null}
                <SeasonAvailability showId={reference.showId} title={reference.showTitle} season={reference.seasonNumber} />

                {loading ? <p role="status">Buscando detalles…</p> : null}
                {details ? <>
                  {details.photos.length ? (
                    <div className="episode-modal__photos" aria-label="Imágenes del episodio">
                      {details.photos.map((src) => <img key={src} src={src} loading="lazy" alt="" />)}
                    </div>
                  ) : null}
                  {([["Reparto", details.cast], ["Equipo técnico", details.crew]] as const)
                    .map(([label, people]) => people.length ? (
                      <section key={label} aria-label={label}>
                        <h3 className="section-eyebrow">{label}</h3>
                        <div className="media-modal__cast media-modal__cast--carousel" tabIndex={0}>
                          {people.map((person) => (
                            <article className="media-modal__cast-card" key={person.key}>
                              <div className="media-modal__cast-avatar" aria-hidden="true">
                                {person.profileUrl ? <img loading="lazy" src={person.profileUrl} alt="" /> :
                                  <span>{person.name.charAt(0).toUpperCase()}</span>}
                              </div>
                              <strong>{person.name}</strong>
                              {person.roles.length ? <span>{person.roles.join(" · ")}</span> : null}
                            </article>
                          ))}
                        </div>
                      </section>
                    ) : null)}
                </> : null}
                {facts.length ? (
                  <section aria-label="Datos técnicos">
                    <h3 className="section-eyebrow">Datos técnicos</h3>
                    <div className="media-modal__technical-grid">
                      {facts.map(([label, value]) => (
                        <article className="media-modal__technical-card" key={label}>
                          <span>{label}</span>
                          <strong>{value}</strong>
                        </article>
                      ))}
                    </div>
                  </section>
                ) : null}
              </>
            ) : (
              <p className="media-modal__empty">No pudimos cargar este episodio.</p>
            )}
          </div>
        </div>
      </div>
    </ModalBackdrop>
  );
}
