import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { test } from "node:test";
import { visit, wait } from "./dynamicInteractionHarness.js";

const require = createRequire(import.meta.url);
let playwright;
try {
  playwright = require(process.env.CINERIAN_QA_PLAYWRIGHT || "playwright");
} catch (error) {
  if (process.env.CINERIAN_QA_PLAYWRIGHT) throw error;
}
const evidence = process.env.CINERIAN_QA_EVIDENCE;
const onlyCase = process.env.CINERIAN_QA_ONLY;
const button = (page, name) =>
  page.getByRole("button", { name }).filter({ visible: true }).first();
const show = (locator) => locator.waitFor({ state: "visible" });
async function shot(page, id) {
  if (!evidence) return;
  await page.locator(".visual-ready-gate").waitFor({ state: "hidden" });
  await mkdir(evidence, { recursive: true });
  const engine = page.context().browser().browserType().name();
  await page.screenshot({
    path: resolve(evidence, `${id}-${engine}.png`),
    animations: "disabled",
  });
}
const series = (page, title) =>
  page.locator(".profile-watching-card").filter({ hasText: title });
const profileList = (p) =>
  p.qa.profile.current_watching.map(({ tmdbId }) => tmdbId);
async function search(page, term) {
  await button(page, /Abrir búsqueda global/).click();
  const field = page
    .getByPlaceholder(/Películas, series/)
    .filter({ visible: true })
    .first();
  await field.fill(term);
  return field;
}
async function openThread(page) {
  await page
    .locator(".inbox-thread-column button")
    .filter({ hasText: /La última noche/ })
    .filter({ visible: true })
    .last()
    .click();
  const input = page.locator("#inbox-reply-composer");
  await show(input);
  return input;
}

test("la migración mantiene la clave primaria del servidor y reserva por hilo y remitente", async () => {
  const migration = await readFile(
    new URL("../../supabase/inbox_reply_idempotency.sql", import.meta.url),
    "utf8",
  );
  assert.match(migration, /primary key \(message_id, sender_id, request_key\)/);
  assert.match(migration, /v_sender uuid := auth\.uid\(\)/);
  assert.match(migration, /insert into public\.recommendation_message_replies \(message_id, sender_id, recipient_id, body\)/);
  assert.doesNotMatch(migration, /grant insert/i);
});

for (const engine of ["chromium", "webkit"]) {
  test(
    `QA dinámico de Cinerian (${engine})`,
    {
      skip:
        !playwright && "Configurar CINERIAN_QA_PLAYWRIGHT o Playwright local",
    },
    async (t) => {
      const browser = await playwright[engine].launch({ headless: true });
      t.after(() => browser.close());
      async function run(name, view, fn, width = 390, height = 844, options) {
        if (onlyCase && !name.startsWith(onlyCase)) return;
        await t.test(name, async () => {
          const page = await visit(browser, width, height, view, "ok", options);
          try {
            await fn(page);
          } finally {
            await page.context().close();
          }
        });
      }

      await run(
        "D01: cambios concurrentes en Viendo no se pisan",
        "watching",
        async (a) => {
          const b = await visit(
            browser,
            390,
            844,
            "watching",
            "ok",
            {},
            { context: a.context(), profile: a.qa.profile },
          );
          await show(series(a, "Horizonte"));
          await show(series(b, "Antes de partir"));
          a.qa.lag["PATCH profiles"] = b.qa.lag["PATCH profiles"] = 300;
          await Promise.all([
            button(series(a, "Horizonte"), /Quitar/).click(),
            button(series(b, "Antes de partir"), /Quitar/).click(),
          ]);
          await series(a, "Horizonte").waitFor({ state: "hidden" });
          await series(b, "Antes de partir").waitFor({ state: "hidden" });
          await series(a, "Antes de partir").waitFor({ state: "hidden" });
          assert.deepEqual(profileList(a), [43]);
          assert.ok(a.qa.casConflicts + b.qa.casConflicts >= 1);
          await a.reload();
          await show(series(a, "El encuentro"));
          assert.equal(await series(a, "Horizonte").count(), 0);
          assert.equal(await series(a, "Antes de partir").count(), 0);
          await shot(a, "D01");
        },
      );

      await run(
        "D02/D08: búsqueda obsoleta descartada y selector recuperable tras error",
        "watching",
        async (page) => {
          await button(page, /^Agregar serie$/).click();
          const field = page.getByPlaceholder(/Buscá una serie/);
          await field.fill("ViejaQA");
          await wait(385);
          await field.fill("NuevaQA");
          await show(page.getByAltText("Resultado NuevaQA", { exact: true }));
          await wait(1300);
          assert.equal(
            await page
              .getByAltText("Resultado ViejaQA", { exact: true })
              .count(),
            0,
          );
          assert.equal(await field.inputValue(), "NuevaQA");
          await shot(page, "D02");
          page.qa.fail["PATCH profiles"] = 500;
          await button(page, /^Agregar$/).click();
          await show(
            page
              .getByRole("alert")
              .filter({ hasText: /No pude guardar la lista/ }),
          );
          assert.equal(await field.inputValue(), "NuevaQA");
          await shot(page, "D08");
          delete page.qa.fail["PATCH profiles"];
          await button(page, /^Agregar$/).click();
          await field.waitFor({ state: "hidden" });
          assert.deepEqual(profileList(page), [201, 41, 42, 43]);
        },
      );

      await run(
        "D03: Sinopsis bloquea foco, scroll y navegación del fondo",
        "recommendations",
        async (page) => {
          const open = button(page, /^Sinopsis$/);
          await show(open);
          const title = await page
            .locator(".discover-trailer")
            .getAttribute("aria-label");
          await open.focus();
          await page.keyboard.press("Enter");
          const dialog = page.locator("dialog:modal.discover-synopsis-sheet");
          await show(dialog);
          assert.equal(
            await page.evaluate(() => {
              const background = document.querySelector(
                ".app-notifications-button",
              );
              background.focus();
              return document.activeElement === background;
            }),
            false,
          );
          for (let i = 0; i < 5; i++) {
            await page.keyboard.press("Tab");
            assert.equal(
              await page.evaluate(
                () =>
                  document.activeElement === document.body ||
                  !!document.activeElement.closest("dialog:modal"),
              ),
              true,
            );
          }
          await page.keyboard.press("ArrowDown");
          assert.equal(
            await page.locator(".discover-trailer").getAttribute("aria-label"),
            title,
          );
          assert.equal(await dialog.count(), 1);
          assert.equal(
            page.qa.writes.some(({ tag }) => tag.includes("media_reactions")),
            false,
          );
          await shot(page, "D03-sinopsis");
          await page.setViewportSize({ width: 1024, height: 768 });
          await show(dialog);
          await page.setViewportSize({ width: 390, height: 844 });
          await page.keyboard.press("Escape");
          await dialog.waitFor({ state: "hidden" });
          assert.equal(
            await open.evaluate((el) => document.activeElement === el),
            true,
          );
        },
      );

      await run(
        "D03: Watchlist y valoración son modales nativos",
        "watchlist",
        async (page) => {
          await button(page, /^Filtros$/).click();
          const dialog = page.locator("dialog:modal.watchlist-sheet");
          await show(dialog);
          assert.equal(
            await page.evaluate(() => {
              const bg = document.querySelector(".app-notifications-button");
              bg.focus();
              return document.activeElement === bg;
            }),
            false,
          );
          const scrollBefore = await page.evaluate(() => window.scrollY);
          await page.mouse.move(5, 8);
          await page.mouse.wheel(0, 300);
          await wait(150);
          assert.equal(await page.evaluate(() => window.scrollY), scrollBefore);
          await shot(page, "D03-watchlist");
          await page.keyboard.press("Escape");
          await dialog.waitFor({ state: "hidden" });
          await button(page, /Ver detalles de/).click();
          const detail = page.locator("dialog:modal.media-modal__backdrop");
          await show(detail);
          await button(detail, /Ya la vi/).click();
          const review = page.locator("dialog:modal.review-modal__backdrop");
          await show(review);
          await shot(page, "D03-valoracion");
          await page.keyboard.press("Escape");
          await review.waitFor({ state: "hidden" });
          await show(detail);
        },
        390,
        844,
        { desktopPointer: true },
      );

      await run(
        "D04: error, reintento y confirmación conservan el hilo y no duplican",
        "inbox",
        async (page) => {
          const input = await openThread(page);
          const post = "POST send_recommendation_reply_once";
          page.qa.lag[post] = 450;
          page.qa.fail[post] = 500;
          const reply = "Respuesta aislada de QA";
          await input.fill(reply);
          await input.dispatchEvent("keydown", {
            key: "Enter",
            isComposing: true,
          });
          assert.equal(
            page.qa.calls.some(({ tag }) => tag === post),
            false,
          );
          await input.press("Enter");
          await show(page.getByText("Enviando mensaje…", { exact: true }));
          await show(page.getByText(/No pude confirmar el envío/));
          assert.equal(await input.inputValue(), reply);
          await shot(page, "D04-error");
          delete page.qa.fail[post];
          page.qa.replyLoseAck = true;
          await button(page, /Reintentar envío/).click();
          await input.press("Enter");
          await show(page.getByText(/No pude confirmar el envío/));
          assert.equal(page.qa.replyRows.length, 1);
          const { id, qa_request_key } = page.qa.replyRows[0];
          assert.notEqual(id, qa_request_key);
          await button(page, /Reintentar envío/).click();
          await show(page.getByText("Mensaje enviado.", { exact: true }));
          await show(
            page
              .locator(".inbox-thread-bubble__message")
              .filter({ hasText: reply }),
          );
          assert.equal(await input.inputValue(), "");
          assert.equal(page.qa.replyRows.length, 1);
          assert.deepEqual(
            page.qa.writes
              .filter(({ tag }) => tag === post)
              .map(({ input }) => input.p_request_key),
            [qa_request_key, qa_request_key],
          );
          await shot(page, "D04-confirmado");
        },
        375,
      );

      await run(
        "D04: la RPC deshabilitada no dispara un envío antiguo tras perder la confirmación",
        "inbox",
        async (page) => {
          const input = await openThread(page);
          page.qa.replyLoseAck = true;
          await input.fill("Entrega sin confirmación");
          await input.press("Enter");
          await show(page.getByText(/No pude confirmar el envío/));
          const original = await input.inputValue();
          assert.equal(await input.getAttribute("readonly"), "");
          page.qa.replyEndpointDisabled = true;
          await input.press("Enter");
          await show(page.getByText(/No pude confirmar el envío/));
          assert.equal(page.qa.replyRows.length, 1);
          assert.equal(await input.inputValue(), original);
          assert.equal(page.qa.calls.some(({ tag }) => tag === "POST recommendation_message_replies"), false);
          page.qa.replyEndpointDisabled = false;
          await button(page, /Reintentar envío/).click();
          await show(page.getByText("Mensaje enviado.", { exact: true }));
          assert.equal(page.qa.replyRows.length, 1);
        },
      );

      await run(
        "D05: X, exterior y Escape cierran sólo Enviar",
        "watchlist",
        async (page) => {
          await button(page, /Ver detalles de/).click();
          const detail = page.locator("dialog:modal.media-modal__backdrop");
          await show(detail);
          for (const close of [
            () => button(page.locator(".send-modal"), /^Cerrar$/).click(),
            () => page.keyboard.press("Escape"),
            () => page.mouse.click(5, 5),
          ]) {
            await button(detail, /^Enviar$/).click();
            const send = page.locator("dialog:modal.send-modal__dialog");
            await show(send);
            await close();
            await send.waitFor({ state: "hidden" });
            await show(detail);
          }
          await shot(page, "D05");
        },
        1280,
        900,
      );

      await run(
        "D06/D11: Guardar confirma la acción principal y salir cancela búsqueda",
        "watchlist",
        async (page) => {
          page.qa.fail["POST feed_posts"] = 500;
          const input = await search(page, "NuevaQA");
          await button(page, /^Guardar$/).click();
          await show(
            page.getByText(/Se guardó en Watchlist, pero no se publicó/),
          );
          await show(button(page, /^Guardada$/));
          assert.equal(page.qa.rx.get("movie:201").reaction, "watchlist");
          await shot(page, "D06");
          await input.fill("LentaQA");
          await wait(440);
          assert.ok(page.qa.calls.some(({ tag }) => tag === "TMDB LentaQA"));
          await button(page, /^Watchlist$/).click();
          await input.waitFor({ state: "hidden" });
          await wait(1450);
          assert.equal(
            await page.getByText("Resultado LentaQA", { exact: true }).count(),
            0,
          );
          assert.ok(page.qa.aborts >= 1);
          await shot(page, "D11");
        },
        1440,
        900,
      );

      await run(
        "D07: error de Filtros preserva el borrador y permite reintentar",
        "recommendations",
        async (page) => {
          await button(page, /abrir filtros/i).click();
          const dialog = page.locator("dialog:modal.filters-modal__backdrop");
          await button(dialog, /^Películas$/).click();
          page.qa.fail["PATCH profiles"] = 500;
          await button(dialog, /^Listo$/).click();
          await show(
            dialog
              .getByRole("alert")
              .filter({ hasText: /No pude guardar los filtros/ }),
          );
          assert.equal(
            await button(dialog, /^Películas$/).getAttribute("aria-pressed"),
            "true",
          );
          await shot(page, "D07");
          delete page.qa.fail["PATCH profiles"];
          await button(dialog, /^Listo$/).click();
          await dialog.waitFor({ state: "hidden" });
          assert.equal(page.qa.profile.content_filter, "movie");
        },
      );

      await run(
        "D09/D10: perfil directo no espera la cortina y seguimiento informa el fallo correcto",
        "/u/juan",
        async (page) => {
          const follow = button(page, /^Seguir$/);
          await show(follow);
          await follow.click({ timeout: 1800, trial: true });
          assert.ok(Date.now() - page.qa.start < 4000);
          await shot(page, "D09");
          page.qa.fail["POST user_follows"] = 503;
          await follow.click();
          const error = page.getByText(
            "No pude cambiar el seguimiento. Probá de nuevo.",
            { exact: true },
          );
          await show(error);
          await shot(page, "D10");
          delete page.qa.fail["POST user_follows"];
          await follow.click();
          await show(button(page, /^Siguiendo$/));
        },
      );
    },
  );
}
