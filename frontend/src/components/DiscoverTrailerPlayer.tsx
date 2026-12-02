import { useEffect, useMemo, useRef, useState, type TouchEvent as ReactTouchEvent } from "react";
import { decideTrailerAutoplayRecovery, loadTrailerVideoWithSoundPreference, recoverBlockedTrailerAutoplay, requestTrailerAutoplay, shouldRestoreTrailerSound } from "../lib/trailerPlayback";
import { completesTrailerSwipe, youtubeThumbnailUrl } from "../lib/discoverTrailer";
import { chooseTrailerPresentation, shouldExpandTrailerOnRotation, shouldLeaveTrailerOnRotation, type TrailerPresentationMode } from "../lib/trailerFullscreen";
import { markDiscoveryStartup, recordDiscoveryStartupMetric } from "../lib/discoveryStartupTiming";

type DiscoverTrailerPlayerProps = {
  selectionKey?: string;
  title: string;
  trailerUrl: string | null;
  posterUrl: string;
  backdropUrl?: string | null;
  active: boolean;
  soundEnabled: boolean;
  onSoundEnabledChange: (enabled: boolean) => void;
  keepImmersive?: boolean;
  onPresentationChange?: (active: boolean) => void;
  onNavigate?: (direction: "next" | "previous") => void;
  canNavigatePrevious?: boolean;
  canNavigateNext?: boolean;
};

type YouTubePlayer = {
  getIframe?: () => HTMLIFrameElement;
  playVideo: () => void;
  pauseVideo: () => void;
  mute: () => void;
  unMute: () => void;
  isMuted: () => boolean;
  getPlayerState: () => number;
  getVideoUrl?: () => string;
  loadVideoById: (videoId: string) => void;
  destroy: () => void;
};

type YouTubeApi = {
  Player: new (element: HTMLIFrameElement, options: {
    events: {
      onReady: (event: { target: YouTubePlayer }) => void;
      onStateChange: (event: { data: number; target?: YouTubePlayer }) => void;
      onAutoplayBlocked: () => void;
      onError: (event: { data: number }) => void;
    };
  }) => YouTubePlayer;
};

type YouTubeWindow = Window & { YT?: YouTubeApi; onYouTubeIframeAPIReady?: () => void };
let apiPromise: Promise<YouTubeApi> | null = null;
let nextDiagnosticPlayerId = 0;
let createdPlayers = 0;
let destroyedPlayers = 0;
let playerErrors = 0;

/*
  Safari en iPhone pausa el video si se le activa el sonido sin un toque. La
  primera vez que pasa lo recordamos: el resto de la sesión los tráileres
  arrancan en silencio en vez de pelear con el navegador y quedar en pausa.
*/
let browserBlocksAutoplaySound = false;
// Cuánto esperar a que el video arranque antes de pedir un toque: primero 4 s y después tandas de 2,5 s.
const PLAYBACK_FIRST_WAIT_MS = 4000;
const PLAYBACK_RETRY_WAIT_MS = 2500;
const PLAYBACK_WATCH_ROUNDS = 6;

function logTrailerDiagnostic(playerId: number, event: string, details: Record<string, unknown> = {}) {
  try {
    if (window.localStorage.getItem("cinerian:trailer-diagnostics") !== "1") return;
    console.info("[Cinerian trailer]", {
      playerId,
      event,
      visibility: document.visibilityState,
      ...details
    });
  } catch { /* El diagnóstico nunca debe afectar la reproducción. */ }
}

function loadYouTubeApi(): Promise<YouTubeApi> {
  const page = window as YouTubeWindow;
  if (page.YT?.Player) return Promise.resolve(page.YT);
  if (apiPromise) return apiPromise;
  const pending = new Promise<YouTubeApi>((resolve, reject) => {
    const previous = page.onYouTubeIframeAPIReady;
    page.onYouTubeIframeAPIReady = () => {
      previous?.();
      if (page.YT?.Player) resolve(page.YT);
      else reject(new Error("YouTube IFrame API no disponible"));
    };
    const script = document.createElement("script");
    script.src = "https://www.youtube.com/iframe_api";
    script.async = true;
    script.onerror = () => reject(new Error("No se pudo cargar YouTube IFrame API"));
    document.head.appendChild(script);
  }).catch((error) => {
    apiPromise = null;
    throw error;
  });
  apiPromise = pending;
  return pending;
}

export function buildDiscoverTrailerUrl(trailerUrl: string | null, origin: string): string | null {
  if (!trailerUrl) return null;
  try {
    const source = new URL(trailerUrl);
    const match = source.pathname.match(/^\/embed\/([A-Za-z0-9_-]+)$/);
    if (source.origin !== "https://www.youtube.com" || !match) return null;
    const url = new URL(`https://www.youtube.com/embed/${match[1]}`);
    url.searchParams.set("autoplay", "0");
    url.searchParams.set("mute", "1");
    url.searchParams.set("playsinline", "1");
    url.searchParams.set("cc_lang_pref", "es");
    url.searchParams.set("controls", "0");
    url.searchParams.set("enablejsapi", "1");
    url.searchParams.set("origin", origin);
    return url.toString();
  } catch {
    return null;
  }
}

export function isPermanentYouTubeError(code: number) {
  return code === 2 || code === 100 || code === 101 || code === 150;
}

export function youtubePlayerVideoId(url: string | null): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.origin !== "https://www.youtube.com") return null;
    const id = parsed.pathname.match(/^\/embed\/([A-Za-z0-9_-]+)$/)?.[1]
      ?? (parsed.pathname === "/watch" ? parsed.searchParams.get("v") : null);
    return id && /^[A-Za-z0-9_-]+$/.test(id) ? id : null;
  } catch { return null; }
}

export function DiscoverTrailerPlayer({ selectionKey, title, trailerUrl, posterUrl, backdropUrl, active, soundEnabled, onSoundEnabledChange, keepImmersive = false, onPresentationChange, onNavigate, canNavigatePrevious = false, canNavigateNext = false }: DiscoverTrailerPlayerProps) {
  const diagnosticPlayerId = useRef(0);
  if (!diagnosticPlayerId.current) diagnosticPlayerId.current = ++nextDiagnosticPlayerId;
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const mediaRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<YouTubePlayer | null>(null);
  const playerReadyRef = useRef(false);
  const activeRef = useRef(active);
  activeRef.current = active;
  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;
  const autoplayAttemptRef = useRef<"sound" | "muted" | null>(null);
  const autoplayBlockedRef = useRef(false);
  const loadAutoplayRetryRef = useRef(false);
  const userPausedRef = useRef(false);
  const autoplayTimerRef = useRef<number | null>(null);
  const soundCheckTimerRef = useRef<number | null>(null);
  const postPlaySoundTimerRef = useRef<number | null>(null);
  const postPlaySoundPendingRef = useRef(false);
  const postPlaySoundAttemptedRef = useRef(false);
  const hasPlayedRef = useRef(false);
  const [playingSelectionKey, setPlayingSelectionKey] = useState<string | null>(null);
  const thumbnailUrl = useMemo(() => youtubeThumbnailUrl(trailerUrl), [trailerUrl]);
  const [apiReady, setApiReady] = useState(false);
  const [apiUnavailable, setApiUnavailable] = useState(false);
  const [isMuted, setIsMuted] = useState(true);
  const [playbackState, setPlaybackState] = useState<"loading" | "playing" | "paused" | "blocked">("loading");
  const [playbackError, setPlaybackError] = useState(false);
  const [canRetry, setCanRetry] = useState(true);
  const [retryCount, setRetryCount] = useState(0);
  const [presentationMode, setPresentationMode] = useState<TrailerPresentationMode>("inline");
  const presentationModeRef = useRef<TrailerPresentationMode>("inline");
  const [mobilePresentation, setMobilePresentation] = useState(false);
  const mobilePresentationRef = useRef(false);
  const landscapeRef = useRef(false);
  const dismissedRef = useRef(false);
  const nativeOwnedRef = useRef(false);
  const nativeRequestPendingRef = useRef(false);
  const requestTokenRef = useRef(0);
  const playingRef = useRef(false);
  const navigationTouchRef = useRef<{ x: number; y: number; startedAt: number } | null>(null);
  const suppressNavigationClickRef = useRef(0);
  const availableUrl = useMemo(
    () => buildDiscoverTrailerUrl(trailerUrl, typeof window === "undefined" ? "https://cinerian.app" : window.location.origin),
    [trailerUrl]
  );
  const videoId = youtubePlayerVideoId(availableUrl);
  const selectedKey = selectionKey ?? videoId;
  const videoIdRef = useRef(videoId);
  videoIdRef.current = videoId;
  const selectedKeyRef = useRef(selectedKey);
  selectedKeyRef.current = selectedKey;
  const [iframeUrl, setIframeUrl] = useState(active ? availableUrl : null);
  const bootstrapSelectionRef = useRef<string | null>(active ? selectedKey : null);
  const embedUrl = iframeUrl;
  const loadedSelectionRef = useRef<string | null>(null);
  const lastSelectionRef = useRef<string | null>(selectedKey);
  const swipeStartRef = useRef<number | null>(null);
  playingRef.current = playbackState === "playing" && playingSelectionKey === selectedKey;
  useEffect(() => {
    if (!active || !videoId) return;
    const id = diagnosticPlayerId.current;
    window.dispatchEvent(new CustomEvent("cinerian:trailer-playback", { detail: { id, playing: playingRef.current } }));
    return () => { window.dispatchEvent(new CustomEvent("cinerian:trailer-playback", { detail: { id, playing: false } })); };
  }, [active, videoId, playbackState, playingSelectionKey, selectedKey]);
  const hasPlayableVideoRef = useRef(false);
  hasPlayableVideoRef.current = Boolean(videoId && !playbackError && !apiUnavailable);
  const showVideo = Boolean(videoId && embedUrl && !playbackError && !apiUnavailable);
  const artworkUrl = backdropUrl || (posterUrl && posterUrl !== "/images/base.png" ? posterUrl : null);

  function canControl(player: YouTubePlayer) {
    if (!playerReadyRef.current || playerRef.current !== player) return false;
    try { return Boolean((player.getIframe?.() ?? iframeRef.current)?.isConnected); }
    catch { return false; }
  }

  function playerHasSelectedVideo(player: YouTubePlayer) {
    if (loadedSelectionRef.current !== selectedKeyRef.current) return false;
    const playerUrl = player.getVideoUrl?.();
    const playerVideoId = youtubePlayerVideoId(playerUrl ?? null);
    return !playerVideoId || playerVideoId === videoIdRef.current;
  }

  function present(mode: TrailerPresentationMode) {
    presentationModeRef.current = mode;
    setPresentationMode(mode);
  }

  function leavePresentation(manual: boolean) {
    requestTokenRef.current += 1;
    if (manual) dismissedRef.current = true;
    present("inline");
    if (nativeOwnedRef.current && document.fullscreenElement === mediaRef.current) {
      void document.exitFullscreen().catch(() => undefined);
    }
    nativeOwnedRef.current = false;
    if (manual) onPresentationChange?.(false);
  }

  function enterPresentation(manual: boolean) {
    const media = mediaRef.current;
    if (!media || !mobilePresentationRef.current || !activeRef.current || !playingRef.current ||
      !hasPlayableVideoRef.current || presentationModeRef.current !== "inline" || nativeRequestPendingRef.current || (!manual && dismissedRef.current)) return;
    const token = ++requestTokenRef.current;
    const choice = chooseTrailerPresentation({
      nativeSupported: typeof media.requestFullscreen === "function" && document.fullscreenEnabled !== false,
      userActivated: manual || navigator.userActivation?.isActive === true
    });
    if (choice === "immersive") {
      present("immersive");
      onPresentationChange?.(true);
      return;
    }
    nativeRequestPendingRef.current = true;
    try {
      void media.requestFullscreen().then(() => {
        nativeRequestPendingRef.current = false;
        if (token !== requestTokenRef.current || !activeRef.current || (!manual && !landscapeRef.current)) {
          if (document.fullscreenElement === media) void document.exitFullscreen().catch(() => undefined);
          return;
        }
        if (document.fullscreenElement !== media) return;
        nativeOwnedRef.current = true;
        present("native");
        onPresentationChange?.(true);
      }).catch(() => {
        nativeRequestPendingRef.current = false;
        if (token === requestTokenRef.current && activeRef.current && (manual || landscapeRef.current)) {
          present("immersive");
          onPresentationChange?.(true);
        }
      });
    } catch {
      nativeRequestPendingRef.current = false;
      if (token === requestTokenRef.current) {
        present("immersive");
        onPresentationChange?.(true);
      }
    }
  }

  useEffect(() => {
    const orientation = window.matchMedia("(orientation: landscape)");
    const mobile = window.matchMedia("(pointer: coarse) and (max-width: 1100px)");
    landscapeRef.current = orientation.matches;
    mobilePresentationRef.current = mobile.matches;
    setMobilePresentation(mobile.matches);
    function handleOrientation() {
      const wasLandscape = landscapeRef.current;
      const isLandscape = orientation.matches;
      mobilePresentationRef.current = mobile.matches;
      setMobilePresentation(mobile.matches);
      if (wasLandscape === isLandscape) return;
      landscapeRef.current = isLandscape;
      if (!isLandscape) {
        requestTokenRef.current += 1;
        if (shouldLeaveTrailerOnRotation(wasLandscape, isLandscape, presentationModeRef.current)) leavePresentation(false);
        onPresentationChange?.(false);
        dismissedRef.current = false;
      } else if (shouldExpandTrailerOnRotation({
        wasLandscape, isLandscape, mobile: mobile.matches, active: activeRef.current,
        playing: playingRef.current, hasVideo: hasPlayableVideoRef.current,
        dismissed: dismissedRef.current, mode: presentationModeRef.current
      })) {
        enterPresentation(false);
      }
    }
    if (orientation.addEventListener) orientation.addEventListener("change", handleOrientation);
    else orientation.addListener(handleOrientation);
    if (mobile.addEventListener) mobile.addEventListener("change", handleOrientation);
    else mobile.addListener(handleOrientation);
    window.addEventListener("resize", handleOrientation);
    return () => {
      if (orientation.removeEventListener) orientation.removeEventListener("change", handleOrientation);
      else orientation.removeListener(handleOrientation);
      if (mobile.removeEventListener) mobile.removeEventListener("change", handleOrientation);
      else mobile.removeListener(handleOrientation);
      window.removeEventListener("resize", handleOrientation);
      requestTokenRef.current += 1;
      if (nativeOwnedRef.current && document.fullscreenElement === mediaRef.current) void document.exitFullscreen().catch(() => undefined);
    };
  }, []);

  useEffect(() => {
    function handleFullscreenChange() {
      if (!nativeOwnedRef.current || document.fullscreenElement === mediaRef.current) return;
      nativeOwnedRef.current = false;
      dismissedRef.current = true;
      present("inline");
      onPresentationChange?.(false);
    }
    document.addEventListener("fullscreenchange", handleFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", handleFullscreenChange);
  }, []);

  useEffect(() => {
    if (!active || !videoId || playbackError || apiUnavailable) leavePresentation(false);
  }, [active, videoId, playbackError, apiUnavailable]);

  useEffect(() => {
    if (presentationMode === "inline" || onPresentationChange) return;
    document.documentElement.classList.add("trailer-presentation");
    document.body.classList.add("trailer-presentation");
    if (presentationMode === "immersive") {
      document.documentElement.classList.add("trailer-immersive");
      document.body.classList.add("trailer-immersive");
    }
    function exitOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape" && presentationMode === "immersive") leavePresentation(true);
    }
    document.addEventListener("keydown", exitOnEscape);
    return () => {
      document.documentElement.classList.remove("trailer-presentation");
      document.body.classList.remove("trailer-presentation");
      document.documentElement.classList.remove("trailer-immersive");
      document.body.classList.remove("trailer-immersive");
      document.removeEventListener("keydown", exitOnEscape);
    };
  }, [presentationMode, onPresentationChange]);

  useEffect(() => {
    if (active && availableUrl && !iframeUrl) {
      bootstrapSelectionRef.current = selectedKey;
      setIframeUrl(availableUrl);
    }
  }, [active, availableUrl, iframeUrl, selectedKey]);

  function clearAutoplayTimer() {
    if (autoplayTimerRef.current !== null) window.clearTimeout(autoplayTimerRef.current);
    autoplayTimerRef.current = null;
  }

  function checkActualSound(player: YouTubePlayer) {
    if (soundCheckTimerRef.current !== null) window.clearTimeout(soundCheckTimerRef.current);
    soundCheckTimerRef.current = window.setTimeout(() => {
      if (!canControl(player)) return;
      const muted = player.isMuted();
      setIsMuted(muted);
      logTrailerDiagnostic(diagnosticPlayerId.current, "sound_state_confirmed", { preferredSound: soundEnabledRef.current, muted });
    }, 300);
  }

  function restorePreferredSoundAfterPlaying(player: YouTubePlayer) {
    const muted = player.isMuted();
    if (browserBlocksAutoplaySound || !shouldRestoreTrailerSound(soundEnabledRef.current, postPlaySoundAttemptedRef.current, muted, activeRef.current)) return false;
    postPlaySoundAttemptedRef.current = true;
    postPlaySoundPendingRef.current = true;
    logTrailerDiagnostic(diagnosticPlayerId.current, "post_play_unmute_requested", { preferredSound: soundEnabledRef.current, muted });
    try {
      player.unMute();
    } catch (error) {
      postPlaySoundPendingRef.current = false;
      logTrailerDiagnostic(diagnosticPlayerId.current, "post_play_unmute_failed", { errorType: error instanceof Error ? error.name : "unknown" });
      return true;
    }
    if (!postPlaySoundPendingRef.current) return true;
    postPlaySoundTimerRef.current = window.setTimeout(() => {
      if (!canControl(player) || !activeRef.current || !postPlaySoundPendingRef.current) return;
      postPlaySoundPendingRef.current = false;
      const actualMuted = player.isMuted();
      const state = player.getPlayerState();
      logTrailerDiagnostic(diagnosticPlayerId.current, "post_play_unmute_result", { preferredSound: soundEnabledRef.current, muted: actualMuted, playerState: state });
      setIsMuted(actualMuted);
      if (state === 2) browserBlocksAutoplaySound = true;
      if (state === 2 && !userPausedRef.current) {
        logTrailerDiagnostic(diagnosticPlayerId.current, "post_play_unmute_recovery", { reason: "playback_paused" });
        attemptPlayback(player, false);
      }
    }, 350);
    return true;
  }

  function confirmPlaybackStarted(player: YouTubePlayer, source: "state_change" | "timeout" | "autoplay_blocked") {
    if (!activeRef.current || !videoIdRef.current || !playerHasSelectedVideo(player)) return;
    logTrailerDiagnostic(diagnosticPlayerId.current, "playback_started", { source, active: activeRef.current, muted: player.isMuted(), preferredSound: soundEnabledRef.current });
    clearAutoplayTimer();
    autoplayAttemptRef.current = null;
    autoplayBlockedRef.current = false;
    hasPlayedRef.current = true;
    setPlayingSelectionKey(selectedKeyRef.current);
    setPlaybackState("playing");
    setIsMuted(player.isMuted());
    if (swipeStartRef.current !== null) recordDiscoveryStartupMetric("swipe_to_playing_ms", performance.now() - swipeStartRef.current);
    swipeStartRef.current = null;
    recordDiscoveryStartupMetric("youtube_iframes_active", document.querySelectorAll('iframe[src*="youtube.com/embed/"]').length);
    const usedHeap = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize;
    if (usedHeap) recordDiscoveryStartupMetric("js_heap_used_bytes", usedHeap);
    if (!restorePreferredSoundAfterPlaying(player) && !postPlaySoundPendingRef.current) checkActualSound(player);
  }

  function retryAutoplayMuted(player: YouTubePlayer, reason: "youtube_blocked" | "timeout_not_playing") {
    logTrailerDiagnostic(diagnosticPlayerId.current, "muted_retry_requested", { reason, preferredSound: soundEnabledRef.current });
    logTrailerDiagnostic(diagnosticPlayerId.current, "mute_requested", { reason });
    clearAutoplayTimer();
    if (reason === "youtube_blocked") browserBlocksAutoplaySound = true;
    autoplayAttemptRef.current = "muted";
    setIsMuted(true);
    recoverBlockedTrailerAutoplay(player, "sound");
    if (autoplayAttemptRef.current !== "muted") return;
    watchPlaybackStart(player);
  }

  // Vigila que el video arranque. Si YouTube sigue cargando, espera; si no arrancó, reintenta en silencio.
  function watchPlaybackStart(player: YouTubePlayer, round = 0) {
    clearAutoplayTimer();
    autoplayTimerRef.current = window.setTimeout(() => {
      const attempted = autoplayAttemptRef.current;
      if (!attempted || !canControl(player)) return;
      if (!playerHasSelectedVideo(player)) {
        if (round < PLAYBACK_WATCH_ROUNDS) watchPlaybackStart(player, round + 1);
        else { autoplayAttemptRef.current = null; setPlaybackState("blocked"); }
        return;
      }
      const state = player.getPlayerState();
      const decision = decideTrailerAutoplayRecovery("timeout", attempted, state);
      logTrailerDiagnostic(diagnosticPlayerId.current, "playback_timeout", { attempted, round, playerState: state, muted: player.isMuted(), preferredSound: soundEnabledRef.current, decision });
      if (decision === "playing") {
        confirmPlaybackStarted(player, "timeout");
        return;
      }
      const canRetry = activeRef.current && !userPausedRef.current;
      if (decision === "retry-muted" && canRetry) {
        retryAutoplayMuted(player, "timeout_not_playing");
        return;
      }
      if (canRetry && round < PLAYBACK_WATCH_ROUNDS) {
        // 3 = cargando: alcanza con seguir esperando.
        if (state !== 3) {
          autoplayAttemptRef.current = "muted";
          setIsMuted(true);
          requestTrailerAutoplay(player, false);
        }
        watchPlaybackStart(player, round + 1);
        return;
      }
      autoplayAttemptRef.current = null;
      autoplayBlockedRef.current = true;
      setPlaybackState("blocked");
    }, round === 0 ? PLAYBACK_FIRST_WAIT_MS : PLAYBACK_RETRY_WAIT_MS);
  }

  function attemptPlayback(player: YouTubePlayer, withSound: boolean) {
    if (!canControl(player) || !videoIdRef.current || !playerHasSelectedVideo(player)) return;
    clearAutoplayTimer();
    autoplayBlockedRef.current = false;
    autoplayAttemptRef.current = withSound ? "sound" : "muted";
    setPlaybackState("loading");
    setIsMuted(!withSound);
    logTrailerDiagnostic(diagnosticPlayerId.current, "autoplay_requested", { active: activeRef.current, withSound });
    logTrailerDiagnostic(diagnosticPlayerId.current, withSound ? "unmute_requested" : "mute_requested", { reason: withSound ? "sound_preference" : hasPlayedRef.current ? "muted_recovery_or_resume" : "initial_autoplay" });
    requestTrailerAutoplay(player, withSound);
    watchPlaybackStart(player);
  }

  useEffect(() => {
    if (lastSelectionRef.current === selectedKey) return;
    lastSelectionRef.current = selectedKey;
    swipeStartRef.current = performance.getEntriesByName("cinerian:discovery:trailer-swipe", "mark").slice(-1)[0]?.startTime ?? null;
    performance.clearMarks("cinerian:discovery:trailer-swipe");
    clearAutoplayTimer();
    if (soundCheckTimerRef.current !== null) window.clearTimeout(soundCheckTimerRef.current);
    if (postPlaySoundTimerRef.current !== null) window.clearTimeout(postPlaySoundTimerRef.current);
    soundCheckTimerRef.current = null;
    postPlaySoundTimerRef.current = null;
    postPlaySoundPendingRef.current = false;
    postPlaySoundAttemptedRef.current = false;
    autoplayAttemptRef.current = null;
    autoplayBlockedRef.current = false;
    loadAutoplayRetryRef.current = false;
    userPausedRef.current = false;
    hasPlayedRef.current = false;
    setPlayingSelectionKey(null);
    setPlaybackState("loading");
    setPlaybackError(false);
    setCanRetry(true);
    setIsMuted(playerRef.current?.isMuted() ?? true);
  }, [selectedKey]);

  useEffect(() => {
    if (!embedUrl || !iframeRef.current) {
      logTrailerDiagnostic(diagnosticPlayerId.current, "player_not_mounted", { active: activeRef.current, hasTrailer: Boolean(availableUrl) });
      return;
    }
    let cancelled = false;
    const iframe = iframeRef.current;
    let constructedPlayer: YouTubePlayer | null = null;
    logTrailerDiagnostic(diagnosticPlayerId.current, "player_waiting_for_api", { active: activeRef.current });
    setApiReady(false);
    playerReadyRef.current = false;
    setApiUnavailable(false);
    setPlaybackState("loading");
    setPlayingSelectionKey(null);
    setIsMuted(true);
    setPlaybackError(false);
    setCanRetry(true);
    void loadYouTubeApi().then((api) => {
      if (cancelled || !iframe.isConnected) return;
      logTrailerDiagnostic(diagnosticPlayerId.current, "player_constructing", { active: activeRef.current, initiallyMuted: new URL(embedUrl).searchParams.get("mute") === "1", preferredSound: soundEnabledRef.current });
      constructedPlayer = new api.Player(iframe, { events: {
        onReady: ({ target }) => {
          if (cancelled || !(target.getIframe?.() ?? iframe).isConnected) return;
          playerRef.current = target;
          playerReadyRef.current = true;
          loadedSelectionRef.current = bootstrapSelectionRef.current;
          logTrailerDiagnostic(diagnosticPlayerId.current, "player_ready", { active: activeRef.current, attached: iframe.isConnected, preferredSound: soundEnabledRef.current });
          if (activeRef.current) markDiscoveryStartup("player_ready");
          setApiReady(true);
        },
        onStateChange: ({ data, target }) => {
          const player = playerRef.current;
          if (cancelled || !player || !canControl(player) || !playerHasSelectedVideo(player) || (target && target !== player)) return;
          logTrailerDiagnostic(diagnosticPlayerId.current, "player_state", { state: data, active: activeRef.current, attempted: autoplayAttemptRef.current });
          if (data === 1 && player.getPlayerState() === 1) {
            confirmPlaybackStarted(player, "state_change");
          } else if (data === 2 || data === 0) {
            if (data === 2 && postPlaySoundPendingRef.current && activeRef.current && !userPausedRef.current) {
              browserBlocksAutoplaySound = true;
              postPlaySoundPendingRef.current = false;
              if (postPlaySoundTimerRef.current !== null) window.clearTimeout(postPlaySoundTimerRef.current);
              postPlaySoundTimerRef.current = null;
              logTrailerDiagnostic(diagnosticPlayerId.current, "post_play_unmute_result", { preferredSound: soundEnabledRef.current, muted: player.isMuted(), playerState: data });
              logTrailerDiagnostic(diagnosticPlayerId.current, "post_play_unmute_recovery", { reason: "playback_paused" });
              attemptPlayback(player, false);
              return;
            }
            setPlaybackState("paused");
          }
        },
        onAutoplayBlocked: () => {
          const player = playerRef.current;
          if (!player || !canControl(player) || !playerHasSelectedVideo(player)) return;
          const playerState = player?.getPlayerState() ?? null;
          const decision = player && autoplayAttemptRef.current ? decideTrailerAutoplayRecovery("blocked", autoplayAttemptRef.current, playerState ?? -1) : null;
          logTrailerDiagnostic(diagnosticPlayerId.current, "autoplay_blocked", { active: activeRef.current, attempted: autoplayAttemptRef.current, playerState, muted: player?.isMuted(), preferredSound: soundEnabledRef.current, decision, ignored: cancelled || !activeRef.current || userPausedRef.current || !autoplayAttemptRef.current });
          if (cancelled || !activeRef.current || userPausedRef.current || !autoplayAttemptRef.current) return;
          if (decision === "playing" && player) {
            confirmPlaybackStarted(player, "autoplay_blocked");
          } else if (decision === "retry-muted" && player) {
            retryAutoplayMuted(player, "youtube_blocked");
          } else if (autoplayAttemptRef.current === "muted" && !loadAutoplayRetryRef.current) {
            loadAutoplayRetryRef.current = true;
            attemptPlayback(player, false);
          } else {
            clearAutoplayTimer();
            autoplayAttemptRef.current = null;
            autoplayBlockedRef.current = true;
            setPlaybackState("blocked");
          }
        },
        onError: ({ data }) => {
          if (cancelled || !playerRef.current || !playerHasSelectedVideo(playerRef.current)) return;
          logTrailerDiagnostic(diagnosticPlayerId.current, "playback_failed", { youtubeError: data, permanent: isPermanentYouTubeError(data) });
          recordDiscoveryStartupMetric("youtube_player_errors", ++playerErrors);
          clearAutoplayTimer();
          autoplayAttemptRef.current = null;
          setCanRetry(!isPermanentYouTubeError(data));
          setPlaybackError(true);
        }
      } });
      playerRef.current = constructedPlayer;
      createdPlayers += 1;
      recordDiscoveryStartupMetric("youtube_instances_created", createdPlayers);
      recordDiscoveryStartupMetric("youtube_iframes_created", createdPlayers);
      logTrailerDiagnostic(diagnosticPlayerId.current, "player_created", { createdPlayers });
    }).catch((error: unknown) => {
      logTrailerDiagnostic(diagnosticPlayerId.current, "api_failed", { errorType: error instanceof Error ? error.name : "unknown" });
      if (!cancelled) { setApiUnavailable(true); setPlaybackError(true); }
    });
    return () => {
      logTrailerDiagnostic(diagnosticPlayerId.current, "player_cleanup", { active: activeRef.current, ready: playerReadyRef.current, attached: iframe.isConnected });
      cancelled = true;
      clearAutoplayTimer();
      if (soundCheckTimerRef.current !== null) window.clearTimeout(soundCheckTimerRef.current);
      if (postPlaySoundTimerRef.current !== null) window.clearTimeout(postPlaySoundTimerRef.current);
      postPlaySoundPendingRef.current = false;
      autoplayAttemptRef.current = null;
      if (constructedPlayer) {
        try {
          if (canControl(constructedPlayer)) constructedPlayer.pauseVideo();
          constructedPlayer.destroy();
        } catch { /* La limpieza no debe operar sobre un iframe ya destruido. */ }
        destroyedPlayers += 1;
        recordDiscoveryStartupMetric("youtube_instances_destroyed", destroyedPlayers);
      }
      playerReadyRef.current = false;
      playerRef.current = null;
      loadedSelectionRef.current = null;
    };
  }, [embedUrl, retryCount]);

  useEffect(() => {
    const player = playerRef.current;
    if (!player || !apiReady || !canControl(player)) {
      logTrailerDiagnostic(diagnosticPlayerId.current, "player_not_ready", { active, apiReady, hasPlayer: Boolean(player) });
      return;
    }
    if (!active || !videoId) {
      logTrailerDiagnostic(diagnosticPlayerId.current, "inactive_pause_requested");
      clearAutoplayTimer();
      postPlaySoundPendingRef.current = false;
      if (postPlaySoundTimerRef.current !== null) window.clearTimeout(postPlaySoundTimerRef.current);
      postPlaySoundTimerRef.current = null;
      autoplayAttemptRef.current = null;
      player.pauseVideo();
      setPlaybackState("paused");
      return;
    }
    if (loadedSelectionRef.current !== selectedKey) {
      clearAutoplayTimer();
      loadedSelectionRef.current = selectedKey;
      setPlaybackState("loading");
      try {
        const mutedBeforeLoad = player.isMuted();
        logTrailerDiagnostic(diagnosticPlayerId.current, "video_switch_requested", { preferredSound: soundEnabledRef.current, mutedBeforeLoad, soundBlocked: browserBlocksAutoplaySound });
        const attempt = loadTrailerVideoWithSoundPreference(player, videoId, soundEnabledRef.current, browserBlocksAutoplaySound);
        autoplayAttemptRef.current = attempt;
        setIsMuted(attempt === "muted");
        if (attempt === "muted") logTrailerDiagnostic(diagnosticPlayerId.current, "mute_requested", { reason: soundEnabledRef.current ? "previously_muted_or_blocked" : "user_preference" });
        logTrailerDiagnostic(diagnosticPlayerId.current, "video_switch_loaded", { attempt, mutedAfterLoad: player.isMuted() });
        watchPlaybackStart(player);
      } catch (error) {
        logTrailerDiagnostic(diagnosticPlayerId.current, "playback_failed", { errorType: error instanceof Error ? error.name : "unknown" });
        setPlaybackError(true);
      }
      return;
    }
    if (!userPausedRef.current && !autoplayBlockedRef.current) attemptPlayback(player, hasPlayedRef.current && soundEnabledRef.current && !browserBlocksAutoplaySound);
    else logTrailerDiagnostic(diagnosticPlayerId.current, "autoplay_skipped", { userPaused: userPausedRef.current, previousBlock: autoplayBlockedRef.current });
  }, [active, apiReady, videoId, selectedKey]);

  function resumeBlockedPlayback() {
    const player = playerRef.current;
    if (!player || !canControl(player)) return;
    userPausedRef.current = false;
    logTrailerDiagnostic(diagnosticPlayerId.current, "blocked_resume_requested");
    attemptPlayback(player, false);
  }

  function retryTrailer() {
    const player = playerRef.current;
    const selectedId = videoIdRef.current;
    setPlaybackError(false);
    setPlaybackState("loading");
    setPlayingSelectionKey(null);
    if (!player || !selectedId || !canControl(player)) {
      setApiUnavailable(false);
      setRetryCount((value) => value + 1);
      return;
    }
    try {
      loadAutoplayRetryRef.current = false;
      autoplayBlockedRef.current = false;
      autoplayAttemptRef.current = "muted";
      loadedSelectionRef.current = selectedKeyRef.current;
      loadTrailerVideoWithSoundPreference(player, selectedId, false, true);
      watchPlaybackStart(player);
    } catch (error) {
      logTrailerDiagnostic(diagnosticPlayerId.current, "playback_failed", { errorType: error instanceof Error ? error.name : "unknown" });
      setPlaybackError(true);
    }
  }

  function toggleSound() {
    const player = playerRef.current;
    if (!player || !canControl(player)) return;
    const enableSound = isMuted;
    postPlaySoundAttemptedRef.current = true;
    postPlaySoundPendingRef.current = false;
    if (postPlaySoundTimerRef.current !== null) window.clearTimeout(postPlaySoundTimerRef.current);
    postPlaySoundTimerRef.current = null;
    soundEnabledRef.current = enableSound;
    // La persona tocó el parlante: el navegador puede volver a permitir sonido.
    if (enableSound) browserBlocksAutoplaySound = false;
    onSoundEnabledChange(enableSound);
    logTrailerDiagnostic(diagnosticPlayerId.current, enableSound ? "unmute_requested" : "mute_requested", { reason: "user_toggle" });
    if (enableSound) player.unMute();
    else player.mute();
    setIsMuted(!enableSound);
    checkActualSound(player);
    if (enableSound && playbackState === "blocked") {
      userPausedRef.current = false;
      attemptPlayback(player, true);
    }
  }

  function navigateImmersive(direction: "next" | "previous") {
    if (nativeOwnedRef.current) leavePresentation(false);
    onNavigate?.(direction);
  }

  function startNavigationTouch(event: ReactTouchEvent<HTMLButtonElement>) {
    if (event.touches.length !== 1) return;
    navigationTouchRef.current = { x: event.touches[0].clientX, y: event.touches[0].clientY, startedAt: Date.now() };
  }

  function endNavigationTouch(event: ReactTouchEvent<HTMLButtonElement>) {
    const start = navigationTouchRef.current;
    navigationTouchRef.current = null;
    if (!start || event.changedTouches.length !== 1) return;
    const deltaX = event.changedTouches[0].clientX - start.x;
    const deltaY = event.changedTouches[0].clientY - start.y;
    if (Math.abs(deltaX) >= Math.abs(deltaY) || !completesTrailerSwipe(deltaY, Date.now() - start.startedAt, mediaRef.current?.clientHeight ?? 600, true)) return;
    event.preventDefault();
    suppressNavigationClickRef.current = Date.now() + 400;
    navigateImmersive(deltaY < 0 ? "next" : "previous");
  }

  return (
    <div ref={mediaRef} className={`discover-trailer__media${!showVideo ? " is-poster" : ""}${presentationMode === "immersive" || (keepImmersive && presentationMode !== "native") ? " is-immersive" : ""}`}>
      <div className="discover-trailer__frame">
        {embedUrl ? <iframe
          key={retryCount}
          ref={iframeRef}
          src={embedUrl}
          title={`Tráiler de ${title}`}
          className={!videoId || playbackError || apiUnavailable ? "is-dormant" : undefined}
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
          tabIndex={!videoId || playbackError || apiUnavailable ? -1 : undefined}
        /> : null}
        {showVideo && thumbnailUrl ? (
          <img className={`discover-trailer__cover${playingSelectionKey === selectedKey || playbackState === "blocked" ? " is-hidden" : ""}`} src={thumbnailUrl} alt="" aria-hidden="true" onLoad={() => { if (active) markDiscoveryStartup("image_ready"); }} />
        ) : artworkUrl ? (
          <img className={backdropUrl ? "discover-trailer__backdrop" : "discover-trailer__poster-fallback"} src={artworkUrl} alt={`Imagen de ${title}`} onLoad={() => { if (active) markDiscoveryStartup("image_ready"); }} />
        ) : (
          <div className="discover-trailer__missing-image">{title}</div>
        )}
      </div>
      {playbackError && canRetry ? <button type="button" className="discover-trailer__retry" onClick={retryTrailer}>Reintentar tráiler</button> : null}
      {showVideo || keepImmersive ? (
        <div className="discover-trailer__playback" aria-label="Controles del tráiler">
          {playbackState === "blocked" && active && apiReady ? <button type="button" className="discover-trailer__resume" onClick={resumeBlockedPlayback}>Reproducir tráiler</button> : null}
          {mobilePresentation && active && (playbackState === "playing" || presentationMode !== "inline" || keepImmersive) ? (
            <button type="button" className="discover-trailer__fullscreen-toggle" aria-label={presentationMode === "inline" && !keepImmersive ? "Pantalla completa" : "Salir de pantalla completa"} onClick={() => presentationMode === "inline" && !keepImmersive ? enterPresentation(true) : leavePresentation(true)}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d={presentationMode === "inline" && !keepImmersive ? "M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" : "M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5"} /></svg>
            </button>
          ) : null}
          {showVideo ? <button type="button" className="discover-trailer__sound-toggle" disabled={!apiReady} aria-label={isMuted ? "Activar sonido del tráiler" : "Silenciar tráiler"} onClick={toggleSound}>
            <span className="discover-trailer__playback-label">{isMuted ? "Activar sonido" : "Silenciar"}</span>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z" />{isMuted ? <path d="m17 9 5 6m0-6-5 6" /> : <><path d="M17 9a4 4 0 0 1 0 6" /><path d="M20 6a8 8 0 0 1 0 12" /></>}</svg>
          </button> : null}
        </div>
      ) : null}
      {keepImmersive && onNavigate ? <div className="discover-trailer__edge-navigation" aria-label="Navegar entre títulos">
        {(["previous", "next"] as const).map((direction) => <button key={direction} type="button" disabled={direction === "previous" ? !canNavigatePrevious : !canNavigateNext} className={`discover-trailer__edge-button discover-trailer__edge-button--${direction}`} aria-label={direction === "previous" ? "Título anterior" : "Siguiente título"} onTouchStart={startNavigationTouch} onTouchEnd={endNavigationTouch} onTouchCancel={() => { navigationTouchRef.current = null; }} onClick={() => { if (Date.now() >= suppressNavigationClickRef.current) navigateImmersive(direction); }}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d={direction === "previous" ? "m6 14 6-6 6 6" : "m6 10 6 6 6-6"} /></svg>
        </button>)}
      </div> : null}
    </div>
  );
}
