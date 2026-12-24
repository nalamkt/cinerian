import { useEffect, useState } from "react";
import { parseFeedReview } from "../lib/reviews";
import { supabase } from "../lib/supabase";
import { getTitleById } from "../lib/tmdb";
import type { DiscoveryItem, MediaType } from "../types";
import { useMediaDetails } from "./MediaDetailsModal";
import "./ProfileComments.css";

type Entry = {
  id: string; post_id: string; title_id: number; media_type: MediaType;
  body: string; contains_spoilers: boolean; created_at: string;
  kind: "discussion" | "rating" | "reply";
};
const labels = { discussion: "Charla", rating: "Reseña", reply: "Respuesta" };
const pageSize = 10;

export default function ProfileComments({ userId, hiddenFromOthers }: { userId: string; hiddenFromOthers: boolean }) {
  const { openMediaDetails, isMediaDetailsOpen } = useMediaDetails();
  const [limit, setLimit] = useState(pageSize);
  const [rows, setRows] = useState<Entry[]>([]);
  const [titles, setTitles] = useState(new Map<string, DiscoveryItem>());
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [retry, setRetry] = useState(0);
  const [more, setMore] = useState(false);

  useEffect(() => {
    if (isMediaDetailsOpen) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      setStatus("loading");
      if (!supabase) throw new Error();
      const { data, error } = await supabase.from("profile_title_comments")
        .select("id,post_id,title_id,media_type,body,contains_spoilers,created_at,kind")
        .eq("user_id", userId).order("created_at", { ascending: false })
        .order("id", { ascending: false }).limit(limit + 1).abortSignal(signal);
      if (error) throw error;
      if (signal.aborted) return;
      const entries = (data ?? []).slice(0, limit) as Entry[];
      setRows(entries);
      setMore((data?.length ?? 0) > limit);
      setStatus("ready");
    }
    void load().catch(() => {
      if (!signal.aborted) { setRows([]); setStatus("error"); }
    });
    return () => controller.abort();
  }, [userId, isMediaDetailsOpen, limit, retry]);

  useEffect(() => {
    let stopped = false;
    const pending = new Map(rows.map(row => [row.media_type + row.title_id, row]));
    async function worker() {
      for (const [key, row] of pending) {
        if (stopped) return;
        pending.delete(key);
        if (titles.has(key)) continue;
        const item = await getTitleById(row.title_id, row.media_type).catch(() => null);
        if (item && !stopped) setTitles(previous => new Map(previous).set(key, item));
      }
    }
    void worker();
    void worker();
    return () => { stopped = true; };
  }, [rows]);

  return <section className="profile-comments" aria-label="Comentarios en películas y series">
    {hiddenFromOthers && <p>Solo vos ves esta pestaña. Las publicaciones conservan su visibilidad en cada ficha.</p>}
    {rows.map(row => {
      const item = titles.get(row.media_type + row.title_id);
      const title = item?.title || (row.media_type === "tv" ? "Serie" : "Película");
      const body = row.kind === "rating" ? parseFeedReview(row.body)?.quote : row.body;
      return <button key={row.kind + row.id} type="button" onClick={() => openMediaDetails({
        id: row.title_id, mediaType: row.media_type, title,
        thread: { postId: row.post_id, commentId: row.kind === "reply" ? row.id : undefined }
      })}>
        {item?.posterUrl && <img loading="lazy" src={item.posterUrl} alt="" />}
        <span>
          <small>{labels[row.kind]} · {new Date(row.created_at).toLocaleDateString("es-AR")}</small>
          <strong>{title}</strong>
          <span>{row.contains_spoilers ? "Contiene spoilers" : body}</span>
          <small>Abrir conversación ›</small>
        </span>
      </button>;
    })}
    {status === "loading" && <p role="status">Cargando comentarios…</p>}
    {status === "error" && <p role="alert">No se pudieron cargar los comentarios. <button type="button" onClick={() => setRetry(n => n + 1)}>Reintentar</button></p>}
    {status === "ready" && !rows.length && <p>Todavía no hay comentarios para mostrar.</p>}
    {status === "ready" && more && <div><button type="button" className="secondary-button" onClick={() => setLimit(n => n + pageSize)}>Ver más</button></div>}
  </section>;
}
