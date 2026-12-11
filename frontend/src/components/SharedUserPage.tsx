import { CinerianLogo } from "./CinerianLogo";
import { MediaDetailsProvider } from "./MediaDetailsModal";
import { UserProfilePage } from "./UserProfilePage";

export function SharedUserPage({ username }: { username: string }) {
  return (
    <div className="shared-media-page">
      <div className="shared-media-page__shell">
        <header className="shared-media-page__header">
          <a href="/" className="shared-media-page__brand" aria-label="Abrir Cinerian">
            <CinerianLogo className="shared-media-page__logo" />
          </a>
        </header>

        <MediaDetailsProvider>
          <UserProfilePage currentUserId="" username={username} />
        </MediaDetailsProvider>
      </div>
    </div>
  );
}
