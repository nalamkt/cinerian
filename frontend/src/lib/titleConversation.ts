import type { MediaType } from "../types";
import { attachPublicProfiles, mapFeedCommentRow, mapFeedRow, type FeedCommentRow, type FeedPostRow } from "./feed";
import { queueInboxPushNotification } from "./pushNotifications";
import { parseFeedReview } from "./reviews";
import { supabase } from "./supabase";

const TITLE_POST_COLUMNS = "id, user_id, body, post_type, created_at, tmdb_id, media_type";
const TITLE_PAGE_SIZE = 15;

export async function countTitleReviews(item: { id: number; mediaType: MediaType }) {
  if (!supabase) return null;
  const { count, error } = await supabase.from("feed_posts").select("id", { count: "exact", head: true })
    .eq("media_type", item.mediaType).eq("tmdb_id", item.id).eq("post_type", "rating")
    .ilike("body", '% y dijo: "%');
  return error ? null : count;
}

export async function fetchTitleConversation(item: { id: number; mediaType: MediaType }, page = 0, postId?: string) {
  const client = supabase;
  if (!Number.isSafeInteger(item.id) || item.id <= 0 || !client) {
    return { posts: [], hasMore: false, enabled: false };
  }
  const range = [page * TITLE_PAGE_SIZE, (page + 1) * TITLE_PAGE_SIZE] as const;
  const query = client.from("feed_posts")
    .select(`${TITLE_POST_COLUMNS}, discussion_tmdb_id, contains_spoilers, feed_post_comments(count)`)
    .eq("media_type", item.mediaType)
    .or(`and(post_type.eq.rating,tmdb_id.eq.${item.id},body.ilike.* y dijo:*),and(post_type.eq.discussion,discussion_tmdb_id.eq.${item.id})`)
    .order("created_at", { ascending: false }).order("id", { ascending: false })
    .range(...range);
  const { data, error } = await (postId ? query.eq("id", postId) : query);

  let rows: FeedPostRow[];
  if (!postId && error?.code === "42703") {
    // A frontend deployed before the SQL can still show the original reviews.
    const legacy = await client.from("feed_posts").select(TITLE_POST_COLUMNS)
      .eq("media_type", item.mediaType).eq("tmdb_id", item.id).eq("post_type", "rating")
      .ilike("body", "% y dijo:%")
      .order("created_at", { ascending: false }).order("id", { ascending: false }).range(...range);
    if (legacy.error) throw legacy.error;
    rows = (legacy.data ?? []) as FeedPostRow[];
  } else {
    if (error) throw error;
    rows = (data ?? []) as FeedPostRow[];
  }
  const entries = rows.slice(0, TITLE_PAGE_SIZE).filter((row) =>
    row.post_type === "discussion" || parseFeedReview(row.body)
  );
  return {
    posts: (await attachPublicProfiles(entries)).map(mapFeedRow),
    hasMore: rows.length > TITLE_PAGE_SIZE,
    enabled: !error
  };
}

export async function fetchTitleReplies(postId: string) {
  const client = supabase;
  if (!client) return [];
  const rows: FeedCommentRow[] = [];
  const pageSize = 100;
  for (let start = 0; ; start += pageSize) {
    const { data, error } = await client.from("feed_post_comments")
      .select("id, post_id, user_id, body, created_at, contains_spoilers, reply_to_comment_id")
      .eq("post_id", postId)
      .order("created_at").order("id").range(start, start + pageSize - 1);
    if (error) throw error;
    rows.push(...(data as FeedCommentRow[] ?? []));
    if (!data || data.length < pageSize) break;
  }
  return (await attachPublicProfiles(rows)).map(mapFeedCommentRow);
}

export const TITLE_MESSAGE_LIMIT = 2000;

export async function findMentionProfiles(term: string, userId: string, signal: AbortSignal) {
  if (!supabase || !/^[\p{L}\p{N}_.-]*$/u.test(term)) return [];
  let query = supabase.from("public_profiles").select("id,username,display_name")
    .neq("id", userId).order("username").limit(5);
  if (term) {
    const prefix = term.replace(/_/g, "\\_");
    query = query.or(`username.ilike."${prefix}*",display_name.ilike."${prefix}*"`);
  }
  const { data, error } = await query.abortSignal(signal);
  if (error) throw error;
  return (data ?? []) as { id: string; username: string; display_name: string }[];
}

function notifyMentions(body: string, source: "post" | "comment", id: string) {
  if (id && body.includes("@")) {
    void queueInboxPushNotification({ type: "title_mentions", source, id })
      .catch(() => console.warn("[push] No se pudieron notificar las menciones."));
  }
}

type TitleMessage = { userId: string; body: string; containsSpoilers: boolean };

function titleMessage(input: TitleMessage) {
  const body = input.body.trim();
  if (!body || body.length > TITLE_MESSAGE_LIMIT) throw new Error("La publicación está vacía o es demasiado larga.");
  return { user_id: input.userId, body, contains_spoilers: input.containsSpoilers };
}

export async function createTitleDiscussion(input: TitleMessage & { item: { id: number; mediaType: MediaType } }) {
  if (!supabase) throw new Error("No se pudo conectar.");
  const { data, error } = await supabase.from("feed_posts").insert({
    ...titleMessage(input),
    post_type: "discussion",
    discussion_tmdb_id: input.item.id,
    media_type: input.item.mediaType
  }).select("id").single();
  if (error) throw error;
  notifyMentions(input.body, "post", data.id);
}

export async function createTitleReply(input: TitleMessage & { postId: string; authorId?: string; replyTo?: string }) {
  if (!supabase) throw new Error("No se pudo conectar.");
  const { data, error } = await supabase.from("feed_post_comments").insert({
    ...titleMessage(input), post_id: input.postId, reply_to_comment_id: input.replyTo
  }).select("id").single();
  if (error) throw error;
  notifyMentions(input.body, "comment", data.id);
  if (!input.authorId || input.authorId === input.userId) return;

  // The reply is committed. A failed notification must never prompt a second submission.
  try {
    // Direct replies create the notice in the same transaction via the database trigger.
    if (!input.replyTo) {
      const notice = await supabase.from("feed_post_comment_notifications").insert({
        comment_id: data.id, post_id: input.postId,
        actor_user_id: input.userId, recipient_user_id: input.authorId
      });
      if (notice.error) throw notice.error;
    }
    void queueInboxPushNotification({ type: "title_reply", commentId: data.id })
      .catch(() => console.warn("[push] No se pudo notificar la respuesta."));
  } catch {
    console.warn("Respuesta guardada sin confirmación del aviso.");
  }
}
