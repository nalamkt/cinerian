// Synthetic HTTP responses only. Every unmatched request is aborted.
import { build } from "vite";
import react from "@vitejs/plugin-react";
let bundle;
async function getBundle() {
  const dist = (
    await build({
      configFile: false,
      envFile: false,
      envDir: false,
      envPrefix: "QA_DISABLED_",
      plugins: [
        {
          name: "qa-isolated",
          enforce: "pre",
          resolveId(x) {
            if (x === "react-onesignal") return "qa-notifs";
          },
          load(id) {
            if (id === "qa-notifs")
              return "export default {init:async()=>{},login:async id=>{},logout:async()=>{},Notifications:{addEventListener:()=>{},isPushSupported:()=>true,get permissionNative(){return Notification.permission}},User:{PushSubscription:{get optedIn(){return Notification.permission==='granted'}, id:null}}}";
          },
        },
        react(),
      ],
      define: Object.fromEntries(
        Object.entries({
          VITE_SUPABASE_URL: "https://fixture.invalid",
          VITE_SUPABASE_ANON_KEY: "fixture-only",
          VITE_TMDB_API_KEY: "fixture-only",
        }).map(([k, v]) => ["import.meta.env." + k, JSON.stringify(v)]),
      ),
      logLevel: "silent",
      build: { write: false, minify: false },
    })
  ).output;
  return Object.fromEntries(
    dist.map((d) => ["/" + d.fileName, d.code || d.source]),
  );
}
const uid = (i) => "00000000-0000-4000-8000-00000000000" + i,
  me = uid(1),
  now = new Date().toISOString();
const names = [
  "Ana Prado",
  "Leo Torres",
  "María del Carmen Villanueva González",
  "Sol Pérez",
  "Juan Pérez",
  "Eva Martín",
];
const profiles = names.map((display_name, i) => ({
  id: uid(i + 1),
  username: [
    "ana",
    "leotorres",
    "mariadelcarmenvillanueva",
    "sol",
    "juan",
    "eva",
  ][i],
  display_name,
  avatar_url: null,
  bio: "Me gusta el cine de aventura y las series de misterio.",
  visibility_settings: {
    showWatchlist: i !== 3,
    showFollowers: i !== 3,
    showFollowing: i !== 3,
    showWatched: i !== 3,
    showCollections: i !== 3,
  },
  favorite_titles: [],
  featured_collections: [],
  watch_providers: [8],
  content_filter: "all",
  current_watching: [41, 42, 43].map((tmdbId) => ({
    tmdbId,
    mediaType: "tv",
    addedAt: now,
  })),
}));
const titles = [
  "El viaje",
  "La última noche en la ciudad de los recuerdos olvidados",
  "La isla",
  "El regreso",
  "La casa del lago",
  "Otro día",
  "Ayer",
  "Río arriba",
  "Los viajeros",
  "La ciudad invisible",
  "Horizonte",
  "Antes de partir",
  "El encuentro",
  "Mar abierto",
  "Verano",
];
const providers = [
  { provider_id: 8, provider_name: "Netflix", logo_path: "/n.png" },
  { provider_id: 119, provider_name: "Prime Video", logo_path: "/p.png" },
];
const prov = {
    results: { AR: { flatrate: providers, link: "https://example.invalid" } },
  },
  data = (id, t = "movie") => ({
    id,
    media_type: t,
    [t === "movie" ? "title" : "name"]: titles[(id - 1) % titles.length],
    release_date: "2024-10-10",
    first_air_date: "2024-10-10",
    poster_path: "/p" + id + ".jpg",
    backdrop_path: "/h" + id + ".jpg",
    overview:
      "Una viajera vuelve al pueblo donde creció y encuentra una carta que cambia todo lo que creía saber sobre su familia. Para resolver el misterio tendrá que recorrer la costa y reencontrarse con una vieja amiga.",
    genre_ids: [18, 12],
    genres: [
      { id: 18, name: "Drama" },
      { id: 12, name: "Aventura" },
    ],
    vote_average: 8.8 - (id % 10) / 10,
    vote_count: 1250,
    runtime: 111,
    original_language: "es",
    popularity: 120,
    number_of_seasons: 2,
    number_of_episodes: 16,
    status: "Returning Series",
    seasons: [
      {
        id: 101,
        name: "Temporada 1",
        season_number: 1,
        episode_count: 8,
        air_date: "2024-10-10",
      },
      {
        id: 102,
        name: "Temporada 2",
        season_number: 2,
        episode_count: 8,
        air_date: "2026-12-01",
      },
    ],
    last_episode_to_air: {
      season_number: 2,
      episode_number: 1,
      air_date: "2026-12-09",
    },
    next_episode_to_air:
      id === 43
        ? null
        : {
            season_number: id === 42 ? 3 : 2,
            episode_number: id === 42 ? 1 : 2,
            air_date: id === 42 ? "2027-01-01" : "2026-12-16",
          },
    "watch/providers": prov,
    credits: {
      cast: [{ id: 452, name: "Juana Prueba", character: "Ana", order: 0 }],
      crew: [],
    },
    videos: { results: [] },
  });
export const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
export async function visit(b, w, h, view, mode = "ok", opt = {}, shared) {
  bundle ??= getBundle();
  const local = await bundle;
  const mobile = (w < 800 || h < 450) && !opt.desktopPointer,
    ctx =
      shared?.context ??
      (await b.newContext({
        viewport: { width: w, height: h },
        isMobile: mobile,
        hasTouch: mobile,
        serviceWorkers: "block",
        locale: "es-AR",
        timezoneId: "America/Argentina/Buenos_Aires",
        ...(mobile
          ? {
              userAgent: opt.android
                ? "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/135.0.0.0 Mobile Safari/537.36"
                : "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1",
            }
          : {}),
        ...(opt.reduce ? { reducedMotion: "reduce" } : {}),
      }));
  const p = await ctx.newPage();
  if (opt.christmas) await p.clock.setFixedTime(new Date("2026-12-24T16:00:00Z"));
  if (opt.cpu && b.browserType().name() === "chromium") {
    const c = await ctx.newCDPSession(p);
    await c.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  }
  p.setDefaultTimeout(5500);
  const paths = new Set();
  p.paths = paths;
  p.qa = {
    mode,
    writes: [],
    calls: [],
    providerRequests: [],
    rx: new Map(),
    removed: new Set(),
    replyRows: [],
    titlePosts: [],
    titleReplies: opt.notice ? [{
      id: uid(6), post_id: uid(7), user_id: uid(2), body: "Secreto del final", contains_spoilers: true, created_at: now
    }] : [],
    profile: shared?.profile ?? {},
    follows: new Map(),
    fail: {},
    lag: {},
    aborts: 0,
    casConflicts: 0,
  };
  const f = p.qa;
  p.on("requestfailed", (r) => {
    if (r.failure()?.errorText?.match(/abort|cancel/i)) f.aborts++;
  });
  if (!shared) await ctx.routeWebSocket("**/*", () => {});
  if (!shared)
    await ctx.addInitScript(
      ({ me, mode, opt }) => {
        if (top !== self || location.hostname !== "localhost") return;
        if (!opt.christmas) localStorage.setItem("cinerian:christmas-2026:disabled:" + me, "1");
        if (opt.video) {
          window.YT = {
            Player: class {
              constructor(frame, opts) {
                this.frame = frame;
                this.o = opts;
                this.id = frame.src.split("/embed/")[1]?.split("?")[0];
                setTimeout(() => opts.events.onReady({ target: this }), 100);
              }
              getIframe() {
                return this.frame;
              }
              getVideoData() {
                return { video_id: this.id };
              }
              getVideoUrl() {
                return "https://www.youtube.com/watch?v=" + this.id;
              }
              mute() {
                this.m = true;
              }
              unMute() {
                this.m = false;
              }
              isMuted() {
                return this.m !== false;
              }
              getPlayerState() {
                return this.state ?? -1;
              }
              loadVideoById(id) {
                this.id = id.videoId || id;
                this.playVideo();
              }
              playVideo() {
                this.state = 1;
                setTimeout(
                  () => this.o.events.onStateChange({ data: 1, target: this }),
                  60,
                );
              }
              pauseVideo() {
                this.state = 2;
              }
              destroy() {}
            },
          };
        }
        if (
          mode !== "anon" &&
          !localStorage.getItem("cinerian.auth.token") &&
          !sessionStorage.getItem("qa.session")
        )
          localStorage.setItem(
            "cinerian.auth.token",
            JSON.stringify({
              access_token: "fixture",
              refresh_token: "fixture",
              expires_at:
                Math.floor(Date.now() / 1000) +
                (mode === "expired" ? -500 : 3600),
              user: {
                id: me,
                email: "ana@example.invalid",
                user_metadata: {},
                app_metadata: {},
              },
            }),
          );
        sessionStorage.setItem("qa.session", "1");
        if (!opt.guide)
          sessionStorage.setItem(
            "cinerian:install-guide:session-dismissed:" + me,
            "1",
          );
        if (opt.installed)
          Object.defineProperty(navigator, "standalone", { value: true });
        if (opt.permission && window.Notification)
          Object.defineProperty(Notification, "permission", {
            value: opt.permission,
          });
      },
      { me, mode, opt },
    );
  await p.route("**/*", async (r) => {
    try {
      const req = r.request(),
        u = new URL(req.url()),
        s = u.pathname,
        q = u.searchParams,
        mode = p.qa.mode,
        empty = mode === "empty" || mode === "new",
        json = (json, status = 200, headers = {}) =>
          r.fulfill({
            json,
            status,
            headers: { "access-control-allow-origin": "*", ...headers },
          });
      if (req.method() === "OPTIONS")
        return r.fulfill({
          status: 204,
          headers: {
            "access-control-allow-origin": "*",
            "access-control-allow-headers": "*",
            "access-control-allow-methods": "*",
          },
        });
      if (u.hostname === "www.youtube.com" && s.includes("/embed/"))
        return r.fulfill({
          contentType: "text/html",
          body: '<body style="display:grid;place-items:center;font:17px sans-serif;color:white;background:#18324b">QA · Reproductor simulado</body>',
        });
      if (u.hostname === "localhost" && s.startsWith("/api/"))
        return json({ deliveries: [], watchingCount: 0 });
      if (u.hostname === "localhost") {
        if (s in local || s === "/" || req.resourceType() === "document")
          return r.fulfill({
            body: local[s] || local["/index.html"],
            contentType: s.endsWith(".js")
              ? "text/javascript"
              : s.endsWith(".css")
                ? "text/css"
                : "text/html",
          });
        if (
          /^\/(favicon.svg|apple-touch-icon.png|icon-192.png|icon-512.png|site.webmanifest)$/.test(
            s,
          )
        )
          return r.fulfill({ path: "public" + s });
        return json({});
      }
      if (u.hostname === "fixture.invalid") {
        const key = s.split("/").at(-1);
        paths.add(key);
        const method = req.method(),
          tag = method + " " + key;
        const call = { tag, at: Date.now() };
        f.calls.push(call);
        if ((f.lag[tag] || 0) > 0) await wait(f.lag[tag]);
        else if (opt.sbDelay && method === "GET") await wait(opt.sbDelay);
        if (f.fail[tag])
          return json(
            { code: "QA_FAILURE", message: "Fallo aislado QA" },
            f.fail[tag],
          );

        if (key === "otp" && opt.signup && !req.postDataJSON().create_user)
          return json({ message: "Signups not allowed" }, 422);
        if (key === "token")
          return json(
            { error: "invalid_grant", message: "Session expired" },
            400,
          );
        if (key === "profiles" && req.method() === "PATCH") p.qa.saved = true;
        if (method !== "GET" && method !== "HEAD") {
          const input = req.postDataJSON() || {},
            profile = () => ({ ...profiles[0], ...f.profile });
          f.writes.push({ tag, input, at: Date.now() });
          if (opt.titleConversation && method === "DELETE" && key === "feed_posts") {
            const index = f.titlePosts.findIndex((post) =>
              post.user_id === me && q.get("user_id") === "eq." + me && q.get("id") === "eq." + post.id);
            if (index < 0 || f.denyReviewRemoval) return json(null);
            const [removed] = f.titlePosts.splice(index, 1);
            return json({ id: removed.id });
          }
          if (opt.titleConversation && method === "POST" && (key === "feed_posts" || key === "feed_post_comments")) {
            const record = { ...input, id: crypto.randomUUID(), created_at: new Date().toISOString() };
            if (key === "feed_posts") f.titlePosts.unshift(record);
            else f.titleReplies.push(record);
            return json({ id: record.id });
          }
          if (key === "media_reactions") {
            if (method === "DELETE") {
              const k =
                (q.get("media_type") || "").slice(3) +
                ":" +
                (q.get("tmdb_id") || "").slice(3);
              f.removed.add(k);
              f.rx.delete(k);
            } else
              for (const row of [input].flat()) {
                const k = row.media_type + ":" + row.tmdb_id;
                f.rx.set(k, row);
                f.removed.delete(k);
              }
          }
          if (key === "profiles" && method === "PATCH") {
            const match = q.get("current_watching");
            if (
              input.current_watching &&
              (!match ||
                match.slice(3) !== JSON.stringify(profile().current_watching))
            ) {
              f.casConflicts++;
              return json([]);
            }
            Object.assign(f.profile, input);
            return json(profile());
          }
          if (key === "send_recommendation_reply_once" && method === "POST") {
            if (f.replyEndpointDisabled)
              return json(
                {
                  code: "PGRST202",
                  message: "Function not available",
                },
                404,
              );
            if (input.p_expected_sender !== me)
              return json({ code: "42501" }, 403);
            const responseKey = input.p_request_key;
            const existing = f.replyRows.find(
              (row) => row.qa_request_key === responseKey,
            );
            if (existing) {
              if (existing.body !== input.p_body)
                return json({ code: "22023" }, 400);
              return json({ ...existing, inserted: false, removed: false });
            }
            const row = {
              id: uid(9),
              created_at: new Date().toISOString(),
              message_id: input.p_message_id,
              sender_id: me,
              recipient_id: uid(2),
              body: input.p_body,
              qa_request_key: responseKey,
            };
            f.replyRows.push(row);
            if (f.replyLoseAck) {
              f.replyLoseAck = false;
              return json({ code: "QA_GATEWAY" }, 503);
            }
            return json({ ...row, inserted: true, removed: false });
          }
          if (key === "user_follows") {
            const id = input.following_id || q.get("following_id")?.slice(3);
            if (id) f.follows.set(id, method !== "DELETE");
          }
          return json([]);
        }
        const prof = {
          ...profiles[0],
          watch_providers: mode === "new" && !p.qa.saved ? [] : [8],
          current_watching: empty ? [] : profiles[0].current_watching,
        };
        let rows = [];
        if (key === "admin_feature_flags")
          rows = [
            "user",
            "recommendations",
            "inbox",
            "feed",
            "editorial",
            "premieres",
            "search",
          ].map((feature_key) => ({ feature_key, enabled: true }));
        if (key === "admin_app_settings")
          rows = [{ default_view: "recommendations" }];
        if (key === "profiles") rows = [{ ...prof, ...f.profile }];
        if (key === "public_profiles") {
          rows = profiles.filter(
            (a) =>
              (!q.has("id") || (q.get("id").startsWith("neq.") ? q.get("id") !== "neq." + a.id : q.get("id").includes(a.id))) &&
              (!q.has("username") || q.get("username").includes(a.username)),
          );
        }
        if (key === "user_follows" && !empty)
          rows = profiles
            .slice(1, 4)
            .filter(
              (a) =>
                !q.has("following_id") || q.get("following_id").includes(a.id),
            )
            .map((other) => ({ follower_id: me, following_id: other.id }));
        if (key === "user_follows")
          for (const [id, enabled] of f.follows) {
            rows = rows.filter((r) => r.following_id !== id);
            if (
              enabled &&
              (!q.has("following_id") || q.get("following_id").includes(id))
            )
              rows.push({ follower_id: me, following_id: id });
          }
        if (key === "media_reactions" && !empty) {
          for (let i = 1; i <= 3; i++) {
            for (let j = 1; j <= (i === 1 ? 16 : i === 2 ? 7 : 2); j++)
              rows.push({
                user_id: uid(i),
                tmdb_id: j,
                media_type: j % 3 === 0 ? "tv" : "movie",
                reaction: j > 12 ? "liked" : "watchlist",
                created_at: now,
              });
          }
          for (let j = 31; j <= 47; j++)
            rows.push({
              user_id: uid(2),
              tmdb_id: j,
              media_type: "movie",
              reaction: "superliked",
              created_at: now,
            });
          rows = rows.filter(
            (x) =>
              x.user_id !== me ||
              (!f.removed.has(x.media_type + ":" + x.tmdb_id) &&
                !f.rx.has(x.media_type + ":" + x.tmdb_id)),
          );
          rows.push(...f.rx.values());
          if (opt.partialProgress) rows.push({ user_id: me, tmdb_id: 42, media_type: "tv", reaction: "disliked", created_at: now });
          if (opt.resumeSeries) {
            rows = rows.filter((row) => row.user_id !== me || row.media_type !== "tv" || row.reaction !== "liked");
            rows.push(...[15, 18, 21].map((tmdb_id) => ({
              user_id: me, tmdb_id, media_type: "tv", reaction: "liked", created_at: "2025-01-01T12:00:00Z",
            })));
          }
          rows = rows.filter((a) =>
            ["user_id", "reaction", "tmdb_id", "media_type"].every(
              (k) => !q.has(k) || q.get(k).includes(String(a[k])),
            ),
          );
        }
        if (key === "recommendation_messages" && !empty && !q.has("sender_id"))
          rows = [
            {
              id: uid(8),
              sender_id: uid(2),
              recipient_id: me,
              tmdb_id: 2,
              media_type: "movie",
              title: titles[1],
              poster_url: null,
              year: "2024",
              note: "¿La vemos este fin de semana?",
              created_at: now,
              read_at: null,
            },
          ];
        if (key === "feed_posts" && !empty)
          rows = [
            {
              id: uid(7),
              user_id: uid(2),
              body: "Una gran historia para el fin de semana.",
              post_type: "post",
              created_at: now,
            },
          ];
        if (opt.progress && key === "episode_watched" && (!q.has("tmdb_show_id") || q.get("tmdb_show_id") === "eq.41"))
          rows = [...Array.from({length: 14}, (_, i) => ({
            tmdb_show_id: 41, season_number: i < 8 ? 1 : 2, episode_number: i % 8 + 1
          })), ...f.writes.filter(w => w.input.tmdb_show_id === 41).map(w => w.input)];
        if (opt.partialProgress && key === "episode_watched" && !q.has("tmdb_show_id"))
          rows.push(...[42, 43].map(tmdb_show_id => ({ tmdb_show_id, season_number: 1, episode_number: 1 })));
        if (opt.notice && key === "profile_title_comments")
          rows = [{ id: uid(7), post_id: uid(7), title_id: 41, media_type: "tv", kind: "discussion",
            created_at: now, body: "Mi charla" }, { id: uid(6), post_id: uid(7), title_id: 41, media_type: "tv",
            kind: "reply", created_at: now, body: "Secreto del final", contains_spoilers: true }];
        if (opt.resumeSeries && key === "episode_watched" && q.get("tmdb_show_id")?.includes("18"))
          rows = [{ tmdb_show_id: 18, season_number: 2, episode_number: 1 }];
        if (opt.completedSeasons && key === "episode_watched" && q.get("tmdb_show_id") === "eq.41")
          rows = [1, 2].flatMap((season_number) =>
            Array.from({ length: 8 }, (_, index) => ({ season_number, episode_number: index + 1 })));
        if (opt.notice && key === "feed_post_comment_notifications") {
          rows = opt.oldNotice && !q.has("id") ? [] : [{
            id: uid(5), post_id: uid(7), comment_id: opt.mention ? null : uid(6), is_mention: !!opt.mention, recipient_user_id: me, actor_user_id: uid(2),
            created_at: now, read_at: opt.oldNotice ? now : null, deleted_at: null,
            feed_posts: { post_type: "discussion", discussion_tmdb_id: 41, media_type: "tv", body: "Mi charla" },
            feed_post_comments: opt.mention ? null : { body: "Secreto del final" }
          }];
        }
        if (opt.titleConversation && key === "feed_posts" && q.get("select")?.includes("discussion_tmdb_id")) {
          const review = {
            id: uid(7), user_id: uid(2), body: 'Le gusto Horizonte y dijo: "El principio fue lo mejor."',
            post_type: "rating", tmdb_id: 41, media_type: "tv", created_at: "2025-01-01T12:00:00Z",
          };
          if (opt.notice) Object.assign(review, { user_id: me, post_type: "discussion", body: "Mi charla", discussion_tmdb_id: 41 });
          if (opt.mention) Object.assign(review, { user_id: uid(2), body: "Hola @ana", contains_spoilers: true });
          rows = (opt.oldNotice && !q.has("id") ? [] : [...f.titlePosts, review]).filter((row) =>
            q.get("media_type") === "eq." + row.media_type &&
            q.get("or")?.includes("eq." + (row.discussion_tmdb_id ?? row.tmdb_id))
          ).map((row) => ({
            ...row,
            feed_post_comments: [{ count: f.titleReplies.filter((reply) => reply.post_id === row.id).length }],
          }));
        }
        if (opt.titleConversation && key === "feed_post_comments")
          rows = f.titleReplies.filter((reply) => q.get("post_id") === "eq." + reply.post_id);
        if (key.includes("replies") && !empty)
          rows = Array.from({ length: 10 }, (_, i) => ({
            id: "reply" + i,
            message_id: uid(8),
            sender_id: i % 2 ? me : uid(2),
            recipient_id: i % 2 ? uid(2) : me,
            body: i % 2 ? "Sí, el sábado." : "¿A qué hora te queda bien?",
            created_at: now,
            read_at: now,
          }));
        if (key.includes("replies")) {
          rows.push(...f.replyRows);
          for (const k of [
            "id",
            "sender_id",
            "recipient_id",
            "message_id",
            "body",
          ]) {
            if (q.get(k)?.startsWith("eq."))
              rows = rows.filter((row) => String(row[k]) === q.get(k).slice(3));
          }
        }
        return json(
          req.headers().accept?.includes("vnd.pgrst.object")
            ? rows[0] || null
            : rows,
          200,
          {
            "content-range": rows.length
              ? "0-" + (rows.length - 1) + "/" + rows.length
              : "*/0",
          },
        );
      }
      if (u.hostname === "api.themoviedb.org") {
        const seasonRequest = s.match(/\/tv\/(\d+)\/season\/(\d+)\/watch\/providers$/);
        const batch = (q.get("append_to_response") ?? "").split(",")
          .filter(path => /^season\/\d+\/watch\/providers$/.test(path));
        if (seasonRequest || batch.length) {
          const show = Number(s.split("/")[3]);
          const seasons = seasonRequest ? [Number(seasonRequest[2])] : batch.map(key => Number(key.split("/")[1]));
          f.providerRequests.push({ show, seasons });
          if (seasonRequest && opt.unlistedSeasons?.includes(show + ":" + seasons[0])) {
            return json({ results: { US: { flatrate: providers } } });
          }
          if (seasonRequest && f.fail["providers:" + show]) return json({}, f.fail["providers:" + show]);
          const offers = n => ({ results: {
            AR: { flatrate: [
              ...(n === 1 ? [providers[0]] : []),
              { provider_id: 321, provider_name: "Universal+ Amazon Channel", logo_path: "/channel.jpg" }
            ], ads: [{ provider_id: 455, provider_name: "Mercado Play" }] },
            US: { flatrate: [providers[1]] }
          } });
          if (seasonRequest) return json(offers(seasons[0]));
          return json(Object.fromEntries(batch.map((key, i) => [key, offers(seasons[i])])));
        }
        if (opt.christmas && q.get("with_keywords") === "207317")
          return json({ total_pages: 1, results: [data(88, s.endsWith("/tv") ? "tv" : "movie")] });
        if (opt.partialProgress && s.includes("/tv/42/season/")) f.unwantedSeason = true;
        if (opt.partialProgress && s.includes("/tv/43/season/")) return json({}, 404);
        if (opt.partialProgress && s.endsWith("/tv/41/season/2") && !f.retried) {
          f.retried = true;
          return json({}, 503);
        }
        const term = q.get("query"),
          search = term && s.includes("/search/");
        if (search && ["ViejaQA", "NuevaQA", "LentaQA"].includes(term)) {
          const call = { tag: "TMDB " + term, at: Date.now() };
          f.calls.push(call);
          await wait(term === "NuevaQA" ? 70 : 1400);
          const tv = view === "watching";
          const result = {
            ...data(term === "NuevaQA" ? 201 : 202, tv ? "tv" : "movie"),
            title: "Resultado " + term,
            name: "Resultado " + term,
          };
          call.sent = Date.now();
          return json({
            results: [result],
            page: 1,
            total_pages: 1,
            total_results: 1,
          });
        }
        if (opt.fastPart && s.endsWith("/watch/providers")) await wait(230);
        if (opt.detailsDelay && /^\/3\/(movie|tv)\/\d+$/.test(s))
          await wait(opt.detailsDelay);
        if (opt.watchingDetailsFailure && s === "/3/tv/201" && !q.has("append_to_response"))
          return json({}, 503);

        if (opt.enrichEpisode && s.endsWith("/aggregate_credits")) return json(data(41).credits);
        if (opt.enrichEpisode && s.endsWith("/search/person")) return json({
          results: [{ id: 452, name: "Juana Prueba", known_for_department: "Acting", known_for: [data(5)] }], total_pages: 1,
        });
        if (s.includes("/person/"))
          return json({
            id: 452,
            name: "Juana Prueba",
            biography: "Biografía para pruebas locales.",
            combined_credits: { cast: [data(5)] },
          });
        if (s.includes("/episode/"))
          return json({
            id: 123,
            name: "Capítulo 1",
            overview: opt.enrichEpisode ? "" : "Una historia de aventuras.",
            ...(opt.enrichEpisode ? {
              translations: { translations: [{ iso_639_1: "es", data: { overview: "Un regreso inesperado." } }] },
              credits: {
                cast: [{ id: 452, name: "Juana Prueba", character: "Ana", profile_path: "/actor.jpg" }],
                guest_stars: [{ name: "Eva Prueba", character: "Rosa" }],
                crew: [{ id: 24, name: "Inés Prueba", job: "Director" }]
              },
              production_code: "TEMP01",
              still_path: "/still.jpg", vote_count: 15, vote_average: 8.1
            } : {}),
            episode_number: 1,
            season_number: 1,
            air_date: "2024-10-10",
            runtime: 50,
          });
        paths.add(s.replace(/\d+/g, "#"));
        if (mode === "offline") return r.abort("internetdisconnected");
        if (mode === "slow") await wait(1400);
        if (mode === "fail") return json({}, 403);
        if (s.includes("/trending/"))
          return json({ results: titles.map((_, i) => data(i + 1)) });
        if (s.includes("watch/providers"))
          return json(
            s.includes("/providers/") ? { results: providers } : prov,
          );
        if (s.includes("/configuration/languages")) return json([]);
        if (
          /\/(search|discover)\//.test(s) ||
          s.endsWith("similar") ||
          s.endsWith("recommendations")
        ) {
          const results =
            mode === "noresults"
              ? []
              : Array.from({ length: 16 }, (_, i) =>
                  data(
                    i + (s.includes("discover") ? 50 : 1),
                    s.endsWith("/tv") || (s.endsWith("multi") && i % 3 === 2)
                      ? "tv"
                      : "movie",
                  ),
                );
          return json({
            results,
            page: 1,
            total_pages: mode === "noresults" ? 0 : 2,
            total_results: results.length * 2,
          });
        }
        if (opt.resumeSeries && /\/tv\/(15|18|21)\/season\/2$/.test(s)) return json({
          episodes: [
            { season_number: 2, episode_number: 1, air_date: "2025-07-01" },
            { season_number: 2, episode_number: 2, air_date: "2099-01-01" },
          ],
        });
        if (s.includes("/season/"))
          return json({
            episodes: Array.from({ length: 8 }, (_, i) => ({
              episode_number: i + 1,
              name: "Capítulo " + (i + 1),
              ...(opt.progress && i === 6 ? { still_path: "/still41.jpg", runtime: 37 } : {}),
              air_date: "2026-12-01",
            })),
          });
        if (s.endsWith("/videos"))
          return json({
            results: opt.video
              ? [
                  {
                    key: "QATEST00040",
                    site: "YouTube",
                    type: "Trailer",
                    official: true,
                    iso_639_1: "es",
                  },
                ]
              : [],
          });
        const m = s.match(/\/(movie|tv)\/(\d+)/);
        let obj = m ? data(+m[2], m[1]) : { results: [] };
        if (opt.christmas && m?.[2] === "88") obj.title = obj.name = "Navidad en casa";
        if (opt.resumeSeries && m?.[1] === "tv" && [15, 18, 21].includes(+m[2]))
          obj.seasons[1].air_date = "2025-07-01";
        if (m && opt.long) obj.title = titles[1];
        if (m && opt.short) obj.title = "El sol";
        if (m && opt.video)
          obj.videos.results = [
            {
              key: "QATEST000" + m[2],
              site: "YouTube",
              type: "Trailer",
              official: true,
              iso_639_1: "es",
            },
          ];
        return json(obj);
      }
      if (req.resourceType() === "image" && mode !== "broken") {
        if (opt.imageDelay) await wait(opt.imageDelay);
        const id = Number(s.match(/(\d+)\.jpg/)?.[1] || 1),
          hue = (id * 73) % 360;
        return r.fulfill({
          contentType: "image/svg+xml",
          body:
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 450" preserveAspectRatio="xMidYMid slice"><rect width="300" height="450" fill="hsl(' +
            hue +
            ',33%,27%)"/><circle cx="170" cy="170" r="95" fill="hsl(' +
            hue +
            ',40%,57%)"/><path d="M0 260L110 128 300 359V450H0Z" fill="#0d162e"/><text x="150" y="305" font-size="36" text-anchor="middle" fill="white">QA ' +
            id +
            "</text></svg>",
        });
      }
      return r.abort();
    } catch {
      await r.abort().catch(() => {});
    }
  });
  f.start = Date.now();
  await p.goto(
    "http://localhost:4189/" +
      (view.startsWith("/") ? view.slice(1) : "?view=" + view),
    { waitUntil: "domcontentloaded" },
  );
  await wait(opt.delay ?? 470);
  return p;
}
