import { type ReactNode, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { AccessibleModal } from '../components/AccessibleModal.js';

export function TrainingSetup({ title, children, onClose, start, disabled = false }: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  start: () => Promise<unknown>;
  disabled?: boolean;
}) {
  const submitting = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit() {
    if (submitting.current || disabled) return;
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      await start();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось начать тренировку');
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  return (
    <AccessibleModal title={title} cardClassName="training-setup-modal" onClose={onClose}
      closeBlocked={busy}
      headerAction={<button type="button" className="icon-btn" aria-label="Закрыть" disabled={busy} onClick={onClose}>
        <X size={16} aria-hidden="true" />
      </button>}>
      <fieldset className="training-setup-content" disabled={busy}>{children}</fieldset>
      {error && <p className="training-info-error" role="alert">{error}</p>}
      <div className="modal-actions">
        <button type="button" className="modal-primary btn--cta" disabled={busy || disabled} onClick={() => void submit()}>
          {busy ? 'Загрузка…' : 'Начать'}
        </button>
      </div>
    </AccessibleModal>
  );
}
