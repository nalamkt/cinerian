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

test("Navidad conserva los títulos verificados ante un fallo parcial y separa película y serie con igual ID", async () => {
  const vite = await createServer({ envFile: false, define: { "import.meta.env.VITE_TMDB_API_KEY": JSON.stringify("fixture") }, server: { middlewareMode: true, hmr: false }, appType: "custom" });
  const previous = globalThis.fetch;
  try {
    const { searchTitlesPage } = await vite.ssrLoadModule("/src/lib/tmdb.ts");
    globalThis.fetch = async input => {
      const url = new URL(input);
      if (url.pathname.endsWith("/discover/tv") || url.pathname.endsWith("/movie/9/keywords")) return new Response(null, { status: 503 });
      if (url.pathname.endsWith("/tv/8/keywords")) return Response.json({ results: [] });
      if (url.pathname.endsWith("/search/multi")) return Response.json({ total_pages: 1, results: [
        { id: 8, title: "A", media_type: "movie" }, { id: 8, name: "B", media_type: "tv" }, { id: 9, title: "C", media_type: "movie" }
      ] });
      assert.equal(url.searchParams.get("with_keywords"), "207317");
      return Response.json({ total_pages: 2, results: [{ id: 8, title: "A" }] });
    };
    const first = await searchTitlesPage("", 1, undefined, true);
    assert.equal(first.incomplete, true);
    assert.equal(first.items.length, 1);
    const typed = await searchTitlesPage("texto", 1, undefined, true);
    assert.equal(typed.incomplete, true);
    assert.deepEqual(typed.items.map(item => item.title), ["A"]);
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
  test(`Modo Navidad, búsqueda, aviso y persistencia (${engine})`, { skip: !playwright }, async t => {
    const browser = await playwright[engine].launch({ headless: true });
    t.after(() => browser.close());
    const page = await visit(browser, 375, 812, "watching", "ok", { christmas: true });
    const open = () => page.getByRole("button", { name: /Abrir búsqueda global/ }).filter({ visible: true }).first().click();
    await open();
    const cards = page.locator(".search-panel__title-grid article");
    const banner = page.locator(".search-panel__christmas");
    await banner.getByText(/activado por defecto/).waitFor();
    await cards.nth(1).waitFor();
    assert.equal(await cards.count(), 2);
    await page.locator("#cinerian-global-search").fill("Prueba");
    await page.waitForResponse(response => response.url().includes("/keywords"));
    await cards.nth(1).waitFor();
    assert.equal(await cards.count(), 2);
    await banner.getByRole("button", { name: "Filtros" }).click();
    const checkbox = page.getByRole("checkbox", { name: "Modo Navidad" });
    assert.equal(await checkbox.isChecked(), true);
    await checkbox.uncheck();
    await banner.waitFor({ state: "detached" });
    await cards.nth(2).waitFor();
    await page.goto("http://localhost:4189/?view=watching");
    await open();
    await page.locator(".search-panel__advanced summary").click();
    assert.equal(await checkbox.isChecked(), false);
    await checkbox.check();
    await banner.waitFor();
  });
}
