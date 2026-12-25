import {
  deliverPush,
  getAuthenticatedUserId,
  getPushConfig,
  jsonResponse,
  requestBody,
  selectRows,
  selectSingleById
} from "../../server/pushNotifications.js";

async function profileName(config, userId) {
  const profile = await selectSingleById(config, "profiles", userId, "display_name,username");
  return profile?.display_name || profile?.username || "Alguien de tu círculo";
}

async function buildRecommendationPush(config, messageId, senderId) {
  const message = await selectSingleById(
    config,
    "recommendation_messages",
    messageId,
    "id,sender_id,recipient_id,title,note"
  );
  if (!message || message.sender_id !== senderId) {
    return null;
  }

  const senderName = await profileName(config, senderId);
  const note = message.note ? `: “${String(message.note).replace(/\s+/g, " ").trim().slice(0, 90)}”` : "";
  return {
    recipientUserId: message.recipient_id,
    eventKey: `inbox:recommendation:${message.id}`,
    notificationType: "inbox_message",
    title: "Nueva recomendación",
    body: `${senderName} te recomendó ${message.title}${note}`,
    targetPath: "/?view=inbox",
    metadata: { type: "inbox_recommendation", messageId: message.id }
  };
}

async function buildReplyPush(config, replyId, senderId) {
  const reply = await selectSingleById(
    config,
    "recommendation_message_replies",
    replyId,
    "id,message_id,sender_id,recipient_id,body"
  );
  if (!reply || reply.sender_id !== senderId) {
    return null;
  }

  const message = await selectSingleById(
    config,
    "recommendation_messages",
    reply.message_id,
    "id,sender_id,recipient_id,title"
  );
  if (!message || (message.sender_id !== senderId && message.recipient_id !== senderId)) {
    return null;
  }

  const recipientUserId = reply.recipient_id || (message.sender_id === senderId ? message.recipient_id : message.sender_id);
  if (!recipientUserId || recipientUserId === senderId) {
    return null;
  }

  const senderName = await profileName(config, senderId);
  return {
    recipientUserId,
    eventKey: `inbox:reply:${reply.id}`,
    notificationType: "inbox_message",
    title: `Nueva respuesta sobre ${message.title}`,
    body: `${senderName}: “${String(reply.body).replace(/\s+/g, " ").trim().slice(0, 110)}”`,
    targetPath: "/?view=inbox",
    metadata: { type: "inbox_reply", messageId: message.id, replyId: reply.id }
  };
}

export async function buildTitleReplyPush(config, commentId, senderId) {
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(commentId)) return null;
  const [notice] = await selectRows(config, "feed_post_comment_notifications", {
    select: "id,recipient_user_id,post_id,feed_post_comments(user_id,post_id,reply_to_comment_id),feed_posts(user_id,post_type,tmdb_id,discussion_tmdb_id)",
    comment_id: `eq.${commentId}`, actor_user_id: `eq.${senderId}`, is_mention: "eq.false",
    deleted_at: "is.null", read_at: "is.null", limit: 1
  });
  const post = notice?.feed_posts;
  const reply = notice?.feed_post_comments;
  if (!post || !reply || reply.user_id !== senderId || reply.post_id !== notice.post_id ||
      notice.recipient_user_id === senderId) return null;
  const review = post.post_type === "rating" && post.tmdb_id;
  if (!review && !(post.post_type === "discussion" && post.discussion_tmdb_id)) return null;
  if (reply.reply_to_comment_id) {
    const parent = await selectSingleById(config, "feed_post_comments", reply.reply_to_comment_id, "post_id,user_id");
    if (!parent || parent.post_id !== notice.post_id || parent.user_id !== notice.recipient_user_id) return null;
    if (review && post.user_id !== parent.user_id) {
      const profile = await selectSingleById(config, "profiles", post.user_id, "visibility_settings");
      const visibility = profile?.visibility_settings;
      if ((visibility?.showWatched ?? visibility?.showWatchlist) !== true) return null;
    }
  } else if (post.user_id !== notice.recipient_user_id) return null;
  return {
    recipientUserId: notice.recipient_user_id,
    eventKey: `inbox:title-reply:${commentId}`,
    notificationType: "inbox_message",
    title: reply.reply_to_comment_id ? "Respondieron a tu comentario" : review ? "Respondieron a tu reseña" : "Respondieron a tu charla",
    body: "Tocá para abrir la conversación en Cinerian.",
    targetPath: `/?view=inbox&notice=${notice.id}`,
    metadata: { type: "title_reply", notificationId: notice.id }
  };
}

export async function buildTitleMentionPushes(config, source, id, senderId) {
  if (!["post", "comment"].includes(source) || typeof id !== "string" ||
      !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return [];
  // Only database-generated notices can supply recipients. Never send the text.
  const rows = await selectRows(config, "feed_post_comment_notifications", {
    select: "id,recipient_user_id,post_id,feed_post_comments(user_id,post_id),feed_posts(user_id,post_type,tmdb_id,discussion_tmdb_id)",
    ...(source === "post" ? { post_id: `eq.${id}`, comment_id: "is.null" } : { comment_id: `eq.${id}` }),
    actor_user_id: `eq.${senderId}`, is_mention: "eq.true", deleted_at: "is.null", read_at: "is.null", limit: 5
  });
  const post = rows[0]?.feed_posts;
  if (!post) return [];
  if (post.post_type === "rating" && post.tmdb_id && source === "comment") {
    const owner = await selectSingleById(config, "profiles", post.user_id, "visibility_settings");
    if ((owner?.visibility_settings?.showWatched ?? owner?.visibility_settings?.showWatchlist) !== true) return [];
  } else if (post.post_type !== "discussion" || !post.discussion_tmdb_id) return [];
  return rows.filter(row => {
    if (row.recipient_user_id === senderId || row.post_id !== rows[0].post_id) return false;
    if (source === "post") return post.user_id === senderId && row.post_id === id;
    return row.feed_post_comments?.user_id === senderId && row.feed_post_comments.post_id === row.post_id;
  }).map(row => ({
    recipientUserId: row.recipient_user_id,
    eventKey: `inbox:title-mention:${row.id}`,
    notificationType: "inbox_message",
    title: "Te mencionaron en una conversación",
    body: "Tocá para verla en Cinerian.",
    targetPath: `/?view=inbox&notice=${row.id}`,
    metadata: { type: "title_mention", notificationId: row.id }
  }));
}

export default async function handler(request, response) {
  if (request.method !== "POST") {
    response.setHeader("Allow", "POST");
    jsonResponse(response, 405, { error: "Método no permitido." });
    return;
  }

  try {
    const config = getPushConfig();
    const senderId = await getAuthenticatedUserId(config, request);
    if (!senderId) {
      jsonResponse(response, 401, { error: "Sesión inválida." });
      return;
    }

    const body = requestBody(request);
    if (body.type === "title_mentions") {
      const pushes = await buildTitleMentionPushes(config, body.source, body.id, senderId);
      const results = await Promise.allSettled(pushes.map(push => deliverPush(config, push)));
      if (results.some(result => result.status === "rejected")) {
        jsonResponse(response, 502, { error: "No se pudieron procesar todas las menciones." });
        return;
      }
      jsonResponse(response, 202, { status: "processed" });
      return;
    }
    const notification =
      body.type === "recommendation" && typeof body.messageId === "string"
        ? await buildRecommendationPush(config, body.messageId, senderId)
        : body.type === "reply" && typeof body.replyId === "string"
          ? await buildReplyPush(config, body.replyId, senderId)
          : body.type === "title_reply" && typeof body.commentId === "string"
            ? await buildTitleReplyPush(config, body.commentId, senderId)
            : null;

    if (!notification) {
      jsonResponse(response, 404, { error: "No encontré un mensaje válido para notificar." });
      return;
    }

    const result = await deliverPush(config, notification);
    jsonResponse(response, 202, { status: result.status });
  } catch (error) {
    console.error("[push] No se pudo procesar el evento de Inbox.", error);
    jsonResponse(response, 500, { error: "No se pudo procesar la notificación." });
  }
}
