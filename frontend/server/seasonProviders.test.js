import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "vite";

const vite = await createServer({
  envFile: false, define: { "import.meta.env.VITE_TMDB_API_KEY": JSON.stringify("fixture-only") },
  server: { middlewareMode: true, hmr: false }, appType: "custom"
});
after(() => vite.close());
const { seasonOffers, seasonRanges, groupOffers, loadAvailability } = await vite.ssrLoadModule("/src/lib/seasonProviders.ts");
const today = "2026-12-26";
const providers = (...names) => ({ results: { AR: { flatrate: names.map(provider_name => ({ provider_name })) } } });

test("Universal+ directo requiere evidencia vigente para la serie, región y temporada exactas", () => {
  const data = providers("Universal+ Amazon Channel");
  const names = (id, season, date) => seasonOffers(id, "From", season, data, date).offers.map(o => o.name);
  for (const n of [1, 2, 3, 4]) assert.deepEqual(names(124364, n, today), ["Universal+", "Universal+ vía Amazon"]);
  assert.deepEqual(names(124364, 5, today), ["Universal+ vía Amazon"]);
  assert.deepEqual(names(999, 1, today), ["Universal+ vía Amazon"]);
  assert.deepEqual(names(124364, 1, "2027-01-25"), ["Universal+ vía Amazon"]);
  assert.equal(seasonOffers(124364, "From", 1, providers("Universal+"), today).offers.length, 1);
});

test("No se importan ofertas de EE.UU. ni se confunden canales, modalidades o temporadas discontinuas", () => {
  const data = providers("MUBI", "MUBI", "MUBI Amazon Channel", "MUBI Apple TV channel");
  data.results.AR.ads = [{ provider_name: "MUBI" }];
  data.results.US = { flatrate: [{ provider_name: "Netflix" }] };
  const groups = groupOffers([1, 3, 4].map(n => seasonOffers(1, "Serie", n, data, today)));
  assert.deepEqual(groups.map(g => [g.name, g.label]), [
    ["MUBI", ""], ["MUBI vía Amazon", ""], ["MUBI vía Apple TV", ""], ["MUBI", "Con anuncios"]
  ]);
  assert.equal(seasonRanges(groups[0].seasons), "T1, T3–T4");
  assert.equal(seasonOffers(1, "Serie", 1, { results: { US: data.results.US } }, today).offers.length, 0);
});

test("Una respuesta parcial no contamina el resto: reintento selectivo y caché por temporada", async t => {
  const urls = [];
  t.mock.method(globalThis, "fetch", async input => {
    const url = new URL(input);
    urls.push(url);
    return Response.json(url.pathname.endsWith("/tv/11")
      ? { "season/1/watch/providers": providers("Netflix"), "season/3/watch/providers": { results: {} } }
      : providers("MUBI"));
  });
  const [rows, [same]] = await Promise.all([
    loadAvailability(11, "Serie", [1, 2, 3], today), loadAvailability(11, "Serie", [1], today)
  ]);
  assert.equal(urls.length, 1);
  assert.equal(same.offers[0].name, "Netflix");
  assert.deepEqual(rows.map(r => r.failed), [false, true, false]);
  const retry = await loadAvailability(11, "Serie", [1, 2, 3], today);
  assert.equal(urls.length, 2);
  assert.equal(urls[1].pathname, "/3/tv/11/season/2/watch/providers");
  assert.deepEqual(retry.map(r => r.offers.map(o => o.name)), [["Netflix"], ["MUBI"], []]);
});

test("Los lotes están acotados, no se comparte caché entre series y se renueva a las seis horas", async t => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const calls = [];
  let active = 0, peak = 0;
  t.mock.method(globalThis, "fetch", async input => {
    const url = new URL(input);
    const paths = url.searchParams.get("append_to_response")?.split(",");
    calls.push(paths?.length ?? 1);
    peak = Math.max(peak, ++active);
    await new Promise(resolve => setTimeout(resolve, 5));
    active--;
    return Response.json(paths ? Object.fromEntries(paths.map(p => [p, providers("Netflix")])) : providers("Netflix"));
  });
  await Promise.all([21, 22, 23, 24].map(id => loadAvailability(id, "Serie", [1, 2, 3, 4, 5, 6, 7], today)));
  assert.equal(peak, 3);
  assert.equal(calls.length, 8);
  assert.equal(Math.max(...calls), 6);
  await loadAvailability(21, "Serie", [1], today);
  assert.equal(calls.length, 8);
  now += 6 * 3600 * 1000;
  await loadAvailability(21, "Serie", [1], today);
  assert.equal(calls.length, 9);
});
