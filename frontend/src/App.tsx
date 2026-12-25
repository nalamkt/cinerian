import { AuthPanel } from "./components/AuthPanel";
import { AuthShowcase } from "./components/AuthShowcase";
import { AuthSteps } from "./components/AuthSteps";
import { AppViewStack } from "./components/AppViewStack";
import { ActivityPopover } from "./components/ActivityPopover";
import { CinerianLogo } from "./components/CinerianLogo";
import { DiscoveryHub } from "./components/DiscoveryHub";
import { FollowSuggestionsModal } from "./components/FollowSuggestionsModal";
import { InstallGuide } from "./components/InstallGuide";
import { LoadingState } from "./components/LoadingState";
import { MediaDetailsProvider } from "./components/MediaDetailsModal";
import { VisualReadyGate } from "./components/VisualReadyGate";
import { WelcomeOnboarding } from "./components/WelcomeOnboarding";
import { useAuth } from "./hooks/useAuth";
import { usePublicFeatureFlags } from "./hooks/usePublicFeatureFlags";
import { getAccessControl, isAppView, type AppView } from "./lib/access";
import type { ActivityTarget } from "./lib/activity";
import { MAIN_NAV_ITEMS, MOBILE_NAV_ITEMS, requestedApbView, resolveApbView } from "./lib/apbNavigation";
import { recordAppActivity, trackProductEvent } from "./lib/analytics";
import { readCurrentWatching, signOut, WATCHING_UPDATED_KEY } from "./lib/auth";
import { fetchDiscoverFilters } from "./lib/discoverFilters";
import { clearDiscoveryQueues } from "./lib/discoveryQueue";
import type { DiscoverFilters } from "./lib/tmdb";
import { markDiscoveryStartup } from "./lib/discoveryStartupTiming";
import { fetchUnreadInboxCount, INBOX_UPDATED_EVENT } from "./lib/inbox";
import { createAndShareInvite, PENDING_INVITE_STORAGE_KEY } from "./lib/invites";
import { clearOneSignalUser, identifyOneSignalUser } from "./lib/oneSignal";
import { recordNotificationActivity } from "./lib/pushNotifications";
import {
  buildSharedProfilePath,
  buildWatchlistComparisonPath,
  parseSharedProfilePath,
  shareProfileLink
} from "./lib/profileShare";
import { hasSupabaseEnv, supabase } from "./lib/supabase";
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Profile } from "./lib/auth";

const FeedPanel = lazy(() => import("./components/FeedPanel").then((module) => ({ default: module.FeedPanel })));
const InboxPanel = lazy(() => import("./components/InboxPanel").then((module) => ({ default: module.InboxPanel })));
const MutualPanel = lazy(() => import("./components/MutualPanel").then((module) => ({ default: module.MutualPanel })));
const ProfilePanel = lazy(() => import("./components/ProfilePanel").then((module) => ({ default: module.ProfilePanel })));
const SharedUserPage = lazy(() => import("./components/SharedUserPage").then((module) => ({ default: module.SharedUserPage })));
const UserProfilePage = lazy(() => import("./components/UserProfilePage").then((module) => ({ default: module.UserProfilePage })));
export const FEED_SCROLL_TO_TOP_EVENT = "cinerian:feed-scroll-to-top";
export const FEED_REFRESH_EDITORIAL_EVENT = "cinerian:feed-refresh-editorial";
const ACTIVE_VIEW_STORAGE_KEY = "cinerian:active-view";
const SCROLLBAR_REVEAL_SELECTOR = [
  ".timeline-editorial__grid",
  ".search-browse__rail",
  ".search-browse__talent-rail",
  ".media-modal__cast--carousel",
  ".inbox-subtabs"
].join(", ");

function getStoredActiveView(userId: string) {
  try {
    const storedView = window.localStorage.getItem(`${ACTIVE_VIEW_STORAGE_KEY}:${userId}`);
    return isAppView(storedView) ? (storedView === "inbox" ? "feed" : storedView) : null;
  } catch {
    return null;
  }
}

function getRequestedView() {
  return requestedApbView(window.location.search);
}

function DockIcon({ id }: { id: AppView }) {
  if (id === "feed") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1z" />
      </svg>
    );
  }

  if (id === "search") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="11" cy="11" r="6.5" />
        <path d="m16 16 4 4" />
      </svg>
    );
  }

  if (id === "recommendations") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="m12 3 2.6 5.27 5.82.85-4.21 4.1.99 5.78L12 16.22 6.8 19l1-5.78L3.58 9.12l5.82-.85z" />
      </svg>
    );
  }

  if (id === "mutual") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="9" cy="12" r="6" />
        <circle cx="15" cy="12" r="6" />
      </svg>
    );
  }

  if (id === "watching") {
    return <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m10 9 5 3-5 3z" /></svg>;
  }

  if (id === "watchlist") {
    return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4.5A1.5 1.5 0 0 1 6.5 3h11A1.5 1.5 0 0 1 19 4.5V21l-7-4-7 4z" /></svg>;
  }

  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="8" r="3.5" />
      <path d="M5 20a7 7 0 0 1 14 0" />
    </svg>
  );
}

function LogoutIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4" />
      <path d="M10 17l5-5-5-5" />
      <path d="M15 12H4" />
    </svg>
  );
}

type ViewSessionRef = {
  startedAt: number;
  view: AppView;
  userId: string;
};

export default function App() {
  const { session, profile, isLoading, error } = useAuth();
  const { enabledFeatures, defaultView, isLoading: isLoadingPublicConfiguration } = usePublicFeatureFlags();
  const sessionUserId = session?.user.id ?? null;
  const [localProfile, setLocalProfile] = useState<Profile | null>(profile);
  const watchingGeneration = useRef(0);
  const [activeView, setActiveView] = useState<AppView>("feed");
  const [lastMainView, setLastMainView] = useState<AppView>("recommendations");
  const [isActiveViewRestored, setIsActiveViewRestored] = useState(false);
  const [unreadInboxCount, setUnreadInboxCount] = useState(0);
  const [isActivityOpen, setIsActivityOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [isSearchBrowsing, setIsSearchBrowsing] = useState(false);
  const [isGlobalSearchOpen, setIsGlobalSearchOpen] = useState(false);
  const searchReturnRef = useRef<{ view: AppView; profileRoute: { userId?: string; username: string } | null; url: string } | null>(null);
  const searchPosition = useRef<{ y: number; key?: string; top?: number } | null>(null);
  const searchTrigger = useRef<HTMLButtonElement>(null);
  const restoreSearchPosition = useRef(false);
  const [inboxTarget, setInboxTarget] = useState<{ target: ActivityTarget; key: number } | null>(null);
  const activityContainerRef = useRef<HTMLDivElement>(null);
  const activityButtonRef = useRef<HTMLButtonElement>(null);
  const [highlightedFeedPost, setHighlightedFeedPost] = useState<{
    postId: string;
    openComments?: boolean;
    focusCommentInput?: boolean;
  } | null>(null);
  const [selectedProfileRoute, setSelectedProfileRoute] = useState<{
    userId?: string;
    username: string;
  } | null>(() => parseSharedProfilePath(window.location.pathname));
  const [shareLabel, setShareLabel] = useState("Compartir perfil");
  const [inviteLabel, setInviteLabel] = useState("Invitar");
  const [showWelcomeOnboarding, setShowWelcomeOnboarding] = useState(false);
  const [showFollowSuggestions, setShowFollowSuggestions] = useState(false);
  const [onboardingCheckedUserId, setOnboardingCheckedUserId] = useState<string | null>(null);
  const [trailerPlaying, setTrailerPlaying] = useState(false);
  const [discoverReadyUserId, setDiscoverReadyUserId] = useState<string | null>(null);
  const playingTrailerIdsRef = useRef(new Set<number>());
  const viewSessionRef = useRef<ViewSessionRef | null>(null);
  const followSuggestionsLoginRef = useRef<string | null>(null);
  const oneSignalUserRef = useRef<string | null | undefined>(undefined);
  const oneSignalLinkedRef = useRef<string | null>(null);
  const oneSignalPendingRef = useRef<string | null>(null);
  const hasAppliedDefaultViewRef = useRef(false);
  const restoredActiveViewUserRef = useRef<string | null>(null);
  const persistedActiveViewUserRef = useRef<string | null>(null);
  const lastMeasuredViewRef = useRef<string | null>(null);
  const initialUnreadUserRef = useRef<string | null>(null);
  const accessControl = useMemo(
    () =>
      getAccessControl({
        session,
        profile: localProfile,
        enabledFeatureOverrides: enabledFeatures
      }),
    [enabledFeatures, localProfile, session]
  );
  const canSearch = accessControl.canAccessView("search");
  const canDiscover = accessControl.canAccessView("recommendations");
  const hasDiscoveryAccess = canSearch || canDiscover;
  const visibleNavigationItems = useMemo(
    () => MOBILE_NAV_ITEMS.filter((item) => item.id === "recommendations" ? hasDiscoveryAccess : accessControl.canAccessView(item.id)),
    [accessControl, hasDiscoveryAccess]
  );
  const visibleDockItems = useMemo(() => visibleNavigationItems.filter((item) => item.id !== "user"), [visibleNavigationItems]);
  const isDiscoverActive = activeView === "recommendations" && !selectedProfileRoute && !isGlobalSearchOpen;

  useEffect(() => {
    const onPlayback = (event: Event) => {
      const { id, playing } = (event as CustomEvent<{ id: number; playing: boolean }>).detail;
      if (playing) playingTrailerIdsRef.current.add(id);
      else playingTrailerIdsRef.current.delete(id);
      setTrailerPlaying(playingTrailerIdsRef.current.size > 0);
    };
    window.addEventListener("cinerian:trailer-playback", onPlayback);
    return () => window.removeEventListener("cinerian:trailer-playback", onPlayback);
  }, []);

  useEffect(() => {
    if (!selectedProfileRoute && !isGlobalSearchOpen && MAIN_NAV_ITEMS.some((item) => item.id === activeView)) {
      setLastMainView(activeView);
    }
  }, [activeView, isGlobalSearchOpen, selectedProfileRoute]);

  useEffect(() => {
    if (!isActivityOpen) return;
    function closeOnOutside(event: PointerEvent) {
      if (event.target instanceof Node && !activityContainerRef.current?.contains(event.target)) {
        setIsActivityOpen(false);
      }
    }
    document.addEventListener("pointerdown", closeOnOutside);
    return () => document.removeEventListener("pointerdown", closeOnOutside);
  }, [isActivityOpen]);

  useEffect(() => {
    function dismissTopmostPopup(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) {
        return;
      }

      // El diálogo nativo recibe cancel; no cerrar un popup inerte detrás de él.
      if (document.querySelector("dialog:modal")) return;

      const dismissControls = Array.from(
        document.querySelectorAll<HTMLButtonElement>("[data-escape-dismiss]")
      ).filter((control) => {
        const style = window.getComputedStyle(control);
        return (
          !control.disabled &&
          style.display !== "none" &&
          style.visibility !== "hidden" &&
          control.getClientRects().length > 0
        );
      });
      const topmostControl = dismissControls[dismissControls.length - 1];

      if (!topmostControl) {
        return;
      }

      // Each popup exposes its own dismissal action; Escape only closes the top layer.
      event.preventDefault();
      event.stopImmediatePropagation();
      topmostControl.click();
    }

    window.addEventListener("keydown", dismissTopmostPopup, true);
    return () => window.removeEventListener("keydown", dismissTopmostPopup, true);
  }, []);

  useEffect(() => {
    const hideTimers = new WeakMap<HTMLElement, number>();

    function revealScrollbar(event: Event) {
      const target = event.target;
      if (!(target instanceof HTMLElement) || !target.matches(SCROLLBAR_REVEAL_SELECTOR)) {
        return;
      }

      const previousTimer = hideTimers.get(target);
      if (previousTimer) {
        window.clearTimeout(previousTimer);
      }

      target.classList.add("is-scrollbar-visible");
      hideTimers.set(
        target,
        window.setTimeout(() => target.classList.remove("is-scrollbar-visible"), 760)
      );
    }

    document.addEventListener("scroll", revealScrollbar, true);
    return () => document.removeEventListener("scroll", revealScrollbar, true);
  }, []);

  useEffect(() => {
    setLocalProfile(profile);
  }, [profile]);

  function acceptWatchingChange(next: Profile) {
    watchingGeneration.current += 1;
    setLocalProfile((current) => current?.id === next.id
      ? { ...current, current_watching: next.current_watching }
      : current);
  }

  useEffect(() => {
    if (!sessionUserId) return;
    const userId = sessionUserId;
    async function refreshWatching(event: StorageEvent) {
      if (event.key !== WATCHING_UPDATED_KEY + userId) return;
      const request = ++watchingGeneration.current;
      try {
        const entries = await readCurrentWatching(userId);
        if (request === watchingGeneration.current) {
          setLocalProfile((current) => current?.id === sessionUserId ? { ...current, current_watching: entries } : current);
        }
      } catch {
        // A failed refresh never replaces the last confirmed list.
      }
    }
    window.addEventListener("storage", refreshWatching);
    return () => {
      watchingGeneration.current += 1;
      window.removeEventListener("storage", refreshWatching);
    };
  }, [sessionUserId]);

  useEffect(() => {
    if (isLoading) {
      return;
    }

    if (!sessionUserId) {
      if (oneSignalUserRef.current !== null) {
        oneSignalUserRef.current = null;
        oneSignalLinkedRef.current = null;
        void clearOneSignalUser().catch(() => undefined);
      }
      return;
    }

    const pushUserId = sessionUserId;
    oneSignalUserRef.current = pushUserId;
    function linkPushUser() {
      if (oneSignalLinkedRef.current === pushUserId || oneSignalPendingRef.current === pushUserId) {
        return;
      }

      oneSignalPendingRef.current = pushUserId;
      void identifyOneSignalUser(pushUserId).then(() => {
        if (oneSignalUserRef.current === pushUserId) {
          oneSignalLinkedRef.current = pushUserId;
        }
      }).catch(() => {
        // El próximo foco o reconexión reintentará sin bloquear la app.
      }).finally(() => {
        if (oneSignalPendingRef.current === pushUserId) {
          oneSignalPendingRef.current = null;
        }
      });
    }

    linkPushUser();
    window.addEventListener("focus", linkPushUser);
    window.addEventListener("online", linkPushUser);
    return () => {
      window.removeEventListener("focus", linkPushUser);
      window.removeEventListener("online", linkPushUser);
    };
  }, [isLoading, sessionUserId]);

  useEffect(() => {
    if (!sessionUserId) {
      return;
    }
    const currentUserId = sessionUserId;

    function recordActivityIfVisible() {
      if (document.visibilityState !== "hidden") {
        void recordNotificationActivity(currentUserId);
      }
    }

    recordActivityIfVisible();
    document.addEventListener("visibilitychange", recordActivityIfVisible);
    window.addEventListener("focus", recordActivityIfVisible);
    return () => {
      document.removeEventListener("visibilitychange", recordActivityIfVisible);
      window.removeEventListener("focus", recordActivityIfVisible);
    };
  }, [sessionUserId]);

  useEffect(() => {
    if (!sessionUserId) return;
    const userId = sessionUserId;
    function activityIfVisible() {
      if (document.visibilityState === "visible") recordAppActivity(userId);
    }
    activityIfVisible();
    document.addEventListener("visibilitychange", activityIfVisible);
    window.addEventListener("focus", activityIfVisible);
    document.addEventListener("pointerdown", activityIfVisible);
    document.addEventListener("keydown", activityIfVisible);
    return () => {
      document.removeEventListener("visibilitychange", activityIfVisible);
      window.removeEventListener("focus", activityIfVisible);
      document.removeEventListener("pointerdown", activityIfVisible);
      document.removeEventListener("keydown", activityIfVisible);
    };
  }, [sessionUserId]);

  useEffect(() => {
    if (!sessionUserId || !isActiveViewRestored || restoredActiveViewUserRef.current !== sessionUserId) return;
    const view = selectedProfileRoute ? "profile" : isGlobalSearchOpen ? "search" : activeView;
    const measuredKey = `${sessionUserId}:${view}`;
    if (lastMeasuredViewRef.current === measuredKey) return;
    lastMeasuredViewRef.current = measuredKey;
    if (view === "recommendations" || view === "mutual") {
      void trackProductEvent({
        eventName: view === "recommendations" ? "discovery_opened" : "mutual_discovery_opened",
        userId: sessionUserId,
        featureKey: view
      });
    }
  }, [activeView, isActiveViewRestored, isGlobalSearchOpen, selectedProfileRoute, sessionUserId]);

  useEffect(() => {
    let isMounted = true;

    if (!sessionUserId) {
      followSuggestionsLoginRef.current = null;
      lastMeasuredViewRef.current = null;
      restoredActiveViewUserRef.current = null;
      persistedActiveViewUserRef.current = null;
      setIsActiveViewRestored(false);
      setShowWelcomeOnboarding(false);
      setShowFollowSuggestions(false);
      setOnboardingCheckedUserId(null);
      return () => {
        isMounted = false;
      };
    }

    if (!localProfile || followSuggestionsLoginRef.current === sessionUserId) {
      return () => {
        isMounted = false;
      };
    }

    const userId = sessionUserId;
    followSuggestionsLoginRef.current = userId;
    hasAppliedDefaultViewRef.current = false;
    let discoverChecksOnboarding = false;

    if (!selectedProfileRoute) {
      const requested = resolveApbView(getRequestedView(), canSearch, canDiscover);
      const stored = resolveApbView(getStoredActiveView(userId), canSearch, canDiscover);
      const preferred = resolveApbView(defaultView === "inbox" ? "feed" : defaultView, canSearch, canDiscover);
      const initial = [requested, stored, preferred].find((view) =>
        view && (view === "recommendations" ? hasDiscoveryAccess : accessControl.canAccessView(view))
      );
      const firstView = initial ?? visibleDockItems[0]?.id ?? "user";
      discoverChecksOnboarding = firstView === "recommendations";
      setActiveView(firstView);
      restoredActiveViewUserRef.current = userId;
      setIsActiveViewRestored(true);
      markDiscoveryStartup("view_restored");
      if (window.location.pathname !== "/") {
        window.history.replaceState({}, "", "/");
      }
    } else {
      restoredActiveViewUserRef.current = userId;
      setIsActiveViewRestored(true);
    }

    async function checkOnboarding() {
      const filters = await fetchDiscoverFilters(userId);
      if (!isMounted) {
        return;
      }

      // El onboarding vuelve a aparecer solo si faltan las plataformas.
      setShowWelcomeOnboarding(filters.providerIds.length === 0);
      setShowFollowSuggestions(false);
      setOnboardingCheckedUserId(userId);
      markDiscoveryStartup("onboarding_checked");
    }

    if (!discoverChecksOnboarding) {
      void checkOnboarding().catch(() => {
        // Sin filtros confirmados no decidimos si corresponde onboarding.
        // Descubrí conserva su estado de error y permite reintentar esa lectura.
      });
    }
    return () => {
      isMounted = false;
    };
  }, [accessControl, canDiscover, canSearch, defaultView, hasDiscoveryAccess, localProfile, selectedProfileRoute, sessionUserId, visibleDockItems]);

  useEffect(() => {
    const inviteCode = new URLSearchParams(window.location.search).get("invite");
    if (inviteCode) {
      window.localStorage.setItem(PENDING_INVITE_STORAGE_KEY, inviteCode);
    }
  }, []);

  useEffect(() => {
    if (selectedProfileRoute) {
      return;
    }

    if (activeView === "recommendations" ? hasDiscoveryAccess : accessControl.canAccessView(activeView)) {
      return;
    }

    const fallbackView = visibleDockItems.find((item) => item.id === defaultView)?.id ?? visibleDockItems[0]?.id ?? "user";
    setActiveView(fallbackView);
  }, [accessControl, activeView, defaultView, hasDiscoveryAccess, selectedProfileRoute, visibleDockItems]);

  useEffect(() => {
    if (hasAppliedDefaultViewRef.current || isLoadingPublicConfiguration || selectedProfileRoute || !sessionUserId) {
      return;
    }

    const requestedView = resolveApbView(getRequestedView(), canSearch, canDiscover);
    const storedView = resolveApbView(getStoredActiveView(sessionUserId), canSearch, canDiscover);
    const preferredView = resolveApbView(defaultView === "inbox" ? "feed" : defaultView, canSearch, canDiscover);
    const initialView = [requestedView, storedView, preferredView].find((view) =>
      view && (view === "recommendations" ? hasDiscoveryAccess : accessControl.canAccessView(view))
    ) ?? visibleDockItems[0]?.id ?? "user";
    if (requestedApbView(window.location.search) === "search" && canSearch) {
      searchReturnRef.current = { view: storedView ?? preferredView ?? "recommendations", profileRoute: null, url: "/" };
      setIsGlobalSearchOpen(true);
    }
    const url = new URL(window.location.href);
    const notice = url.searchParams.get("notice");
    if (initialView === "inbox" && notice && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(notice)) {
      setInboxTarget({ target: { kind: "comment", id: notice }, key: 1 });
      url.searchParams.delete("notice");
      window.history.replaceState(window.history.state, "", url);
    }
    setActiveView(initialView);
    hasAppliedDefaultViewRef.current = true;
    restoredActiveViewUserRef.current = sessionUserId;
    setIsActiveViewRestored(true);
  }, [accessControl, canDiscover, canSearch, defaultView, hasDiscoveryAccess, isLoadingPublicConfiguration, selectedProfileRoute, sessionUserId, visibleDockItems]);

  useEffect(() => {
    if (sessionUserId && persistedActiveViewUserRef.current !== sessionUserId) {
      // Nunca persistas durante el primer render de una sesión: todavía puede
      // estar aplicándose la vista que quedó guardada para esa persona.
      persistedActiveViewUserRef.current = sessionUserId;
      return;
    }

    if (
      !sessionUserId ||
      selectedProfileRoute ||
      !isActiveViewRestored ||
      restoredActiveViewUserRef.current !== sessionUserId
    ) {
      return;
    }

    try {
      window.localStorage.setItem(`${ACTIVE_VIEW_STORAGE_KEY}:${sessionUserId}`, activeView);
    } catch {
      // La navegacion sigue funcionando aunque el navegador bloquee el almacenamiento local.
    }
  }, [activeView, isActiveViewRestored, selectedProfileRoute, sessionUserId]);

  useEffect(() => {
    const lockClass = "discover-mobile-lock";
    const root = document.documentElement;
    const body = document.body;

    if (!isDiscoverActive) {
      root.classList.remove(lockClass);
      body.classList.remove(lockClass);
      return;
    }

    // Descubrí administra el espacio interno de la ficha; la página no debe desplazarse.
    window.scrollTo(0, 0);
    root.classList.add(lockClass);
    body.classList.add(lockClass);

    return () => {
      root.classList.remove(lockClass);
      body.classList.remove(lockClass);
    };
  }, [isDiscoverActive]);

  const ownProfileAction = useMemo(() => {
    return (
      <div className="profile-hero__actions profile-hero__actions--own">
        <button
          type="button"
          className="recommendation-action-button recommendation-action-button--small"
          disabled={!sessionUserId}
          data-tooltip={inviteLabel}
          aria-label={inviteLabel}
          onClick={async () => {
            if (!sessionUserId) {
              return;
            }

            try {
              const result = await createAndShareInvite();
              if (result === "cancelled") {
                return;
              }
              setInviteLabel(result === "shared" ? "Invitación enviada" : "Link copiado");
            } catch {
              setInviteLabel("No se pudo invitar");
            } finally {
              window.setTimeout(() => setInviteLabel("Invitar"), 1800);
            }
          }}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
            <circle cx="9" cy="7" r="4" />
            <path d="M19 8v6" />
            <path d="M22 11h-6" />
          </svg>
        </button>
        <button
          type="button"
          className="recommendation-action-button recommendation-action-button--small"
          disabled={!localProfile?.username}
          data-tooltip={shareLabel}
          aria-label={shareLabel}
          onClick={async () => {
            if (!localProfile?.username) {
              return;
            }

            const result = await shareProfileLink(localProfile.username);
            if (result === "cancelled") {
              return;
            }
            setShareLabel(result === "shared" ? "Compartido" : "Link copiado");
            window.setTimeout(() => setShareLabel("Compartir perfil"), 1800);
          }}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 15V4" />
            <path d="M7 8 12 3 17 8" />
            <path d="M5 13v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5" />
          </svg>
        </button>
        <button type="button" className="recommendation-action-button recommendation-action-button--small" data-tooltip="Salir" aria-label="Cerrar sesión" onClick={() => void signOut().then(() => clearDiscoveryQueues(session!.user.id))}>
          <LogoutIcon />
        </button>
      </div>
    );
  }, [inviteLabel, localProfile?.username, sessionUserId, shareLabel]);

  useEffect(() => {
    function syncRouteFromLocation() {
      setSelectedProfileRoute(parseSharedProfilePath(window.location.pathname));
    }

    window.addEventListener("popstate", syncRouteFromLocation);
    return () => window.removeEventListener("popstate", syncRouteFromLocation);
  }, []);

  useEffect(() => {
    if (!selectedProfileRoute || !localProfile?.username || !sessionUserId) return;
    const isOwnRoute = selectedProfileRoute.username.toLowerCase() === localProfile.username.toLowerCase();
    if (!isOwnRoute || new URLSearchParams(window.location.search).get("tab") !== "watchlist") return;
    setSelectedProfileRoute(null);
    setActiveView("watchlist");
    window.history.replaceState({}, "", "/?view=watchlist");
  }, [localProfile?.username, selectedProfileRoute, sessionUserId]);

  useEffect(() => {
    const currentTrackedView: AppView = selectedProfileRoute ? "user" : activeView;

    function startViewSession() {
      if (!sessionUserId) {
        viewSessionRef.current = null;
        return;
      }

      viewSessionRef.current = {
        startedAt: Date.now(),
        view: currentTrackedView,
        userId: sessionUserId
      };
    }

    function flushViewSession(reason: "view_change" | "background" | "pagehide") {
      const currentSession = viewSessionRef.current;
      if (!currentSession) {
        return;
      }

      viewSessionRef.current = null;
      const durationMs = Date.now() - currentSession.startedAt;
      if (durationMs < 3_000 || durationMs > 2 * 60 * 60 * 1000) {
        return;
      }

      void trackProductEvent({
        eventName: "view_session_recorded",
        userId: currentSession.userId,
        featureKey: currentSession.view,
        metadata: {
          durationMs,
          durationSeconds: Math.round(durationMs / 1000),
          reason,
          view: currentSession.view
        }
      });
    }

    function handleVisibilityChange() {
      if (document.visibilityState === "hidden") {
        flushViewSession("background");
        return;
      }

      startViewSession();
    }

    function handlePageHide() {
      flushViewSession("pagehide");
    }

    startViewSession();
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("pagehide", handlePageHide);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("pagehide", handlePageHide);
      flushViewSession("view_change");
    };
  }, [activeView, selectedProfileRoute, sessionUserId]);

  useEffect(() => {
    if (!sessionUserId) {
      setUnreadInboxCount(0);
      return;
    }

    const currentUserId = sessionUserId;
    let isMounted = true;

    async function loadUnreadCount() {
      try {
        const count = await fetchUnreadInboxCount(currentUserId);
        if (isMounted) {
          setUnreadInboxCount(count);
        }
      } catch {
        if (isMounted) {
          setUnreadInboxCount(0);
        }
      }
    }

    function handleInboxUpdated(event: Event) {
      const detail = (event as CustomEvent<{ userId?: string }>).detail;
      if (detail?.userId && detail.userId !== currentUserId) {
        return;
      }

      void loadUnreadCount();
    }

    window.addEventListener(INBOX_UPDATED_EVENT, handleInboxUpdated as EventListener);

    const inboxChannel = supabase
      ?.channel(`inbox-updates-${currentUserId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "recommendation_messages", filter: `recipient_id=eq.${currentUserId}` },
        () => window.dispatchEvent(new CustomEvent(INBOX_UPDATED_EVENT, { detail: { userId: currentUserId } }))
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "recommendation_message_replies", filter: `recipient_id=eq.${currentUserId}` },
        () => window.dispatchEvent(new CustomEvent(INBOX_UPDATED_EVENT, { detail: { userId: currentUserId } }))
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "feed_post_comment_notifications", filter: `recipient_user_id=eq.${currentUserId}` },
        () => window.dispatchEvent(new CustomEvent(INBOX_UPDATED_EVENT, { detail: { userId: currentUserId } }))
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "recommendation_messages", filter: `sender_id=eq.${currentUserId}` },
        () => window.dispatchEvent(new CustomEvent(INBOX_UPDATED_EVENT, { detail: { userId: currentUserId } }))
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "recommendation_message_replies", filter: `sender_id=eq.${currentUserId}` },
        () => window.dispatchEvent(new CustomEvent(INBOX_UPDATED_EVENT, { detail: { userId: currentUserId } }))
      )
      .subscribe();

    return () => {
      isMounted = false;
      window.removeEventListener(INBOX_UPDATED_EVENT, handleInboxUpdated as EventListener);
      if (inboxChannel && supabase) {
        void supabase.removeChannel(inboxChannel);
      }
    };
  }, [sessionUserId]);

  useEffect(() => {
    if (!sessionUserId) {
      initialUnreadUserRef.current = null;
      return;
    }
    if (!isActiveViewRestored && !selectedProfileRoute) return;
    if (isDiscoverActive && discoverReadyUserId !== sessionUserId) return;
    if (initialUnreadUserRef.current === sessionUserId) return;
    initialUnreadUserRef.current = sessionUserId;
    window.dispatchEvent(new CustomEvent(INBOX_UPDATED_EVENT, { detail: { userId: sessionUserId } }));
  }, [sessionUserId, isActiveViewRestored, selectedProfileRoute, isDiscoverActive, discoverReadyUserId]);

  function handleOpenUserProfile(profileRef: { userId: string; username?: string }) {
    setIsGlobalSearchOpen(false);
    void trackProductEvent({
      eventName: "profile_opened",
      userId: session?.user.id ?? null,
      featureKey: "user",
      metadata: {
        targetUserId: profileRef.userId,
        hasUsername: Boolean(profileRef.username)
      }
    });

    if (profileRef.userId === session!.user.id) {
      setSelectedProfileRoute(null);
      setActiveView("user");
      if (window.location.pathname !== "/") {
        window.history.pushState({}, "", "/");
      }
      return;
    }

    if (!profileRef.username) {
      return;
    }

    setSelectedProfileRoute({
      userId: profileRef.userId,
      username: profileRef.username
    });
    window.history.pushState({}, "", buildSharedProfilePath(profileRef.username));
  }

  function handleCompareUser(profileRef: { userId: string; username: string }) {
    handleOpenUserProfile(profileRef);
    window.history.replaceState({}, "", buildWatchlistComparisonPath(profileRef.username));
  }

  useLayoutEffect(() => {
    if (isGlobalSearchOpen || !restoreSearchPosition.current) return;
    restoreSearchPosition.current = false;
    const position = searchPosition.current;
    searchPosition.current = null;
    searchTrigger.current?.focus({ preventScroll: true });
    if (!position) return;
    const card = position.key && document.querySelector<HTMLElement>(`[data-library-key="${CSS.escape(position.key)}"]`);
    const y = card && card.offsetWidth && position.top !== undefined
      ? window.scrollY + card.getBoundingClientRect().top - position.top
      : position.y;
    window.scrollTo({ top: y, behavior: "instant" });
  }, [isGlobalSearchOpen]);

  function openGlobalSearch() {
    if (!canSearch) return;
    if (!isGlobalSearchOpen) {
      const top = searchTrigger.current?.closest("header")?.getBoundingClientRect().bottom ?? 0;
      const card = Array.from(document.querySelectorAll<HTMLElement>(".workspace-content [data-library-key]"))
        .find((el) => el.getBoundingClientRect().bottom > top);
      searchPosition.current = { y: window.scrollY, key: card?.dataset.libraryKey, top: card?.getBoundingClientRect().top };
      searchReturnRef.current = {
        view: activeView,
        profileRoute: selectedProfileRoute,
        url: `${window.location.pathname}${window.location.search}`
      };
    }
    setIsGlobalSearchOpen(true);
    setIsSearchBrowsing(false);
    setSelectedProfileRoute(null);
    setActiveView("recommendations");
    if (window.location.pathname !== "/" || new URLSearchParams(window.location.search).has("view")) {
      window.history.pushState({}, "", "/");
    }
  }

  function changeGlobalSearchQuery(value: string) {
    setSearchQuery(value);
    if (value.trim()) setIsSearchBrowsing(false);
    if (!isGlobalSearchOpen) openGlobalSearch();
  }

  function closeGlobalSearch() {
    if (document.activeElement instanceof HTMLInputElement && document.activeElement.type === "search") document.activeElement.blur();
    setIsGlobalSearchOpen(false);
    setSearchQuery("");
    setIsSearchBrowsing(false);
    const previous = searchReturnRef.current;
    searchReturnRef.current = null;
    if (!previous) return;
    restoreSearchPosition.current = true;
    setActiveView(previous.view);
    setSelectedProfileRoute(previous.profileRoute);
    if (`${window.location.pathname}${window.location.search}` !== previous.url) {
      window.history.pushState({}, "", previous.url);
    }
  }

  function handleChangeView(view: AppView) {
    if (view === "search") {
      openGlobalSearch();
      return;
    }
    const destination = resolveApbView(view, canSearch, canDiscover);
    if (!destination || !(destination === "recommendations" ? hasDiscoveryAccess : accessControl.canAccessView(destination))) return;
    if (document.activeElement instanceof HTMLInputElement && document.activeElement.type === "search") document.activeElement.blur();
    setIsActivityOpen(false);
    setIsGlobalSearchOpen(false);
    if (!selectedProfileRoute && activeView === "feed" && destination === "feed") {
      window.dispatchEvent(new CustomEvent(FEED_SCROLL_TO_TOP_EVENT));
      window.dispatchEvent(new CustomEvent(FEED_REFRESH_EDITORIAL_EVENT));
      return;
    }

    setSelectedProfileRoute(null);
    setActiveView(destination);
    if (window.location.pathname !== "/" || new URLSearchParams(window.location.search).has("view")) {
      window.history.pushState({}, "", "/");
    }
  }

  // Las vistas principales permanecen montadas incluso al visitar un perfil
  // ajeno. Sus búsquedas, filtros y mazo no vuelven a arrancar al regresar.
  function renderActiveView() {
    return (
      <AppViewStack
        key={session!.user.id}
        activeView={activeView}
        showProfile={Boolean(selectedProfileRoute)}
        deferInactive
        ready={isActiveViewRestored}
        recommendations={hasDiscoveryAccess ? (
          <DiscoveryHub
            allowSeasonNotice={isActiveViewRestored && onboardingCheckedUserId === session?.user.id && !showWelcomeOnboarding && !showFollowSuggestions && !isActivityOpen}
            userId={session!.user.id}
            currentWatching={localProfile?.current_watching ?? []}
            canSearch={canSearch}
            canDiscover={canDiscover}
            active={activeView === "recommendations" && !selectedProfileRoute}
            query={searchQuery}
            onQueryChange={changeGlobalSearchQuery}
            isBrowsing={isSearchBrowsing}
            onToggleBrowse={() => setIsSearchBrowsing((current) => !current)}
            isGlobalSearchOpen={isGlobalSearchOpen}
            onCloseSearch={closeGlobalSearch}
            onOpenUserProfile={handleOpenUserProfile}
            onInitialTitleReady={setDiscoverReadyUserId}
            onFiltersReady={(readyUserId: string, filters: DiscoverFilters) => {
              if (readyUserId !== session!.user.id) return;
              setShowWelcomeOnboarding(filters.providerIds.length === 0);
              setShowFollowSuggestions(false);
              setOnboardingCheckedUserId(readyUserId);
              markDiscoveryStartup("onboarding_checked");
            }}
          />
        ) : null}
        mutual={accessControl.canAccessView("mutual") ? (
          <Suspense fallback={<LoadingState label="Cargando En común..." />}>
          <MutualPanel
            key={session!.user.id}
            userId={session!.user.id}
            active={activeView === "mutual" && !selectedProfileRoute}
            onCompare={handleCompareUser}
          />
          </Suspense>
        ) : null}
        feed={
          <Suspense fallback={<LoadingState label="Cargando Inicio..." />}>
          <FeedPanel
            userId={session!.user.id}
            profile={localProfile}
            canAccessEditorial={accessControl.canAccessFeature("editorial")}
            canAccessPremieres={accessControl.canAccessFeature("premieres")}
            onOpenUserProfile={handleOpenUserProfile}
            onCompareUser={handleCompareUser}
            highlightedPost={highlightedFeedPost}
            onHighlightHandled={() => setHighlightedFeedPost(null)}
          />
          </Suspense>
        }
        inbox={accessControl.canAccessView("inbox") ? (
          <Suspense fallback={<LoadingState label="Cargando conversaciones..." />}>
          <InboxPanel
            userId={session!.user.id}
            active={activeView === "inbox" && !selectedProfileRoute}
            openTarget={inboxTarget}
            onTargetHandled={() => setInboxTarget(null)}
            onStartRecommendation={canSearch ? () => handleChangeView("search") : undefined}
          />
          </Suspense>
        ) : null}
        user={
          <Suspense fallback={<LoadingState label="Cargando tu cuenta..." />}>
          <ProfilePanel
            userId={session!.user.id}
            viewerUserId={session!.user.id}
            profile={localProfile}
            isOwnProfile
            watchingOnly={(isGlobalSearchOpen ? searchReturnRef.current?.view : activeView) === "watching"}
            isActive={!selectedProfileRoute && !isGlobalSearchOpen && (activeView === "watching" || activeView === "user" || activeView === "watchlist")}
            watchlistOnly={(isGlobalSearchOpen ? searchReturnRef.current?.view : activeView) === "watchlist"}
            headerAction={ownProfileAction}
            profileMessage="Tu perfil publico va juntando automaticamente lo que marcaste como visto, guardaste en Watchlist y recomendaste en Cinerian."
            onProfileUpdated={setLocalProfile}
            onWatchingUpdated={acceptWatchingChange}
            onOpenUserProfile={handleOpenUserProfile}
            onNavigateToSearch={accessControl.canAccessView("search") ? () => handleChangeView("search") : undefined}
            onNavigateToWatching={() => handleChangeView("watching")}
          />
          </Suspense>
        }
        profile={selectedProfileRoute ? (
          <Suspense fallback={<LoadingState label="Cargando perfil..." />}>
          <UserProfilePage
            key={selectedProfileRoute.userId ?? selectedProfileRoute.username}
            currentUserId={session!.user.id}
            userId={selectedProfileRoute.userId}
            username={selectedProfileRoute.username}
            onOpenUserProfile={handleOpenUserProfile}
            onNavigateToSearch={accessControl.canAccessView("search") ? () => handleChangeView("search") : undefined}
            onNavigateToWatching={() => handleChangeView("watching")}
          />
          </Suspense>
        ) : null}
      />
    );
  }

  // Supabase restaura la sesion desde localStorage al iniciar una pagina nueva.
  // Mientras esa lectura esta en curso, nunca mostramos el formulario de login:
  // Safari puede suspender y reconstruir una pestana al volver a la app.
  if (!session && isLoading && !selectedProfileRoute) {
    return (
      <div className="session-restore-gate" role="status" aria-live="polite">
        <CinerianLogo className="session-restore-gate__logo" />
        <LoadingState label="Recuperando tu sesión..." />
      </div>
    );
  }

  if (!session) {
    if (selectedProfileRoute) {
      return <Suspense fallback={<LoadingState label="Cargando perfil..." />}><SharedUserPage username={selectedProfileRoute.username} /></Suspense>;
    }

    return (
      <div className="auth-shell">
        <section className="auth-intro">
          <CinerianLogo className="auth-logo" />
          <div className="auth-intro__body">
            {/*
              Dos redacciones de la misma frase en un solo h1: la larga lleva el
              contraste con el algoritmo, que necesita lugar, y en mobile entra
              la corta. Van como spans y no como dos h1 para no repetir el
              encabezado en el arbol de accesibilidad.
            */}
            <h1>
              <span className="auth-intro__long">
                Tu ranking de películas no lo arma un algoritmo.{" "}
                <em>Lo arma tu círculo.</em>
              </span>
              <span className="auth-intro__short">
                Tu ranking lo arma <em>tu círculo</em>.
              </span>
            </h1>
            <AuthShowcase />
            <AuthSteps />
          </div>
        </section>

        <div className="auth-shell__form">
          {error ? <div className="app-alert">{error}</div> : null}
          {isLoading ? <div className="app-alert app-alert--session-status">Cargando sesión...</div> : null}
          <AuthPanel isSupabaseReady={hasSupabaseEnv} />
        </div>
      </div>
    );
  }

  return (
    <MediaDetailsProvider
      userId={session.user.id}
      profile={localProfile}
      onProfileUpdated={acceptWatchingChange}
      onOpenUserProfile={handleOpenUserProfile}
      onOpenMention={(username) => {
        setIsGlobalSearchOpen(false);
        setSelectedProfileRoute({ username });
        window.history.replaceState({}, "", buildSharedProfilePath(username));
        window.scrollTo(0, 0);
      }}
    >
      <VisualReadyGate canReveal={isActiveViewRestored} />
      {showWelcomeOnboarding && localProfile ? (
        <WelcomeOnboarding
          profile={localProfile}
          onComplete={() => {
            setShowWelcomeOnboarding(false);
            setShowFollowSuggestions(true);
          }}
        />
      ) : null}
      {!showWelcomeOnboarding && showFollowSuggestions ? (
        <FollowSuggestionsModal userId={session.user.id} onClose={() => setShowFollowSuggestions(false)} />
      ) : null}

      <InstallGuide
        key={session.user.id}
        userId={session.user.id}
        ready={isActiveViewRestored && !isLoading && !isLoadingPublicConfiguration && onboardingCheckedUserId === session.user.id && (!canDiscover || discoverReadyUserId === session.user.id)}
        blocked={showWelcomeOnboarding || showFollowSuggestions || isGlobalSearchOpen || isActivityOpen ||
          activeView === "inbox" || isDiscoverActive && trailerPlaying}
      />

      <div className={`app-shell app-shell--immersive${isDiscoverActive ? " app-shell--discover" : ""}${isGlobalSearchOpen && !selectedProfileRoute ? " app-shell--search" : ""}`}>
        {error ? <div className="app-alert app-alert--floating">{error}</div> : null}
        {isLoading ? <div className="app-alert app-alert--session-status">Cargando sesión...</div> : null}

        <header className="app-topbar">
          <div className="app-topbar__navigation">
            <button type="button" className="app-topbar__brand" onClick={() => handleChangeView(accessControl.canAccessView("feed") ? "feed" : "recommendations")} aria-label="Ir a Inicio">
              <CinerianLogo className="app-topbar__brand-logo" />
            </button>
            <nav className="dock" aria-label="Navegación principal"
              data-starting={!isActiveViewRestored ? "shell" : isDiscoverActive && canDiscover && discoverReadyUserId !== session.user.id ? "discover" : undefined}>
              <div className="dock__items">
                <div className="dock__nav">
                  {visibleNavigationItems.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className={`dock__button${item.id === "user" ? " dock__button--mobile-profile" : ""}${!selectedProfileRoute && activeView === item.id ? " is-active" : ""}`}
                      onClick={() => handleChangeView(item.id)}
                      aria-label={item.label}
                      aria-current={!selectedProfileRoute && activeView === item.id ? "page" : undefined}
                      title={item.label}
                    >
                      <span className="dock__icon"><DockIcon id={item.id} /></span>
                      <span className="dock__label">{item.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            </nav>
          </div>

          <div className="app-topbar__actions">
            {/* En desktop, el buscador abierto se dibuja acá (SearchPanel lo monta con un portal). */}
            {canSearch ? <div className="app-topbar__search-slot" id="app-topbar-search-slot" /> : null}
            {canSearch ? (
              <button ref={searchTrigger} type="button" className="app-topbar__search-trigger" onClick={openGlobalSearch} aria-label="Abrir búsqueda global" aria-expanded={isGlobalSearchOpen}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
              </button>
            ) : null}
                {accessControl.canAccessView("inbox") ? (
                  <div className="app-activity-anchor" ref={activityContainerRef}>
                  <button
                    type="button"
                    ref={activityButtonRef}
                    className={`app-notifications-button ${isActivityOpen ? "is-active" : ""}`}
                    onClick={() => setIsActivityOpen((current) => !current)}
                    aria-label={unreadInboxCount ? `Abrir actividad, ${unreadInboxCount} pendientes` : "Abrir actividad"}
                    aria-expanded={isActivityOpen}
                    aria-haspopup="dialog"
                    aria-controls={isActivityOpen ? "app-activity-popover" : undefined}
                    title="Actividad"
                  >
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 8-3 9h18c0-1-3-2-3-9Z" /><path d="M10 21h4" /></svg>
                    {unreadInboxCount > 0 ? <span className="dock__badge">{unreadInboxCount > 9 ? "9+" : unreadInboxCount}</span> : null}
                  </button>
                  {isActivityOpen ? <div id="app-activity-popover"><ActivityPopover
                    userId={session.user.id}
                    pendingCount={unreadInboxCount}
                    onClose={() => {
                      setIsActivityOpen(false);
                      activityButtonRef.current?.focus();
                    }}
                    onOpenEvent={(target) => {
                      setInboxTarget((current) => ({ target, key: (current?.key ?? 0) + 1 }));
                      handleChangeView("inbox");
                    }}
                    onOpenInbox={() => handleChangeView("inbox")}
                  /></div> : null}
                  </div>
                ) : null}
            <button type="button" className={`app-topbar__avatar${activeView === "user" && !selectedProfileRoute ? " is-active" : ""}`} onClick={() => handleChangeView(activeView === "user" && !selectedProfileRoute ? lastMainView : "user")} aria-label={activeView === "user" && !selectedProfileRoute ? "Volver a la sección anterior" : "Abrir Mi cuenta"} title="Mi cuenta">
              {localProfile?.avatar_url ? <img key={localProfile.avatar_url} src={localProfile.avatar_url} alt="" onError={(event) => { event.currentTarget.style.display = "none"; }} /> : null}
              <span>{(localProfile?.display_name || localProfile?.username || "C").charAt(0).toUpperCase()}</span>
            </button>
          </div>
        </header>
        <main className="workspace-grid workspace-grid--immersive">
          <section className={`workspace-content workspace-content--${selectedProfileRoute ? "profile" : activeView}`}>
            {renderActiveView()}
          </section>
        </main>
      </div>
    </MediaDetailsProvider>
  );
}
