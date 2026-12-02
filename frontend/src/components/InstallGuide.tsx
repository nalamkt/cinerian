import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { trackProductEvent } from "../lib/analytics";
import { ACTIVITY_TIMEOUT_MS } from "../lib/analyticsSession";
import { getPwaInstallState, getServerPwaInstallState, promptPwaInstall, subscribePwaInstall } from "../lib/pwaInstall";
import { INSTALL_GUIDE_SNOOZE_MS, dismissForSession, installGuideSessionDismissalKey, mobileInstallPlatform, notificationOfferDismissalKey, notificationOfferSessionDismissalKey, readInstallGuideDismissal, readSessionDismissal, shouldOfferInstallGuide, shouldOfferNotificationOffer, snoozeInstallGuide } from "../lib/pwaGuide";
import { useNotificationConnection } from "./useNotificationConnection";

type InstallGuideProps = { userId: string; ready: boolean; blocked: boolean };

function isEditing() {
  const active = document.activeElement;
  return active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement ||
    active instanceof HTMLSelectElement || active instanceof HTMLElement && active.isContentEditable;
}

type InstallStepProps = {
  icon: "safari" | "share" | "add" | "done" | "menu";
  title: string;
  description: string;
};

function InstallStep({ icon, title, description }: InstallStepProps) {
  const paths = {
    safari: <><circle cx="12" cy="12" r="8.5" /><path d="m9 15 5-6-2 5-3 1Z" /></>,
    share: <path d="M12 16V3m0 0L8 7m4-4 4 4M5 12v8h14v-8" />,
    add: <><rect x="5" y="4" width="14" height="16" rx="2" /><path d="M12 8v8m-4-4h8" /></>,
    done: <path d="m5 12 4 4L19 6" />,
    menu: <><circle cx="12" cy="5" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="12" cy="19" r="1" /></>
  };
  return <li>
    <span className="install-guide__step-icon" aria-hidden="true"><svg viewBox="0 0 24 24">{paths[icon]}</svg></span>
    <div className="install-guide__step-copy"><strong>{title}</strong><span>{description}</span></div>
  </li>;
}

export function InstallGuide({ userId, ready, blocked }: InstallGuideProps) {
  const install = useSyncExternalStore(subscribePwaInstall, getPwaInstallState, getServerPwaInstallState);
  const [editing, setEditing] = useState(() => isEditing());
  const [pageVisible, setPageVisible] = useState(() => document.visibilityState !== "hidden");
  const shownInstallRef = useRef(false);
  const [dismissedThisSession, setDismissedThisSession] = useState(() => {
    try { return readSessionDismissal(window.sessionStorage, installGuideSessionDismissalKey(userId)); }
    catch { return false; }
  });
  const [notificationDismissedThisSession, setNotificationDismissedThisSession] = useState(() => {
    try { return readSessionDismissal(window.sessionStorage, notificationOfferSessionDismissalKey(userId)); }
    catch { return false; }
  });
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
    ready, blocked: interrupted || install.prompting, dismissedUntil, dismissedThisSession, now: Date.now()
  });
  const notificationEligible = shouldOfferNotificationOffer({
    platform, runningAsApp: install.runningAsApp, canActivate: notifications.canActivate,
    ready, blocked: interrupted, dismissedUntil: notificationDismissedUntil,
    dismissedThisSession: notificationDismissedThisSession, now: Date.now()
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
    setEditing(isEditing());
  }, [ready, blocked]);

  useEffect(() => {
    if (!installEligible || shownInstallRef.current) return;
    shownInstallRef.current = true;
    void trackProductEvent({ eventName: "install_prompt_shown", userId });
  }, [installEligible, userId]);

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
    } else if (notificationEligible) {
      try { dismissForSession(window.sessionStorage, notificationOfferSessionDismissalKey(userId)); }
      catch { /* La sesión actual sigue cerrada. */ }
      setNotificationDismissedThisSession(true);
    } else {
      try { dismissForSession(window.sessionStorage, installGuideSessionDismissalKey(userId)); }
      catch { /* La sesión actual sigue cerrada. */ }
      setDismissedThisSession(true);
    }
    if (installEligible) void trackProductEvent({ eventName: "install_dismissed", userId, metadata: { reason: snooze ? "later" : "close" } });
  }

  async function installApp() {
    const attempt = promptPwaInstall();
    void trackProductEvent({ eventName: "install_started", userId });
    const outcome = await attempt;
    if (outcome === "accepted" || outcome === "dismissed") {
      try { dismissForSession(window.sessionStorage, installGuideSessionDismissalKey(userId)); }
      catch { /* La sesión actual sigue cerrada. */ }
      setDismissedThisSession(true);
    }
  }

  if (!eligible) return null;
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
  const isIpad = /iPad/i.test(navigator.userAgent) || /Macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1;
  return (
    <aside className="install-guide" role="dialog" aria-modal="false" aria-labelledby="install-guide-title">
      <button type="button" className="install-guide__close" onClick={() => dismiss(false)} aria-label="Cerrar guía de instalación">×</button>
      <div className="install-guide__heading">
        <img src="/icon-192.png?v=4" alt="" width="44" height="44" />
        <div><h2 id="install-guide-title">Instalá Cinerian</h2><p className="install-guide__subtitle">Tu próxima película, a un toque</p></div>
      </div>
      <ol className="install-guide__steps">
        {isApple ? <>
          {platform === "ios-other" ? <InstallStep icon="safari" title="Abrí Safari" description="Copiá la dirección de Cinerian y abrila en Safari." /> : null}
          <InstallStep icon="share" title="Tocá Compartir" description="Desde el menú de Safari. También puede estar en la barra de direcciones." />
          <InstallStep icon="add" title="Agregar a inicio" description="Buscá esta opción en el menú. Puede decir «Agregar a pantalla de inicio»." />
          <InstallStep icon="done" title="Tocá Agregar" description={`¡Listo! Ya tenés Cinerian en tu ${isIpad ? "iPad" : "iPhone"}.`} />
        </> : install.promptAvailable ? (
          <InstallStep icon="add" title="Agregala a tu inicio" description="Tocá el botón de abajo para instalarla." />
        ) : <>
          <InstallStep icon="menu" title="Abrí el menú" description="Buscá el menú de tu navegador." />
          <InstallStep icon="add" title="Instalar app" description="Elegí Instalar app o Agregar a pantalla principal. Si no aparece, probá desde Chrome." />
        </>}
      </ol>
      <div className="install-guide__actions">
        {platform === "android" && install.promptAvailable ? (
          <button type="button" className="install-guide__install" disabled={install.prompting} onClick={() => void installApp()}>
            {install.prompting ? "Abriendo…" : "Instalar Cinerian"}
          </button>
        ) : <button type="button" className="install-guide__install" onClick={() => dismiss(false)}>¡Entendido!</button>}
        <button type="button" className="install-guide__later" onClick={() => dismiss(true)}>Ahora no</button>
      </div>
    </aside>
  );
}
