import { useRef, type TouchEvent as ReactTouchEvent } from "react";
import { createPortal } from "react-dom";
import { ModalBackdrop } from "./ModalBackdrop";

const SWIPE_CLOSE_PX = 60;

/*
  Hoja que sube desde abajo con la sinopsis (solo mobile). Va en un portal
  fuera del tráiler: así sus toques nunca llegan a los gestos de pasar de
  película ni abren la ficha.
*/
export function DiscoverSynopsisSheet({ open, text, onClose }: { open: boolean; text: string; onClose: () => void }) {
  const textRef = useRef<HTMLParagraphElement>(null);
  const touchStartRef = useRef<number | null>(null);

  if (!open || typeof document === "undefined") return null;

  function handleTouchStart(event: ReactTouchEvent<HTMLDivElement>) {
    touchStartRef.current = event.touches[0]?.clientY ?? null;
  }

  // Deslizar hacia abajo la cierra, salvo que el texto esté scrolleado.
  function handleTouchEnd(event: ReactTouchEvent<HTMLDivElement>) {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    const end = event.changedTouches[0]?.clientY;
    if (start === null || end === undefined) return;
    if (end - start > SWIPE_CLOSE_PX && (textRef.current?.scrollTop ?? 0) <= 0) onClose();
  }

  return createPortal(
    <ModalBackdrop className="discover-synopsis-sheet" label="Sinopsis" onClose={onClose}>
      <div
        className="discover-synopsis-sheet__panel"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        <span className="discover-synopsis-sheet__handle" aria-hidden="true" />
        <button type="button" className="discover-synopsis-sheet__close" aria-label="Cerrar sinopsis" onClick={onClose}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
        <p id="discover-synopsis-title" className="discover-synopsis-sheet__label">Sinopsis</p>
        <p ref={textRef} className="discover-synopsis-sheet__text">{text}</p>
      </div>
    </ModalBackdrop>,
    document.body
  );
}
