import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "vite";

const vite = await createServer({ envFile: false, define: {
  "import.meta.env.VITE_TMDB_API_KEY": JSON.stringify("test-key"),
  "import.meta.env.VITE_SUPABASE_URL": JSON.stringify(""),
  "import.meta.env.VITE_SUPABASE_ANON_KEY": JSON.stringify("")
}, server: { middlewareMode: true, hmr: false }, appType: "custom" });
after(() => vite.close());
const { NON_SOCIAL_MIX, RECOMMENDATION_ALGORITHM_VERSION, selectPersonalSeeds, orderNonSocialCandidates } =
  await vite.ssrLoadModule("/src/lib/discoveryAffinity.ts");

const reaction = (tmdbId, value, createdAt = "2026-01-01T00:00:00Z") => ({
  tmdbId, mediaType: "movie", reaction: value, createdAt
});
const item = (id, genre = "Drama", score = 7.5) => ({
  id, mediaType: "movie", title: `Película ${id}`, genres: [genre], score, voteCount: 500
});

test("semillas: entusiasmo, Watchlist y Viendo; descarte y swipe no enseñan gustos", () => {
  const history = [reaction(1, "superliked"), reaction(2, "liked"), reaction(3, "watchlist"),
    reaction(4, "ignored"), reaction(5, "disliked")];
  const watching = [{ tmdbId: 6, mediaType: "tv", addedAt: "2026-02-01T00:00:00Z" }];
  assert.deepEqual(selectPersonalSeeds(history, watching, 1), [
    { tmdbId: 1, mediaType: "movie", weight: 5 },
    { tmdbId: 2, mediaType: "movie", weight: 3 },
    { tmdbId: 6, mediaType: "tv", weight: 1.5 }
  ]);
  assert.ok(selectPersonalSeeds([reaction(1, "superliked"), reaction(7, "superliked", "2026-03-01T00:00:00Z")], [], 2)
    .some((seed) => seed.tmdbId === 7));
  assert.deepEqual(selectPersonalSeeds([reaction(4, "ignored"), reaction(5, "disliked")], [], 1), []);
  assert.equal(RECOMMENDATION_ALGORITHM_VERSION, 2);
  assert.deepEqual(NON_SOCIAL_MIX, { affinity: 0.7, exploration: 0.2, quality: 0.1 });
});

test("varias señales positivas superan una sola; dislike reduce afinidad sin excluir género", () => {
  const related = [
    { item: item(11, "Drama"), seedWeight: 5, kind: "recommendations" },
    { item: item(12, "Drama"), seedWeight: 3, kind: "recommendations" },
    { item: item(12, "Drama"), seedWeight: 3, kind: "similar" }
  ];
  const ordered = orderNonSocialCandidates(related, [], new Set(["drama"]), new Set(), new Set());
  assert.equal(ordered.items[0].id, 12);
  assert.equal(ordered.affinityByKey.get("movie-12"), 5.4);
  const negative = orderNonSocialCandidates(
    [{ item: item(21, "Drama"), seedWeight: 3, kind: "recommendations" },
      { item: item(22, "Comedia"), seedWeight: 3, kind: "recommendations" }],
    [], new Set(), new Set(["drama"]), new Set()
  );
  assert.equal(negative.items[0].id, 22);
  assert.ok(negative.items.some((entry) => entry.id === 21));
});

test("la mezcla cede lugares cuando faltan candidatos, deduplica y conserva exploración", () => {
  const related = [1, 2, 3, 4, 5, 6, 7].map((id) => ({ item: item(id), seedWeight: 3, kind: "recommendations" }));
  const catalog = [8, 9, 10, 11].map((id) => item(id, "Comedia", 8));
  const ordered = orderNonSocialCandidates(related, catalog, new Set(["drama"]), new Set(), new Set(["movie-3"]));
  assert.equal(ordered.items[0].id, 1);
  assert.ok(ordered.items.slice(0, 5).some((entry) => entry.id >= 8));
  assert.equal(ordered.items.length, 10);
  assert.equal(new Set(ordered.items.map((entry) => entry.id)).size, 10);
  assert.ok(!ordered.items.some((entry) => entry.id === 3));
  assert.deepEqual(orderNonSocialCandidates([], [item(44)], new Set(), new Set(), new Set()).items.map((entry) => entry.id), [44]);
  const fullMix = orderNonSocialCandidates(
    Array.from({ length: 20 }, (_, index) => ({ item: item(index + 100), seedWeight: 3, kind: "recommendations" })),
    Array.from({ length: 20 }, (_, index) => item(index + 200, "Comedia")),
    new Set(["drama"]), new Set(), new Set()
  ).items.slice(0, 10);
  assert.equal(fullMix.filter((entry) => entry.id < 200).length, 7);
});

test("la generación usa como máximo tres semillas y verifica idioma, género y proveedor reales", async () => {
  const originalFetch = globalThis.fetch;
  const relatedPaths = [];
  const catalogSorts = [];
  const requestedPaths = [];
  globalThis.fetch = async (input) => {
    const url = new URL(input);
    requestedPaths.push(url.pathname);
    if (url.pathname.includes("/recommendations") || url.pathname.includes("/similar")) {
      relatedPaths.push(url.pathname);
      const id = Number(url.pathname.split("/")[3]);
      return Response.json({ results: [{ id: 100 + id, title: `Título ${id}`, genre_ids: [18],
        original_language: "en", vote_average: 8, vote_count: 500, release_date: "2025-01-01",
        poster_path: "/poster.jpg", overview: "Sinopsis" }] });
    }
    if (url.pathname.includes("/discover/")) {
      catalogSorts.push(url.searchParams.get("sort_by"));
      return Response.json({ results: [{ id: 300 + Number(url.searchParams.get("page")), title: "Exploración",
        genre_ids: [18], original_language: "en", vote_average: 7, vote_count: 500, release_date: "2025-01-01",
        poster_path: "/poster.jpg", overview: "Sinopsis" }] });
    }
    const id = Number(url.pathname.split("/").pop());
    return Response.json({ id, title: `Título ${id}`, genres: [{ id: 18, name: "Drama" }],
      original_language: id === 102 ? "fr" : "en", vote_average: 8, vote_count: 500,
      release_date: "2025-01-01", "watch/providers": { results: { AR: { flatrate: [{ provider_id: 8 }] } } } });
  };
  try {
    const { fetchSocialRecommendations } = await vite.ssrLoadModule("/src/lib/recommendations.ts");
    const filters = { providerIds: [8], contentType: "movie", genreIds: [18], originalLanguages: ["en"] };
    const rows = await fetchSocialRecommendations("alice", 1, 3, filters,
      [reaction(1, "superliked"), reaction(2, "liked"), reaction(9, "ignored")], ["movie-101"], undefined,
      [{ tmdbId: 3, mediaType: "tv", addedAt: "2026-02-01T00:00:00Z" }]);
    assert.equal(relatedPaths.length, 3, JSON.stringify(requestedPaths));
    assert.ok(relatedPaths.some((path) => path.endsWith("/similar")));
    assert.ok(catalogSorts.every((sort) => sort === "popularity.desc"));
    assert.equal(rows.length, 3, JSON.stringify({ requestedPaths, rows }));
    assert.ok(rows.every((entry) => entry.rank === null && entry.item.id !== 102 && entry.item.id !== 101));
  } finally {
    globalThis.fetch = originalFetch;
  }
});
