import type { EpisodeReference, MediaType } from "../types";

type ShareableMediaReference = {
  id: number;
  mediaType: MediaType;
  title: string;
};

function slugify(value: string) {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

export function buildSharedMediaPath(item: { id: number; mediaType: MediaType; title: string }) {
  return `/share/${item.mediaType}/${item.id}-${slugify(item.title)}`;
}

export function buildSharedMediaUrl(item: { id: number; mediaType: MediaType; title: string }) {
  if (typeof window === "undefined") {
    return buildSharedMediaPath(item);
  }

  return new URL(buildSharedMediaPath(item), window.location.origin).toString();
}

export async function copyMediaLink(item: ShareableMediaReference) {
  const url = buildSharedMediaUrl(item);

  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(url);
    return url;
  }

  if (typeof window !== "undefined") {
    window.prompt("Copiá este link", url);
  }

  return url;
}

export function parseSharedMediaPath(pathname: string) {
  const match = pathname.match(/^\/share\/(movie|tv)\/([^/]+)\/?$/);
  if (!match) {
    return null;
  }

  const idMatch = match[2].match(/^(\d+)/);
  if (!idMatch) {
    return null;
  }

  return {
    mediaType: match[1] as MediaType,
    id: Number(idMatch[1])
  };
}

export function sharedEpisodeNumbers(search: string) {
  const params = new URLSearchParams(search);
  const season = params.get("season");
  const episode = params.get("episode");
  if (!season || !episode || !/^\d{1,4}$/.test(season) || !/^[1-9]\d{0,4}$/.test(episode)) return null;
  return { seasonNumber: Number(season), episodeNumber: Number(episode) };
}

export function shareEpisodeLink(ref: EpisodeReference, name: string) {
  const url = new URL(buildSharedMediaUrl({ id: ref.showId, mediaType: "tv", title: ref.showTitle }));
  url.searchParams.set("season", String(ref.seasonNumber));
  url.searchParams.set("episode", String(ref.episodeNumber));
  return shareLink(`${ref.showTitle} · T${ref.seasonNumber}E${ref.episodeNumber}: ${name}`, url.href);
}

export function shareMediaLink(item: ShareableMediaReference) {
  return shareLink(item.title, buildSharedMediaUrl(item));
}

async function shareLink(title: string, url: string) {
  const text = `Mirá ${title} en Cinerian`;

  if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
    try {
      await navigator.share({
        title,
        text,
        url
      });
      return "shared";
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return "cancelled";
    }
  }

  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(url);
      return "copied";
    } catch {
      // Clipboard access can be unavailable in embedded browsers.
    }
  }

  if (typeof window !== "undefined") {
    window.prompt("Copiá este link", url);
  }

  return "manual";
}
