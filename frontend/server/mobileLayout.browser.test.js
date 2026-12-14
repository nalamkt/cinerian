import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { build, createServer } from "vite";

const chromePath = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function connectChrome() {
  const directory = mkdtempSync(join(tmpdir(), "cinerian-mobile-layout-"));
  const page = join(directory, "layout.html");
  writeFileSync(page, `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><style>${css}</style><div id="root"></div>`);
  const process = spawn(chromePath, [
    "--headless", "--no-sandbox", "--disable-gpu", "--no-first-run",
    "--remote-debugging-port=0", `--user-data-dir=${directory}`, "about:blank"
  ], { stdio: "ignore" });
  let socket;
  try {
    let port;
    for (let attempt = 0; attempt < 80; attempt++) {
      const activePort = join(directory, "DevToolsActivePort");
      if (existsSync(activePort)) {
        port = Number(readFileSync(activePort, "utf8").split("\n")[0]);
        break;
      }
      await delay(100);
    }
    if (!port) throw new Error("Chrome no abrió el puerto de diagnóstico");
    const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    const target = targets.find((item) => item.type === "page");
    if (!target) throw new Error("Chrome no creó una pestaña");
    socket = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      socket.addEventListener("open", resolve, { once: true });
      socket.addEventListener("error", reject, { once: true });
    });
    const pending = new Map();
    let nextId = 0;
    socket.addEventListener("message", ({ data }) => {
      const message = JSON.parse(data);
      const request = pending.get(message.id);
      if (!request) return;
      pending.delete(message.id);
      if (message.error) request.reject(new Error(message.error.message));
      else request.resolve(message.result);
    });
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++nextId;
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
    await send("Page.navigate", { url: pathToFileURL(page).href });
    for (let attempt = 0; attempt < 30; attempt++) {
      const result = await send("Runtime.evaluate", { expression: "document.readyState", returnByValue: true });
      if (result.result.value === "complete") break;
      await delay(50);
    }
    return { send, close: () => { socket.close(); process.kill(); rmSync(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } };
  } catch (error) {
    socket?.close();
    process.kill();
    rmSync(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    throw error;
  }
}

const chatMarkup = `<div class="app-shell app-shell--immersive" style="--app-visible-height:800px">
  <header class="app-topbar"><div class="app-topbar__navigation"><button class="app-topbar__brand">Cinerian</button></div><div class="app-topbar__actions"><button class="app-topbar__avatar">Perfil</button></div></header><div class="workspace-grid"><main class="workspace-content workspace-content--inbox"><div>
  <section class="feed-shell inbox-shell is-thread-open-mobile"><div class="feed-main inbox-main"><div class="inbox-category-tabs"></div>
  <div class="inbox-body is-mobile-thread-open"><div class="inbox-layout is-mobile"><div class="inbox-thread-column is-hidden-mobile"></div>
  <div class="inbox-thread-panel is-visible-mobile"><article class="inbox-thread-view">
  <div class="inbox-thread-view__summary"><div class="inbox-thread-view__header is-mobile"><button class="inbox-thread-view__back">Atrás</button><button class="inbox-thread-view__poster-button">Póster</button><div class="inbox-thread-view__header-copy"><button class="inbox-thread-view__title-button"><strong class="inbox-thread-view__title">Título recomendado</strong></button></div></div></div>
  <div class="inbox-thread-view__messages">${"<p>Mensaje de prueba</p>".repeat(60)}</div>
  <div class="inbox-thread-view__composer"><div class="inbox-thread-view__composer-row"><input aria-label="Respuesta"><button>Enviar</button></div></div>
  </article></div></div></div></div></section></div></main></div></div>`;

const watchlistMarkup = `<div class="app-shell app-shell--immersive"><header class="app-topbar"><div class="app-topbar__navigation"><button class="app-topbar__brand">Cinerian</button></div><div class="app-topbar__actions"><div class="app-topbar__search-slot is-open"><div class="app-topbar__search-popover"><input type="search" aria-label="Buscar"></div></div></div></header><div class="workspace-grid"><main class="workspace-content"><section class="panel profile-panel profile-panel--watchlist"><div class="profile-tabs profile-tabs--watchlist-mobile"><div class="watchlist-mobile-header"><div class="watchlist-mobile-header__row"><div class="watchlist-mobile-header__title"><h2>Watchlist</h2></div><button class="watchlist-filter-button">Filtrar</button></div></div><div class="profile-grid profile-grid--library"><article class="title-card">Película</article><article class="title-card">Serie</article></div></div></section></main></div></div>`;

test("la guía aparece al quedar lista, se recupera tras un bloqueo y recuerda la X al recargar", { skip: !existsSync(chromePath) }, async () => {
  const vite = await createServer({ envFile: false, define: {
    "import.meta.env.VITE_SUPABASE_URL": JSON.stringify(""),
    "import.meta.env.VITE_SUPABASE_ANON_KEY": JSON.stringify(""),
    "import.meta.env.VITE_TMDB_API_KEY": JSON.stringify("")
  }, server: { host: "127.0.0.1", port: 0, strictPort: false } });
  await vite.listen();
  const port = vite.httpServer.address().port;
  const browser = await connectChrome();
  const evaluate = async (expression) => (await browser.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result.value;
  const mount = async () => {
    await browser.send("Page.navigate", { url: `http://127.0.0.1:${port}/` });
    for (let attempt = 0; attempt < 80; attempt++) {
      if (await evaluate("document.readyState === 'complete'")) break;
      await delay(50);
    }
    await evaluate("(() => { const script = document.createElement('script'); script.type = 'module'; script.src = '/server/installGuideHarness.js'; document.body.append(script); return true; })()");
    for (let attempt = 0; attempt < 80; attempt++) {
      if (await evaluate("typeof window.setGuideReady === 'function'")) return;
      await delay(50);
    }
    throw new Error("La guía de prueba no se montó");
  };
  try {
    await browser.send("Emulation.setUserAgentOverride", { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1", platform: "iPhone" });
    await browser.send("Page.addScriptToEvaluateOnNewDocument", { source: "const originalFetch = window.fetch.bind(window); window.fetch = (input, init) => { const url = new URL(typeof input === 'string' ? input : input.url, location.href); return url.origin === location.origin ? originalFetch(input, init) : Promise.reject(new Error('External requests blocked in test')); };" });
    await mount();
    await delay(80);
    await evaluate("document.activeElement?.blur()");
    assert.equal(await evaluate("Boolean(document.querySelector('.install-guide'))"), false);
    await evaluate("window.setGuideReady(true)");
    await delay(80);
    assert.equal(await evaluate("Boolean(document.querySelector('.install-guide'))"), true,
      JSON.stringify(await evaluate("({ ua: navigator.userAgent, visibility: document.visibilityState, focused: document.activeElement?.tagName, host: document.querySelector('#install-guide-test-host')?.innerHTML, standalone: navigator.standalone, display: matchMedia('(display-mode: standalone)').matches })")));
    await evaluate("window.setGuideBlocked(true)");
    await delay(40);
    assert.equal(await evaluate("Boolean(document.querySelector('.install-guide'))"), false);
    await evaluate("window.setGuideBlocked(false)");
    await delay(40);
    assert.equal(await evaluate("Boolean(document.querySelector('.install-guide'))"), true);
    await evaluate("document.querySelector('.install-guide__close').click()");
    await delay(40);
    assert.equal(await evaluate("Boolean(document.querySelector('.install-guide'))"), false);
    assert.equal(await evaluate("sessionStorage.getItem('cinerian:install-guide:session-dismissed:guide-test-a')"), "1");
    await mount();
    await delay(80);
    await evaluate("document.activeElement?.blur()");
    await evaluate("window.setGuideReady(true)");
    await delay(40);
    assert.equal(await evaluate("Boolean(document.querySelector('.install-guide'))"), false);
    await evaluate("window.setGuideUser('guide-test-b')");
    await delay(40);
    assert.equal(await evaluate("Boolean(document.querySelector('.install-guide'))"), true);
    await evaluate("document.querySelector('.install-guide__install').click()");
    await delay(40);
    assert.equal(await evaluate("sessionStorage.getItem('cinerian:install-guide:session-dismissed:guide-test-b')"), "1");
    await evaluate("window.setGuideUser('guide-test-c')");
    await delay(40);
    assert.equal(await evaluate("Boolean(document.querySelector('.install-guide'))"), true);
    await evaluate("document.querySelector('.install-guide__later').click()");
    await delay(40);
    assert.equal(await evaluate("Number(localStorage.getItem('cinerian:install-guide:dismissed-until:guide-test-c')) > Date.now() + 6 * 86400000"), true);
    await mount();
    await delay(80);
    await evaluate("document.activeElement?.blur()");
    await evaluate("window.setGuideUser('guide-test-c'); window.setGuideReady(true)");
    await delay(40);
    assert.equal(await evaluate("Boolean(document.querySelector('.install-guide'))"), false);
  } finally {
    browser.close();
    await vite.close();
  }
});

test("el esqueleto de Descubrí ocupa el canvas sin desbordar mobile ni desktop", { skip: !existsSync(chromePath) }, async () => {
  const browser = await connectChrome();
  try {
    for (const width of [320, 375, 390, 430, 1024, 1280, 1440]) {
      await browser.send("Emulation.setDeviceMetricsOverride", { width, height: 800, screenWidth: width, screenHeight: 800, deviceScaleFactor: 1, mobile: width < 901 });
      const result = await browser.send("Runtime.evaluate", {
        expression: `(() => { document.querySelector('#root').innerHTML = '<section class="discover"><div class="discover-loading-gate"><div class="discover-loading-gate__skeleton"><div class="discover-loading-gate__media"></div><div class="discover-loading-gate__info"><span class="discover-loading-gate__line discover-loading-gate__line--title"></span><span class="discover-loading-gate__line"></span></div></div><p class="discover-loading-gate__status">Preparando Descubrí...</p></div></section>'; const media = document.querySelector('.discover-loading-gate__media').getBoundingClientRect(); const info = document.querySelector('.discover-loading-gate__info').getBoundingClientRect(); return { pageWidth: document.documentElement.scrollWidth, media: { left: media.left, right: media.right, top: media.top, bottom: media.bottom, width: media.width, height: media.height }, info: { left: info.left, top: info.top, width: info.width } }; })()`,
        returnByValue: true
      });
      const measured = result.result.value;
      assert.ok(measured.pageWidth <= width, `${width}px: desborde horizontal`);
      assert.ok(measured.media.left >= 0 && measured.media.right <= width, `${width}px: skeleton fuera del viewport`);
      assert.ok(Math.abs(measured.media.width / measured.media.height - 16 / 9) < 0.03, `${width}px: skeleton no es horizontal`);
      if (width < 780) assert.ok(measured.info.top >= measured.media.bottom, `${width}px: información superpuesta`);
      else assert.ok(measured.info.left >= measured.media.right, `${width}px: columnas superpuestas`);
    }
  } finally { browser.close(); }
});

test("el hilo mantiene cabecera y compositor visibles mientras solo se desplazan mensajes", { skip: !existsSync(chromePath) }, async () => {
  const browser = await connectChrome();
  try {
    for (const width of [320, 375, 390, 430]) {
      await browser.send("Emulation.setDeviceMetricsOverride", { width, height: 800, screenWidth: width, screenHeight: 800, deviceScaleFactor: 1, mobile: true });
      const result = await browser.send("Runtime.evaluate", {
        expression: `(() => { document.body.className = 'inbox-mobile-thread-open'; document.querySelector('#root').innerHTML = ${JSON.stringify(chatMarkup)}; const appHeader = document.querySelector('.app-topbar'); const header = document.querySelector('.inbox-thread-view__summary'); const title = document.querySelector('.inbox-thread-view__title-button'); const messages = document.querySelector('.inbox-thread-view__messages'); const composer = document.querySelector('.inbox-thread-view__composer'); const before = header.getBoundingClientRect().top; messages.scrollTop = messages.scrollHeight; return { viewport: innerWidth, appHeaderBottom: appHeader.getBoundingClientRect().bottom, appHeaderVisible: getComputedStyle(appHeader).display !== 'none', top: before, after: header.getBoundingClientRect().top, headerBottom: header.getBoundingClientRect().bottom, titleTop: title.getBoundingClientRect().top, titleBottom: title.getBoundingClientRect().bottom, composerBottom: composer.getBoundingClientRect().bottom, messagesScrollable: messages.scrollHeight > messages.clientHeight, pageScroll: document.documentElement.scrollWidth > innerWidth }; })()`,
        returnByValue: true
      });
      const measured = result.result.value;
      assert.equal(measured.viewport, width);
      assert.equal(measured.appHeaderVisible, true, `${width}px: la barra superior está oculta`);
      assert.ok(measured.top >= measured.appHeaderBottom && measured.headerBottom < 800, `${width}px: cabecera superpuesta a la barra: ${JSON.stringify(measured)}`);
      assert.ok(measured.titleTop >= measured.top && measured.titleBottom <= measured.headerBottom, `${width}px: título o acceso a ficha recortado`);
      assert.equal(measured.after, measured.top, `${width}px: se desplazó el panel completo`);
      assert.ok(measured.composerBottom <= 800, `${width}px: compositor fuera del viewport: ${JSON.stringify(measured)}`);
      assert.equal(measured.messagesScrollable, true, `${width}px: los mensajes no tienen scroll interno`);
      assert.equal(measured.pageScroll, false, `${width}px: hay desborde horizontal`);

      await browser.send("Emulation.setDeviceMetricsOverride", { width, height: 500, screenWidth: width, screenHeight: 800, deviceScaleFactor: 1, mobile: true });
      const keyboard = await browser.send("Runtime.evaluate", {
        expression: "(() => { const shell = document.querySelector('.app-shell--immersive'); shell.style.setProperty('--app-visible-height', '500px'); document.querySelector('.inbox-thread-view__composer input').focus(); return { shellTop: shell.getBoundingClientRect().top, appHeaderBottom: document.querySelector('.app-topbar').getBoundingClientRect().bottom, headerTop: document.querySelector('.inbox-thread-view__summary').getBoundingClientRect().top, composerBottom: document.querySelector('.inbox-thread-view__composer').getBoundingClientRect().bottom, messagesScrollable: document.querySelector('.inbox-thread-view__messages').scrollHeight > document.querySelector('.inbox-thread-view__messages').clientHeight }; })()",
        returnByValue: true
      });
      assert.ok(keyboard.result.value.headerTop >= keyboard.result.value.appHeaderBottom, `${width}px: teclado recortó la cabecera`);
      assert.equal(keyboard.result.value.shellTop, 0, `${width}px: el shell no debe sumar el paneo del navegador`);
      assert.ok(keyboard.result.value.composerBottom <= 500, `${width}px: teclado tapó el compositor: ${JSON.stringify(keyboard.result.value)}`);
      assert.equal(keyboard.result.value.messagesScrollable, true);

      await browser.send("Emulation.setDeviceMetricsOverride", { width, height: 800, screenWidth: width, screenHeight: 800, deviceScaleFactor: 1, mobile: true });
      const returnToThread = await browser.send("Runtime.evaluate", {
        expression: "(() => { document.querySelector('.inbox-thread-view__composer input').blur(); document.querySelector('.app-shell--immersive').style.setProperty('--app-visible-height', '800px'); document.querySelector('.inbox-thread-view__title').textContent = 'Otra película recomendada'; const title = document.querySelector('.inbox-thread-view__title-button').getBoundingClientRect(); return { titleTop: title.top, titleBottom: title.bottom, appHeaderBottom: document.querySelector('.app-topbar').getBoundingClientRect().bottom }; })()",
        returnByValue: true
      });
      assert.ok(returnToThread.result.value.titleTop >= returnToThread.result.value.appHeaderBottom, `${width}px: otra conversación se superpone con la barra`);
      assert.ok(returnToThread.result.value.titleBottom < 800);

      const isolatedHeight = await browser.send("Runtime.evaluate", {
        expression: "(() => { const shell = document.querySelector('.app-shell--immersive'); const root = document.querySelector('#root'); const before = [getComputedStyle(document.body).height, getComputedStyle(root).height]; shell.style.setProperty('--app-visible-height', '500px'); shell.style.setProperty('--app-visible-top', '80px'); const composer = document.querySelector('.inbox-thread-view__composer').getBoundingClientRect(); return { before, after: [getComputedStyle(document.body).height, getComputedStyle(root).height], shellHeight: shell.getBoundingClientRect().height, shellTop: shell.getBoundingClientRect().top, composerBottom: composer.bottom }; })()",
        returnByValue: true
      });
      assert.equal(isolatedHeight.result.value.shellHeight, 500);
      assert.equal(isolatedHeight.result.value.shellTop, 80);
      assert.ok(isolatedHeight.result.value.composerBottom <= 580);
      assert.deepEqual(isolatedHeight.result.value.after, isolatedHeight.result.value.before, `${width}px: el hilo redimensiona el documento`);
    }
  } finally { browser.close(); }
});

test("el buscador global mobile no dispara el umbral de autozoom ni ensancha Watchlist", { skip: !existsSync(chromePath) }, async () => {
  const browser = await connectChrome();
  try {
    for (const width of [320, 375, 390, 430]) {
      await browser.send("Emulation.setDeviceMetricsOverride", { width, height: 800, screenWidth: width, screenHeight: 800, deviceScaleFactor: 1, mobile: true });
      const result = await browser.send("Runtime.evaluate", {
        expression: `(() => { document.body.className = ''; document.querySelector('#root').innerHTML = ${JSON.stringify(watchlistMarkup)}; const input = document.querySelector('.app-topbar__search-popover input'); input.focus(); const panel = document.querySelector('.profile-panel--watchlist').getBoundingClientRect(); return { viewport: innerWidth, fontSize: parseFloat(getComputedStyle(input).fontSize), panelWidth: panel.width, pageWidth: document.documentElement.scrollWidth }; })()`,
        returnByValue: true
      });
      const measured = result.result.value;
      assert.equal(measured.viewport, width);
      assert.ok(measured.fontSize >= 16, `${width}px: buscador de ${measured.fontSize}px`);
      assert.ok(measured.panelWidth <= width, `${width}px: Watchlist ensanchó el viewport`);
      assert.ok(measured.pageWidth <= width, `${width}px: desborde horizontal de Watchlist`);
    }
  } finally { browser.close(); }
});

const hybridMarkup = (variant) => `<section class="discover discover--trailers" style="height:800px">
  <div class="discover-filterbar"><span class="discover-circle-badge">En tu círculo</span><button class="discover-filterbar__button">Filtros</button></div>
  <article class="discover-trailer"><div class="discover-trailer__stage"><div class="discover-trailer__current">
    <div class="discover-trailer__media${variant === "video" ? "" : " is-poster"}"><div class="discover-trailer__frame">${variant === "video" ? '<iframe title="Tráiler"></iframe>' : variant === "backdrop" ? '<img class="discover-trailer__backdrop" alt="Imagen horizontal">' : variant === "poster" ? '<img class="discover-trailer__poster-fallback" alt="Póster">' : '<div class="discover-trailer__missing-image">Título sin imagen</div>'}</div></div>
    <div class="discover-trailer__info"><div class="discover-title-row"><h2 class="discover-title">Cafarnaúm: La ciudad olvidada</h2><p class="discover-kind">Película</p><h2 class="discover-title discover-trailer__title-mobile">Cafarnaúm: La ciudad <span class="discover-trailer__title-tail">olvidada&nbsp;<span class="discover-kind">Película</span></span></h2></div>
      <div class="discover-circle">A una persona le gustó</div><p class="discover-facts">2024 · Drama · 2h 10min · <span class="discover-trailer__score">TMDB 8.2</span></p>
      <div class="discover-watch">Ver en: Netflix</div><div class="discover-overview"><p class="discover-overview__text--clamped">Una sinopsis de la película.</p></div><button class="discover-synopsis-button">Sinopsis</button>
    </div></div></div><div class="discover-trailer__bottom"><div class="discover-actions"><button>No me interesa</button><button>Ya la vi</button><button>Guardar</button></div></div>
  </article></section>`;

test("el feed híbrido conserva proporción, jerarquía y acciones con video o imagen de respaldo", { skip: !existsSync(chromePath) }, async () => {
  const browser = await connectChrome();
  try {
    for (const width of [320, 375, 390, 430, 1024, 1280, 1440, 1920]) {
      await browser.send("Emulation.setDeviceMetricsOverride", { width, height: 800, screenWidth: width, screenHeight: 800, deviceScaleFactor: 1, mobile: width < 901 });
      for (const variant of ["video", "backdrop", "poster", "missing"]) {
        const result = await browser.send("Runtime.evaluate", {
          expression: `(() => { document.querySelector('#root').innerHTML = ${JSON.stringify(hybridMarkup(variant))}; const rect = (selector) => { const r = document.querySelector(selector).getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height }; }; const media = document.querySelector('.discover-trailer__frame'); const image = media.querySelector('iframe, img, .discover-trailer__missing-image'); return { viewport: innerWidth, pageWidth: document.documentElement.scrollWidth, media: rect('.discover-trailer__frame'), circleBadge: rect('.discover-filterbar .discover-circle-badge'), filterButton: rect('.discover-filterbar__button'), bar: rect('.discover-filterbar'), badge: rect(innerWidth <= 680 ? '.discover-trailer__title-mobile .discover-kind' : '.discover-title-row > .discover-kind'), title: rect(innerWidth <= 680 ? '.discover-trailer__title-mobile' : '.discover-title-row > .discover-title'), score: rect('.discover-trailer__score'), social: rect('.discover-circle'), facts: rect('.discover-facts'), watch: rect('.discover-watch'), overview: rect('.discover-overview'), synopsisButton: rect('.discover-synopsis-button'), synopsis: rect(innerWidth <= 900 ? '.discover-synopsis-button' : '.discover-overview'), actions: rect('.discover-trailer__bottom'), image: rect('.discover-trailer__frame iframe, .discover-trailer__frame img, .discover-trailer__missing-image'), fit: image instanceof HTMLImageElement ? getComputedStyle(image).objectFit : null, floatingScore: Boolean(document.querySelector('.discover-trailer__score-overlay')) }; })()`,
          returnByValue: true
        });
        const m = result.result.value;
        assert.equal(m.viewport, width);
        assert.ok(m.pageWidth <= width, `${width}px: desborde horizontal ${JSON.stringify(m)}`);
        assert.ok(m.circleBadge.left >= m.bar.left && m.circleBadge.right < m.filterButton.left, `${width}px: badge no queda a la izquierda`);
        assert.ok(m.circleBadge.top < m.filterButton.bottom && m.filterButton.top < m.circleBadge.bottom, `${width}px: badge y filtros no comparten fila`);
        assert.ok(m.media.width > 0 && m.image.width > 0, `${width}px/${variant}: medio vacío`);
        assert.ok(Math.abs(m.media.width / m.media.height - 16 / 9) < 0.03, `${width}px/${variant}: medio no es 16:9`);
        assert.equal(m.floatingScore, false, `${width}px/${variant}: puntuación sobre el medio`);
        assert.ok(m.score.top >= m.facts.top && m.score.bottom <= m.facts.bottom + 1, `${width}px/${variant}: puntuación fuera de los metadatos`);
        if (variant === "backdrop") assert.equal(m.fit, "cover");
        if (variant === "poster") assert.equal(m.fit, "contain");
        assert.ok(m.badge.right <= width && m.badge.top >= m.title.top, `${width}px: badge fuera del título`);
        if (width <= 680) assert.ok(m.badge.bottom <= m.title.bottom + 3, `${width}px: badge separado de la última palabra`);
        assert.ok(m.social.top >= m.title.top && m.facts.top >= m.social.top && m.watch.top >= m.facts.top && m.synopsis.top >= m.watch.top, `${width}px: bloques fuera de orden`);
        // Mobile: la sinopsis es un botón que abre una hoja; desktop muestra el texto como siempre.
        if (width < 901) assert.ok(m.overview.height === 0 && m.synopsisButton.height > 0, `${width}px: en mobile debe verse el botón Sinopsis y no el texto`);
        else assert.ok(m.overview.height > 0 && m.synopsisButton.height === 0, `${width}px: en desktop debe verse el texto y no el botón`);
        assert.ok(m.actions.left >= 0 && m.actions.right <= width, `${width}px: acciones fuera del viewport`);
        if (width < 901) assert.ok(m.synopsis.bottom <= m.actions.top && m.actions.bottom <= 800, `${width}px: información o acciones recortadas`);
      }
    }
  } finally { browser.close(); }
});

const desktopHeaderMarkup = (open) => `<div class="app-shell app-shell--immersive${open ? " app-shell--search" : ""}"><header class="app-topbar">
  <div class="app-topbar__navigation"><button class="app-topbar__brand">CINERIAN</button><nav class="dock"><div class="dock__items"><div class="dock__nav">
    <button class="dock__button is-active"><span class="dock__icon"></span><span class="dock__label">Descubrí</span></button>
    <button class="dock__button"><span class="dock__icon"></span><span class="dock__label">En común</span></button>
    <button class="dock__button"><span class="dock__icon"></span><span class="dock__label">Viendo</span></button>
    <button class="dock__button watchlist-tab"><span class="dock__icon"></span><span class="dock__label">Watchlist</span></button>
  </div></div></nav></div>
  <div class="app-topbar__actions">
    <div class="app-topbar__search-slot" id="app-topbar-search-slot">${open ? '<div class="app-topbar-search"><div class="input-stack search-panel__input search-panel__input--glass"><svg class="search-panel__input-icon"></svg><input type="search" aria-label="Buscar"></div><button class="app-topbar-search__close">Cerrar</button></div>' : ""}</div>
    <button class="app-topbar__search-trigger">Buscar</button>
    <div class="app-activity-anchor"><button class="app-notifications-button">Actividad</button></div>
    <button class="app-topbar__avatar">P</button>
  </div>
</header></div>`;

async function measureLayout(browser, width, height, markup, measure) {
  await browser.send("Emulation.setDeviceMetricsOverride", {
    width, height, screenWidth: width, screenHeight: height, deviceScaleFactor: 1, mobile: true
  });
  const { result, exceptionDetails } = await browser.send("Runtime.evaluate", {
    expression: `document.querySelector('#root').innerHTML = ${JSON.stringify(markup)}; (${measure})()`,
    returnByValue: true
  });
  assert.ok(!exceptionDetails, exceptionDetails?.exception?.description);
  return result.value;
}

test("el dock inferior no intercepta el encabezado y los títulos largos no ensanchan los pósters", { skip: !existsSync(chromePath) }, async () => {
  const browser = await connectChrome();
  try {
    for (const [width, height] of [[680, 390], [681, 390], [768, 1024], [844, 390], [900, 420]]) {
      const header = await measureLayout(browser, width, height, desktopHeaderMarkup(false), () => {
        const dock = document.querySelector(".dock").getBoundingClientRect();
        const controls = [".app-notifications-button", ".app-topbar__search-trigger"];
        return {
          bottom: dock.bottom,
          clear: controls.every((selector) => {
            const el = document.querySelector(selector);
            const r = el.getBoundingClientRect();
            return r.bottom <= dock.top && el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
          })
        };
      });
      assert.ok(header.clear && header.bottom <= height, `${width}px: el dock intercepta la barra superior`);
    }
    const card = (title) => `<div class="title-card__poster-wrap"></div><button class="title-card__title media-linklike">${title}</button>`;
    const library = watchlistMarkup.replace(">Película<", ">" + card("Corto") + "<")
      .replace(">Serie<", ">" + card("Una noche inolvidable en la ciudad de los recuerdos olvidados") + "<");
    const cards = await measureLayout(browser, 768, 1024, library, () =>
      [...document.querySelectorAll(".title-card")].map((el) => ({
        width: el.clientWidth, poster: el.firstElementChild.clientWidth, title: el.lastElementChild.clientWidth
      }))
    );
    assert.equal(cards.length, 2);
    assert.ok(cards[0].poster > 0 && cards[0].poster === cards[1].poster);
    assert.ok(cards.every(({ width, poster, title }) => poster <= width && title <= width));
  } finally {
    browser.close();
  }
});

test("la sinopsis queda completa y accesible antes de las reacciones en pantallas bajas", { skip: !existsSync(chromePath) }, async () => {
  const browser = await connectChrome();
  try {
    for (const [width, height] of [[320, 480], [320, 568], [375, 667]]) {
      const markup = hybridMarkup("backdrop").replace("height:800px", `height:${height - 140}px`);
      const visible = await measureLayout(browser, width, height, markup, () => {
        const button = document.querySelector(".discover-synopsis-button");
        const current = document.querySelector(".discover-trailer__current");
        current.scrollTop = current.scrollHeight;
        const r = button.getBoundingClientRect();
        const stage = document.querySelector(".discover-trailer__stage").getBoundingClientRect();
        const media = document.querySelector(".discover-trailer__media").getBoundingClientRect();
        return r.top >= stage.top && r.bottom <= stage.bottom + 1 && Math.abs(media.width / media.height - 16 / 9) < 0.02 &&
          document.elementFromPoint(r.x + r.width / 2, r.bottom - 2) === button;
      });
      assert.ok(visible, `${width}px: recorte de la sinopsis o imagen deformada`);
    }
  } finally {
    browser.close();
  }
});

test("un diálogo impide enfocar el fondo y Escape devuelve el foco al origen", { skip: !existsSync(chromePath) }, async () => {
  const [bundle] = await build({
    configFile: false, envFile: false, logLevel: "silent",
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    esbuild: { jsx: "automatic", jsxDev: false },
    build: { write: false, lib: { entry: "server/modalHarness.jsx", formats: ["iife"], name: "ModalTest" } }
  });
  const browser = await connectChrome();
  const evaluate = async (expression) => {
    const { result, exceptionDetails } = await browser.send("Runtime.evaluate", { expression, returnByValue: true });
    assert.ok(!exceptionDetails, exceptionDetails?.exception?.description);
    return result.value;
  };
  async function waitFor(expression) {
    for (let i = 0; i < 60; i++) {
      if (await evaluate(expression)) return;
      await delay(25);
    }
    assert.fail(expression);
  }
  try {
    await evaluate(bundle.output[0].code);
    await waitFor("!!document.querySelector('#open')");
    await evaluate("document.querySelector('#open').focus(); document.querySelector('#open').click()");
    await waitFor("!!document.querySelector('dialog:modal')");
    await evaluate("document.querySelector('#behind').focus()");
    assert.equal(await evaluate("document.activeElement.closest('dialog:modal') !== null"), true);
    for (const type of ["keyDown", "keyUp"]) {
      await browser.send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    }
    await waitFor("!document.querySelector('dialog')");
    assert.equal(await evaluate("!document.querySelector('dialog') && document.activeElement.id === 'open'"), true);
  } finally {
    browser.close();
  }
});

test("en desktop el buscador abierto ocupa el header, entre Watchlist y las notificaciones", { skip: !existsSync(chromePath) }, async () => {
  const browser = await connectChrome();
  try {
    for (const width of [1024, 1280, 1440, 1920]) {
      await browser.send("Emulation.setDeviceMetricsOverride", { width, height: 900, screenWidth: width, screenHeight: 900, deviceScaleFactor: 1, mobile: false });
      const measure = async (open) => (await browser.send("Runtime.evaluate", {
        expression: `(() => { document.querySelector('#root').innerHTML = ${JSON.stringify(desktopHeaderMarkup(open))}; document.querySelectorAll('.app-topbar-search').forEach((node) => { node.style.animation = 'none'; }); const rect = (selector) => { const node = document.querySelector(selector); if (!node) return null; const r = node.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, height: r.height, width: r.width }; }; return { header: rect('.app-topbar'), watchlist: rect('.watchlist-tab'), search: rect('.app-topbar-search'), input: rect('.app-topbar-search input'), bell: rect('.app-notifications-button'), trigger: rect('.app-topbar__search-trigger'), pageWidth: document.documentElement.scrollWidth }; })()`,
        returnByValue: true
      })).result.value;
      const closed = await measure(false);
      const open = await measure(true);
      assert.ok(open.search.left >= open.watchlist.right + 12, `${width}px: el buscador pisa la navegación ${JSON.stringify(open)}`);
      assert.ok(open.search.right <= open.bell.left, `${width}px: el buscador pisa las notificaciones`);
      assert.ok(open.input.width >= 200, `${width}px: el campo quedó demasiado angosto (${open.input.width}px)`);
      assert.ok(open.input.top >= open.header.top && open.input.bottom <= open.header.bottom, `${width}px: el campo sale del header`);
      assert.ok(Math.abs(open.header.height - closed.header.height) <= 1, `${width}px: abrir el buscador cambió el alto del header`);
      if (width >= 1280) assert.ok(open.search.left - open.watchlist.right <= 200, `${width}px: queda demasiado espacio vacío antes del buscador`);
      assert.equal(open.trigger.width, 0, `${width}px: la lupa sigue visible con el buscador abierto`);
      assert.ok(open.pageWidth <= width, `${width}px: desborde horizontal`);
    }
  } finally { browser.close(); }
});

test("el editor mantiene el cierre al enfocar campos con texto ampliado", { skip: !existsSync(chromePath) }, async () => {
  const browser = await connectChrome();
  try {
    const markup = `<div class="media-modal profile-editor-modal">
      <div class="profile-editor-modal__toolbar"><h3>Editar perfil</h3><button class="media-modal__back">×</button></div>
      <form class="profile-editor"><div style="height:1100px"></div><input aria-label="Nombre"><div style="height:700px"></div></form>
    </div>`;
    const state = await measureLayout(browser, 320, 568, markup, () => {
      document.documentElement.style.fontSize = "150%";
      const field = document.querySelector(".profile-editor input");
      const close = document.querySelector(".media-modal__back");
      const top = close.getBoundingClientRect().top;
      field.focus();
      field.scrollIntoView({ block: "start" });
      const rect = close.getBoundingClientRect();
      return {
        pinned: rect.top === top && rect.top >= 0 && field.form.scrollTop > 0,
        usable: document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2) === close,
        visible: field.getBoundingClientRect().top >= rect.bottom
      };
    });
    assert.deepEqual(state, { pinned: true, usable: true, visible: true });
  } finally {
    browser.close();
  }
});

test("el contador de Descubrí y Quitar de Viendo caben en el ancho disponible", { skip: !existsSync(chromePath) }, async () => {
  const browser = await connectChrome();
  try {
    const discover = hybridMarkup("backdrop").replace(">Filtros</button>", '><span class="discover-filterbar__count">9+</span></button>');
    const watching = `<section class="profile-watching"><div class="profile-watching__list">
      <article class="profile-watching-card">
        <div class="detail-poster"></div>
        <div class="profile-watching-card__copy"><div class="profile-watching-card__topline">
          <div><strong>Una temporada con un nombre muy largo</strong><span>Serie · 2024 · En curso</span></div>
          <button class="profile-grid__remove">Quitar</button>
        </div></div>
      </article>
    </div></section>`;
    for (const width of [320, 375, 768, 1440]) {
      const card = await measureLayout(browser, width, 800, `<div style="padding-inline:16px">${watching}</div>`, () => {
        const bounds = document.querySelector(".profile-watching-card").getBoundingClientRect();
        const action = document.querySelector(".profile-grid__remove").getBoundingClientRect();
        return { width: bounds.width, fits: action.right <= bounds.right && action.bottom <= bounds.bottom };
      });
      assert.ok(card.fits && card.width < 900, `${width}px: botón fuera de la tarjeta o columna demasiado ancha`);
      if (width <= 900) {
        const visible = await measureLayout(browser, width, 800, discover, () => {
          const count = document.querySelector(".discover-filterbar__count");
          const r = count.getBoundingClientRect();
          return r.width > 0 && r.top >= 0 && r.right <= innerWidth &&
            count.closest("button").contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
        });
        assert.ok(visible, `${width}px: contador de filtros recortado`);
      }
    }
  } finally {
    browser.close();
  }
});

test("la guía de instalación cabe sobre el dock móvil sin desbordar", { skip: !existsSync(chromePath) }, async () => {
  const browser = await connectChrome();
  try {
    const step = (title, description) => `<li><span class="install-guide__step-icon"><svg viewBox="0 0 24 24"><path d="M12 16V3m0 0L8 7m4-4 4 4M5 12v8h14v-8"></path></svg></span><div class="install-guide__step-copy"><strong>${title}</strong><span>${description}</span></div></li>`;
    const shell = `<div class="app-shell app-shell--immersive"><header class="app-topbar"><nav class="dock"><div class="dock__items"><div class="dock__nav"><button class="dock__button">Descubrí</button><button class="dock__button">En común</button><button class="dock__button">Viendo</button><button class="dock__button">Watchlist</button><button class="dock__button">Perfil</button></div></div></nav></header></div>`;
    for (const [width, height] of [[320, 568], [375, 800], [390, 800], [402, 800], [568, 320], [844, 390], [1024, 800]]) {
      await browser.send("Emulation.setDeviceMetricsOverride", { width, height, screenWidth: width, screenHeight: height, deviceScaleFactor: 1, mobile: width < 901 });
      for (const variant of ["iphone", "ipad", "ios-other", "android-native", "android-manual"]) {
        const apple = variant === "iphone" || variant === "ipad" || variant === "ios-other";
        const steps = apple ? `${variant === "ios-other" ? step("Abrí Safari", "Copiá la dirección de Cinerian y abrila en Safari.") : ""}${step("Tocá Compartir", "Desde el menú de Safari. También puede estar en la barra de direcciones.")}${step("Agregar a inicio", "Buscá esta opción en el menú. Puede decir «Agregar a pantalla de inicio».")}${step("Tocá Agregar", `¡Listo! Ya tenés Cinerian en tu ${variant === "ipad" ? "iPad" : "iPhone"}.`)}` : variant === "android-native" ? step("Agregala a tu inicio", "Tocá el botón de abajo para instalarla.") : `${step("Abrí el menú", "Buscá el menú de tu navegador.")}${step("Instalar app", "Elegí Instalar app o Agregar a pantalla principal. Si no aparece, probá desde Chrome.")}`;
        const markup = `${shell}<aside class="install-guide" role="dialog" aria-modal="false"><button class="install-guide__close">×</button><div class="install-guide__heading"><img src="${new URL("../public/icon-192.png", import.meta.url).href}" width="44" height="44"><div><h2>Instalá Cinerian</h2><p class="install-guide__subtitle">Tu próxima película, a un toque</p></div></div><ol class="install-guide__steps">${steps}</ol><div class="install-guide__actions"><button class="install-guide__install">${variant === "android-native" ? "Instalar Cinerian" : "¡Entendido!"}</button><button class="install-guide__later">Ahora no</button></div></aside>`;
        const { result } = await browser.send("Runtime.evaluate", {
          expression: `(() => { document.querySelector('#root').innerHTML = ${JSON.stringify(markup)}; const guide = document.querySelector('.install-guide'); const dock = document.querySelector('.app-topbar .dock'); const r = guide.getBoundingClientRect(); const rows = [...guide.querySelectorAll('.install-guide__steps li')].map((li) => { const icon = li.querySelector('.install-guide__step-icon').getBoundingClientRect(); const copy = li.querySelector('.install-guide__step-copy').getBoundingClientRect(); const title = li.querySelector('strong').getBoundingClientRect(); const description = li.querySelector('.install-guide__step-copy span').getBoundingClientRect(); return { columns: getComputedStyle(li).gridTemplateColumns.split(' ').length, iconRight: icon.right, copyLeft: copy.left, titleBottom: title.bottom, descriptionTop: description.top, copyRight: copy.right }; }); const primary = guide.querySelector('.install-guide__install').getBoundingClientRect(); const secondary = guide.querySelector('.install-guide__later').getBoundingClientRect(); return { display: getComputedStyle(guide).display, left: r.left, right: r.right, top: r.top, bottom: r.bottom, dockTop: dock.getBoundingClientRect().top, pageWidth: document.documentElement.scrollWidth, closeWidth: guide.querySelector('.install-guide__close').getBoundingClientRect().width, rows, primaryWidth: primary.width, guideInnerWidth: guide.clientWidth - parseFloat(getComputedStyle(guide).paddingLeft) - parseFloat(getComputedStyle(guide).paddingRight), stepsHeight: guide.querySelector('.install-guide__steps').clientHeight, primary: primary.toJSON(), secondary: secondary.toJSON() }; })()`,
          returnByValue: true
        });
        const m = result.value;
        assert.notEqual(m.display, "none", `${width}px/${variant}: un iPad ancho no debe perder la guía`);
        assert.ok(m.left >= 0 && m.right <= width, `${width}px/${variant}: guía fuera del viewport ${JSON.stringify(m)}`);
        assert.ok(m.top >= 0 && (width >= 901 || m.bottom <= m.dockTop), `${width}px/${variant}: guía pisa el dock ${JSON.stringify(m)}`);
        assert.ok(m.pageWidth <= width, `${width}px/${variant}: hay scroll horizontal`);
        assert.ok(m.closeWidth >= 44, `${width}px/${variant}: cierre difícil de tocar`);
        assert.ok(m.stepsHeight >= 36, `${width}px/${variant}: pasos inaccesibles`);
        assert.ok(m.secondary.bottom <= m.bottom && m.primary.bottom <= m.bottom, `${width}px/${variant}: acción recortada`);
        if (height <= 480) {
          assert.ok(m.primary.right <= m.secondary.left, `${width}px/${variant}: acciones superpuestas`);
        } else {
          assert.ok(Math.abs(m.primaryWidth - m.guideInnerWidth) <= 1, `${width}px/${variant}: acción principal no ocupa todo el ancho`);
          assert.ok(m.secondary.top >= m.primary.bottom, `${width}px/${variant}: acciones superpuestas`);
        }
        for (const row of m.rows) {
          assert.equal(row.columns, 2, `${width}px/${variant}: el paso no tiene dos columnas`);
          assert.ok(row.iconRight < row.copyLeft && row.copyRight <= m.right, `${width}px/${variant}: icono y texto se superponen`);
          assert.ok(row.titleBottom <= row.descriptionTop, `${width}px/${variant}: la descripción no está debajo del título`);
        }
        if (process.env.CINERIAN_PWA_SCREENSHOT_DIR && width < 901 && ["iphone", "android-native"].includes(variant)) {
          const screenshot = await browser.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
          writeFileSync(join(process.env.CINERIAN_PWA_SCREENSHOT_DIR, `cinerian-install-${variant}-${width}.png`), Buffer.from(screenshot.data, "base64"));
        }
      }
    }
  } finally { browser.close(); }
});
