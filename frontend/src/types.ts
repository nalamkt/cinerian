export type MediaType = "movie" | "tv";

export type EditorialTopic =
  | "movies"
  | "series"
  | "releases"
  | "trailers"
  | "awards"
  | "casting"
  | "mainstream"
  | "auteur";

export type EditorialGenre =
  | "action"
  | "animation"
  | "comedy"
  | "documentary"
  | "drama"
  | "fantasy"
  | "horror"
  | "romance"
  | "scifi"
  | "thriller";

export type EditorialBadge = "Noticia" | "Estreno" | "Trailer" | "Tendencia";

export type EditorialPreferences = {
  selectedTopics: EditorialTopic[];
  selectedGenres: EditorialGenre[];
  completedOnboarding: boolean;
  updatedAt?: string | null;
};

export type EditorialNewsItem = {
  id: string;
  sourceKey: string;
  title: string;
  url: string;
  summary: string;
  imageUrl: string | null;
  author: string | null;
  sourceLabel: string;
  sourceSection: string | null;
  publishedAt: string;
  publishedAtLabel: string;
  mediaScope: "movie" | "series" | "mixed" | "tv";
  badge: EditorialBadge;
  editorialTags: EditorialTopic[];
  genreTags: EditorialGenre[];
};

export type DiscoveryItem = {
  id: number;
  title: string;
  year: string;
  releaseDate?: string | null;
  mediaType: MediaType;
  overview: string;
  posterUrl: string;
  /**
   * Imagen horizontal (backdrop) para la version mobile de Descubri. Opcional
   * porque TMDB no la trae para todos los titulos — el componente cae al poster
   * cuando falta.
   */
  backdropUrl?: string | null;
  genres: string[];
  providers: string[];
  score: number;
  /** Cantidad de votos en TMDB; solo se usa para ordenar internamente. */
  voteCount?: number;
  /**
   * El `type` de TMDB en series: "Miniseries", "Scripted", "Documentary"...
   * Solo viene de los endpoints de detalle; en los listados (discover, search)
   * queda null porque TMDB no lo manda ahi.
   */
  seriesType?: string | null;
  /**
   * Duracion (peliculas) y cantidad de temporadas/episodios (series). Solo
   * vienen de los endpoints de detalle, igual que `seriesType`.
   */
  runtimeMinutes?: number | null;
  seasonCount?: number | null;
  episodeCount?: number | null;
};

export type SeriesAiringInfo = {
  statusLabel: string | null;
  nextEpisodeLabel: string | null;
  nextEpisodeDate: string | null;
  nextEpisodeDateSource: "tmdb" | "estimated" | null;
  nextEpisodeDayLabel: string | null;
  lastEpisodeDate: string | null;
  lastEpisodeSeasonNumber: number | null;
  lastEpisodeNumber: number | null;
  nextEpisodeSeasonNumber: number | null;
  nextEpisodeNumber: number | null;
};

export type StreamingProvider = {
  id: number;
  name: string;
  logoUrl: string | null;
  url: string;
};

export type MediaDetails = {
  id: number;
  title: string;
  mediaType: MediaType;
  year: string;
  overview: string;
  posterUrl: string;
  backdropUrl: string | null;
  genres: string[];
  providers: StreamingProvider[];
  score: number;
  releaseDate: string | null;
  isTheatrical: boolean;
  runtimeLabel: string | null;
  releaseLabel: string | null;
  countryLabel: string | null;
  languageLabel: string | null;
  certification: string | null;
  directorLabel: string | null;
  budgetLabel: string | null;
  trailerUrl: string | null;
  /** False si falló una consulta adicional necesaria para cubrir el idioma original. */
  trailerLookupComplete?: boolean;
  creators: Array<{
    id: number;
    name: string;
    roleLabel: string | null;
    profileUrl: string | null;
  }>;
  /** Entregas de la misma colección estrenadas antes de esta película. */
  previousInstallments: DiscoveryItem[];
  cast: Array<{
    id: number;
    name: string;
    character: string | null;
    profileUrl: string | null;
  }>;
  crew: Array<{
    id: number;
    name: string;
    roleLabel: string;
    profileUrl: string | null;
  }>;
  seasons: SeasonSummary[];
};

export type SeasonSummary = {
  id: number;
  seasonNumber: number;
  name: string;
  overview: string;
  posterUrl: string | null;
  airDate: string | null;
  airDateLabel: string | null;
  episodeCount: number;
};

export type EpisodeSummary = {
  id: number;
  seasonNumber: number;
  episodeNumber: number;
  name: string;
  overview: string;
  stillUrl: string | null;
  airDate: string | null;
  airDateLabel: string | null;
  runtime: number | null;
  runtimeLabel: string | null;
  score: number;
};

export type EpisodeReference = {
  summary?: EpisodeSummary | null;
  showId: number;
  showTitle: string;
  seasonNumber: number;
  episodeNumber: number;
};

export type FeedEntry = {
  id: string;
  author: string;
  username?: string;
  userId?: string;
  avatarUrl?: string | null;
  body: string;
  createdAtLabel: string;
  createdAt?: string;
  type: "rating" | "recommendation" | "watchlist" | "discussion";
  containsSpoilers?: boolean;
  replyCount?: number;
  tmdbId?: number;
  mediaType?: MediaType;
};

export type FeedComment = {
  replyToCommentId?: string;
  id: string;
  postId: string;
  userId: string;
  author: string;
  username?: string;
  body: string;
  containsSpoilers?: boolean;
  createdAtLabel: string;
  createdAt?: string;
};

export type UserTaste = {
  likes: number;
  watched: number;
  ratings: number;
};

export type RecommendationMessage = {
  id: string;
  senderId: string;
  recipientId: string;
  readAt?: string | null;
  replies?: RecommendationReply[];
  senderProfile: {
    id: string;
    username: string;
    display_name: string;
    avatar_url: string | null;
  } | null;
  recipientProfile: {
    id: string;
    username: string;
    display_name: string;
    avatar_url: string | null;
  } | null;
  note: string;
  createdAt: string;
  createdAtLabel: string;
  item: DiscoveryItem;
};

export type RecommendationReply = {
  id: string;
  messageId: string;
  senderId: string;
  recipientId?: string | null;
  readAt?: string | null;
  senderProfile: {
    id: string;
    username: string;
    display_name: string;
  } | null;
  body: string;
  createdAt: string;
  createdAtLabel: string;
};

export type CommentInboxNotification = {
  isMention?: boolean;
  id: string;
  commentId: string;
  postId: string;
  actorId: string;
  recipientId: string;
  actorProfile: {
    id: string;
    username: string;
    display_name: string;
    avatar_url: string | null;
  } | null;
  body: string;
  createdAt: string;
  createdAtLabel: string;
  readAt?: string | null;
  postBody: string;
  postType: FeedEntry["type"];
  conversation?: { id: number; mediaType: MediaType; title: string };
  item: DiscoveryItem | null;
};

export type TalentSearchItem = {
  id: number;
  name: string;
  knownForDepartment: string;
  profileUrl: string | null;
  knownForTitles: string[];
};

export type TalentCredit = {
  id: number;
  title: string;
  year: string;
  mediaType: MediaType;
  posterUrl: string;
  roleLabel: string;
};

export type TalentDetails = {
  id: number;
  name: string;
  profileUrl: string | null;
  biography: string;
  knownForDepartment: string;
  birthday: string | null;
  placeOfBirth: string | null;
  actingCredits: TalentCredit[];
  directingCredits: TalentCredit[];
};
