import { getTitleById } from "./tmdb";
import { listProfiles, type Profile } from "./auth";
import { trackProductEvent } from "./analytics";
import { queueInboxPushNotification } from "./pushNotifications";
import { supabase } from "./supabase";
import type {
  CommentInboxNotification,
  DiscoveryItem,
  MediaType,
  RecommendationMessage,
  RecommendationReply
} from "../types";

export const INBOX_UPDATED_EVENT = "cinerian:inbox-updated";

type RecommendationMessageRow = {
  id: string;
  sender_id: string;
  recipient_id: string;
  tmdb_id: number;
  media_type: MediaType;
  title: string;
  poster_url: string | null;
  year: string | null;
  note: string | null;
  created_at: string;
  read_at: string | null;
};

type RecommendationReplyRow = {
  id: string;
  message_id: string;
  sender_id: string;
  recipient_id?: string | null;
  body: string;
  created_at: string;
  read_at?: string | null;
};

type CommentNotificationRow = {
  id: string;
  comment_id: string;
  post_id: string;
  actor_user_id: string;
  recipient_user_id: string;
  created_at: string;
  read_at: string | null;
  deleted_at: string | null;
  feed_post_comments:
    | {
        reply_to_comment_id?: string | null;
        body: string;
      }
    | {
        reply_to_comment_id?: string | null;
        body: string;
      }[]
    | null;
  feed_posts:
    | {
        body: string;
        post_type: CommentInboxNotification["postType"];
        discussion_tmdb_id: number | null;
        tmdb_id: number | null;
        media_type: MediaType | null;
      }
    | {
        body: string;
        post_type: CommentInboxNotification["postType"];
        discussion_tmdb_id: number | null;
        tmdb_id: number | null;
        media_type: MediaType | null;
      }[]
    | null;
};

function isMissingReadAtColumn(error: { message?: string; details?: string; hint?: string } | null) {
  const haystack = `${error?.message ?? ""} ${error?.details ?? ""} ${error?.hint ?? ""}`.toLowerCase();
  return haystack.includes("read_at") && (haystack.includes("column") || haystack.includes("schema cache"));
}

function isMissingReplyActivityColumns(error: { message?: string; details?: string; hint?: string } | null) {
  const haystack = `${error?.message ?? ""} ${error?.details ?? ""} ${error?.hint ?? ""}`.toLowerCase();
  return (
    (haystack.includes("recipient_id") || haystack.includes("read_at")) &&
    (haystack.includes("column") || haystack.includes("schema cache"))
  );
}

function dispatchInboxUpdate(userId: string) {
  window.dispatchEvent(
    new CustomEvent(INBOX_UPDATED_EVENT, {
      detail: { userId }
    })
  );
}

export function emitInboxUpdate(userId: string) {
  dispatchInboxUpdate(userId);
}

function formatRelativeLabel(dateString: string) {
  const created = new Date(dateString).getTime();
  const diffMs = Date.now() - created;
  const diffMin = Math.max(0, Math.round(diffMs / 60000));

  if (diffMin < 1) {
    return "Ahora";
  }

  if (diffMin < 60) {
    return `${diffMin} min`;
  }

  const diffHours = Math.round(diffMin / 60);
  if (diffHours < 24) {
    return `${diffHours} h`;
  }

  const diffDays = Math.round(diffHours / 24);
  return `${diffDays} d`;
}

function buildFallbackItem(row: RecommendationMessageRow): DiscoveryItem {
  return {
    id: row.tmdb_id,
    title: row.title,
    year: row.year ?? "Sin fecha",
    mediaType: row.media_type,
    overview: "",
    posterUrl: row.poster_url ?? "/images/base.png",
    genres: [],
    providers: [],
    score: 0
  };
}

function extractNested<T>(value: T | T[] | null): T | null {
  if (!value) {
    return null;
  }

  return Array.isArray(value) ? value[0] ?? null : value;
}

async function hydrateItem(row: RecommendationMessageRow) {
  const fallback = buildFallbackItem(row);

  try {
    return (await getTitleById(row.tmdb_id, row.media_type)) ?? fallback;
  } catch {
    return fallback;
  }
}

async function hydrateNotificationItem(row: CommentNotificationRow) {
  const post = extractNested(row.feed_posts);
  if (post?.post_type === "rating" || post?.post_type === "discussion") return null;
  if (!post?.tmdb_id || !post.media_type) {
    return null;
  }

  try {
    return await getTitleById(post.tmdb_id, post.media_type);
  } catch {
    return null;
  }
}

function profileMapFromList(profiles: Profile[]) {
  return new Map(profiles.map((profile) => [profile.id, profile]));
}

function isMissingCommentNotificationTable(error: { message?: string; details?: string; hint?: string } | null) {
  const haystack = `${error?.message ?? ""} ${error?.details ?? ""} ${error?.hint ?? ""}`.toLowerCase();
  return haystack.includes("feed_post_comment_notifications") && (haystack.includes("does not exist") || haystack.includes("schema cache"));
}

async function fetchMessagesByColumn(column: "sender_id" | "recipient_id", userId: string) {
  if (!supabase) {
    return [];
  }

  const primaryQuery = await supabase
    .from("recommendation_messages")
    .select("id, sender_id, recipient_id, tmdb_id, media_type, title, poster_url, year, note, created_at, read_at")
    .eq(column, userId)
    .order("created_at", { ascending: false })
    .limit(40);

  if (primaryQuery.error) {
    if (!isMissingReadAtColumn(primaryQuery.error)) throw primaryQuery.error;
    const fallbackQuery = await supabase
      .from("recommendation_messages")
      .select("id, sender_id, recipient_id, tmdb_id, media_type, title, poster_url, year, note, created_at")
      .eq(column, userId)
      .order("created_at", { ascending: false })
      .limit(40);
    if (fallbackQuery.error) throw fallbackQuery.error;
    return ((fallbackQuery.data ?? []) as Omit<RecommendationMessageRow, "read_at">[]).map((row) => ({ ...row, read_at: null }));
  }

  const rows = (primaryQuery.data ?? []) as RecommendationMessageRow[];
  const pendingIds = await fetchUnreadReplyMessageIds(userId);
  const pendingRows: RecommendationMessageRow[] = [];
  if (column === "recipient_id") {
    for (let offset = 0; ; offset += 200) {
      const page = await supabase.from("recommendation_messages")
        .select("id, sender_id, recipient_id, tmdb_id, media_type, title, poster_url, year, note, created_at, read_at")
        .eq("recipient_id", userId).is("read_at", null)
        .order("created_at", { ascending: false }).order("id", { ascending: false })
        .range(offset, offset + 199);
      if (page.error) throw page.error;
      pendingRows.push(...((page.data ?? []) as RecommendationMessageRow[]));
      if ((page.data?.length ?? 0) < 200) break;
    }
  }

  for (let offset = 0; offset < pendingIds.length; offset += 100) {
    const page = await supabase.from("recommendation_messages")
      .select("id, sender_id, recipient_id, tmdb_id, media_type, title, poster_url, year, note, created_at, read_at")
      .eq(column, userId).in("id", pendingIds.slice(offset, offset + 100));
    if (page.error) throw page.error;
    pendingRows.push(...((page.data ?? []) as RecommendationMessageRow[]));
  }

  return [...new Map([...rows, ...pendingRows].map((row) => [row.id, row])).values()]
    .sort((left, right) => right.created_at.localeCompare(left.created_at));
}

async function fetchUnreadReplyMessageIds(userId: string): Promise<string[]> {
  if (!supabase) return [];
  const ids = new Set<string>();
  for (let offset = 0; ; offset += 200) {
    const page = await supabase.from("recommendation_message_replies")
      .select("message_id, id").eq("recipient_id", userId).is("read_at", null)
      .order("id", { ascending: true }).range(offset, offset + 199);
    if (page.error) {
      if (isMissingReplyActivityColumns(page.error)) return [];
      throw page.error;
    }
    for (const row of page.data ?? []) ids.add(row.message_id as string);
    if ((page.data?.length ?? 0) < 200) break;
  }
  return [...ids];
}

async function mapMessageRows(rows: RecommendationMessageRow[]): Promise<RecommendationMessage[]> {
  const [profiles, items, replies] = await Promise.all([
    listProfiles(),
    Promise.all(rows.map((row) => hydrateItem(row))),
    fetchRepliesForMessages(rows.map((row) => row.id))
  ]);

  const profileMap = profileMapFromList(profiles);
  const repliesByMessage = groupRepliesByMessage(replies, profileMap);

  return rows.map((row, index) => ({
    id: row.id,
    senderId: row.sender_id,
    recipientId: row.recipient_id,
    readAt: row.read_at,
    senderProfile: profileMap.get(row.sender_id) ?? null,
    recipientProfile: profileMap.get(row.recipient_id) ?? null,
    note: row.note ?? "",
    createdAt: row.created_at,
    createdAtLabel: formatRelativeLabel(row.created_at),
    item: items[index],
    replies: repliesByMessage.get(row.id) ?? []
  }));
}

async function fetchRepliesForMessages(messageIds: string[]) {
  if (!supabase || !messageIds.length) {
    return [] as RecommendationReplyRow[];
  }

  const replies: RecommendationReplyRow[] = [];
  for (let offset = 0; offset < messageIds.length; offset += 100) {
    const ids = messageIds.slice(offset, offset + 100);
    for (let pageOffset = 0; ; pageOffset += 200) {
      const primaryResult = await supabase.from("recommendation_message_replies")
        .select("id, message_id, sender_id, recipient_id, body, created_at, read_at")
        .in("message_id", ids).order("created_at", { ascending: true }).order("id", { ascending: true })
        .range(pageOffset, pageOffset + 199);
      if (!primaryResult.error) {
        replies.push(...((primaryResult.data ?? []) as RecommendationReplyRow[]));
        if ((primaryResult.data?.length ?? 0) < 200) break;
        continue;
      }
      if (!isMissingReplyActivityColumns(primaryResult.error)) throw primaryResult.error;
      const legacyResult = await supabase.from("recommendation_message_replies")
        .select("id, message_id, sender_id, body, created_at")
        .in("message_id", ids).order("created_at", { ascending: true }).order("id", { ascending: true })
        .range(pageOffset, pageOffset + 199);
      if (legacyResult.error) throw legacyResult.error;
      replies.push(...((legacyResult.data ?? []) as RecommendationReplyRow[]));
      if ((legacyResult.data?.length ?? 0) < 200) break;
    }
  }
  return replies.sort((left, right) => left.created_at.localeCompare(right.created_at));
}

function groupRepliesByMessage(
  rows: RecommendationReplyRow[],
  profileMap: Map<string, Profile>
) {
  const grouped = new Map<string, RecommendationReply[]>();

  rows.forEach((row) => {
    const mapped: RecommendationReply = {
      id: row.id,
      messageId: row.message_id,
      senderId: row.sender_id,
      recipientId: row.recipient_id ?? null,
      readAt: row.read_at ?? null,
      senderProfile: profileMap.get(row.sender_id) ?? null,
      body: row.body,
      createdAt: row.created_at,
      createdAtLabel: formatRelativeLabel(row.created_at)
    };

    const current = grouped.get(row.message_id) ?? [];
    current.push(mapped);
    grouped.set(row.message_id, current);
  });

  return grouped;
}

export async function sendRecommendationMessage(input: {
  senderId: string;
  recipientId: string;
  item: DiscoveryItem;
  note?: string;
}) {
  if (!supabase) {
    return;
  }

  const { data, error } = await supabase
    .from("recommendation_messages")
    .insert({
      sender_id: input.senderId,
      recipient_id: input.recipientId,
      tmdb_id: input.item.id,
      media_type: input.item.mediaType,
      title: input.item.title,
      poster_url: input.item.posterUrl,
      year: input.item.year,
      note: input.note?.trim() || null
    })
    .select("id")
    .single();

  if (error) {
    throw error;
  }

  await trackProductEvent({
    eventName: "recommendation_sent",
    userId: input.senderId,
    featureKey: "inbox",
    metadata: {
      recipientId: input.recipientId,
      tmdbId: input.item.id,
      mediaType: input.item.mediaType
    }
  });

  if (data?.id) {
    void queueInboxPushNotification({ type: "recommendation", messageId: data.id });
  }

  dispatchInboxUpdate(input.senderId);
  dispatchInboxUpdate(input.recipientId);
}

export async function fetchUnreadInboxCount(userId: string): Promise<number> {
  if (!supabase) {
    return 0;
  }

  const [recommendationResult, replyResult, commentResult] = await Promise.all([
    supabase
      .from("recommendation_messages")
      .select("id", { count: "exact", head: true })
      .eq("recipient_id", userId)
      .is("read_at", null),
    supabase
      .from("recommendation_message_replies")
      .select("id", { count: "exact", head: true })
      .eq("recipient_id", userId)
      .is("read_at", null),
    supabase
      .from("feed_post_comment_notifications")
      .select("id", { count: "exact", head: true })
      .eq("recipient_user_id", userId)
      .is("read_at", null)
      .is("deleted_at", null)
  ]);

  if (recommendationResult.error && !isMissingReadAtColumn(recommendationResult.error)) {
    throw recommendationResult.error;
  }

  if (replyResult.error && !isMissingReplyActivityColumns(replyResult.error)) {
    throw replyResult.error;
  }

  if (commentResult.error && !isMissingCommentNotificationTable(commentResult.error)) {
    throw commentResult.error;
  }

  return (recommendationResult.error ? 0 : recommendationResult.count ?? 0) +
    (replyResult.error ? 0 : replyResult.count ?? 0) +
    (commentResult.error ? 0 : commentResult.count ?? 0);
}

const NOTICE_COLUMNS = "id, comment_id, post_id, actor_user_id, recipient_user_id, created_at, read_at, deleted_at, feed_post_comments(body, reply_to_comment_id), feed_posts(body, post_type, tmdb_id, discussion_tmdb_id, media_type)";

export async function fetchCommentNotifications(userId: string, targetId?: string): Promise<CommentInboxNotification[]> {
  if (!supabase) {
    return [];
  }

  const { data, error } = await supabase
    .from("feed_post_comment_notifications")
    .select(NOTICE_COLUMNS)
    .eq("recipient_user_id", userId)
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .limit(60);

  if (error) {
    if (isMissingCommentNotificationTable(error)) {
      return [];
    }

    throw error;
  }

  // El contador incluye todos los no leídos; no dejarlos invisibles cuando
  // hay más de 60 avisos históricos recientes.
  const unreadRows: CommentNotificationRow[] = [];
  const pageSize = 200;
  for (let offset = 0; ; offset += pageSize) {
    const page = await supabase
      .from("feed_post_comment_notifications")
      .select(NOTICE_COLUMNS)
      .eq("recipient_user_id", userId)
      .is("read_at", null)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(offset, offset + pageSize - 1);
    if (page.error) throw page.error;
    unreadRows.push(...((page.data ?? []) as CommentNotificationRow[]));
    if ((page.data?.length ?? 0) < pageSize) break;
  }

  const collected = [...((data ?? []) as CommentNotificationRow[]), ...unreadRows];
  if (targetId && !collected.some((row) => row.id === targetId)) {
    const target = await supabase.from("feed_post_comment_notifications").select(NOTICE_COLUMNS)
      .eq("id", targetId).eq("recipient_user_id", userId).is("deleted_at", null).maybeSingle();
    if (target.error) throw target.error;
    if (target.data) collected.push(target.data as CommentNotificationRow);
  }
  const rows = [...new Map(collected.map((row) => [row.id, row])).values()]
    .sort((left, right) => right.created_at.localeCompare(left.created_at));
  const [profiles, items] = await Promise.all([
    listProfiles(),
    Promise.all(rows.map((row) => hydrateNotificationItem(row)))
  ]);
  const profileMap = profileMapFromList(profiles);

  return rows.map((row, index) => {
    const comment = extractNested(row.feed_post_comments);
    const post = extractNested(row.feed_posts);
    const titleId = post?.post_type === "discussion" ? post.discussion_tmdb_id :
      post?.post_type === "rating" ? post.tmdb_id : null;
    const conversation = titleId && post?.media_type
      ? { id: titleId, mediaType: post.media_type, title: "Conversación" } : undefined;

    return {
      conversation,
      id: row.id,
      commentId: row.comment_id,
      postId: row.post_id,
      actorId: row.actor_user_id,
      recipientId: row.recipient_user_id,
      actorProfile: profileMap.get(row.actor_user_id) ?? null,
      body: conversation ? (comment?.reply_to_comment_id ? "Respondió a tu comentario" :
        post?.post_type === "discussion" ? "Respondió a tu charla" : "Respondió a tu reseña") : comment?.body ?? "",
      createdAt: row.created_at,
      createdAtLabel: formatRelativeLabel(row.created_at),
      readAt: row.read_at,
      postBody: conversation ? "" : post?.body ?? "",
      postType: post?.post_type ?? "recommendation",
      item: items[index]
    };
  });
}

export async function markInboxAsRead(userId: string) {
  if (!supabase) {
    return;
  }

  const now = new Date().toISOString();
  const { error } = await supabase
    .from("recommendation_messages")
    .update({ read_at: now })
    .eq("recipient_id", userId)
    .is("read_at", null);

  if (error) {
    if (isMissingReadAtColumn(error)) {
      return;
    }

    throw error;
  }

  dispatchInboxUpdate(userId);
}

export async function markCommentNotificationsAsRead(userId: string) {
  if (!supabase) {
    return;
  }

  const now = new Date().toISOString();
  const { error } = await supabase
    .from("feed_post_comment_notifications")
    .update({ read_at: now })
    .eq("recipient_user_id", userId)
    .is("read_at", null)
    .is("deleted_at", null);

  if (error) {
    if (isMissingCommentNotificationTable(error)) {
      return;
    }

    throw error;
  }

  dispatchInboxUpdate(userId);
}

export async function setInboxMessageReadState(input: {
  messageId: string;
  userId: string;
  read: boolean;
}) {
  if (!supabase) {
    return;
  }

  const { error } = await supabase
    .from("recommendation_messages")
    .update({ read_at: input.read ? new Date().toISOString() : null })
    .eq("id", input.messageId)
    .eq("recipient_id", input.userId);

  if (error) {
    if (isMissingReadAtColumn(error)) {
      return;
    }

    throw error;
  }

  dispatchInboxUpdate(input.userId);
}

export async function setCommentNotificationReadState(input: {
  notificationId: string;
  userId: string;
  read: boolean;
}) {
  if (!supabase) {
    return;
  }

  const { error } = await supabase
    .from("feed_post_comment_notifications")
    .update({ read_at: input.read ? new Date().toISOString() : null })
    .eq("id", input.notificationId)
    .eq("recipient_user_id", input.userId);

  if (error) {
    if (isMissingCommentNotificationTable(error)) {
      return;
    }

    throw error;
  }

  dispatchInboxUpdate(input.userId);
}

export async function deleteInboxMessage(input: { messageId: string; userId: string }) {
  if (!supabase) {
    return;
  }

  const { data, error } = await supabase
    .from("recommendation_messages")
    .delete()
    .eq("id", input.messageId)
    .or(`sender_id.eq.${input.userId},recipient_id.eq.${input.userId}`)
    .select("id");

  if (error) {
    throw error;
  }

  if (!data?.length) {
    throw new Error("No tenés permiso para eliminar este mensaje.");
  }

  dispatchInboxUpdate(input.userId);
}

export async function deleteCommentNotification(input: { notificationId: string; userId: string }) {
  if (!supabase) {
    return;
  }

  const { error } = await supabase
    .from("feed_post_comment_notifications")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", input.notificationId)
    .eq("recipient_user_id", input.userId);

  if (error) {
    if (isMissingCommentNotificationTable(error)) {
      return;
    }

    throw error;
  }

  dispatchInboxUpdate(input.userId);
}

export function createReplyRequestKey() {
  // getRandomValues is also available when developing on a LAN over HTTP.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

type ReplyReceipt =
  | { id: string; removed: true; inserted: false }
  | { id: string; removed: false; inserted: boolean; created_at: string; body: string };

function isReplyReceipt(value: unknown): value is ReplyReceipt {
  if (!value || typeof value !== "object" || !("id" in value) || typeof value.id !== "string" ||
      !("removed" in value) || !("inserted" in value)) return false;
  if (value.removed === true) return value.inserted === false;
  return value.removed === false && typeof value.inserted === "boolean" &&
    "created_at" in value && typeof value.created_at === "string" &&
    "body" in value && typeof value.body === "string";
}

export async function sendRecommendationReply(input: {
  requestKey: string;
  messageId: string;
  senderId: string;
  body: string;
  recipientId: string;
}) {
  if (!supabase) throw new Error("Supabase no esta configurado.");

  const { data, error } = await supabase.rpc("send_recommendation_reply_once", {
    p_message_id: input.messageId,
    p_expected_sender: input.senderId,
    p_request_key: input.requestKey,
    p_body: input.body.trim()
  });

  // Even an unavailable RPC does not prove an earlier attempt did not commit.
  if (error || !isReplyReceipt(data)) throw error ?? new Error("No pude confirmar el envío.");
  if (data.inserted) {
    void queueInboxPushNotification({ type: "reply", replyId: data.id });
  }
  dispatchInboxUpdate(input.senderId);
  dispatchInboxUpdate(input.recipientId);
  return data;
}

export async function editRecommendationReply(input: {
  replyId: string;
  userId: string;
  recipientId: string;
  body: string;
}) {
  if (!supabase) {
    return;
  }

  const { data, error } = await supabase
    .from("recommendation_message_replies")
    .update({ body: input.body.trim() })
    .eq("id", input.replyId)
    .eq("sender_id", input.userId)
    .select("id");

  if (error) {
    throw error;
  }

  if (!data?.length) {
    throw new Error("No tenés permiso para editar este mensaje.");
  }

  dispatchInboxUpdate(input.userId);
  dispatchInboxUpdate(input.recipientId);
}

export async function deleteRecommendationReply(input: {
  replyId: string;
  userId: string;
  recipientId: string;
}) {
  if (!supabase) {
    return;
  }

  const { data, error } = await supabase
    .from("recommendation_message_replies")
    .delete()
    .eq("id", input.replyId)
    .eq("sender_id", input.userId)
    .select("id");

  if (error) {
    throw error;
  }

  if (!data?.length) {
    throw new Error("No tenés permiso para eliminar este mensaje.");
  }

  dispatchInboxUpdate(input.userId);
  dispatchInboxUpdate(input.recipientId);
}

export async function editRecommendationNote(input: {
  messageId: string;
  userId: string;
  recipientId: string;
  note: string;
}) {
  if (!supabase) {
    return;
  }

  const { data, error } = await supabase
    .from("recommendation_messages")
    .update({ note: input.note.trim() || null })
    .eq("id", input.messageId)
    .eq("sender_id", input.userId)
    .select("id");

  if (error) {
    throw error;
  }

  if (!data?.length) {
    throw new Error("No tenés permiso para editar este mensaje.");
  }

  dispatchInboxUpdate(input.userId);
  dispatchInboxUpdate(input.recipientId);
}

export async function markRecommendationRepliesAsRead(input: { messageId: string; userId: string }) {
  if (!supabase) {
    return;
  }

  const { error } = await supabase
    .from("recommendation_message_replies")
    .update({ read_at: new Date().toISOString() })
    .eq("message_id", input.messageId)
    .eq("recipient_id", input.userId)
    .is("read_at", null);

  if (error && !isMissingReplyActivityColumns(error)) {
    throw error;
  }

  dispatchInboxUpdate(input.userId);
}

export async function setRecommendationReplyReadState(input: {
  replyId: string;
  userId: string;
  read: boolean;
}) {
  if (!supabase) {
    return;
  }

  const { error } = await supabase
    .from("recommendation_message_replies")
    .update({ read_at: input.read ? new Date().toISOString() : null })
    .eq("id", input.replyId)
    .eq("recipient_id", input.userId);

  if (error) {
    if (isMissingReplyActivityColumns(error)) {
      return;
    }

    throw error;
  }

  dispatchInboxUpdate(input.userId);
}

export async function fetchReceivedMessages(userId: string): Promise<RecommendationMessage[]> {
  const rows = await fetchMessagesByColumn("recipient_id", userId);
  return mapMessageRows(rows);
}

export async function fetchSentMessages(userId: string): Promise<RecommendationMessage[]> {
  const rows = await fetchMessagesByColumn("sender_id", userId);
  return mapMessageRows(rows);
}
