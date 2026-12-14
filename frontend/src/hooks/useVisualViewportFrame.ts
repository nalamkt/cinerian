import { useLayoutEffect } from "react";

export function useVisualViewportFrame(active: boolean) {
  useLayoutEffect(() => {
    if (!active) return;

    const root = document.documentElement;
    const viewport = window.visualViewport;
    let frame: number | undefined;
    let previousHeight = 0;
    let previousTop = -1;

    function update() {
      frame = undefined;
      // Pinch zoom must not reflow the chat as if a keyboard had opened.
      const unzoomed = viewport?.scale === 1;
      const height = Math.round(unzoomed ? viewport.height : window.innerHeight);
      const top = Math.round(unzoomed ? viewport.offsetTop : 0);
      if (height > 0 && height !== previousHeight) {
        previousHeight = height;
        root.style.setProperty("--app-visible-height", `${height}px`);
      }
      if (top !== previousTop) {
        previousTop = top;
        root.style.setProperty("--app-visible-top", `${top}px`);
      }
    }

    function schedule() {
      frame ??= window.requestAnimationFrame(update);
    }

    update();
    viewport?.addEventListener("resize", schedule);
    viewport?.addEventListener("scroll", schedule);
    window.addEventListener("resize", schedule);
    window.addEventListener("pageshow", schedule);
    document.addEventListener("visibilitychange", schedule);

    return () => {
      if (frame !== undefined) window.cancelAnimationFrame(frame);
      viewport?.removeEventListener("resize", schedule);
      viewport?.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("pageshow", schedule);
      document.removeEventListener("visibilitychange", schedule);
      root.style.removeProperty("--app-visible-height");
      root.style.removeProperty("--app-visible-top");
    };
  }, [active]);
}
