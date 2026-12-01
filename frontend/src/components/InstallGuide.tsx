import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { trackProductEvent } from "../lib/analytics";
import { ACTIVITY_TIMEOUT_MS } from "../lib/analyticsSession";
import { getPwaInstallState, getServerPwaInstallState, promptPwaInstall, subscribePwaInstall } from "../lib/pwaInstall";
import { INSTALL_GUIDE_SNOOZE_MS, mobileInstallPlatform, notificationOfferDismissalKey, readInstallGuideDismissal, shouldOfferInstallGuide, shouldOfferNotificationOffer, snoozeInstallGuide } from "../lib/pwaGuide";
import { useNotificationConnection } from "./useNotificationConnection";

type InstallGuideProps = { userId: string; ready: boolean; blocked: boolean };

function isEditing() {
  const active = document.activeElement;
  return active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement ||
    active instanceof HTMLSelectElement || active instanceof HTMLElement && active.isContentEditable;
}

export function InstallGuide({ userId, ready, blocked }: InstallGuideProps) {
  const install = useSyncExternalStore(subscribePwaInstall, getPwaInstallState, getServerPwaInstallState);
  const [editing, setEditing] = useState(() => isEditing());
  const [pageVisible, setPageVisible] = useState(() => document.visibilityState !== "hidden");
  const [visible, setVisible] = useState(false);
  const [shown, setShown] = useState(false);
  const confirmedRef = useRef(false);
  const installedOpenedAtRef = useRef(0);
  const [dismissedUntil, setDismissedUntil] = useState(() => {
    try { return readInstallGuideDismissal(window.localStorage, userId); }
    catch { return 0; }
  });
  const [notificationDismissedUntil, setNotificationDismissedUntil] = useState(() => {
    try { return Number(window.localStorage.getItem(notificationOfferDismissalKey(userId))) || 0; }
    catch { return 0; }
  });
  const platform = mobileInstallPlatform(navigator.userAgent, navigator.maxTouchPoints);
  const interrupted = blocked || editing || !pageVisible;
  const notifications = useNotificationConnection(userId, install.runningAsApp && ready && !interrupted && platform !== "other");
  const installEligible = shouldOfferInstallGuide({
    platform, runningAsApp: install.runningAsApp, installedThisSession: install.installedThisSession,
    ready, blocked: interrupted, dismissedUntil, now: Date.now()
  });
  const notificationEligible = shouldOfferNotificationOffer({
    platform, runningAsApp: install.runningAsApp, canActivate: notifications.canActivate,
    ready, blocked: interrupted, dismissedUntil: notificationDismissedUntil, now: Date.now()
  });
  const eligible = installEligible || notificationEligible;

  useEffect(() => {
    const update = () => setEditing(isEditing());
    const updateVisibility = () => setPageVisible(document.visibilityState !== "hidden");
    document.addEventListener("focusin", update);
    document.addEventListener("focusout", update);
    document.addEventListener("visibilitychange", updateVisibility);
    return () => {
      document.removeEventListener("focusin", update);
      document.removeEventListener("focusout", update);
      document.removeEventListener("visibilitychange", updateVisibility);
    };
  }, []);

  useEffect(() => {
    if (!eligible || shown) return;
    const timer = window.setTimeout(() => {
      setVisible(true);
      setShown(true);
      if (installEligible) void trackProductEvent({ eventName: "install_prompt_shown", userId });
    }, 1800);
    return () => window.clearTimeout(timer);
  }, [eligible, installEligible, shown, userId]);

  useEffect(() => {
    if (interrupted || install.installedThisSession || !eligible) setVisible(false);
  }, [interrupted, install.installedThisSession, eligible]);

  useEffect(() => {
    if (!install.installedThisSession || !pageVisible || confirmedRef.current) return;
    confirmedRef.current = true;
    void trackProductEvent({ eventName: "install_confirmed", userId });
  }, [install.installedThisSession, pageVisible, userId]);

  useEffect(() => {
    if (!install.runningAsApp || !pageVisible || Date.now() - installedOpenedAtRef.current < ACTIVITY_TIMEOUT_MS) return;
    installedOpenedAtRef.current = Date.now();
    void trackProductEvent({ eventName: "installed_app_opened", userId });
  }, [install.runningAsApp, pageVisible, userId]);

  function dismiss(snooze: boolean) {
    setVisible(false);
    if (snooze) {
      if (notificationEligible) {
        const until = Date.now() + INSTALL_GUIDE_SNOOZE_MS;
        try { window.localStorage.setItem(notificationOfferDismissalKey(userId), String(until)); }
        catch { /* El cierre sigue vigente en esta sesión. */ }
        setNotificationDismissedUntil(until);
      } else {
        try { setDismissedUntil(snoozeInstallGuide(window.localStorage, userId, Date.now())); }
        catch { setDismissedUntil(Date.now() + INSTALL_GUIDE_SNOOZE_MS); }
      }
    }
    if (installEligible) void trackProductEvent({ eventName: "install_dismissed", userId, metadata: { reason: snooze ? "later" : "close" } });
  }

  async function installApp() {
    const attempt = promptPwaInstall();
    void trackProductEvent({ eventName: "install_started", userId });
    const outcome = await attempt;
    if (outcome === "accepted") setVisible(false);
  }

  if (!visible || !eligible) return null;
  if (notificationEligible) return (
    <aside className="install-guide" role="dialog" aria-modal="false" aria-labelledby="notification-offer-title">
      <button type="button" className="install-guide__close" onClick={() => dismiss(false)} aria-label="Cerrar invitación a notificaciones">×</button>
      <div className="install-guide__heading">
        <img src="/icon-192.png?v=4" alt="" width="50" height="50" />
        <div><span className="install-guide__eyebrow">Cinerian en tu teléfono</span><h2 id="notification-offer-title">¿Querés recibir avisos?</h2></div>
      </div>
      <p>Enterate de recomendaciones y respuestas. Podés desactivarlos cuando quieras.</p>
      {notifications.error ? <p role="alert">{notifications.error}</p> : null}
      <div className="install-guide__actions">
        <button type="button" className="install-guide__install" disabled={notifications.isUpdating} onClick={() => void notifications.activate()}>
          {notifications.isUpdating ? "Activando…" : "Activar notificaciones"}
        </button>
        <button type="button" className="install-guide__later" onClick={() => dismiss(true)}>Ahora no</button>
      </div>
    </aside>
  );
  const isApple = platform === "ios-safari" || platform === "ios-other";
  return (
    <aside className="install-guide" role="dialog" aria-modal="false" aria-labelledby="install-guide-title" aria-describedby="install-guide-benefits">
      <button type="button" className="install-guide__close" onClick={() => dismiss(false)} aria-label="Cerrar guía de instalación">×</button>
      <div className="install-guide__heading">
        <img src="/icon-192.png?v=4" alt="" width="50" height="50" />
        <div><span className="install-guide__eyebrow">Cinerian en tu teléfono</span><h2 id="install-guide-title">¡Llevá Cinerian con vos!</h2></div>
      </div>
      <p id="install-guide-benefits">Acceso directo · Se siente como una app · Avisos si los activás en Mi cuenta</p>
      {isApple ? (
        platform === "ios-safari" ? (
          <ol className="install-guide__steps">
            <li><span aria-hidden="true">1</span>Tocá <strong>Compartir</strong> <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V3m0 0L8 7m4-4 4 4M5 12v8h14v-8" /></svg></li>
            <li><span aria-hidden="true">2</span>Elegí <strong>Agregar a inicio</strong> (o “Agregar a pantalla de inicio”).</li>
            <li><span aria-hidden="true">3</span>Tocá <strong>Agregar</strong> y abrí Cinerian desde su icono.</li>
          </ol>
        ) : <p className="install-guide__instruction">Abrí Cinerian en <strong>Safari</strong>. Allí tocá Compartir, elegí “Agregar a inicio” y abrila desde el icono.</p>
      ) : install.promptAvailable ? (
        <p className="install-guide__instruction">Agregala a tu pantalla de inicio en un toque.</p>
      ) : <p className="install-guide__instruction">Abrí el menú de tu navegador y buscá <strong>Instalar app</strong> o <strong>Agregar a pantalla principal</strong>. Si no aparece, probá desde Chrome.</p>}
      <div className="install-guide__actions">
        {platform === "android" && install.promptAvailable ? (
          <button type="button" className="install-guide__install" disabled={install.prompting} onClick={() => void installApp()}>
            {install.prompting ? "Abriendo…" : "Instalar Cinerian"}
          </button>
        ) : null}
        <button type="button" className="install-guide__later" onClick={() => dismiss(true)}>Ahora no</button>
      </div>
    </aside>
  );
}
