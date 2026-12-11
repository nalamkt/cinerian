import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";

const useBrowserLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

type ModalBackdropProps = {
  className: string;
  label: string;
  onClose: () => void;
  children: ReactNode;
};

/** La capa nativa hace inerte el fondo y devuelve el foco al cerrar. */
export function ModalBackdrop({ className, label, onClose, children }: ModalBackdropProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const pressedBackdrop = useRef(false);
  // Cerrar antes de retirar el nodo: si ya no está conectado se pierde el foco de origen.
  useBrowserLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={ref}
      className={`modal-backdrop ${className}`}
      aria-label={label}
      onCancel={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
      onClick={(event) => {
        event.stopPropagation();
        if (pressedBackdrop.current && event.target === event.currentTarget) onClose();
        pressedBackdrop.current = false;
      }}
      onKeyDown={(event) => event.stopPropagation()}
      onPointerDown={(event) => {
        pressedBackdrop.current = event.target === event.currentTarget;
        event.stopPropagation();
      }}
      onPointerCancel={(event) => {
        pressedBackdrop.current = false;
        event.stopPropagation();
      }}
      onMouseDown={(event) => event.stopPropagation()}
      onTouchStart={(event) => event.stopPropagation()}
      onTouchMove={(event) => event.stopPropagation()}
      onTouchEnd={(event) => event.stopPropagation()}
      onTouchCancel={(event) => event.stopPropagation()}
      onWheel={(event) => event.stopPropagation()}
    >
      {children}
    </dialog>
  );
}
