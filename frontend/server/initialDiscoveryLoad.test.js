import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createServer } from "vite";

const source = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("Descubrí consulta el bloque de catálogo con paralelismo acotado y solo muestra fichas verificadas", async () => {
  const originalFetch = globalThis.fetch;
  const vite = await createServer({ envFile: false, define: {
    "import.meta.env.VITE_TMDB_API_KEY": JSON.stringify("test-key"),
    "import.meta.env.VITE_SUPABASE_URL": JSON.stringify(""),
    "import.meta.env.VITE_SUPABASE_ANON_KEY": JSON.stringify("")
  }, server: { middlewareMode: true, hmr: false }, appType: "custom" });
  let activeCatalogRequests = 0;
  let peakCatalogRequests = 0;
  let catalogRequests = 0;
  globalThis.fetch = async (input) => {
    const url = new URL(input);
    if (url.pathname.endsWith("/discover/movie")) {
      activeCatalogRequests += 1;
      peakCatalogRequests = Math.max(peakCatalogRequests, activeCatalogRequests);
      catalogRequests += 1;
      await new Promise((resolve) => setTimeout(resolve, 10));
      activeCatalogRequests -= 1;
      const id = Number(url.searchParams.get("page"));
      return Response.json({ results: [{ id, title: `Título ${id}`, overview: "Sinopsis", poster_path: "/p.jpg", original_language: "en", vote_average: 8, vote_count: 100, release_date: "2025-01-01" }] });
    }
    const id = Number(url.pathname.split("/").pop());
    return Response.json({ id, title: `Título ${id}`, overview: "Sinopsis", poster_path: "/p.jpg", original_language: "en", vote_average: 8, vote_count: 100, release_date: "2025-01-01", genres: [{ id: 18, name: "Drama" }], "watch/providers": { results: { AR: { flatrate: id === 1 ? [] : [{ provider_id: 8 }] } } } });
  };
  try {
    const { fetchSocialRecommendations } = await vite.ssrLoadModule("/src/lib/recommendations.ts");
    const partials = [];
    const rows = await fetchSocialRecommendations("test-user", 1, 12, { providerIds: [8], contentType: "movie", genreIds: [18], originalLanguages: ["en"] }, [], [], (items) => partials.push(items));
    assert.equal(catalogRequests, 8);
    assert.equal(peakCatalogRequests, 4);
    assert.equal(rows.length, 7);
    assert.ok(rows.every((entry) => entry.item.id !== 1));
    assert.ok(partials.length >= 1);
    assert.ok(partials.every((items) => items.length > 0 && items.every((entry) => entry.item.id !== 1)));
  } finally {
    globalThis.fetch = originalFetch;
    await vite.close();
  }
});

test("el aviso de instalación espera un título y el estado de carga muestra un esqueleto", () => {
  const app = source("../src/App.tsx");
  const panel = source("../src/components/RecommendationPanel.tsx");
  assert.match(panel, /progressState\?\.scope !== progressScope/);
  const hub = source("../src/components/DiscoveryHub.tsx");
  const css = source("../src/styles.css");
  assert.match(app, /discoverReadyUserId === session\.user\.id/);
  assert.match(panel, /!isDiscoverBooting && entriesScope === deckScope && shownTrailerItem/);
  assert.match(panel, /onInitialTitleReady\?\.\(userId\)/);
  assert.match(panel, /onFiltersReady\?\.\(userId, saved\)/);
  assert.match(hub, /onFiltersReady=\{onFiltersReady\}/);
  assert.match(app, /onFiltersReady=\{\(readyUserId: string, filters: DiscoverFilters\)/);
  assert.match(panel, /discover-loading-gate__skeleton/);
  assert.match(css, /\.discover-loading-gate__media\s*\{[^}]*aspect-ratio:\s*16\s*\/\s*9/s);
  assert.match(panel, /generation !== deckGenerationRef\.current/);
});

test("dos lectores simultáneos de filtros comparten la consulta del perfil sin mezclar cuentas", async () => {
  const originalWindow = globalThis.window;
  const originalFetch = globalThis.fetch;
  const storage = new Map();
  globalThis.window = {
    localStorage: { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) },
    location: { href: "https://cinerian.app/" }, addEventListener() {}, removeEventListener() {}
  };
  const vite = await createServer({ envFile: false, define: {
    "import.meta.env.VITE_SUPABASE_URL": JSON.stringify("https://supabase.test"),
    "import.meta.env.VITE_SUPABASE_ANON_KEY": JSON.stringify("test-key")
  }, server: { middlewareMode: true, hmr: false }, appType: "custom" });
  let reads = 0;
  globalThis.fetch = async () => {
    reads += 1;
    await new Promise((resolve) => setTimeout(resolve, 10));
    return Response.json({ watch_providers: [8], content_filter: "movie" });
  };
  try {
    const { fetchDiscoverFilters } = await vite.ssrLoadModule("/src/lib/discoverFilters.ts");
    const [first, second] = await Promise.all([fetchDiscoverFilters("user-a"), fetchDiscoverFilters("user-a")]);
    assert.equal(reads, 1);
    assert.deepEqual(first, second);
    assert.deepEqual(first.providerIds, [8]);
    await fetchDiscoverFilters("user-b");
    assert.equal(reads, 2);
  } finally {
    globalThis.window = originalWindow;
    globalThis.fetch = originalFetch;
    await vite.close();
  }
});

test("el arranque adelanta la cola y los filtros, sin usar el snapshot local como permiso final", () => {
  const auth = source("../src/hooks/useAuth.ts");
  const panel = source("../src/components/RecommendationPanel.tsx");
  assert.match(auth, /warmDiscoveryQueue\(session\.user\.id\)/);
  assert.match(auth, /fetchDiscoverFilters\(session\.user\.id\)/);
  assert.match(panel, /readConfirmedCachedDiscoverFilters\(userId\) \?\? NO_FILTERS/);
  assert.match(panel, /!areFiltersReady \|\| progressState\?\.scope !== progressScope/);
  assert.match(panel, /fetchReactionsForQueuedTitles\(userId, queue\.entries\.map/);
  assert.match(panel, /if \(!availability \|\| !passesFilters\(availability, filters\)\) continue/);
});

test("la ficha preparada no espera los conteos de Inbox ni el historial completo de reacciones", () => {
  const app = source("../src/App.tsx");
  const panel = source("../src/components/RecommendationPanel.tsx");
  assert.match(app, /if \(isDiscoverActive && discoverReadyUserId !== sessionUserId\) return/);
  assert.match(app, /window\.addEventListener\(INBOX_UPDATED_EVENT, handleInboxUpdated as EventListener\)/);
  assert.match(app, /initialUnreadUserRef\.current === sessionUserId/);
  assert.match(panel, /if \(cachedCount === 0\) setCacheMissScope\(deckScope\)/);
  assert.match(panel, /initialTitleScope === deckScope \|\| cacheMissScope === deckScope/);
  assert.match(panel, /fetchReactionsForQueuedTitles\(userId, queue\.entries\.map/);
  assert.match(panel, /if \(!areReactionsReady\) return/);
});

test("Descubrí confirma onboarding con sus filtros sin duplicar la consulta inicial", () => {
  const app = source("../src/App.tsx");
  assert.match(app, /discoverChecksOnboarding = firstView === "recommendations"/);
  assert.match(app, /if \(!discoverChecksOnboarding\) \{\s*void checkOnboarding\(\)/);
  assert.match(app, /onFiltersReady=\{\(readyUserId: string, filters: DiscoverFilters\)/);
});

test("las reacciones de la cola se verifican remotamente solo para sus IDs", async () => {
  const originalFetch = globalThis.fetch;
  const vite = await createServer({ envFile: false, define: {
    "import.meta.env.VITE_SUPABASE_URL": JSON.stringify("https://supabase.test"),
    "import.meta.env.VITE_SUPABASE_ANON_KEY": JSON.stringify("test-key")
  }, server: { middlewareMode: true, hmr: false }, appType: "custom" });
  let calls = 0;
  globalThis.fetch = async (input) => {
    const url = new URL(input);
    calls += 1;
    assert.equal(url.pathname, "/rest/v1/media_reactions");
    assert.match(url.searchParams.get("tmdb_id") ?? "", /in\.\(7,8\)/);
    assert.equal(url.searchParams.get("user_id"), "eq.user-a");
    return Response.json([
      { tmdb_id: 7, media_type: "movie", reaction: "liked", created_at: "2026-01-01T00:00:00Z" },
      { tmdb_id: 7, media_type: "tv", reaction: "liked", created_at: "2026-01-01T00:00:00Z" }
    ]);
  };
  try {
    const { fetchReactionsForQueuedTitles } = await vite.ssrLoadModule("/src/lib/reactions.ts");
    const rows = await fetchReactionsForQueuedTitles("user-a", ["movie-7", "movie-8"]);
    assert.equal(calls, 1);
    assert.deepEqual(rows.map((row) => `${row.mediaType}-${row.tmdbId}`), ["movie-7"]);
  } finally {
    globalThis.fetch = originalFetch;
    await vite.close();
  }
});

test("la traza conserva rutas y duraciones sin parámetros privados", async () => {
  const vite = await createServer({ envFile: false, server: { middlewareMode: true, hmr: false }, appType: "custom" });
  try {
    const { summarizeDiscoveryResources } = await vite.ssrLoadModule("/src/lib/discoveryStartupTiming.ts");
    const rows = summarizeDiscoveryResources([
      { name: "https://project.supabase.co/rest/v1/media_reactions?user_id=eq.secret-user&apikey=secret", startTime: 200, duration: 125 },
      { name: "https://project.supabase.co/rest/v1/rpc/private_stats?token=secret", startTime: 400, duration: 0 },
      { name: "https://api.themoviedb.org/3/movie/123?api_key=secret", startTime: 900, duration: 12 }
    ]);
    assert.deepEqual(rows.map((row) => row.endpoint), ["table:media_reactions", "rpc:private_stats", "catalog"]);
    assert.equal(rows[0].durationMs, 125);
    assert.doesNotMatch(JSON.stringify(rows), /secret|123|project/);
  } finally { await vite.close(); }
});

test("lectores simultáneos comparten todas las páginas de reacciones y las páginas restantes corren en paralelo", async () => {
  const originalFetch = globalThis.fetch;
  const vite = await createServer({ envFile: false, define: {
    "import.meta.env.VITE_SUPABASE_URL": JSON.stringify("https://supabase.test"),
    "import.meta.env.VITE_SUPABASE_ANON_KEY": JSON.stringify("test-key")
  }, server: { middlewareMode: true, hmr: false }, appType: "custom" });
  let reads = 0;
  let active = 0;
  let peak = 0;
  globalThis.fetch = async (input) => {
    const url = new URL(input);
    assert.equal(url.pathname, "/rest/v1/media_reactions");
    const from = Number(url.searchParams.get("offset") ?? 0);
    reads += 1;
    active += 1;
    peak = Math.max(peak, active);
    await new Promise((resolve) => setTimeout(resolve, 10));
    active -= 1;
    const length = Math.min(1_000, 2_101 - from);
    return Response.json(Array.from({ length }, (_, index) => ({
      tmdb_id: from + index + 1, media_type: "movie", reaction: "liked", created_at: "2026-01-01T00:00:00Z"
    })), { headers: { "content-range": `${from}-${from + length - 1}/2101` } });
  };
  try {
    const { fetchStoredReactions } = await vite.ssrLoadModule("/src/lib/reactions.ts");
    const [first, second] = await Promise.all([fetchStoredReactions("user-a"), fetchStoredReactions("user-a")]);
    assert.equal(reads, 3);
    assert.equal(peak, 2);
    assert.equal(first.length, 2_101);
    assert.deepEqual(first, second);
  } finally {
    globalThis.fetch = originalFetch;
    await vite.close();
  }
});

test("Buscar no monta su panel ni inicia sus efectos hasta abrirse por primera vez", () => {
  const hub = source("../src/components/DiscoveryHub.tsx");
  assert.match(hub, /lazy\(\(\) => import\("\.\/SearchPanel"\)/);
  assert.match(hub, /showingSearch \|\| hasOpenedSearch/);
  assert.match(hub, /if \(showingSearch\) setHasOpenedSearch\(true\)/);
});

test("el título actual se prepara antes de pedir vecinos y reproductor precargado", () => {
  const panel = source("../src/components/RecommendationPanel.tsx");
  assert.match(panel, /const hasShownInitialTitle = initialTitleScope === deckScope/);
  assert.match(panel, /hasShownInitialTitle\s*\? \[shownTrailerItem, upcomingTrailerItem, previousTrailerItem\]\s*: \[shownTrailerItem\]/);
  assert.match(panel, /entriesScope === deckScope && shownTrailerItem/);
  assert.match(panel, /setInitialTitleScope\(deckScope\)/);
  assert.match(panel, /upcomingTrailerItem && upcomingTrailerUrl/);
});

test("las vistas secundarias y las rutas especiales se descargan sólo al visitarse", () => {
  const app = source("../src/App.tsx");
  const entry = source("../src/main.tsx");
  for (const component of ["FeedPanel", "InboxPanel", "MutualPanel", "ProfilePanel"]) {
    assert.match(app, new RegExp(`lazy\\(\\(\\) => import\\("\\./components/${component}"\\)`));
  }
  for (const component of ["AdminPanelPage", "SharedMediaPage"]) {
    assert.match(entry, new RegExp(`lazy\\(\\(\\) => import\\("\\./components/${component}"\\)`));
  }
  assert.match(app, /<Suspense fallback=\{<LoadingState/);
});

test("la cola preparada restaura el primer título antes de hidratar vecinos", () => {
  const panel = source("../src/components/RecommendationPanel.tsx");
  assert.match(panel, /readPreparedDiscoveryQueue\(userId, progressScope\)/);
  assert.match(panel, /if \(currentKey && !pending\.some\(\(entry\) => entry\.key === currentKey\)\) return 0/);
  assert.match(panel, /if \(excluded\.has\(key\) \|\| visited\.has\(key\)\) continue/);
  assert.match(panel, /if \(!availability \|\| !passesFilters\(availability, filters\)\) continue/);
  assert.match(panel, /if \(cachedCount >= 8\)/);
  assert.match(panel, /setEntries\(\[\.\.\.cachedEntries\]\)/);
  assert.match(panel, /writePreparedDiscoveryQueue\(userId, progressScope, inputs\)/);
  assert.match(panel, /window\.addEventListener\("focus", refresh\)/);
  assert.match(panel, /fetchStoredReactions\(userId\)/);
  assert.match(panel, /fetchPreparedSocialSignals\(userId, cachedEntries\.map\(\(entry\) => entry\.item\)\)/);
  assert.match(panel, /const third = prepared\[2\]/);
  assert.match(panel, /loadRecommendationPayload\(third\)/);
  assert.match(panel, /if \(!hasShownInitialTitle\) return \(\) => \{ mounted = false; \}/);
  assert.match(panel, /hasShownInitialTitle && upcomingTrailerItem && upcomingTrailerUrl/);
  assert.match(panel, /markDiscoveryStartup\("cached_first_verified"\)/);
});

test("los scripts de Vercel no se solicitan desde la vista local", () => {
  const entry = source("../src/main.tsx");
  assert.match(entry, /isLocalPreview/);
  assert.match(entry, /!isLocalPreview \? <Analytics \/>/);
  assert.match(entry, /!isLocalPreview \? <SpeedInsights \/>/);
});
