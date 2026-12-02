import assert from "node:assert/strict";
import { after, test } from "node:test";
import { readFileSync } from "node:fs";
import { createServer } from "vite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom" });
after(() => vite.close());
const { readTrailerSoundPreference, saveTrailerSoundPreference, requestTrailerAutoplay, loadTrailerVideoWithSoundPreference, recoverBlockedTrailerAutoplay, decideTrailerAutoplayRecovery, shouldRestoreTrailerSound } =
  await vite.ssrLoadModule("/src/lib/trailerPlayback.ts");
const { DiscoverTrailerPlayer, buildDiscoverTrailerUrl, youtubePlayerVideoId } = await vite.ssrLoadModule("/src/components/DiscoverTrailerPlayer.tsx");
const playerSource = readFileSync(new URL("../src/components/DiscoverTrailerPlayer.tsx", import.meta.url), "utf8");
const deckSource = readFileSync(new URL("../src/components/RecommendationPanel.tsx", import.meta.url), "utf8");
const styles = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");

function controls() {
  const calls = [];
  return {
    calls,
    player: {
      playVideo: () => calls.push("play"),
      mute: () => calls.push("mute"),
      unMute: () => calls.push("unmute")
    }
  };
}

test("el sonido arranca encendido y respeta por cuenta a quien lo apagó", () => {
  const values = new Map();
  const storage = { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  assert.equal(readTrailerSoundPreference(storage, "isidoro"), true);
  saveTrailerSoundPreference(storage, "isidoro", false);
  assert.equal(readTrailerSoundPreference(storage, "isidoro"), false);
  assert.equal(readTrailerSoundPreference(storage, "mauro"), true);
  saveTrailerSoundPreference(storage, "isidoro", true);
  assert.equal(readTrailerSoundPreference(storage, "isidoro"), true);
  assert.equal(readTrailerSoundPreference(null, "isidoro"), true);
});

test("el único iframe nace silenciado y su URL no depende de la preferencia de sonido", () => {
  const trailerUrl = "https://www.youtube.com/embed/AbC_123-xy";
  const muted = new URL(buildDiscoverTrailerUrl(trailerUrl, "https://cinerian.app"));
  assert.equal(muted.searchParams.get("mute"), "1");
  assert.equal(muted.searchParams.get("autoplay"), "0");

  const render = (soundEnabled) => renderToStaticMarkup(createElement(DiscoverTrailerPlayer, {
    title: "Título", trailerUrl, posterUrl: "/poster.jpg", active: true,
    soundEnabled, onSoundEnabledChange: () => {}
  }));
  assert.match(render(true), /<iframe[^>]+mute=1/);
  assert.match(render(false), /<iframe[^>]+mute=1/);
  assert.match(playerSource, /const availableUrl = useMemo\([\s\S]*?\[trailerUrl\]/);
  assert.match(playerSource, /const \[iframeUrl, setIframeUrl\] = useState\(active \? availableUrl : null\)/);
  assert.doesNotMatch(playerSource, /\[trailerUrl, soundEnabled\]/);
});

test("se observa el estado real de audio sin cambiar la preferencia ni forzar otro play", () => {
  const soundCheck = playerSource.slice(playerSource.indexOf("function checkActualSound("), playerSource.indexOf("function restorePreferredSoundAfterPlaying("));
  assert.match(soundCheck, /const muted = player\.isMuted\(\)/);
  assert.match(soundCheck, /logTrailerDiagnostic\(diagnosticPlayerId\.current, "sound_state_confirmed", \{ preferredSound: soundEnabledRef\.current, muted \}\)/);
  assert.doesNotMatch(soundCheck, /onSoundEnabledChange|playVideo|unMute\(/);
  assert.match(playerSource, /checkActualSound\(player\)/);
  assert.match(playerSource, /recoverBlockedTrailerAutoplay\(player, "sound"\)/);
  assert.match(playerSource, /onAutoplayBlocked: \(\) => \{[\s\S]*?retryAutoplayMuted\(player, "youtube_blocked"\)/);
  assert.match(playerSource, /retryAutoplayMuted\(player, "timeout_not_playing"\)/);
});

test("un timeout no silencia un video ya reproduciéndose ni se confunde con bloqueo de Safari", () => {
  assert.equal(decideTrailerAutoplayRecovery("timeout", "sound", 1), "playing");
  assert.equal(decideTrailerAutoplayRecovery("blocked", "sound", 1), "playing");
  assert.equal(decideTrailerAutoplayRecovery("timeout", "sound", 3), "unconfirmed");
  assert.equal(decideTrailerAutoplayRecovery("timeout", "sound", 0), "unconfirmed");
  assert.equal(decideTrailerAutoplayRecovery("timeout", "sound", -1), "retry-muted");
  assert.equal(decideTrailerAutoplayRecovery("blocked", "sound", 3), "retry-muted");
  assert.equal(decideTrailerAutoplayRecovery("blocked", "muted", -1), "unconfirmed");
  assert.match(playerSource, /const state = player\.getPlayerState\(\);\s*const decision = decideTrailerAutoplayRecovery\("timeout", attempted, state\)/);
  assert.match(playerSource, /if \(decision === "playing"\) \{\s*confirmPlaybackStarted\(player, "timeout"\)/);
  assert.match(playerSource, /logTrailerDiagnostic\(diagnosticPlayerId\.current, "mute_requested", \{ reason \}\)/);
  assert.match(playerSource, /preferredSound: soundEnabledRef\.current/);
  const retry = playerSource.slice(playerSource.indexOf("function retryAutoplayMuted("), playerSource.indexOf("function watchPlaybackStart("));
  assert.match(retry, /if \(reason === "youtube_blocked"\) browserBlocksAutoplaySound = true/);
});

test("un título nuevo conserva el sonido real del reproductor reutilizado sin recrear iframe", () => {
  for (const direction of ["entrada", "siguiente", "anterior", "recarga"]) {
    const { player, calls } = controls();
    assert.equal(requestTrailerAutoplay(player, false), "muted", direction);
    assert.deepEqual(calls, ["mute", "play"], direction);
  }
  assert.match(playerSource, /onReady: \(\{ target \}\) => \{[\s\S]*?setApiReady\(true\)/);
  assert.match(playerSource, /if \(!userPausedRef\.current && !autoplayBlockedRef\.current\) attemptPlayback\(player, hasPlayedRef\.current && soundEnabledRef\.current && !browserBlocksAutoplaySound\)/);
  assert.match(playerSource, /hasPlayedRef\.current = true;[\s\S]*?restorePreferredSoundAfterPlaying\(player\)/);
  const loadCalls = [];
  const unmutedPlayer = { isMuted: () => false, mute: () => loadCalls.push("mute"), loadVideoById: (id) => loadCalls.push(`load:${id}`) };
  assert.equal(loadTrailerVideoWithSoundPreference(unmutedPlayer, "Next_123", true, false), "sound");
  assert.deepEqual(loadCalls, ["load:Next_123"]);
  assert.match(playerSource, /loadedSelectionRef\.current !== selectedKey[\s\S]*?loadTrailerVideoWithSoundPreference\(player, videoId, soundEnabledRef\.current, browserBlocksAutoplaySound\)/);
  assert.match(playerSource, /autoplayAttemptRef\.current = attempt/);
  assert.match(playerSource, /video_switch_loaded", \{ attempt, mutedAfterLoad: player\.isMuted\(\) \}/);
  assert.doesNotMatch(deckSource, /<DiscoverTrailerPlayer\s+key=/);
  assert.equal((deckSource.match(/<DiscoverTrailerPlayer\b/g) ?? []).length, 1);
});

test("preferencia de silencio y restricción de audio conservan el fallback sin borrar la preferencia", () => {
  for (const [preferredSound, blocked, actualMuted] of [[false, false, false], [true, true, false], [true, false, true]]) {
    const calls = [];
    const player = { isMuted: () => actualMuted, mute: () => calls.push("mute"), loadVideoById: (id) => calls.push(`load:${id}`) };
    assert.equal(loadTrailerVideoWithSoundPreference(player, "Next_123", preferredSound, blocked), "muted");
    assert.deepEqual(calls, ["mute", "load:Next_123"]);
  }
  const restore = playerSource.slice(playerSource.indexOf("function restorePreferredSoundAfterPlaying("), playerSource.indexOf("function confirmPlaybackStarted("));
  assert.match(restore, /if \(state === 2\) browserBlocksAutoplaySound = true/);
  assert.doesNotMatch(restore, /if \(actualMuted \|\| state === 2\) browserBlocksAutoplaySound = true/);
});

test("dos transiciones reutilizan el audio elegido y un bloqueo vuelve a silencio sin perder la preferencia", () => {
  const calls = [];
  let muted = false;
  const player = {
    isMuted: () => muted,
    mute: () => { muted = true; calls.push("mute"); },
    loadVideoById: (id) => calls.push(`load:${id}`),
    playVideo: () => calls.push("play")
  };
  assert.equal(loadTrailerVideoWithSoundPreference(player, "second", true, false), "sound");
  assert.equal(loadTrailerVideoWithSoundPreference(player, "third", true, false), "sound");
  assert.deepEqual(calls, ["load:second", "load:third"]);
  assert.equal(recoverBlockedTrailerAutoplay(player, "sound"), "muted");
  assert.deepEqual(calls.slice(-2), ["mute", "play"]);
  assert.equal(loadTrailerVideoWithSoundPreference(player, "fourth", true, true), "muted");
  assert.deepEqual(calls.slice(-2), ["mute", "load:fourth"]);
});

test("la restauración posterior a PLAYING se decide una sola vez y nunca cambia la preferencia", () => {
  assert.equal(shouldRestoreTrailerSound(true, false, true, true), true);
  assert.equal(shouldRestoreTrailerSound(false, false, true, true), false);
  assert.equal(shouldRestoreTrailerSound(true, true, true, true), false);
  assert.equal(shouldRestoreTrailerSound(true, false, false, true), false);
  assert.equal(shouldRestoreTrailerSound(true, false, true, false), false);
  const restore = playerSource.slice(playerSource.indexOf("function restorePreferredSoundAfterPlaying("), playerSource.indexOf("function confirmPlaybackStarted("));
  assert.match(restore, /postPlaySoundAttemptedRef\.current = true;[\s\S]*?player\.unMute\(\)/);
  assert.match(restore, /const actualMuted = player\.isMuted\(\)/);
  assert.match(restore, /!canControl\(player\) \|\| !activeRef\.current/);
  assert.match(restore, /"post_play_unmute_requested"/);
  assert.match(restore, /"post_play_unmute_result"/);
  assert.match(restore, /"post_play_unmute_failed"/);
  assert.doesNotMatch(restore, /onSoundEnabledChange|loadVideoById|retryCount/);
  assert.match(playerSource, /postPlaySoundPendingRef\.current = false;[\s\S]*?"post_play_unmute_recovery"[\s\S]*?attemptPlayback\(player, false\)/);
  assert.match(playerSource, /"post_play_unmute_result", \{ preferredSound: soundEnabledRef\.current, muted: player\.isMuted\(\), playerState: data \}/);
});

test("preferencia silenciada inicia silenciada y bloqueos de audio no la sobrescriben", () => {
  const { player, calls } = controls();
  assert.equal(requestTrailerAutoplay(player, false), "muted");
  assert.deepEqual(calls, ["mute", "play"]);
  calls.length = 0;
  assert.equal(recoverBlockedTrailerAutoplay(player, "sound"), "muted");
  assert.deepEqual(calls, ["mute", "play"]);
  calls.length = 0;
  assert.equal(recoverBlockedTrailerAutoplay(player, "muted"), "blocked");
  assert.deepEqual(calls, []);
  assert.match(playerSource, /onAutoplayBlocked: \(\) => \{/);
  assert.match(playerSource, /logTrailerDiagnostic\(diagnosticPlayerId\.current, "muted_retry_requested"/);
  assert.doesNotMatch(playerSource, /onAutoplayBlocked:[\s\S]*?onError:[\s\S]*?onSoundEnabledChange\(false\)/);
});

test("un único iframe persiste al pasar a un backdrop, se pausa y se destruye al salir de Descubrí", () => {
  assert.match(playerSource, /const embedUrl = iframeUrl/);
  assert.match(playerSource, /if \(!active \|\| !videoId\) \{[\s\S]*?player\.pauseVideo\(\)/);
  assert.match(playerSource, /if \(canControl\(constructedPlayer\)\) constructedPlayer\.pauseVideo\(\)/);
  assert.match(playerSource, /function canControl\(player: YouTubePlayer\) \{[\s\S]*?playerReadyRef\.current[\s\S]*?isConnected/);
  assert.match(playerSource, /constructedPlayer\.destroy\(\)/);
  assert.match(playerSource, /const videoId = youtubePlayerVideoId\(availableUrl\)/);
  assert.match(deckSource, /discoverMode === "trailers" && shownTrailerItem && !isTrailerEnd \? \(/);
  assert.match(deckSource, /active=\{canPlayTrailer && trailerDetailsReady\}/);
  assert.match(deckSource, /soundEnabled=\{trailerSoundEnabled\}/);
});

test("IDs del reproductor se validan y los eventos tardíos no cambian el título actual", () => {
  assert.equal(youtubePlayerVideoId("https://www.youtube.com/embed/AbC_123-xy?playsinline=1"), "AbC_123-xy");
  assert.equal(youtubePlayerVideoId("https://www.youtube.com/watch?v=Next_123"), "Next_123");
  assert.equal(youtubePlayerVideoId("https://evil.example/watch?v=Next_123"), null);
  assert.match(playerSource, /playerHasSelectedVideo\(player\)/);
  assert.match(playerSource, /onStateChange:[\s\S]*?!playerHasSelectedVideo\(player\)/);
  assert.match(playerSource, /onError:[\s\S]*?!playerHasSelectedVideo\(playerRef\.current\)/);
  assert.match(playerSource, /lastSelectionRef\.current === selectedKey[\s\S]*?clearAutoplayTimer\(\)/);
  assert.match(playerSource, /loadedSelectionRef\.current !== selectedKeyRef\.current/);
  assert.match(deckSource, /selectionKey=\{itemKey\(shownTrailerItem\)\}/);
});

test("el autoplay silenciado no muestra avisos ni deja un bloque visual vacío", () => {
  assert.doesNotMatch(playerSource, /El navegador inició el video sin sonido|Tocá el control para activarlo|audioRestricted/);
  assert.match(playerSource, /className="discover-trailer__sound-toggle"/);
  assert.match(playerSource, /"sound_state_confirmed"|"post_play_unmute_result"/);
  assert.doesNotMatch(playerSource, /El video no arrancó solo|El video no se inició automáticamente|autoplay-hint|sound-hint/);
});

test("no superpone Play/Pausa propio y conserva solo el control de sonido", () => {
  assert.equal(new URL(buildDiscoverTrailerUrl("https://www.youtube.com/embed/AbC_123-xy", "https://cinerian.app")).searchParams.get("controls"), "0");
  assert.doesNotMatch(playerSource, /discover-trailer__playback-toggle|function togglePlayback/);
  assert.doesNotMatch(styles, /\.discover-trailer__playback-toggle/);
  assert.match(playerSource, /className="discover-trailer__sound-toggle"/);
  assert.match(styles, /\.discover-trailer__playback \{[^}]*pointer-events: none;/);
  assert.match(styles, /\.discover-trailer__playback button \{[^}]*border: 1px solid var\(--accent\);[^}]*pointer-events: auto;/);
  assert.match(styles, /\.discover-trailer__playback button:focus-visible \{ outline: 2px solid #fff;/);
});

test("el diagnóstico de autoplay es opt-in y distingue preparación, intento, bloqueo, inicio y error", () => {
  assert.match(playerSource, /localStorage\.getItem\("cinerian:trailer-diagnostics"\) !== "1"\) return/);
  for (const event of ["player_not_ready", "player_ready", "autoplay_requested", "autoplay_blocked", "playback_started", "playback_failed", "playback_timeout"]) {
    assert.match(playerSource, new RegExp(`logTrailerDiagnostic\\(diagnosticPlayerId\\.current, "${event}"`));
  }
  assert.match(playerSource, /"autoplay_blocked", \{ active: activeRef\.current, attempted: autoplayAttemptRef\.current, playerState, muted:/);
  assert.doesNotMatch(playerSource, /logTrailerDiagnostic\([^\n]*title|logTrailerDiagnostic\([^\n]*trailerUrl/);
});

test("el tráiler arranca solo: espera mientras carga, reintenta en silencio y no pelea con Safari por el sonido", () => {
  assert.match(playerSource, /if \(state !== 3\) \{[\s\S]*?requestTrailerAutoplay\(player, false\);[\s\S]*?watchPlaybackStart\(player, round \+ 1\)/);
  assert.match(playerSource, /if \(browserBlocksAutoplaySound \|\| !shouldRestoreTrailerSound\(/);
  assert.match(playerSource, /playbackState === "blocked" && active && apiReady \? <button type="button" className="discover-trailer__resume"/);
  assert.doesNotMatch(playerSource, /addEventListener\("pointerdown", resume/);
  assert.doesNotMatch(playerSource, /\}, 6000\);/);
});
