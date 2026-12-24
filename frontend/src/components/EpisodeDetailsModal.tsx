import { useEffect, useMemo, useState } from "react";
import { getEpisodeDetails } from "../lib/tmdb";
import {
  getEpisodeWatchedAt,
  hydrateWatchedEpisodes,
  setEpisodeWatched,
  subscribeToWatchedEpisodes
} from "../lib/episodeWatched";
import type { EpisodeReference } from "../types";
import { ModalBackdrop } from "./ModalBackdrop";

type EpisodeDetailsModalProps = {
  reference: EpisodeReference | null;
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

export function EpisodeDetailsModal({ reference, userId, onClose }: EpisodeDetailsModalProps) {
  const [details, setEpisode] = useState<Awaited<ReturnType<typeof getEpisodeDetails>>>(null);
  const episode = details ?? reference?.summary;
  const [loading, setLoading] = useState(false);
  const [watchedAt, setWatchedAt] = useState<string | null>(null);

  useEffect(() => {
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
    if (episode.score) items.push(`TMDB ${episode.score.toFixed(1)}${details?.votes ? ` (${details.votes} votos)` : ""}`);
    if (isPilot) items.push("ESTRENO");
    return items;
  }, [details, episode, isPilot]);

  if (!reference) {
    return null;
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
                  <button type="button" className="episode-modal__action is-outline" disabled>
                    Compartir
                  </button>
                </div>

                {loading ? <p role="status">Buscando detalles…</p> : null}
                {details ? <>
                  {details.photos.length ? (
                    <div className="episode-modal__photos" aria-label="Imágenes del episodio">
                      {details.photos.map((src) => <img key={src} src={src} loading="lazy" alt="" />)}
                    </div>
                  ) : null}
                  {([["Invitados", details.guests], ["Reparto", details.cast], ["Equipo técnico", details.crew]] as const)
                    .map(([label, people]) => people.length ? (
                      <details key={label}>
                        <summary>{label} ({people.length})</summary>
                        <ul>{people.map((person) => <li key={person}>{person}</li>)}</ul>
                      </details>
                    ) : null)}
                  {details.productionCode ? <small>Código de producción: {details.productionCode}</small> : null}
                </> : null}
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
