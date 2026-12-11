import { useState } from "react";
import { createRoot } from "react-dom/client";
import { ModalBackdrop } from "../src/components/ModalBackdrop";

function ModalHarness() {
  const [open, setOpen] = useState(false);
  return <>
    <button id="open" onClick={() => setOpen(true)}>Filtros</button>
    <button id="behind">Ver ficha</button>
    {open && <ModalBackdrop className="filters-modal__backdrop" label="Filtros" onClose={() => setOpen(false)}>
      <button onClick={() => setOpen(false)}>Cerrar</button>
    </ModalBackdrop>}
  </>;
}

createRoot(document.querySelector("#root")).render(<ModalHarness />);
