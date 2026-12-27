import { formatRussianCount } from '../../lib/russianPlural.js';
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Check, ChevronRight, X } from 'lucide-react';
import type { PoolCueInventory, PoolCueKind } from '@hockey/game-core';
import { useAuthStore } from '../../auth/authStore.js';
import { apiFetch } from '../../api/apiFetch.js';
import { AccessibleModal } from '../../components/AccessibleModal.js';
import { VISITOR_CHANGED } from '../visitorApi.js';
import './pool-cue.css';

export const POOL_CUE_COVER = '/shop/products/bar-pool-cue-carbon-blue-v1.webp';
export const STANDARD_CUE_COVER = '/shop/products/bar-pool-cue-standard-v1.webp';
export function PoolCueControl({
  inventory,
  compact = false,
  disabled = false,
  onSelect,
}: {
  compact?: boolean;
  inventory?: PoolCueInventory;
  disabled?: boolean;
  onSelect?: (cue: PoolCueKind) => void;
}) {
  const owner = useAuthStore((s) => s.user?.id),
    client = useQueryClient(),
    navigate = useNavigate();
  const query = useQuery({
    queryKey: ['pool-cue', owner],
    queryFn: () => apiFetch<PoolCueInventory>('/bar/pool-cue'),
    enabled: !inventory && !!owner,
    staleTime: 15000,
  });
  const data = inventory ?? query.data;
  const [open, setOpen] = useState(false),
    [draft, setDraft] = useState<PoolCueKind>('standard'),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  useEffect(() => {
    const refresh = () => void client.invalidateQueries({ queryKey: ['pool-cue', owner] });
    window.addEventListener(VISITOR_CHANGED, refresh);
    return () => window.removeEventListener(VISITOR_CHANGED, refresh);
  }, [client, owner]);
  useEffect(() => {
    setOpen(false);
    setError('');
  }, [owner]);
  const save = async () => {
    if (disabled || busy || !data || (draft === 'carbon' && data.remainingShots === 0)) return;
    setBusy(true);
    setError('');
    try {
      if (onSelect) onSelect(draft);
      else {
        const result = await apiFetch<PoolCueInventory>('/bar/pool-cue', {
          method: 'PATCH',
          body: JSON.stringify({ cue: draft }),
        });
        client.setQueryData(['pool-cue', owner], result);
      }
      setOpen(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось сменить кий.');
    } finally {
      setBusy(false);
    }
  };
  const carbon = data?.selected === 'carbon';
  return (
    <>
      <button
        type="button"
        className={compact ? "icon-btn pool-cue-compact" : "pool-cue-current"}
        disabled={disabled || busy || !data}
        aria-label="Выбрать кий"
        onClick={() => {
          setDraft(data!.selected);
          setOpen(true);
        }}
      >
        <img src={carbon ? POOL_CUE_COVER : STANDARD_CUE_COVER} alt="" />
        {!compact && <span>
          <strong>{carbon ? 'Карбоновый кий' : 'Базовый кий'}</strong>
          <small>
            {carbon
              ? `Осталось ${formatRussianCount(data.remainingShots, 'удар', 'удара', 'ударов')}`
              : data
                ? 'Без ограничений'
                : 'Загрузка киев…'}
          </small>
        </span>}
        {compact ? <small className="pool-cue-compact-count">{carbon ? data?.remainingShots : "∞"}</small> : <ChevronRight size={16} />}
      </button>
      {!inventory && query.isError && (
        <p role="alert">
          Не удалось загрузить кии.{' '}
          <button className="btn btn--ghost" onClick={() => void query.refetch()}>
            Повторить
          </button>
        </p>
      )}
      {open && data && (
        <AccessibleModal
          title="Выбор кия"
          cardClassName="pool-cue-modal"
          cardStyle={{ width: 'min(430px, calc(100vw - 28px))', maxHeight: 'calc(100dvh - 112px - var(--app-safe-top) - var(--app-safe-bottom))', overflowY: 'auto' }}
          onRequestClose={() => {
            if (!busy) setOpen(false);
          }}
          closeBlocked={busy}
          headerAction={
            <button
              className="icon-btn"
              aria-label="Закрыть"
              disabled={busy}
              onClick={() => setOpen(false)}
            >
              <X size={16} />
            </button>
          }
        >
          <div role="radiogroup" aria-label="Кии" className="profile-picker-list pool-cue-options">
            {(['standard', 'carbon'] as const).map((kind) => (
              <button
                type="button"
                key={kind}
                role="radio"
                aria-checked={draft === kind}
                disabled={busy || disabled || (kind === 'carbon' && data.remainingShots === 0)}
                className={`glass duel-equipment-option${draft === kind ? " duel-equipment-option--selected" : ""}`}
                onClick={() => setDraft(kind)}
              >
                <img src={kind === 'carbon' ? POOL_CUE_COVER : STANDARD_CUE_COVER} alt="" />
                <span>
                  <strong>{kind === 'carbon' ? 'Карбоновый кий' : 'Базовый кий'}</strong>
                  <small>
                    {kind === 'carbon'
                      ? `${formatRussianCount(data.remainingShots, 'удар', 'удара', 'ударов')} · Сила до 100%`
                      : 'Без ограничений · Сила до 80%'}
                  </small>
                </span>
                <span aria-hidden="true" className={`duel-equipment-option__check${draft === kind ? ' duel-equipment-option__check--selected' : ''}`}>
                  {draft === kind ? <Check size={11} strokeWidth={3} /> : null}
                </span>
              </button>
            ))}
          </div>
          <p className="modal-copy">
            Карбоновый кий даёт длинную подсказку, показывает один отскок от борта и только в игре с Вероникой подсвечивает шар с удобным прямым ударом. Один
            выполненный удар расходует одну единицу запаса.
          </p>
          {error && <p role="alert">{error}</p>}
          <div className="modal-actions">
            <button
              className="modal-primary btn btn--cta"
              disabled={busy || disabled || draft === data.selected}
              onClick={() => void save()}
            >
              Сохранить
            </button>
            <button className="btn btn--ghost" disabled={busy} onClick={() => setOpen(false)}>
              Отмена
            </button>
            <button
              className="btn btn--ghost duel-equipment-empty__action"
              disabled={busy}
              onClick={() => navigate('/inventory?category=bar')}
            >
              В магазин
            </button>
          </div>
        </AccessibleModal>
      )}
    </>
  );
}
