import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import {
  countTitleReviews,
  createTitleDiscussion,
  createTitleReply,
  fetchTitleConversation,
  fetchTitleReplies,
  findMentionProfiles,
  TITLE_MESSAGE_LIMIT
} from "../lib/titleConversation";
import { deleteFeedComment, deleteFeedPost } from "../lib/feed";
import { parseFeedReview } from "../lib/reviews";
import { buildSharedProfilePath } from "../lib/profileShare";
import { useOpenMention } from "./MediaDetailsModal";
import type { FeedComment, FeedEntry, MediaType } from "../types";
import { getRatedReactionLabel, RatedReactionIcon } from "./RatedReactionIcon";
import "./TitleConversation.css";

type Title = { id: number; mediaType: MediaType; thread?: { postId: string; commentId?: string } };
type Message = { body: string; containsSpoilers: boolean };

function useTitleConversation({ id, mediaType, thread }: Title, userId: string | undefined, reviewRevision: number) {
  const [refresh, setRefresh] = useState(0);
  const [paging, setPaging] = useState({ reviewRevision, page: 0 });
  const page = paging.reviewRevision === reviewRevision ? paging.page : 0;
  const [result, setResult] = useState({ posts: [] as FeedEntry[], hasMore: false, enabled: false });
  const [isLoading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setFailed(false);
    async function loadPage() {
      const item = { id, mediaType };
      const next = await fetchTitleConversation(item, page);
      if (page || !thread || next.posts.some((post) => post.id === thread.postId)) return next;
      const target = await fetchTitleConversation(item, 0, thread.postId);
      return { ...next, posts: [...target.posts, ...next.posts] };
    }
    void loadPage().then((next) => {
      if (!active) return;
      setResult((previous) => ({
        ...next,
        posts: page === 0 ? next.posts : [...new Map([...previous.posts, ...next.posts].map((post) => [post.id, post])).values()]
      }));
    }).catch(() => {
      if (active) setFailed(true);
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [id, mediaType, userId, page, refresh, reviewRevision, thread]);

  return {
    ...result, isLoading, failed,
    reload: () => { setPaging({ reviewRevision, page: 0 }); setRefresh((value) => value + 1); },
    retry: () => setRefresh((value) => value + 1),
    loadMore: () => setPaging({ reviewRevision, page: page + 1 })
  };
}

function PublishedText({ body }: { body: string }) {
  const openMention = useOpenMention();
  // Match complete handles, not email addresses or the punctuation after a name.
  const parts = body.split(/(^|[\s(¿¡])(@[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*)(?=$|[\s,;:!?)¡¿]|\.(?![\p{L}\p{N}_-]))/u);
  return <p>{parts.map((part, index) => {
    if (index % 3 !== 2) return part;
    const username = part.slice(1);
    return <a key={index} className="title-conversation__mention" href={buildSharedProfilePath(username)}
      aria-label={`Ver perfil de ${part}`} onClick={event => {
        if (!openMention || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
        event.preventDefault();
        openMention(username);
      }}>{part}</a>;
  })}</p>;
}

function SpoilerText({ body, containsSpoilers }: { body: string; containsSpoilers?: boolean }) {
  const [revealed, setRevealed] = useState(false);
  const id = useId();
  if (!containsSpoilers) return <PublishedText body={body} />;
  return (
    <div className="title-conversation__spoiler">
      <button type="button" className="media-linklike" aria-expanded={revealed} aria-controls={id} onClick={() => setRevealed(!revealed)}>
        {revealed ? "Ocultar spoiler" : "Contiene spoilers · Mostrar"}
      </button>
      <div id={id} hidden={!revealed}>{revealed ? <PublishedText body={body} /> : null}</div>
    </div>
  );
}

function Composer({ userId, label, action, onSend, onCancel }: {
  userId: string;
  label: string;
  action: string;
  onSend: (input: Message) => Promise<void>;
  onCancel: () => void;
}) {
  const [body, setBody] = useState("");
  const [containsSpoilers, setContainsSpoilers] = useState(false);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const busy = useRef(false);
  const id = useId();
  const textarea = useRef<HTMLTextAreaElement>(null);
  const [cursor, setCursor] = useState(-1);
  const [matches, setMatches] = useState<Awaited<ReturnType<typeof findMentionProfiles>>>([]);
  const [lookupFailed, setLookupFailed] = useState(false);
  const term = cursor < 0 ? undefined : body.slice(0, cursor).match(/(?:^|[\s(¿¡])@([\p{L}\p{N}_.-]*)$/u)?.[1];
  const tooMany = new Set(Array.from(body.matchAll(/(?:^|[\s(¿¡])@([\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}_-]+)*)/gu),
    match => match[1].toLowerCase())).size > 5;

  useEffect(() => {
    setMatches([]);
    setLookupFailed(false);
    if (term === undefined || pending) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void findMentionProfiles(term, userId, controller.signal).then((users) => {
        if (!controller.signal.aborted) setMatches(users);
      }).catch(() => {
        if (!controller.signal.aborted) setLookupFailed(true);
      });
    }, 200);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [term, userId, pending]);

  function mention(username: string) {
    if (term === undefined) return;
    const suffix = body.slice(cursor).replace(/^[\p{L}\p{N}_.-]*/u, "");
    const prefix = body.slice(0, cursor - term.length) + username + (/^\s/.test(suffix) ? "" : " ");
    setBody(prefix + suffix);
    setCursor(-1);
    requestAnimationFrame(() => {
      textarea.current?.focus();
      textarea.current?.setSelectionRange(prefix.length, prefix.length);
    });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!body.trim() || busy.current || tooMany) return;
    busy.current = true;
    setPending(true);
    setFailed(false);
    try {
      await onSend({ body, containsSpoilers });
    } catch {
      setFailed(true);
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  return (
    <form className="title-conversation__form" onSubmit={(event) => void submit(event)}>
      <label htmlFor={id}>{label}</label>
      <textarea ref={textarea} id={id} rows={3} maxLength={TITLE_MESSAGE_LIMIT} required disabled={pending}
        placeholder="Escribí @ para mencionar a alguien" value={body}
        onSelect={event => setCursor(event.currentTarget.selectionStart)}
        onChange={event => { setBody(event.target.value); setCursor(event.target.selectionStart); }} />
      {term !== undefined && matches.length ? (
        <div className="title-conversation__mentions" role="group" aria-label="Mencionar a alguien">
          {matches.map(person => (
            <button key={person.id} type="button" onMouseDown={event => event.preventDefault()}
              disabled={body.length - term.length + person.username.length + 1 > TITLE_MESSAGE_LIMIT}
              onClick={() => mention(person.username)}>
              <strong>@{person.username}</strong> {person.display_name}
            </button>
          ))}
        </div>
      ) : null}
      {lookupFailed ? <small role="status">No pude buscar personas. Podés escribir el @usuario completo.</small> : null}
      {tooMany ? <small role="alert">Podés mencionar hasta 5 personas. Quitá alguna para publicar.</small> : null}
      <label className="title-conversation__checkbox">
        <input type="checkbox" checked={containsSpoilers} disabled={pending} onChange={(event) => setContainsSpoilers(event.target.checked)} />
        Contiene spoilers
      </label>
      <div className="title-conversation__actions">
        <button type="submit" className="profile-follow-button" disabled={pending || tooMany || !body.trim()}>{pending ? "Publicando…" : action}</button>
        <button type="button" className="profile-share-button" disabled={pending} onClick={onCancel}>Cancelar</button>
      </div>
      {failed ? <p role="alert">No pudimos confirmar la publicación. Tu borrador sigue acá.</p> : null}
    </form>
  );
}

function ConversationThread({ post, userId, enabled, onRemoved, target }: {
  target?: string;
  post: FeedEntry;
  userId?: string;
  enabled: boolean;
  onRemoved: () => void;
}) {
  const [expanded, setExpanded] = useState(Boolean(target));
  const targetRef = useRef<HTMLLIElement>(null);
  const postRef = useRef<HTMLElement>(null);
  const visited = useRef(false);
  const [replying, setReplying] = useState<FeedComment | "post" | null>(null);
  const selected = replying === "post" ? null : replying;
  const composerInput = useRef<HTMLDivElement>(null);
  const origin = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (replying) composerInput.current?.querySelector("textarea")?.focus();
  }, [replying]);
  const [replies, setReplies] = useState<FeedComment[] | null>(null);
  const [revision, setRevision] = useState(0);
  const [failed, setFailed] = useState(false);
  const [message, setMessage] = useState("");
  const [removing, setRemoving] = useState(false);
  const [confirmRemoval, setConfirmRemoval] = useState(false);
  const replyButton = useRef<HTMLButtonElement>(null);
  const id = useId();
  const review = post.type === "rating" ? parseFeedReview(post.body) : null;
  const count = replies?.length ?? post.replyCount ?? 0;
  const authors = new Map(replies?.map(reply => [reply.id, reply.author]));

  useEffect(() => {
    if (!expanded || !enabled || !userId) return;
    let active = true;
    setFailed(false);
    void fetchTitleReplies(post.id).then((result) => {
      if (active) setReplies(result);
    }).catch(() => {
      if (active) setFailed(true);
    });
    return () => { active = false; };
  }, [enabled, expanded, post.id, revision, userId]);

  useEffect(() => {
    const element = target === post.id ? postRef.current : targetRef.current;
    if (!target || visited.current || !element) return;
    visited.current = true;
    element.focus({ preventScroll: true });
    element.scrollIntoView({ block: "center" });
  }, [target, replies, post.id]);

  function closeReply() {
    setReplying(null);
    const button = origin.current ?? replyButton.current;
    requestAnimationFrame(() => button?.focus());
  }

  async function remove(commentId?: string) {
    if (!userId || removing) return;
    setRemoving(true);
    setMessage("");
    try {
      if (commentId) {
        await deleteFeedComment({ commentId, userId });
        setReplies((previous) => previous?.filter((reply) => reply.id !== commentId) ?? null);
      } else {
        await deleteFeedPost({ postId: post.id, userId });
        onRemoved();
      }
    } catch {
      setMessage("No pudimos eliminar la publicación.");
    } finally {
      setRemoving(false);
    }
  }

  return (
    <article ref={postRef} tabIndex={target === post.id ? -1 : undefined} className="media-modal__review-card">
      <header className="media-modal__review-header">
        <div className="media-modal__review-avatar" aria-hidden="true">
          {post.avatarUrl ? <img src={post.avatarUrl} alt="" loading="lazy" /> : <span>{post.author.trim().charAt(0).toUpperCase() || "C"}</span>}
        </div>
        <div className="media-modal__review-heading">
          <strong>{post.author}</strong>
          <span className="media-modal__review-meta">{review ? "Reseña" : "Charla"} · {post.createdAtLabel}</span>
        </div>
        {review ? (
          <span className="media-modal__review-reaction-icon" title={getRatedReactionLabel(review.reaction)}>
            <RatedReactionIcon reaction={review.reaction} />
            <span className="sr-only">{getRatedReactionLabel(review.reaction)}</span>
          </span>
        ) : null}
      </header>
      <SpoilerText body={review?.quote ?? post.body} containsSpoilers={post.containsSpoilers} />
      {enabled && userId ? (
        <div className="title-conversation__actions">
          <button ref={replyButton} type="button" className="media-linklike" disabled={!!replying}
            onClick={() => { origin.current = null; setExpanded(true); setReplying("post"); }}>
            {post.userId === userId ? "Comentar" : "Responder"}
          </button>
          {count || expanded ? (
            <button type="button" className="media-linklike" aria-expanded={expanded} aria-controls={id}
              disabled={!!replying} onClick={() => setExpanded(!expanded)}>
              {expanded ? "Ocultar respuestas" : count === 1 ? "Ver 1 respuesta" : `Ver ${count} respuestas`}
            </button>
          ) : null}
          {post.type === "discussion" && post.userId === userId && !confirmRemoval ? (
            <button type="button" className="media-linklike" onClick={() => setConfirmRemoval(true)}>Eliminar charla</button>
          ) : null}
        </div>
      ) : null}
      {confirmRemoval ? (
        <div>
          <p>Al eliminar la charla también se borran sus respuestas.</p>
          <div className="title-conversation__actions">
            <button type="button" className="profile-share-button" disabled={removing} onClick={() => void remove()}>Confirmar eliminación</button>
            <button type="button" className="media-linklike" disabled={removing} onClick={() => setConfirmRemoval(false)}>Cancelar</button>
          </div>
        </div>
      ) : null}
      <div id={id} hidden={!expanded}>
        {expanded ? (
          <>
            {replies?.length ? <ul className="title-conversation__replies">{replies.map((reply) => (
              <li key={reply.id} ref={target === reply.id ? targetRef : undefined} tabIndex={target === reply.id ? -1 : undefined}>
                <strong>{reply.author}</strong> <span className="media-modal__review-meta">{reply.createdAtLabel}</span>
                {reply.replyToCommentId ? <div className="media-modal__review-meta">
                  En respuesta a {authors.get(reply.replyToCommentId) ?? "un comentario eliminado"}
                </div> : null}
                <SpoilerText body={reply.body} containsSpoilers={reply.containsSpoilers} />
                {reply.userId === userId ? (
                  <button type="button" className="media-linklike" disabled={removing} onClick={() => void remove(reply.id)}>Eliminar respuesta</button>
                ) : userId && enabled ? (
                  <button type="button" className="media-linklike" disabled={!!replying}
                    onClick={(event) => { origin.current = event.currentTarget; setReplying(reply); }}>Responder</button>
                ) : null}
              </li>
            ))}</ul> : null}
            {failed ? <p role="status">No pudimos cargar las respuestas. <button type="button" className="media-linklike" onClick={() => setRevision((value) => value + 1)}>Reintentar</button></p>
              : replies === null && count > 0 ? <p role="status">Cargando respuestas…</p> : null}
            {replying && userId ? (
              <div ref={composerInput}>
              <Composer userId={userId} label={`Respuesta a ${selected?.author ?? post.author}`} action="Publicar respuesta" onCancel={closeReply}
                onSend={async (input) => {
                  await createTitleReply({ ...input, postId: post.id, authorId: selected?.userId ?? post.userId, replyTo: selected?.id, userId });
                  closeReply();
                  setRevision((value) => value + 1);
                  setMessage("Respuesta publicada.");
                }}
              />
              </div>
            ) : null}
          </>
        ) : null}
      </div>
      {message ? <p role="status">{message}</p> : null}
    </article>
  );
}

export function TitleConversation({ item, userId, reviewRevision, onReviewCount }: {
  item: Title;
  userId?: string;
  reviewRevision: number;
  onReviewCount: (count: number | null) => void;
}) {
  const state = useTitleConversation(item, userId, reviewRevision);
  const { id, mediaType } = item;
  const [composing, setComposing] = useState(false);
  const [message, setMessage] = useState("");
  const [removed, setRemoved] = useState<string[]>([]);
  const startButton = useRef<HTMLButtonElement>(null);
  const heading = useId();
  const posts = state.posts.filter((post) => !removed.includes(post.id) && (userId || post.type === "rating"));

  useEffect(() => {
    let active = true;
    void countTitleReviews({ id, mediaType }).then((count) => {
      if (active) onReviewCount(count);
    }).catch(() => {});
    return () => { active = false; };
  }, [id, mediaType, userId, reviewRevision, onReviewCount]);

  function closeComposer() {
    setComposing(false);
    startButton.current?.focus();
  }

  if (!userId && !posts.length) return null;
  return (
    <section className="media-modal__section title-conversation" aria-labelledby={heading}>
      <h3 className="section-eyebrow" id={heading}>{userId ? "Conversación" : "Reseñas de cinerianos"}</h3>
      {userId && state.enabled ? (
        <div>
          <button ref={startButton} type="button" className="profile-follow-button" aria-expanded={composing}
            onClick={() => setComposing(!composing)}>Iniciar una charla</button>
        </div>
      ) : null}
      {composing && userId && state.enabled ? (
        <Composer userId={userId} label="¿Qué querés conversar sobre este título?" action="Publicar charla" onCancel={closeComposer}
          onSend={async (input) => {
            await createTitleDiscussion({ ...input, item, userId });
            closeComposer();
            state.reload();
            setMessage("Charla publicada.");
          }}
        />
      ) : null}
      {message ? <p role="status">{message}</p> : null}
      {state.failed ? <p role="status">No pudimos cargar la conversación. <button type="button" className="media-linklike" onClick={state.retry}>Reintentar</button></p>
        : state.isLoading ? <p role="status">Cargando conversación…</p>
          : !state.enabled && userId ? <p>Las charlas aún no están disponibles.</p>
            : !posts.length ? <p>Todavía no hay charlas ni reseñas sobre este título.</p> : null}
      <div className="media-modal__reviews">
        {posts.map((post) => (
          <ConversationThread target={item.thread?.postId === post.id ? item.thread.commentId ?? post.id : undefined} key={post.id} post={post} userId={userId} enabled={state.enabled}
            onRemoved={() => { setRemoved((previous) => [...previous, post.id]); state.reload(); }}
          />
        ))}
      </div>
      {item.thread && !state.isLoading && !state.failed && !posts.some((post) => post.id === item.thread?.postId)
        ? <p role="status">Esta conversación ya no está disponible.</p> : null}
      {state.hasMore && !state.failed ? (
        <button type="button" className="profile-share-button" disabled={state.isLoading} onClick={state.loadMore}>Ver más publicaciones</button>
      ) : null}
    </section>
  );
}
