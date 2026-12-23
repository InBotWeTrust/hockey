import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import { AccessibleModal } from '../components/AccessibleModal.js';

export function Pair({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="pair">
      <span>{label}</span>
      <b>{children}</b>
    </div>
  );
}
export function Tiles({ items }: { items: [string, ReactNode][] }) {
  return (
    <div className="training-summary-grid">
      {items.map(([name, value]) => (
        <div key={name}>
          <small>{name}</small>
          <strong>{value}</strong>
        </div>
      ))}
    </div>
  );
}
export function GymDialog({
  title,
  children,
  close,
  primary = 'Понятно',
  confirm = close,
  secondary,
  other = close,
  busy = false,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  primary?: string;
  confirm?: () => void;
  secondary?: string | undefined;
  other?: () => void;
  busy?: boolean;
}) {
  return (
    <AccessibleModal
      title={title}
      cardClassName="gym-dialog"
      onClose={close}
      closeBlocked={busy}
      headerAction={
        <button className="icon-btn" disabled={busy} aria-label="Закрыть" onClick={close}>
          <X size={18} />
        </button>
      }
    >
      <div id="detail">{children}</div>
      <div className="modal-actions">
        <button className="modal-primary btn btn--cta" disabled={busy} onClick={confirm}>
          {primary}
        </button>
        {secondary && (
          <button className="btn btn--ghost" disabled={busy} onClick={other}>
            {secondary}
          </button>
        )}
      </div>
    </AccessibleModal>
  );
}
