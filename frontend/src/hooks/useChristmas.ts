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

export function useChristmasSearch(userId: string) {
  const seasonal = useChristmasSeason();
  const key = "cinerian:christmas-2026:disabled:" + userId;
  const [disabled, setDisabled] = useState(() => {
    try { return localStorage.getItem(key) === "1"; } catch { return false; }
  });
  const [manual, setManual] = useState(false);
  function toggle(enabled: boolean) {
    if (!seasonal) return setManual(enabled);
    setDisabled(!enabled);
    try {
      if (enabled) localStorage.removeItem(key);
      else localStorage.setItem(key, "1");
    } catch { /* The current search remains usable without storage. */ }
  }
  return { seasonal, enabled: seasonal ? !disabled : manual, toggle };
}
