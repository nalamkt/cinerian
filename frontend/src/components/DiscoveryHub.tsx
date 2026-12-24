import { lazy, Suspense, useEffect, useState } from "react";
import { DiscoverySurface } from "./DiscoverySurface";
import { RecommendationPanel } from "./RecommendationPanel";
import type { DiscoverFilters } from "../lib/tmdb";
import type { CurrentWatchingEntry } from "../lib/auth";

const SearchPanel = lazy(() => import("./SearchPanel").then((module) => ({ default: module.SearchPanel })));

type DiscoveryHubProps = {
  allowSeasonNotice: boolean;
  userId: string;
  currentWatching: CurrentWatchingEntry[];
  canSearch: boolean;
  canDiscover: boolean;
  active: boolean;
  query: string;
  onQueryChange: (query: string) => void;
  isBrowsing: boolean;
  onToggleBrowse: () => void;
  isGlobalSearchOpen: boolean;
  onCloseSearch: () => void;
  onOpenUserProfile: (profile: { userId: string; username?: string }) => void;
  onInitialTitleReady?: (userId: string) => void;
  onFiltersReady?: (userId: string, filters: DiscoverFilters) => void;
};

export function DiscoveryHub({ userId, currentWatching, canSearch, canDiscover, active, query, onQueryChange, isBrowsing, onToggleBrowse, isGlobalSearchOpen, onCloseSearch, onOpenUserProfile, onInitialTitleReady, onFiltersReady, allowSeasonNotice }: DiscoveryHubProps) {
  const showingSearch = isGlobalSearchOpen || !canDiscover;
  const [hasOpenedSearch, setHasOpenedSearch] = useState(showingSearch);

  useEffect(() => {
    if (showingSearch) setHasOpenedSearch(true);
  }, [showingSearch]);

  return (
    <DiscoverySurface
      search={canSearch && (showingSearch || hasOpenedSearch) ? <Suspense fallback={null}>
        <SearchPanel
          key={userId}
          userId={userId}
          query={query}
          active={active && showingSearch}
          onQueryChange={onQueryChange}
          isBrowsing={isBrowsing || !canDiscover}
          canDiscover={canDiscover}
          onToggleBrowse={onToggleBrowse}
          showInput={isGlobalSearchOpen}
          dedicated={isGlobalSearchOpen}
          showRecents={isGlobalSearchOpen}
          onClose={onCloseSearch}
          showBrowseToggle={false}
          onOpenUserProfile={onOpenUserProfile}
        />
      </Suspense> : null}
      deck={canDiscover ? (
        <RecommendationPanel key={userId} userId={userId} currentWatching={currentWatching} active={active && !showingSearch} onOpenUserProfile={onOpenUserProfile} onInitialTitleReady={onInitialTitleReady} onFiltersReady={onFiltersReady} allowSeasonNotice={allowSeasonNotice} />
      ) : null}
      showDeck={!showingSearch}
    />
  );
}
