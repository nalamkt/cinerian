type StartupStage =
  | "app_boot"
  | "session_restored"
  | "profile_ready"
  | "public_flags_ready"
  | "view_restored"
  | "onboarding_checked"
  | "filters_ready"
  | "reactions_ready"
  | "deck_requested"
  | "following_ready"
  | "social_ready"
  | "cache_read"
  | "cache_hit"
  | "cache_miss"
  | "cache_rejected"
  | "cached_candidate_check"
  | "cached_first_verified"
  | "image_ready"
  | "player_ready"
  | "queue_refilled"
  | "first_verified"
  | "first_title_visible";

const flagKey = "cinerian:discovery-startup:enabled";
const reportKey = "cinerian:discovery-startup:report";
const resourceReportKey = "cinerian:discovery-startup:resources";
const recentReportsKey = "cinerian:discovery-startup:recent-v1";
const stages: Array<{ stage: StartupStage; ms: number }> = [];
const metrics: Record<string, number> = {};
let firstTitleRequests: { tmdb: number; supabase: number; youtube: number } | null = null;
type ResourceSummary = { provider: "supabase" | "tmdb" | "youtube"; endpoint: string; startMs: number; durationMs: number };
let firstTitleResourceDetails: ResourceSummary[] = [];

export function summarizeDiscoveryResources(resources: Array<Pick<PerformanceResourceTiming, "name" | "startTime" | "duration">>): ResourceSummary[] {
  const summary: ResourceSummary[] = [];
  for (const resource of resources) {
    try {
      const url = new URL(resource.name);
      let provider: ResourceSummary["provider"];
      let endpoint: string;
      if (url.hostname.endsWith(".supabase.co")) {
        provider = "supabase";
        const parts = url.pathname.split("/").filter(Boolean);
        const safe = (value: string | undefined) => value && /^[a-z_]+$/.test(value) ? value : "other";
        endpoint = parts[0] === "rest" && parts[1] === "v1"
          ? parts[2] === "rpc" ? `rpc:${safe(parts[3])}` : `table:${safe(parts[2])}`
          : parts[0] === "auth" ? `auth:${safe(parts[2])}`
            : parts[0] === "storage" ? "storage:object" : "other";
      } else if (url.hostname === "api.themoviedb.org") {
        provider = "tmdb";
        endpoint = "catalog";
      } else if (url.hostname === "www.youtube.com" || url.hostname === "www.youtube-nocookie.com") {
        provider = "youtube";
        endpoint = "player";
      } else continue;
      summary.push({ provider, endpoint, startMs: Math.round(resource.startTime), durationMs: Math.round(resource.duration) });
    } catch { /* Invalid resource names are not useful diagnostics. */ }
  }
  return summary.slice(0, 100);
}

const enabled = typeof window !== "undefined" && (() => {
  const requested = new URLSearchParams(window.location.search).get("discoverTrace") === "1";
  try {
    if (requested) window.sessionStorage.setItem(flagKey, "1");
    return requested || window.sessionStorage.getItem(flagKey) === "1";
  } catch {
    return requested;
  }
})();

export function markDiscoveryStartup(stage: StartupStage) {
  if (!enabled || stages.some((entry) => entry.stage === stage)) return;
  const ms = Math.round(performance.now());
  stages.push({ stage, ms });
  performance.mark(`cinerian:discovery:${stage}`);
  if (stage === "first_title_visible" || stage === "player_ready") {
    metrics[stage === "first_title_visible" ? "iframe_count_at_first_title" : "iframe_count_at_player_ready"] =
      document.querySelectorAll('iframe[src*="youtube.com"], iframe[src*="youtube-nocookie.com"]').length;
  }
  try { window.sessionStorage.setItem(reportKey, JSON.stringify(stages)); }
  catch { /* Las marcas de Performance siguen disponibles. */ }
  if (stage === "first_title_visible") {
    console.info("Cinerian Descubrí: tiempos desde la navegación (ms)", stages);
    const resources = performance.getEntriesByType("resource") as PerformanceResourceTiming[];
    const counts = { tmdb: 0, supabase: 0, youtube: 0 };
    for (const resource of resources) {
      try {
        const host = new URL(resource.name).hostname;
        if (host === "api.themoviedb.org") counts.tmdb += 1;
        else if (host.endsWith(".supabase.co")) counts.supabase += 1;
        else if (host === "www.youtube.com" || host === "www.youtube-nocookie.com") counts.youtube += 1;
      } catch { /* Una entrada sin URL no pertenece a las fuentes medidas. */ }
    }
    try { window.sessionStorage.setItem(resourceReportKey, JSON.stringify(counts)); }
    catch { /* El resumen en consola sigue disponible. */ }
    firstTitleRequests = counts;
    firstTitleResourceDetails = summarizeDiscoveryResources(resources);
    console.info("Cinerian Descubrí: solicitudes antes del primer título", counts);
    console.info("Cinerian Descubrí: rutas y duraciones sin parámetros", firstTitleResourceDetails);
  }
  if (stages.some((entry) => entry.stage === "first_title_visible")) persistRecentReport();
}

export function recordDiscoveryStartupMetric(name: "prepared_count" | "queue_bytes" | "refill_ms" | "transition_ms" | "swipe_to_playing_ms" | "youtube_iframes_active" | "youtube_iframes_created" | "youtube_instances_created" | "youtube_instances_destroyed" | "youtube_player_errors" | "js_heap_used_bytes" | "recommendation_generation_ms" | "recommendation_tmdb_lookups" | "recommendation_candidates" | "recommendation_genre_diversity" | "recommendation_affinity_mean", value: number) {
  if (!enabled || !Number.isFinite(value)) return;
  metrics[name] = name === "recommendation_affinity_mean" ? Math.round(value * 100) / 100 : Math.round(value);
  if (stages.some((entry) => entry.stage === "first_title_visible")) persistRecentReport();
}

function persistRecentReport() {
  try {
    const previous = JSON.parse(window.localStorage.getItem(recentReportsKey) || "[]") as Array<{
      id: number; stages: Array<{ stage: StartupStage; ms: number }>;
      metrics: Record<string, number>; requests: { tmdb: number; supabase: number; youtube: number };
      firstTitleRequests: { tmdb: number; supabase: number; youtube: number } | null;
      firstTitleResourceDetails: ResourceSummary[]
    }>;
    const reports = Array.isArray(previous) ? previous.filter((report) => report.id !== performance.timeOrigin) : [];
    const counts = { tmdb: 0, supabase: 0, youtube: 0 };
    for (const resource of performance.getEntriesByType("resource")) {
      try {
        const host = new URL(resource.name).hostname;
        if (host === "api.themoviedb.org") counts.tmdb += 1;
        else if (host.endsWith(".supabase.co")) counts.supabase += 1;
        else if (host === "www.youtube.com" || host === "www.youtube-nocookie.com") counts.youtube += 1;
      } catch { /* Ignore non-network entries. */ }
    }
    reports.push({ id: performance.timeOrigin, stages: [...stages], metrics: { ...metrics }, requests: counts, firstTitleRequests, firstTitleResourceDetails });
    window.localStorage.setItem(recentReportsKey, JSON.stringify(reports.slice(-20)));
  } catch { /* Opt-in diagnostics must not affect discovery. */ }
}
