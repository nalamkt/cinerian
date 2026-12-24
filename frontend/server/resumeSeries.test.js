import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom" });
after(() => vite.close());
const { findSeasonToResume, countReleasedUnwatched } = await vite.ssrLoadModule("/src/lib/resumeSeries.ts");
const { parseFeedReview } = await vite.ssrLoadModule("/src/lib/reviews.ts");

const today = "2026-12-23";
const season = (seasonNumber, airDate) => ({ seasonNumber, airDate, episodeCount: 8 });
const episodes = [
  { seasonNumber: 2, episodeNumber: 1, airDate: "2026-12-01" },
  { seasonNumber: 2, episodeNumber: 2, airDate: "2026-12-23" },
  { seasonNumber: 2, episodeNumber: 3, airDate: "2026-12-30" },
  { seasonNumber: 2, episodeNumber: 4, airDate: null },
  { seasonNumber: 2, episodeNumber: 5, airDate: "2026-12-99" },
  { seasonNumber: 2, episodeNumber: 0, airDate: "2026-12-02" },
  { seasonNumber: 0, episodeNumber: 1, airDate: "2026-12-02" }
];

test("una serie marcada como vista solo vuelve si se estrenó otra temporada después", () => {
  const seasons = [season(0, "2026-12-01"), season(1, "2025-12-01"), season(2, "2026-12-01"), season(3, "2027-01-02")];
  assert.equal(findSeasonToResume(seasons, [], "2026-11-14", today)?.seasonNumber, 2);
  assert.equal(findSeasonToResume(seasons, [], "2026-12-01", today), null);
  assert.equal(findSeasonToResume(seasons, [], null, today), null);
});

test("el progreso anterior identifica temporadas nuevas y no hace retroceder a una ya superada", () => {
  const seasons = [season(2, "2026-12-01"), season(3, null)];
  const prior = [{ seasonNumber: 1, episodeNumber: 8 }];
  assert.equal(findSeasonToResume(seasons, prior, null, today)?.seasonNumber, 2);
  assert.equal(findSeasonToResume(seasons, [...prior, { seasonNumber: 2, episodeNumber: 1 }], null, today)?.seasonNumber, 2);
  assert.equal(findSeasonToResume(seasons, [...prior, { seasonNumber: 3, episodeNumber: 1 }], null, today), null);
});

test("no sugiere si todos los episodios estrenados ya se marcaron; ignora futuros, faltantes y duplicados", () => {
  assert.equal(countReleasedUnwatched(2, [...episodes, episodes[0]], [], today), 2);
  const first = { seasonNumber: 2, episodeNumber: 1 };
  assert.equal(countReleasedUnwatched(2, episodes, [first], today), 1);
  assert.equal(countReleasedUnwatched(2, episodes, [first, { seasonNumber: 2, episodeNumber: 2 }], today), 0);
  assert.equal(countReleasedUnwatched(0, episodes, [], today), 0);
});

test("la conversación reconoce reseñas escritas actuales y anteriores sin convertir reacciones solas en publicaciones", () => {
  assert.deepEqual(parseFeedReview('Le encanto La serie y dijo: "Volvería a verla."'), { reaction: "superliked", quote: "Volvería a verla." });
  assert.deepEqual(parseFeedReview('Le gusto La serie, le dio 4/5 y dijo: "Buen final".'), { reaction: "liked", quote: "Buen final" });
  assert.equal(parseFeedReview("Le gusto La serie."), null);
});
