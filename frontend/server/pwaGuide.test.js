import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  INSTALL_GUIDE_SNOOZE_MS, dismissForSession, installGuideDismissalKey, installGuideSessionDismissalKey, mobileInstallPlatform,
  notificationOfferDismissalKey, notificationOfferSessionDismissalKey, readInstallGuideDismissal, readSessionDismissal, shouldOfferInstallGuide,
  shouldOfferNotificationOffer, snoozeInstallGuide
} from "../src/lib/pwaGuide.ts";

const source = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("reconoce Safari iPhone, iPadOS, otros navegadores iOS y Android", () => {
  assert.equal(mobileInstallPlatform("Mozilla/5.0 (iPhone) AppleWebKit Safari/604.1", 5), "ios-safari");
  assert.equal(mobileInstallPlatform("Mozilla/5.0 (iPad) CriOS/120 Safari/604.1", 5), "ios-other");
  assert.equal(mobileInstallPlatform("Mozilla/5.0 (Macintosh) AppleWebKit Safari/604.1", 5), "ios-safari");
  assert.equal(mobileInstallPlatform("Mozilla/5.0 (Android 14) Chrome/120", 5), "android");
  assert.equal(mobileInstallPlatform("Mozilla/5.0 (Macintosh) Safari/604.1", 0), "other");
});

test("no ofrece la guía en app instalada, onboarding, escritura o reproducción", () => {
  const base = { platform: "android", runningAsApp: false, installedThisSession: false,
    ready: true, blocked: false, dismissedUntil: 0, now: 100 };
  assert.equal(shouldOfferInstallGuide(base), true);
  for (const change of [{ runningAsApp: true }, { installedThisSession: true },
    { ready: false }, { blocked: true }, { platform: "other" }, { dismissedUntil: 101 }]) {
    assert.equal(shouldOfferInstallGuide({ ...base, ...change }), false);
  }
});

test("Ahora no dura siete días y se guarda por cuenta", () => {
  const entries = new Map();
  const storage = { getItem: (key) => entries.get(key) ?? null, setItem: (key, value) => entries.set(key, value) };
  const now = 1000;
  const until = snoozeInstallGuide(storage, "user-a", now);
  assert.equal(until, now + INSTALL_GUIDE_SNOOZE_MS);
  assert.equal(readInstallGuideDismissal(storage, "user-a"), until);
  assert.equal(readInstallGuideDismissal(storage, "user-b"), 0);
  assert.notEqual(installGuideDismissalKey("user-a"), installGuideDismissalKey("user-b"));
  assert.notEqual(notificationOfferDismissalKey("user-a"), notificationOfferDismissalKey("user-b"));
  assert.notEqual(notificationOfferDismissalKey("user-a"), installGuideDismissalKey("user-a"));
  assert.equal(shouldOfferInstallGuide({ platform: "ios-safari", runningAsApp: false,
    installedThisSession: false, ready: true, blocked: false, dismissedUntil: until, now: until }), true);
});

test("Entendido y X cierran solo esta sesión y solo para la cuenta actual", () => {
  const entries = new Map();
  const storage = { getItem: (key) => entries.get(key) ?? null, setItem: (key, value) => entries.set(key, value) };
  const key = installGuideSessionDismissalKey("user-a");
  const base = { platform: "ios-safari", runningAsApp: false, installedThisSession: false,
    ready: true, blocked: false, dismissedUntil: 0, dismissedThisSession: false, now: 100 };
  assert.equal(shouldOfferInstallGuide(base), true);
  dismissForSession(storage, key);
  assert.equal(readSessionDismissal(storage, key), true);
  assert.equal(readSessionDismissal(storage, installGuideSessionDismissalKey("user-b")), false);
  assert.equal(readSessionDismissal(storage, notificationOfferSessionDismissalKey("user-a")), false);
  assert.equal(shouldOfferInstallGuide({ ...base, dismissedThisSession: readSessionDismissal(storage, key) }), false);
  assert.equal(shouldOfferInstallGuide({ ...base, blocked: true }), false);
  assert.equal(shouldOfferInstallGuide(base), true);
  assert.equal(shouldOfferInstallGuide({ ...base, runningAsApp: true }), false);
});

test("la guía responde al quedar elegible sin temporizador ni estado mostrado irreversible", () => {
  const guide = source("../src/components/InstallGuide.tsx");
  assert.doesNotMatch(guide, /setTimeout\(|\[shown, setShown\]/);
  assert.match(guide, /if \(!eligible\) return null/);
  assert.match(guide, /window\.sessionStorage/);
  assert.match(guide, /install\.prompting/);
  assert.doesNotMatch(guide, /outcome === "accepted"[\s\S]{0,160}install_confirmed/);
});

test("el aviso de notificaciones requiere app instalada y dispositivo activable", () => {
  const base = { platform: "ios-safari", runningAsApp: true, canActivate: true,
    ready: true, blocked: false, dismissedUntil: 0, now: 100 };
  assert.equal(shouldOfferNotificationOffer(base), true);
  for (const change of [{ runningAsApp: false }, { canActivate: false }, { ready: false },
    { blocked: true }, { platform: "other" }, { dismissedUntil: 101 }]) {
    assert.equal(shouldOfferNotificationOffer({ ...base, ...change }), false);
  }
  const guide = source("../src/components/InstallGuide.tsx");
  assert.match(guide, /onClick=\{\(\) => void notifications\.activate\(\)\}/);
  assert.match(guide, /¿Querés recibir avisos\?/);
});

test("solo Android con oportunidad real muestra la acción nativa; iOS no pide permisos", () => {
  const guide = source("../src/components/InstallGuide.tsx");
  const app = source("../src/App.tsx");
  const player = source("../src/components/DiscoverTrailerPlayer.tsx");
  assert.match(guide, /platform === "android" && install\.promptAvailable/);
  assert.match(guide, /promptPwaInstall\(\)/);
  assert.doesNotMatch(guide, /enableOneSignalPush|requestPermission/);
  assert.match(guide, /Agregar a inicio/);
  assert.match(app, /showWelcomeOnboarding \|\| showFollowSuggestions/);
  assert.match(app, /isDiscoverActive && trailerPlaying/);
  assert.match(app, /onboardingCheckedUserId === session\.user\.id/);
  assert.match(app, /playingTrailerIdsRef\.current\.size > 0/);
  assert.match(player, /cinerian:trailer-playback/);
});

test("Entendido solo cierra la guía y el aviso conserva las variantes de instalación", () => {
  const guide = source("../src/components/InstallGuide.tsx");
  assert.match(guide, /Instalá Cinerian/);
  assert.match(guide, /Tu próxima película, a un toque/);
  assert.match(guide, /¡Entendido!<\/button>/);
  assert.match(guide, /className="install-guide__install" onClick=\{\(\) => dismiss\(false\)\}/);
  assert.match(guide, /install\.installedThisSession[^\n]*confirmedRef\.current/);
  assert.match(guide, /plataforma === "ios-other"|platform === "ios-other"/);
  assert.match(guide, /barra de direcciones/);
  assert.match(guide, /isIpad \? "iPad" : "iPhone"/);
  assert.match(guide, /platform === "android" && install\.promptAvailable/);
  assert.doesNotMatch(guide, /install-guide-benefits|Acceso directo ·/);
});

test("registra evidencia real de instalación y deja analítica pendiente de migración", () => {
  const guide = source("../src/components/InstallGuide.tsx");
  const analytics = source("../src/lib/analytics.ts");
  const sql = source("../../supabase/pwa_install_events.sql");
  for (const name of ["install_prompt_shown", "install_started", "install_dismissed", "install_confirmed", "installed_app_opened"]) {
    assert.match(guide, new RegExp(name));
    assert.match(analytics, new RegExp(name));
    assert.match(sql, new RegExp(name));
  }
  assert.match(guide, /install\.installedThisSession/);
  assert.match(guide, /install\.runningAsApp/);
  assert.match(analytics, /input\.eventName === "installed_app_opened" \? sessionId : null/);
  assert.match(sql, /begin;[\s\S]+commit;/);
  assert.doesNotMatch(guide, /accepted[\s\S]{0,80}install_confirmed/);
});
