export type MobileInstallPlatform = "ios-safari" | "ios-other" | "android" | "other";

export const INSTALL_GUIDE_SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;

export function mobileInstallPlatform(userAgent: string, maxTouchPoints: number): MobileInstallPlatform {
  const apple = /iPhone|iPad|iPod/i.test(userAgent) || (/Macintosh/i.test(userAgent) && maxTouchPoints > 1);
  if (apple) {
    return /Safari/i.test(userAgent) && !/CriOS|FxiOS|EdgiOS|OPiOS|GSA|DuckDuckGo/i.test(userAgent)
      ? "ios-safari" : "ios-other";
  }
  return /Android/i.test(userAgent) ? "android" : "other";
}

export function shouldOfferInstallGuide(input: {
  platform: MobileInstallPlatform;
  runningAsApp: boolean;
  installedThisSession: boolean;
  ready: boolean;
  blocked: boolean;
  dismissedUntil: number;
  dismissedThisSession?: boolean;
  now: number;
}) {
  return input.platform !== "other" && !input.runningAsApp && !input.installedThisSession &&
    input.ready && !input.blocked && !input.dismissedThisSession && input.dismissedUntil <= input.now;
}

export function shouldOfferNotificationOffer(input: {
  platform: MobileInstallPlatform;
  runningAsApp: boolean;
  canActivate: boolean;
  ready: boolean;
  blocked: boolean;
  dismissedUntil: number;
  dismissedThisSession?: boolean;
  now: number;
}) {
  return input.platform !== "other" && input.runningAsApp && input.canActivate &&
    input.ready && !input.blocked && !input.dismissedThisSession && input.dismissedUntil <= input.now;
}

export function installGuideSessionDismissalKey(userId: string) {
  return `cinerian:install-guide:session-dismissed:${userId}`;
}

export function notificationOfferSessionDismissalKey(userId: string) {
  return `cinerian:notification-offer:session-dismissed:${userId}`;
}

export function readSessionDismissal(storage: Pick<Storage, "getItem">, key: string) {
  try { return storage.getItem(key) === "1"; }
  catch { return false; }
}

export function dismissForSession(storage: Pick<Storage, "setItem">, key: string) {
  try { storage.setItem(key, "1"); }
  catch { /* El cierre sigue vigente en esta página. */ }
}

export function installGuideDismissalKey(userId: string) {
  return `cinerian:install-guide:dismissed-until:${userId}`;
}

export function notificationOfferDismissalKey(userId: string) {
  return `cinerian:notification-offer:dismissed-until:${userId}`;
}

export function readInstallGuideDismissal(storage: Pick<Storage, "getItem">, userId: string) {
  try { return Number(storage.getItem(installGuideDismissalKey(userId))) || 0; }
  catch { return 0; }
}

export function snoozeInstallGuide(storage: Pick<Storage, "setItem">, userId: string, now: number) {
  const until = now + INSTALL_GUIDE_SNOOZE_MS;
  try { storage.setItem(installGuideDismissalKey(userId), String(until)); }
  catch { /* El cierre sigue vigente en la página actual. */ }
  return until;
}
