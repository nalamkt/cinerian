import type { EpisodeSummary, SeasonSummary } from "../types";
import { dayNumber } from "./watchingOrder";

export type MarkedEpisode = { seasonNumber: number; episodeNumber: number };

export function findSeasonToResume(
  seasons: SeasonSummary[],
  watched: MarkedEpisode[],
  ratedOn: string | null,
  today: string
): SeasonSummary | null {
  const watchedSeasons = watched.map((episode) => episode.seasonNumber).filter((number) => number > 0);
  const latestWatched = Math.max(0, ...watchedSeasons);
  const todayDay = dayNumber(today);
  const ratingDay = dayNumber(ratedOn);
  if (todayDay === null) return null;

  return seasons.reduce<SeasonSummary | null>((latest, season) => {
    const premiere = dayNumber(season.airDate);
    if (season.seasonNumber <= 1 || season.seasonNumber < latestWatched ||
        premiere === null || premiere > todayDay || season.episodeCount < 1) return latest;
    const isNew = (ratingDay !== null && premiere > ratingDay) ||
      (latestWatched > 0 && watchedSeasons.some((number) => number < season.seasonNumber));
    return isNew && (!latest || season.seasonNumber > latest.seasonNumber) ? season : latest;
  }, null);
}

export function countReleasedUnwatched(
  seasonNumber: number,
  episodes: EpisodeSummary[],
  watched: MarkedEpisode[],
  today: string
) {
  const todayDay = dayNumber(today);
  if (todayDay === null || seasonNumber < 2) return 0;
  const marked = new Set(watched.filter((episode) => episode.seasonNumber === seasonNumber).map((episode) => episode.episodeNumber));
  return new Set(episodes.filter((episode) => {
    const released = dayNumber(episode.airDate);
    return episode.seasonNumber === seasonNumber && episode.episodeNumber > 0 &&
      released !== null && released <= todayDay && !marked.has(episode.episodeNumber);
  }).map((episode) => episode.episodeNumber)).size;
}
