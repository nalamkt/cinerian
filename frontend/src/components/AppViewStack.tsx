import { useEffect, useState, type ReactNode } from "react";
import type { AppView } from "../lib/access";

type AppViewStackProps = {
  activeView: AppView;
  showProfile: boolean;
  feed: ReactNode;
  recommendations?: ReactNode;
  mutual?: ReactNode;
  inbox?: ReactNode;
  user: ReactNode;
  profile?: ReactNode;
  deferInactive?: boolean;
  ready?: boolean;
};

export function AppViewStack({
  activeView,
  showProfile,
  feed,
  recommendations,
  mutual,
  inbox,
  user,
  profile,
  deferInactive = false,
  ready = true
}: AppViewStackProps) {
  const isHidden = (view: AppView) => showProfile || activeView !== view;
  const [visited, setVisited] = useState<Set<AppView>>(() => new Set());
  useEffect(() => {
    if (!deferInactive || !ready) return;
    setVisited((current) => current.has(activeView) ? current : new Set(current).add(activeView));
  }, [activeView, deferInactive, ready]);
  const shouldMount = (view: AppView) => !deferInactive || ready && (activeView === view || visited.has(view));
  const shouldMountUser = !deferInactive || ready && (
    activeView === "user" || activeView === "watching" || activeView === "watchlist" ||
    visited.has("user") || visited.has("watching") || visited.has("watchlist")
  );

  return (
    <>
      {recommendations != null && shouldMount("recommendations") ? <div hidden={isHidden("recommendations")}>{recommendations}</div> : null}
      {mutual != null && shouldMount("mutual") ? <div hidden={isHidden("mutual")}>{mutual}</div> : null}
      {shouldMount("feed") ? <div hidden={isHidden("feed")}>{feed}</div> : null}
      {inbox != null && shouldMount("inbox") ? <div hidden={isHidden("inbox")}>{inbox}</div> : null}
      {shouldMountUser ? <div hidden={showProfile || (activeView !== "user" && activeView !== "watching" && activeView !== "watchlist")}>{user}</div> : null}
      {showProfile ? profile : null}
    </>
  );
}
