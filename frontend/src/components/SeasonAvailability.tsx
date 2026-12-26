import { lazy, Suspense, useEffect, useRef, useState } from "react";
import type { SeasonSummary } from "../types";

const ProviderList = lazy(() => import("./SeasonProviderList"));

export type SeasonAvailabilityProps = { showId: number; title: string } & (
  { seasons: SeasonSummary[]; season?: never; summaryTarget: HTMLElement | null } |
  { season: number; seasons?: never; summaryTarget?: never }
);

export function SeasonAvailability(props: SeasonAvailabilityProps) {
  const container = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(Boolean(props.seasons));
  useEffect(() => {
    if (visible || !container.current) return;
    if (!window.IntersectionObserver) {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setVisible(true);
        observer.disconnect();
      }
    }, { rootMargin: "160px" });
    observer.observe(container.current);
    return () => observer.disconnect();
  }, [visible]);

  return (
    <div ref={container} className="season-availability">
      {visible && <Suspense fallback={null}>
        <ProviderList key={props.showId + ":" + (props.season ?? "all")} {...props} />
      </Suspense>}
    </div>
  );
}
