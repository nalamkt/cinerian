import { useEffect, useState } from "react";
import { argentinaToday } from "../lib/watchingOrder";
import { BATCH_SIZE, groupOffers, loadAvailability, seasonRanges, type Availability } from "../lib/seasonProviders";
import type { SeasonAvailabilityProps } from "./SeasonAvailability";
import "./SeasonProviderList.css";

export default function SeasonProviderList({ showId, title, season, seasons }: SeasonAvailabilityProps) {
  const [limit, setLimit] = useState(BATCH_SIZE);
  const [rows, setRows] = useState<Availability[]>([]);
  const [retry, setRetry] = useState(0);
  const [loading, setLoading] = useState(true);
  const [today] = useState(() => argentinaToday());
  const numbers = seasons ? seasons.filter(s => s.seasonNumber > 0 && (!s.airDate || s.airDate <= today))
    .map(s => s.seasonNumber) : [season];
  // Include the most recent seasons even for long-running shows.
  const remaining = Math.max(0, numbers.length - limit);
  const selection = (remaining ? [...numbers.slice(0, limit - 3), ...numbers.slice(-3)] : numbers).join(",");
  useEffect(() => {
    if (!selection) return;
    let active = true;
    setLoading(true);
    void loadAvailability(showId, title, selection.split(",").map(Number), today).then(result => {
      if (active) {
        setRows(result);
        setLoading(false);
      }
    });
    return () => { active = false; };
  }, [showId, title, selection, today, retry]);

  if (!selection) return null;
  const groups = groupOffers(rows);
  const failed = rows.filter(row => row.failed);
  const missing = rows.filter(row => !row.failed && !row.offers.length);
  const heading = seasons ? "Dónde ver por temporada" : season === 0 ? "Especiales" : "Dónde ver · T" + season;
  const sources = [...new Map(groups.filter(g => g.source).map(g => [g.source, g.name])).entries()];
  const link = (g: typeof groups[number]) => (
    <a key={g.mode + g.name} className="season-offers__link" href={g.url} target="_blank" rel="noreferrer">
      {g.logoUrl && <img src={g.logoUrl} alt="" loading="lazy" />}
      <span>{g.name}{g.label && " · " + g.label}</span>
      {seasons && <strong>{seasonRanges(g.seasons)}</strong>}
    </a>
  );
  const subscriptions = groups.filter(g => g.mode === "flatrate");
  const secondary = subscriptions.length ? groups.filter(g => g.mode !== "flatrate") : [];

  return (
    <div role="group" aria-label={heading} className={seasons ? "season-offers is-summary" : "season-offers"}>
      <div className="season-offers__heading">{heading}</div>
      <div className="season-offers__links">{(subscriptions.length ? subscriptions : groups).map(link)}</div>
      {secondary.length > 0 && <details>
        <summary>Otras opciones</summary>
        <div className="season-offers__links">{secondary.map(link)}</div>
      </details>}
      {loading && <small role="status">Consultando plataformas…</small>}
      {missing.length > 0 && <small>Sin datos en Argentina{seasons && ": " + seasonRanges(missing.map(r => r.season))}</small>}
      {!loading && failed.length > 0 && <small role="status">
        No se pudo verificar {seasonRanges(failed.map(r => r.season))}.{" "}
        <button type="button" onClick={() => setRetry(n => n + 1)}>Reintentar</button>
      </small>}
      {remaining > 0 && <button type="button" disabled={loading} onClick={() => setLimit(n => n + BATCH_SIZE)}>
        Ver más temporadas ({remaining})
      </button>}
      {groups.length > 0 && <small>Argentina · JustWatch
        {sources.map(([url, name]) => <a key={url} href={url} target="_blank" rel="noreferrer"> · Fuente: {name}</a>)}
      </small>}
    </div>
  );
}
