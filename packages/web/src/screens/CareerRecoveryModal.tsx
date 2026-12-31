import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Shield, Shirt, X } from 'lucide-react';
import { recoverAthlete, type InventoryState, type RecoveryRole } from '../api/inventory.js';
import { recoveryStock } from './inventoryResourceLabels.js';
import { useAuthStore } from '../auth/authStore.js';
import { AccessibleModal } from '../components/AccessibleModal.js';
import { DuelEquipmentSelectionRadio } from '../components/duel/DuelLockerTab.js';

const labels = { player: 'Хоккеист', goalie: 'Вратарь' };
const percent = (value: number) =>
  value > 0 && value < 0.1
    ? '<0,1%'
    : value.toLocaleString('ru-RU', { maximumFractionDigits: 1 }) + '%';

export function CareerRecoveryModal({
  owner,
  state,
  fatigue,
  initial,
  close,
  shop,
}: {
  owner: string;
  state: InventoryState;
  fatigue: { player: number; goalie: number | null };
  initial: RecoveryRole;
  close: () => void;
  shop: () => void;
}) {
  const client = useQueryClient();
  const { offer, count } = recoveryStock(state);
  const [selected, select] = useState(initial);
  const roles = (['player', 'goalie'] as const).filter((role) => fatigue[role] !== null);
  const target = fatigue[selected] ? selected : undefined;
  const pending = useRef(false);
  const keys = useRef<Partial<Record<RecoveryRole, string>>>({});
  const inventory = { queryKey: ['inventory', 'me'] };
  const career = { queryKey: ['career', owner] };
  const save = useMutation({
    mutationFn: recoverAthlete,
    retry: false,
    onSuccess: async (result) => {
      if (useAuthStore.getState().user?.id !== owner) return;
      await Promise.all([client.cancelQueries(inventory), client.cancelQueries(career)]);
      if (useAuthStore.getState().user?.id !== owner) return;
      client.setQueryData(inventory.queryKey, result.inventory);
      await client.invalidateQueries(career);
      close();
    },
    onError: async (error, input) => {
      if (useAuthStore.getState().user?.id !== owner) return;
      if ('status' in error && Number(error.status) >= 400 && Number(error.status) < 500)
        delete keys.current[input.role];
      await Promise.all([client.invalidateQueries(inventory), client.invalidateQueries(career)]);
    },
    onSettled: () => {
      pending.current = false;
    },
  });
  const stock =
    save.error && 'code' in save.error && save.error.code === 'recovery_empty' ? 0 : count;
  const apply = () => {
    if (!offer || !stock || !target || pending.current) return;
    const idempotencyKey = (keys.current[target] ??= crypto.randomUUID());
    pending.current = true;
    save.mutate({ role: target, itemId: offer.id, idempotencyKey });
  };
  return (
    <AccessibleModal
      title="Наборы для восстановления"
      cardClassName="career-equipment"
      onClose={close}
      closeBlocked={save.isPending}
      headerAction={
        <button
          className="icon-btn"
          type="button"
          aria-label="Закрыть"
          onClick={close}
          disabled={save.isPending}
        >
          <X size={16} />
        </button>
      }
    >
      <div className="career-equipment-body">
        <p className="modal-copy">В запасе — {stock}</p>
        <div className="career-stats career-recovery">
          {roles.map((role) => {
            const value = fatigue[role]!;
            const Icon = role === 'player' ? Shirt : Shield;
            return (
              <button
                type="button"
                key={role}
                className="glass duel-equipment-option career-option"
                disabled={save.isPending || !value || !stock}
                aria-pressed={!!stock && target === role}
                onClick={() => {
                  select(role);
                  save.reset();
                }}
              >
                <Icon size={22} aria-hidden="true" />
                <span>
                  <strong>{labels[role]}</strong>
                  <small>
                    {value ? (
                      <>
                        Усталость{' '}
                        <span className="career-recovery-values">
                          {percent(value)}
                          {stock ? ' → ' + percent(Math.max(0, value - 20)) : ''}
                        </span>
                      </>
                    ) : (
                      'Полностью отдохнул'
                    )}
                  </small>
                  <span className="career-track" data-tone="fatigue">
                    <i style={{ width: value + '%' }} />
                  </span>
                </span>
                <DuelEquipmentSelectionRadio selected={!!stock && target === role} />
              </button>
            );
          })}
        </div>
        {save.error && (
          <p className="modal-copy" role="alert">
            {'status' in save.error && Number(save.error.status) < 500
              ? save.error.message
              : 'Не удалось подтвердить восстановление. Попробуй ещё раз.'}
          </p>
        )}
      </div>
      <div className="modal-actions">
        {stock > 0 ? (
          <button
            className="modal-primary btn btn--cta"
            type="button"
            disabled={!target || save.isPending}
            onClick={apply}
          >
            {save.isPending ? 'Восстанавливаем…' : 'Использовать набор'}
          </button>
        ) : (
          <button
            className="modal-primary btn btn--cta"
            type="button"
            onClick={shop}
            disabled={save.isPending}
          >
            В магазин
          </button>
        )}
      </div>
    </AccessibleModal>
  );
}
