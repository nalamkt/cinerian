type FilterHeaderProps = { onClose: () => void; description?: string };

export function FilterHeader({ onClose, description }: FilterHeaderProps) {
  return (
    <div className="filter-controls__header">
      <div>
        <h3>Filtros</h3>
        {description && <p>{description}</p>}
      </div>
      <button type="button" className="filters-modal__close" onClick={onClose} aria-label="Cerrar filtros" data-escape-dismiss>
        ×
      </button>
    </div>
  );
}

type FilterFooterProps = {
  onClear: () => void;
  onConfirm: () => void;
  confirmLabel: string;
  clearDisabled?: boolean;
  busy?: boolean;
};

export function FilterFooter({ onClear, onConfirm, confirmLabel, clearDisabled, busy }: FilterFooterProps) {
  return (
    <div className="filters-modal__foot">
      <button type="button" className="filters-modal__clear" onClick={onClear} disabled={busy || clearDisabled}>
        Limpiar filtros
      </button>
      <button type="button" className="primary-button" onClick={onConfirm} disabled={busy}>
        {busy ? "Guardando…" : confirmLabel}
      </button>
    </div>
  );
}
