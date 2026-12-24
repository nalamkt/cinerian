import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { createServer } from "vite";
import { visit } from "./dynamicInteractionHarness.js";

test("Navidad termina al comenzar el 3 de enero en Argentina", async () => {
  const vite = await createServer({ envFile: false, server: { middlewareMode: true, hmr: false }, appType: "custom" });
  try {
    const { christmasSeason } = await vite.ssrLoadModule("/src/hooks/useChristmas.ts");
    assert.equal(christmasSeason(Date.parse("2027-01-03T02:59:59Z")), true);
    assert.equal(christmasSeason(Date.parse("2027-01-03T03:00:00Z")), false);
  } finally { await vite.close(); }
});

test("Catálogo separado: keyword, plataformas, reacciones y datos parciales", async () => {
  const vite = await createServer({ envFile: false, define: { "import.meta.env.VITE_TMDB_API_KEY": JSON.stringify("fixture") }, server: { middlewareMode: true, hmr: false }, appType: "custom" });
  const previous = globalThis.fetch;
  try {
    const { christmasCatalog } = await vite.ssrLoadModule("/src/lib/christmasCatalog.ts");
    const { trailerProgressStorageKey } = await vite.ssrLoadModule("/src/lib/trailerProgress.ts");
    const normal = trailerProgressStorageKey("u", "all", [8]);
    assert.equal(normal, "cinerian:trailer-progress:v1:u:all:8");
    assert.notEqual(normal, trailerProgressStorageKey("u", "all", [8], [], [], true));
    const requests = [];
    globalThis.fetch = async input => {
      const url = new URL(input);
      requests.push(url);
      if (url.pathname.includes("/discover/")) {
        return Response.json({ total_pages: 1, results: [{ id: 8 }, { id: 9 }, { id: 10 }] });
      }
      const id = Number(url.pathname.split("/").pop());
      if (url.pathname.endsWith("/tv/10")) return Response.json({}, { status: 404 });
      return Response.json({ id, name: "Serie", title: "Película", original_language: "es", genres: [{ id: 18 }],
        "watch/providers": { results: { AR: { flatrate: [{ provider_id: id === 9 ? 119 : 8 }] } } } });
    };
    const load = christmasCatalog("qa", { contentType: "all", providerIds: [8], originalLanguages: ["es"], genreIds: [18], christmas: true });
    const result = await load(1, [{ mediaType: "movie", tmdbId: 8 }], ["movie-10"]);
    assert.equal(result.done, true);
    assert.deepEqual(result.entries.map(({ item }) => item.mediaType + item.id), ["tv8"]);
    const pages = requests.filter(url => url.pathname.includes("/discover/"));
    assert.equal(pages.length, 2);
    for (const url of pages) {
      assert.equal(url.searchParams.get("with_keywords"), "207317");
      assert.equal(url.searchParams.get("with_watch_providers"), "8");
      assert.equal(url.searchParams.has("vote_count.gte"), false);
    }
  } finally {
    globalThis.fetch = previous;
    await vite.close();
  }
});

let playwright;
try {
  playwright = createRequire(import.meta.url)(process.env.CINERIAN_QA_PLAYWRIGHT || "playwright");
} catch (error) {
  if (process.env.CINERIAN_QA_PLAYWRIGHT) throw error;
}
for (const engine of ["chromium", "webkit"]) {
  test(`Navidad solo en Descubrí, preferencias y vuelta al mazo habitual (${engine})`, { skip: !playwright }, async t => {
    const browser = await playwright[engine].launch({ headless: true });
    t.after(() => browser.close());
    const page = await visit(browser, 375, 812, "recommendations", "ok", { christmas: true });
    const notice = page.getByRole("dialog", { name: "Modo Navidad" });
    const toggle = page.getByRole("switch", { name: "Modo Navidad" });
    const apply = page.getByRole("button", { name: "Listo", exact: true });
    const title = page.locator(".discover-trailer__title-mobile").first();
    const filters = page.locator(".discover-filterbar__button").first();
    await notice.getByRole("button", { name: "Abrir filtros" }).click();
    assert.equal(await toggle.getAttribute("aria-checked"), "true");
    await apply.click();
    await title.filter({ hasText: /Navidad/ }).waitFor();
    await page.getByRole("button", { name: /Abrir búsqueda global/ }).filter({ visible: true }).first().click();
    await page.locator("#cinerian-global-search").fill("Prueba");
    await page.locator(".search-panel__title-grid article").nth(3).waitFor();
    assert.equal(await page.locator(".search-panel").getByText(/Modo Navidad/).count(), 0);
    await page.locator(".search-panel__close").click();
    await filters.click();
    await toggle.click();
    await apply.click();
    await title.filter({ hasNotText: /Navidad/ }).waitFor();
    const original = await title.innerText();
    await page.reload();
    await title.filter({ hasNotText: /Navidad/ }).waitFor();
    assert.equal(await notice.count(), 0);
    await filters.click();
    assert.equal(await toggle.getAttribute("aria-checked"), "false");
    await toggle.click();
    await apply.click();
    await title.filter({ hasText: /Navidad/ }).waitFor();
    await filters.click();
    await toggle.click();
    await apply.click();
    await title.filter({ hasNotText: /Navidad/ }).waitFor();
    assert.equal(await title.innerText(), original);
  });
}
