import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { visit } from "./dynamicInteractionHarness.js";

const require = createRequire(import.meta.url);
let playwright;
try {
  playwright = require(process.env.CINERIAN_QA_PLAYWRIGHT || "playwright");
} catch (error) {
  if (process.env.CINERIAN_QA_PLAYWRIGHT) throw error;
}
const show = (element) => element.waitFor({ state: "visible" });
const button = (scope, name) => scope.getByRole("button", { name, exact: true }).filter({ visible: true }).first();

for (const engine of ["chromium", "webkit"]) {
  test(`Salir por el dock sin cerrar Buscar no superpone resultados (${engine})`, { skip: !playwright }, async (t) => {
    const browser = await playwright[engine].launch({ headless: true });
    t.after(() => browser.close());
    const page = await visit(browser, 390, 844, "watching");
    await button(page, "Abrir búsqueda global").click();
    await page.locator("#cinerian-global-search").fill("leotorres");
    await show(page.locator(".profile-search-card").first());
    await page.locator("#cinerian-global-search").blur();
    await button(page, "Descubrí").click();
    await show(page.locator(".discover-hub__deck").first());
    assert.equal(await page.locator(".search-panel:visible").count(), 0);
    await button(page, "Abrir búsqueda global").click();
    await show(page.locator("#cinerian-global-search"));
  });

  test(`Progreso y comentarios del perfil (${engine})`, { skip: !playwright }, async (t) => {
    const browser = await playwright[engine].launch({ headless: true });
    t.after(() => browser.close());
    const page = await visit(browser, 390, 844, "watching", "ok", { progress: true, titleConversation: true, notice: true });
    const progress = page.locator(".continue-watching");
    const toggle = page.locator(".watching-progress summary");
    await show(toggle);
    assert.equal(await progress.count(), 0);
    await toggle.click();
    await show(progress.getByText(/Te quedaste en T2E06/));
    page.qa.fail["POST episode_watched"] = 500;
    await progress.getByRole("button", { name: /Marcar T2E07/ }).click();
    await show(progress.getByRole("alert"));
    delete page.qa.fail["POST episode_watched"];
    await progress.getByRole("button", { name: /Marcar T2E07/ }).click();
    await progress.getByRole("button", { name: /Marcar T2E08/ }).click();
    await show(progress.getByText("No tenés episodios pendientes."));
    await toggle.click();
    await progress.waitFor({ state: "detached" });
    await page.goto("http://localhost:4189/?view=user");
    await page.locator('[data-profile-tab="comments"]').first().click();
    const activity = page.locator(".profile-comments");
    await show(activity.getByText("Contiene spoilers"));
    assert.doesNotMatch(await activity.innerText(), /Secreto del final/);
    await activity.getByText("Mi charla").click();
    await show(page.locator(".media-modal__review-card:focus"));
  });

  test(`Viendo oculta pendientes sin plataforma local sin borrar el progreso ni la serie (${engine})`, { skip: !playwright }, async (t) => {
    const browser = await playwright[engine].launch({ headless: true });
    t.after(() => browser.close());
    const page = await visit(browser, 375, 812, "watching", "ok", {
      progress: true, resumeSeries: true, unlistedSeasons: ["41:2", "15:2"]
    });
    await page.locator(".watching-progress > summary").click();
    const progress = page.locator(".continue-watching");
    await show(progress.getByText(/Tu progreso sigue guardado/));
    assert.equal(await progress.locator("article").count(), 0);
    await show(button(page.locator(".profile-watching-card").filter({ hasText: "Horizonte" }), "Horizonte"));
    const suggestions = page.locator(".resume-series--suggestions");
    await suggestions.locator("summary").click();
    await show(suggestions.getByText("Otro día"));
    assert.equal(await suggestions.locator("li").count(), 1);
    assert.ok(page.qa.providerRequests.some(r => r.show === 15 && r.seasons.includes(2)));
    assert.equal(page.qa.writes.some(w => /episode_watched|profiles/.test(w.tag)), false);
  });

  test(`Viendo permite reintentar una consulta de plataformas fallida (${engine})`, { skip: !playwright }, async (t) => {
    const browser = await playwright[engine].launch({ headless: true });
    t.after(() => browser.close());
    const page = await visit(browser, 375, 812, "watching", "ok", { progress: true });
    page.qa.fail["providers:41"] = 403;
    await page.reload();
    await page.locator(".watching-progress > summary").click();
    const progress = page.locator(".continue-watching");
    await show(progress.getByText(/No pudimos verificar algunas plataformas/));
    assert.equal(await progress.locator("article").count(), 0);
    delete page.qa.fail["providers:41"];
    await button(progress, "Reintentar").click();
    await show(progress.getByRole("button", { name: /Marcar T2E07/ }));
  });

  test(`Viendo: descartes, metadatos parciales y pérdida de conexión tras guardar (${engine})`, { skip: !playwright }, async (t) => {
    const browser = await playwright[engine].launch({ headless: true });
    t.after(() => browser.close());
    const page = await visit(browser, 375, 812, "watching", "ok", { progress: true, partialProgress: true });
    await page.locator(".watching-progress summary").click();
    const progress = page.locator(".continue-watching");
    const next = progress.getByRole("button", { name: /Marcar T2E07/ });
    await show(next);
    assert.equal(await page.locator(".profile-watching-card").count(), 2);
    assert.equal(await progress.locator("article").count(), 1);
    assert.equal(await progress.getByText("Reintentar").count(), 0);
    assert.equal(page.qa.unwantedSeason, undefined);
    page.qa.fail["GET episode_watched"] = 503;
    await next.click();
    // PostgREST retries GET 503 automatically before exposing the failure.
    await progress.getByText("Reintentar").waitFor({ state: "visible", timeout: 13000 });
    assert.equal(await progress.locator("article").count(), 0);
    delete page.qa.fail["GET episode_watched"];
    await progress.getByText("Reintentar").click();
    await show(progress.getByRole("button", { name: /Marcar T2E08/ }));
    assert.equal(page.qa.writes.filter(w => w.tag === "POST episode_watched").length, 1);
  });

  test(`Historial conserva perfiles, talentos y búsquedas anteriores (${engine})`, { skip: !playwright }, async (t) => {
    const browser = await playwright[engine].launch({ headless: true });
    t.after(() => browser.close());
    const page = await visit(browser, 390, 844, "watching", "ok", { enrichEpisode: true });
    const open = () => page.getByRole("button", { name: /Abrir búsqueda global/ }).filter({ visible: true }).first().click();
    const input = page.locator("#cinerian-global-search");
    const history = page.locator(".search-panel__recents");
    await page.evaluate(() => localStorage.setItem("cinerian:recent-searches:00000000-0000-4000-8000-000000000001", '["Anterior"]'));
    await open();
    await show(button(history, "Anterior"));
    await input.fill("Juana");
    await page.locator(".talent-search-card").first().click();
    await show(page.locator(".talent-modal__credit").first());
    await button(page, "Volver").click();
    await input.fill("leotorres");
    await page.locator(".profile-search-card").filter({ hasText: "@leotorres" }).click();
    await page.goto("http://localhost:4189/?view=watching");
    await open();
    await show(history.getByText("Usuario de Cinerian"));
    await show(history.getByText("Actor / Actriz"));
    await history.locator(".search-panel__recent-choice").filter({ hasText: "Juana Prueba" }).click();
    await show(page.locator(".talent-modal__credit").first());
    await button(page, "Volver").click();
    await history.locator(".search-panel__recent-choice").filter({ hasText: "@leotorres" }).click();
    await page.waitForURL(/leotorres/);
  });

  test(`Temporadas vistas sin desplegar e historial privado de búsqueda (${engine})`, { skip: !playwright }, async (t) => {
    const browser = await playwright[engine].launch({ headless: true });
    t.after(() => browser.close());
    const page = await visit(browser, 390, 844, "watching", "ok", { completedSeasons: true });
    const requested = [];
    page.on("request", (req) => requested.push(new URL(req.url()).pathname));
    await button(page, "Horizonte").click();
    const checks = page.locator(".media-modal__season-watched.is-active");
    await show(checks.nth(1));
    assert.equal(await page.locator(".media-modal__season.is-expanded").count(), 0);
    assert.equal(requested.includes("/3/tv/41/season/2"), false);
    await checks.nth(1).click();
    await show(button(page, "Marcar temporada como vista"));
    assert.equal(await checks.count(), 1);
    await button(page, "Volver").click();

    await page.evaluate(() => localStorage.setItem("cinerian:recent-searches:otro", '["Otra cuenta"]'));
    const openSearch = () => page.getByRole("button", { name: /Abrir búsqueda global/ }).filter({ visible: true }).first().click();
    await openSearch();
    const input = page.locator("#cinerian-global-search");
    await input.fill("Horizonte");
    await page.waitForFunction(() => Object.keys(localStorage).some((key) =>
      key.startsWith("cinerian:recent-searches:") && localStorage.getItem(key).includes("Horizonte")));
    await page.reload();
    await openSearch();
    const history = page.locator(".search-panel__recents");
    await show(history);
    assert.equal(await history.getByText("Otra cuenta").count(), 0);
    assert.ok((await history.boundingBox()).y >= (await input.boundingBox()).y + (await input.boundingBox()).height);
    await button(history, "Horizonte").click();
    await page.waitForFunction(() => document.querySelector("#cinerian-global-search").value === "Horizonte");
    await button(page, "Borrar búsqueda").click();
    await button(history, "Eliminar Horizonte").click();
    await history.waitFor({ state: "detached" });
  });

  test(`Aviso abre la respuesta dentro de la charla sin revelar spoilers (${engine})`, { skip: !playwright }, async (t) => {
    const browser = await playwright[engine].launch({ headless: true });
    t.after(() => browser.close());
    const page = await visit(browser, 390, 844, "inbox&notice=00000000-0000-4000-8000-000000000005", "ok", { titleConversation: true, notice: true, oldNotice: engine === "webkit" });
    const thread = page.locator(".title-conversation__replies li");
    await show(thread);
    assert.equal(await page.getByText("Secreto del final").count(), 0);
    await button(thread, "Contiene spoilers · Mostrar").click();
    await show(thread.getByText("Secreto del final"));
    await button(thread, "Responder").click();
    await page.getByRole("textbox", { name: /Respuesta a/ }).fill("@leotorres, mi respuesta directa. correo@ejemplo.com (@leo.dos).");
    await button(page, "Publicar respuesta").click();
    const replies = page.locator(".title-conversation__replies");
    await show(replies.getByRole("link", { name: "Ver perfil de @leotorres" }));
    assert.deepEqual(await replies.getByRole("link").allTextContents(), ["@leotorres", "@leo.dos"]);
    assert.equal(page.qa.titleReplies.at(-1).reply_to_comment_id, page.qa.titleReplies[0].id);
    assert.equal(page.qa.writes.filter(({ tag }) => tag === "POST feed_post_comment_notifications").length, 0);
    await button(page, "Volver").click();
    await show(page.getByPlaceholder("Buscar conversaciones"));
    assert.equal(await page.locator(".inbox-shell").getByText(/^(Comentarios|Conversaciones)$/).count(), 0);
    assert.equal(await page.getByPlaceholder("Buscar comentarios").count(), 0);
  });

  test(`Menciones por @usuario en la ficha (${engine})`, { skip: !playwright }, async (t) => {
    const browser = await playwright[engine].launch({ headless: true });
    t.after(() => browser.close());
    const page = await visit(browser, 390, 844, "watching", "ok", { titleConversation: true });
    await button(page, "Horizonte").click();
    await button(page, "Iniciar una charla").click();
    const topic = page.getByRole("textbox", { name: /Qué querés conversar/ });
    await topic.fill("Hola @leo");
    await show(page.getByRole("group", { name: "Mencionar a alguien" }));
    assert.equal(await page.locator(".title-conversation__mentions").getByText("@ana").count(), 0);
    await page.getByRole("button", { name: /@leotorres Leo Torres/ }).click();
    assert.equal(await topic.inputValue(), "Hola @leotorres ");
    await button(page, "Publicar charla").click();
    await show(page.getByText("Charla publicada."));
    assert.equal(page.qa.titlePosts[0].body, "Hola @leotorres");
    const mention = page.getByRole("link", { name: "Ver perfil de @leotorres" });
    await show(mention);
    assert.equal(await mention.evaluate(link => getComputedStyle(link).color), "rgb(252, 195, 95)");
    const historyLength = await page.evaluate(() => history.length);
    await mention.click();
    await page.waitForURL("**/u/leotorres");
    await show(page.locator(".profile-page-shell .profile-handle").filter({ hasText: "@leotorres" }));
    assert.equal(await page.locator(".media-modal__panel:visible").count(), 0);
    assert.equal(await page.evaluate(() => history.length), historyLength);
  });

  test(`Una mención desde Actividad abre la charla sin exponer el spoiler (${engine})`, { skip: !playwright }, async t => {
    const browser = await playwright[engine].launch({ headless: true });
    t.after(() => browser.close());
    const page = await visit(browser, 390, 844, "watching", "ok", { titleConversation: true, notice: true, mention: true });
    await page.getByRole("button", { name: /Abrir actividad/ }).click();
    const event = page.getByRole("button", { name: /te mencionó en una conversación/ });
    await show(event);
    assert.doesNotMatch(await event.innerText(), /Hola @ana/);
    await event.click();
    const conversation = page.getByRole("region", { name: "Conversación" });
    await show(conversation);
    const link = conversation.getByRole("link", { name: "Ver perfil de @ana" });
    assert.equal(await link.count(), 0);
    await button(conversation, "Contiene spoilers · Mostrar").click();
    await show(link);
  });

  test(`Dock al ras al cargar Descubrí y al regresar de Buscar (${engine})`, { skip: !playwright }, async t => {
    const browser = await playwright[engine].launch({ headless: true });
    t.after(() => browser.close());
    const page = await visit(browser, 402, 874, "recommendations", "ok", { delay: 0, sbDelay: 180 });
    const dock = page.locator(".dock");
    await show(page.locator(".discover-loading-gate"));
    assert.equal(await dock.isVisible(), false);
    const check = async () => {
      await show(dock);
      const offsets = await dock.evaluate(async nav => {
        const samples = [];
        for (let i = 0; i < 12; i++) {
          await new Promise(requestAnimationFrame);
          samples.push(innerHeight - nav.getBoundingClientRect().bottom);
        }
        return samples;
      });
      assert.ok(offsets.every(value => Math.abs(value) < 1), JSON.stringify(offsets));
    };
    await check();
    await button(page, "Abrir búsqueda global").click();
    await page.locator("#cinerian-global-search").fill("hola");
    await button(page, "Cerrar").click();
    await check();
  });

  test(`Compartir episodio sin votos: cancelar o copiar el enlace (${engine})`, { skip: !playwright }, async (t) => {
    const browser = await playwright[engine].launch({ headless: true });
    t.after(() => browser.close());
    const page = await visit(browser, 375, 812, "/share/tv/41-horizonte?season=6&episode=6");
    const episode = page.getByRole("dialog", { name: "Detalle del episodio" });
    await show(episode.getByText("Una historia de aventuras."));
    assert.equal(await episode.locator(".episode-modal__rating").count(), 0);
    await page.evaluate(() => {
      Object.defineProperty(navigator, "share", {
        configurable: true, value: async () => { throw new DOMException("Cancelado", "AbortError"); }
      });
      Object.defineProperty(navigator, "clipboard", {
        value: { writeText: async (url) => { window.copiedEpisode = url; } }
      });
    });
    await button(episode, "Compartir").click();
    assert.equal(await page.evaluate(() => window.copiedEpisode), undefined);
    assert.equal(await episode.getByText("Enlace copiado").count(), 0);
    await page.evaluate(() => Object.defineProperty(navigator, "share", { value: undefined }));
    await button(episode, "Compartir").click();
    await show(episode.getByText("Enlace copiado"));
    assert.match(await page.evaluate(() => window.copiedEpisode), /season=6&episode=6$/);
  });

  test(`Plataformas por temporada en Viendo, ficha y episodios (${engine})`, { skip: !playwright }, async (t) => {
    const browser = await playwright[engine].launch({ headless: true });
    t.after(() => browser.close());
    const page = await visit(browser, 375, 812, "watching", "ok", { progress: true });
    const card = page.locator(".profile-watching-card").filter({ hasText: "Horizonte" });
    await card.scrollIntoViewIfNeeded();
    const available = card.getByRole("group", { name: "Dónde ver · T2" });
    await show(available.getByText("Universal+ vía Amazon"));
    assert.doesNotMatch(await available.innerText(), /Netflix|Prime Video/);
    await page.locator(".watching-progress summary").first().click();
    const progress = page.locator(".continue-watching article").filter({ hasText: "Horizonte" });
    await progress.scrollIntoViewIfNeeded();
    await show(progress.getByText("Universal+ vía Amazon"));
    assert.doesNotMatch(await progress.innerText(), /Netflix/);
    page.qa.rx.set("tv:41", {
      user_id: "00000000-0000-4000-8000-000000000002", tmdb_id: 41, media_type: "tv",
      reaction: "liked", created_at: "2026-01-01T12:00:00Z"
    });
    await button(card, "Horizonte").click();
    const hero = page.locator(".media-modal__hero:visible").last();
    const shortcut = hero.getByRole("button", { name: /Dónde ver por temporada: Netflix, Universal\+ vía Amazon, Mercado Play/ });
    await show(shortcut);
    assert.doesNotMatch(await hero.innerText(), /T1|T2|JustWatch|Otras opciones|Sin datos/);
    assert.equal(await shortcut.locator("img").count(), 2);
    await show(page.getByText("Reacciones cinerianas", { exact: true }));
    await show(page.getByRole("region", { name: "Conversación" }));
    await shortcut.click();
    const summary = page.getByRole("group", { name: "Dónde ver por temporada" });
    assert.ok(await summary.evaluate(el => {
      const section = el.parentElement;
      return document.activeElement === el && section.previousElementSibling.matches(".media-modal__section--social") &&
        section.nextElementSibling.matches(".title-conversation") &&
        el.getBoundingClientRect().top >= el.closest(".media-modal").querySelector(".media-modal__back").getBoundingClientRect().bottom;
    }));
    await show(summary.getByRole("link", { name: "Netflix T1", exact: true }));
    const channel = summary.getByRole("link", { name: "Universal+ vía Amazon T1–T2", exact: true });
    assert.match(await channel.getAttribute("href"), /primevideo\.com/);
    await summary.locator("summary").click();
    await show(summary.getByText("Mercado Play · Con anuncios"));
    const panel = page.locator(".media-modal__panel:visible").last();
    await panel.locator(".media-modal__season-main").first().click();
    await show(panel.locator(".media-modal__episodes").getByText("Netflix"));
    await panel.locator(".media-modal__episode").first().click();
    const episode = page.getByRole("dialog", { name: "Detalle del episodio" });
    await show(episode.getByText("Netflix"));
    assert.deepEqual(page.qa.providerRequests.filter(r => r.show === 41).map(r => r.seasons), [[2], [1]]);
    assert.equal(await page.locator(".season-offers").evaluateAll(rows => rows.some(row => row.scrollWidth > row.clientWidth + 1)), false);
  });

  test(`Ficha de episodio y regreso por capas desde un crédito (${engine})`, { skip: !playwright }, async (t) => {
    const browser = await playwright[engine].launch({ headless: true });
    t.after(() => browser.close());
    const page = await visit(browser, 390, 844, "watching", "ok", { enrichEpisode: true });
    await button(page, "Horizonte").click();
    await page.locator("button.media-modal__next-episode").click();
    const episode = page.getByRole("dialog", { name: "Detalle del episodio" });
    await show(episode.getByText("Un regreso inesperado."));
    const cast = episode.getByRole("region", { name: "Reparto" });
    await show(cast.getByText("Eva Prueba"));
    await show(cast.getByText("Rosa"));
    await show(cast.locator('img[src$="/actor.jpg"]'));
    await show(episode.getByRole("region", { name: "Datos técnicos" }).getByText("Inés Prueba"));
    await show(episode.getByText("TMDB · 15 votos"));
    await show(episode.getByText("8.1"));
    await page.evaluate(() => Object.defineProperty(navigator, "share", {
      configurable: true, value: async ({ url }) => { window.sharedEpisode = url; }
    }));
    await button(episode, "Compartir").click();
    const shared = new URL(await page.evaluate(() => window.sharedEpisode));
    assert.match(shared.pathname, /^\/share\/tv\/41-/);
    const code = await episode.locator("h2").textContent();
    assert.ok(code.startsWith(shared.searchParams.get("season") + "x" + shared.searchParams.get("episode").padStart(2, "0")));
    const landing = await visit(browser, 320, 740, shared.pathname + shared.search, "ok", { enrichEpisode: true });
    const linked = landing.getByRole("dialog", { name: "Detalle del episodio" });
    await show(linked.getByText(code, { exact: true }));
    assert.equal(await linked.evaluate((el) => el.scrollWidth > el.clientWidth), false);
    await landing.close();
    await button(episode, "Cerrar").click();
    await page.locator(".media-modal__cast-card").first().click();
    await page.locator(".talent-modal__credit").first().click();
    await button(page, "Volver").click();
    await show(page.locator(".talent-modal__credit").first());
    await button(page.locator(".media-modal__backdrop--talent"), "Volver").click();
    await show(page.getByRole("heading", { name: "Horizonte", exact: true }));
    await button(page, "Volver").click();
    await page.getByRole("button", { name: /Abrir búsqueda global/ }).filter({ visible: true }).first().click();
    await page.getByPlaceholder(/Películas, series/).filter({ visible: true }).first().fill("Juana Prueba");
    await page.locator(".talent-search-card").first().click();
    await page.locator(".talent-modal__credit").first().click();
    await button(page, "Volver").click();
    await show(page.locator(".talent-modal__credit").first());
  });

  test(`Viendo muestra el titulo sin capsula y un degradado sobre todo el poster (${engine})`, { skip: !playwright }, async (t) => {
    const browser = await playwright[engine].launch({ headless: true });
    t.after(() => browser.close());
    const page = await visit(browser, 320, 740, "watching");
    const card = page.locator(".profile-watching-card").filter({ hasText: "Horizonte" });
    const poster = button(card, "Ver detalles de Horizonte");
    await show(poster);

    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      const styles = await card.evaluate((element) => {
        const title = getComputedStyle(element.querySelector(".profile-watching__title"));
        const cover = element.querySelector(".profile-watching__poster");
        const caption = cover.querySelector(".profile-watching__poster-caption");
        const gradient = getComputedStyle(caption);
        const rect = cover.getBoundingClientRect();
        const overlay = caption.getBoundingClientRect();
        return {
          titleFill: title.backgroundColor,
          titleBorder: title.borderTopWidth,
          gradient: gradient.backgroundImage,
          captionDisplay: gradient.display,
          posterFilled: ["top", "right", "bottom", "left"].every((edge) => Math.abs(rect[edge] - overlay[edge]) < 1),
          hasOverflow: document.documentElement.scrollWidth > innerWidth
        };
      });
      assert.match(styles.titleFill, /^(transparent|rgba\(0, 0, 0, 0\))$/);
      assert.equal(styles.titleBorder, "0px");
      assert.match(styles.gradient, /^linear-gradient\(/);
      assert.match(styles.gradient, /(?:transparent|rgba\(0, 0, 0, 0\)) 0%/);
      assert.match(styles.gradient, /rgba\(0, 0, 0, 0\.88\) 100%/);
      assert.equal(styles.captionDisplay, "grid");
      assert.equal(styles.posterFilled, true);
      assert.equal(styles.hasOverflow, false);
    }
    await poster.press("Enter");
    await show(page.locator(".media-modal__panel:visible").getByRole("heading", { name: "Horizonte", exact: true }));
  });

  test(`Viendo actualiza sin reiniciar y difiere sus sugerencias (${engine})`, { skip: !playwright }, async (t) => {
    const browser = await playwright[engine].launch({ headless: true });
    t.after(() => browser.close());
    const page = await visit(browser, 320, 740, "recommendations", "ok", { resumeSeries: true, watchingDetailsFailure: true });
    await show(page.locator(".discover-title:visible").first());
    assert.equal(page.paths.has("episode_watched"), false);
    assert.equal(page.paths.has("feed_posts"), false);
    assert.equal(await page.evaluate(() => performance.getEntriesByType("resource")
      .some(({ name }) => /(?:ResumeSeries|TitleConversation|SeasonProviderList)-/.test(name))), false);
    assert.deepEqual(page.qa.providerRequests, []);
    await button(page, "Viendo").click();
    const suggestions = page.locator(".resume-series--suggestions");
    await show(suggestions.locator("summary").filter({ hasText: /· 2/ }));
    assert.equal(await suggestions.evaluate((element) => element.open), false);
    await suggestions.locator("summary").click();
    assert.equal(await suggestions.getByText("La isla", { exact: true }).count(), 0);
    assert.equal(await suggestions.getByText("1 episodio pendiente").count(), 2);

    const hidden = suggestions.locator("li").filter({ hasText: "Verano" });
    await button(hidden, "Eliminar sugerencia").click();
    await hidden.waitFor({ state: "detached" });
    await page.reload();
    await show(suggestions.locator("summary").filter({ hasText: /· 1/ }));
    await suggestions.locator("summary").click();
    assert.equal(await hidden.count(), 0);

    const candidate = suggestions.locator("li").filter({ hasText: "Otro día" });
    await button(candidate, "Agregar a Viendo").click();
    await show(page.locator(".profile-watching-card").filter({ hasText: "Otro día" }));
    await candidate.waitFor({ state: "detached" });
    assert.equal(page.qa.profile.current_watching.find((entry) => entry.tmdbId === 21).title, "Otro día");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  });

  test(`un alta confirmada sigue visible aunque falle el detalle de TMDB (${engine})`, { skip: !playwright }, async (t) => {
    const browser = await playwright[engine].launch({ headless: true });
    t.after(() => browser.close());
    const page = await visit(browser, 390, 844, "watching", "ok", { watchingDetailsFailure: true });
    await button(page, "Agregar serie").click();
    await page.getByPlaceholder(/Buscá una serie/).fill("NuevaQA");
    await show(page.getByAltText("Resultado NuevaQA"));
    await button(page, "Agregar").click();
    const card = page.locator(".profile-watching-card").filter({ hasText: "Resultado NuevaQA" });
    await show(card);
    await show(page.locator(".profile-watching-card").filter({ hasText: "Horizonte" }));
    assert.equal(page.qa.profile.current_watching.find((entry) => entry.tmdbId === 201).title, "Resultado NuevaQA");
  });

  test(`alta desde una ficha abierta por búsqueda actualiza Viendo en la misma sesión (${engine})`, { skip: !playwright }, async (t) => {
    const browser = await playwright[engine].launch({ headless: true });
    t.after(() => browser.close());
    const page = await visit(browser, 390, 844, "watching");
    await page.getByRole("button", { name: /Abrir búsqueda global/ }).filter({ visible: true }).first().click();
    await page.getByPlaceholder(/Películas, series/).filter({ visible: true }).first().fill("NuevaQA");
    await button(page, "Ver detalles de Resultado NuevaQA").click();
    const detail = page.locator(".media-modal__panel:visible").last();
    await button(detail, "Agregar a Viendo").click();
    await show(detail.getByText("En tu lista Viendo", { exact: true }));
    await detail.getByRole("button", { name: /Cerrar|Volver/ }).filter({ visible: true }).first().click();
    await button(page, "Viendo").click();
    await show(page.locator(".profile-watching-card").filter({ hasText: "Otro día" }));
    assert.ok(page.qa.profile.current_watching.some((entry) => entry.tmdbId === 201));
  });

  test(`La reseña y la reacción son independientes (${engine})`, { skip: !playwright }, async (t) => {
    const browser = await playwright[engine].launch({ headless: true });
    t.after(() => browser.close());
    const page = await visit(browser, 390, 844, "watching", "ok", { titleConversation: true });
    const qa = page.qa;
    const user_id = "00000000-0000-4000-8000-000000000001";
    const title = { user_id, media_type: "tv", tmdb_id: 41 };
    for (const [day, text] of [[2, "Más reciente"], [1, "Más antigua"]]) {
      qa.titlePosts.push({
        ...title, id: crypto.randomUUID(), post_type: "rating", created_at: `2025-01-0${day}T12:00:00Z`,
        body: `Le gusto Horizonte y dijo: "${text}"`,
      });
    }
    await button(page, "Horizonte").click();
    const conversation = page.getByRole("region", { name: "Conversación" });
    const old = conversation.getByRole("article").filter({ hasText: "Más antigua" });
    await show(old);
    const detail = page.locator(".media-modal__panel:visible").last();
    await button(detail, "Ya la vi").click();
    const modal = page.locator("dialog:modal.review-modal__backdrop");
    await button(modal, "Me encantó").click();
    await button(modal, "Guardar").click();
    await show(button(detail, "Me encantó"));
    assert.equal(qa.writes.some(({ tag }) => tag.endsWith(" feed_posts")), false);
    const reaction = structuredClone(qa.rx.get("tv:41"));
    assert.equal(reaction.reaction, "superliked");
    const writesBefore = qa.writes.length;

    await show(button(old, "Eliminar reseña"));
    assert.equal(await conversation.getByRole("button", { name: "Eliminar reseña" }).count(), 2);
    await show(conversation.getByText("El principio fue lo mejor."));
    await button(old, "Eliminar reseña").click();
    await show(old.getByText(/Tu valoración y «Ya la vi» se conservan/));
    await button(old, "Cancelar").click();
    assert.equal(qa.writes.length, writesBefore);
    qa.denyReviewRemoval = true;
    await button(old, "Eliminar reseña").click();
    await button(old, "Confirmar eliminación").click();
    await show(old.getByText("No pudimos eliminar la publicación."));
    qa.denyReviewRemoval = false;
    await button(old, "Confirmar eliminación").click();
    await show(conversation.getByText("Reseña eliminada."));
    await show(conversation.getByText("Más reciente"));
    await show(button(detail, "Me encantó"));
    assert.equal(await old.count(), 0);
    assert.equal(qa.titlePosts.length, 1);
    assert.deepEqual(qa.rx.get("tv:41"), reaction);
    assert.equal(qa.writes.slice(writesBefore).some(({ tag }) => tag.endsWith(" media_reactions")), false);

    await button(detail, "Me encantó").click();
    await show(button(detail, "Ya la vi"));
    assert.equal(qa.rx.has("tv:41"), false);
    assert.equal(qa.titlePosts.length, 1);
    await show(conversation.getByText("Más reciente"));
  });

  test(`Un fallo al publicar la reseña no revierte la valoración (${engine})`, { skip: !playwright }, async (t) => {
    const browser = await playwright[engine].launch({ headless: true });
    t.after(() => browser.close());
    const page = await visit(browser, 390, 844, "watching", "ok", { titleConversation: true });
    await button(page, "Horizonte").click();
    const detail = page.locator(".media-modal__panel:visible").last();
    await button(detail, "Ya la vi").click();
    const modal = page.locator("dialog:modal.review-modal__backdrop");
    await button(modal, "Me gustó").click();
    await button(modal, "Agregar un comentario").click();
    await modal.getByRole("textbox").fill("Mi comentario.");
    page.qa.fail["POST feed_posts"] = 500;
    await button(modal, "Publicar reseña").click();
    await show(detail.getByText(/Se guardó tu valoración, pero/));
    await show(button(detail, "Me gustó"));
    assert.equal(page.qa.rx.get("tv:41").reaction, "liked");
    assert.equal(page.qa.titlePosts.length, 0);
  });

  test(`la ficha abre hilos solo bajo demanda y oculta spoilers (${engine})`, { skip: !playwright }, async (t) => {
    const browser = await playwright[engine].launch({ headless: true });
    t.after(() => browser.close());
    const page = await visit(browser, 390, 844, "watching", "ok", { titleConversation: true });
    await button(page, "Horizonte").click();
    const conversation = page.getByRole("region", { name: "Conversación" });
    const review = conversation.getByRole("article").filter({ hasText: "El principio fue lo mejor." });
    await show(review);
    assert.equal(page.paths.has("feed_post_comments"), false);

    await button(conversation, "Iniciar una charla").click();
    const topic = conversation.getByRole("textbox", { name: /Qué querés conversar/ });
    await topic.fill("Este final tiene un secreto.");
    await conversation.getByLabel("Contiene spoilers", { exact: true }).check();
    page.qa.fail["POST feed_posts"] = 500;
    await button(conversation, "Publicar charla").click();
    await show(conversation.getByRole("alert"));
    assert.equal(await topic.inputValue(), "Este final tiene un secreto.");
    delete page.qa.fail["POST feed_posts"];
    await button(conversation, "Publicar charla").click();
    await show(conversation.getByText("Charla publicada."));
    const thread = conversation.getByRole("article").filter({ hasText: /Charla ·/ });
    await show(thread);
    assert.equal(await thread.getByText("Este final tiene un secreto.").count(), 0);
    await button(thread, "Contiene spoilers · Mostrar").click();
    await show(thread.getByText("Este final tiene un secreto."));

    await button(review, "Responder").click();
    await review.getByRole("textbox", { name: /Respuesta a/ }).fill("Yo lo interpreté distinto.");
    await review.getByLabel("Contiene spoilers", { exact: true }).check();
    await button(review, "Publicar respuesta").click();
    await show(review.getByText("Respuesta publicada."));
    assert.equal(await review.getByText("Yo lo interpreté distinto.").count(), 0);
    await button(review, "Contiene spoilers · Mostrar").click();
    await show(review.getByText("Yo lo interpreté distinto."));
    await button(review, "Ocultar respuestas").click();
    await show(button(review, "Ver 1 respuesta"));

    const writes = page.qa.writes.filter(({ tag }) => tag === "POST feed_posts" || tag === "POST feed_post_comments");
    assert.deepEqual(writes.map(({ tag, input }) => [tag, input.contains_spoilers]), [
      ["POST feed_posts", true], ["POST feed_post_comments", true],
    ]);
    const notices = page.qa.writes.filter(({ tag }) => tag === "POST feed_post_comment_notifications");
    assert.equal(notices.length, 1);
    assert.equal(notices[0].input.comment_id, page.qa.titleReplies[0].id);
    assert.notEqual(notices[0].input.actor_user_id, notices[0].input.recipient_user_id);
    assert.equal("body" in notices[0].input, false);
  });
}
