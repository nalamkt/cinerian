import { useEffect, useState } from "react";

const start = Date.parse("2026-12-01T00:00:00-03:00");
const end = Date.parse("2027-01-03T00:00:00-03:00");

export function christmasSeason(now = Date.now()) {
  return now >= start && now < end;
}

export function useChristmasSeason() {
  const [active, setActive] = useState(() => christmasSeason());
  useEffect(() => {
    let timer: number | undefined;
    function update() {
      window.clearTimeout(timer);
      const now = Date.now();
      setActive(christmasSeason(now));
      if (now < end) timer = window.setTimeout(update, Math.min(2_147_000_000, (now < start ? start : end) - now));
    }
    update();
    window.addEventListener("pageshow", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pageshow", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
  return active;
}

function disabledKey(userId: string) {
  return "cinerian:christmas-2026:disabled:" + userId;
}

export function christmasDefault(userId: string) {
  if (!christmasSeason()) return false;
  try { return localStorage.getItem(disabledKey(userId)) !== "1"; } catch { return true; }
}

export function useChristmasDiscovery(userId: string) {
  const seasonal = useChristmasSeason();
  const key = disabledKey(userId);
  const [enabled, setEnabled] = useState(() => christmasDefault(userId));
  const noticeKey = "cinerian:christmas-2026:notice:" + userId;
  const [dismissed, setDismissed] = useState(() => {
    try { return sessionStorage.getItem(noticeKey) === "1"; } catch { return false; }
  });
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === key) setEnabled(event.newValue !== "1");
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [key]);
  function dismiss() {
    setDismissed(true);
    try { sessionStorage.setItem(noticeKey, "1"); } catch { /* Current visit only. */ }
  }
  const [manual, setManual] = useState(false);
  function toggle(enabled: boolean) {
    if (!seasonal) return setManual(enabled);
    setEnabled(enabled);
    try {
      if (enabled) localStorage.removeItem(key);
      else localStorage.setItem(key, "1");
    } catch { /* The current search remains usable without storage. */ }
  }
  return { showNotice: seasonal && enabled && !dismissed, enabled: seasonal ? enabled : manual, toggle, dismiss };
}
