import { CinerianLogo } from "./CinerianLogo";
import { MediaDetailsProvider, SharedMediaLanding } from "./MediaDetailsModal";
import type { MediaType } from "../types";

export function SharedMediaPage({
  mediaType,
  id
}: {
  mediaType: MediaType;
  id: number;
}) {
  return (
    <div className="shared-media-page">
      <div className="shared-media-page__shell">
        <header className="shared-media-page__header">
          <a href="/" className="shared-media-page__brand" aria-label="Abrir Cinerian">
            <CinerianLogo className="shared-media-page__logo" />
          </a>
        </header>

        <MediaDetailsProvider>
          <SharedMediaLanding item={{ id, mediaType, title: "Título compartido" }} />
        </MediaDetailsProvider>
      </div>
    </div>
  );
}
