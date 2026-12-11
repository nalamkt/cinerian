import { useState } from "react";

type Poster = { title: string; posterUrl: string; score: number };

/** Las notas personales y el ranking del círculo no forman parte de este indicador. */
export function CatalogPoster({ item }: { item: Poster }) {
  const [failedUrl, setFailedUrl] = useState<string>();
  const { posterUrl, title, score } = item;
  return <>
    {posterUrl && posterUrl !== "/images/base.png" && posterUrl !== failedUrl ? (
      <img className="title-card__poster" src={posterUrl} alt={title} loading="lazy"
        onError={() => setFailedUrl(posterUrl)} />
    ) : (
      <span className="title-card__poster title-card__missing" role="img" aria-label={`Sin póster de ${title}`}>
        Sin póster
      </span>
    )}
    {score > 0 && (
      <span className="title-card__score" title="Puntaje de TMDB (The Movie Database)">
        <span className="title-card__score-source">TMDB</span> {score.toFixed(1)}
      </span>
    )}
  </>;
}
