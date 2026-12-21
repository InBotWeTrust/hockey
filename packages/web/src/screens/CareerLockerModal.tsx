import { useMutation, useQueryClient } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { patchEquipment, type InventoryState } from '../api/inventory.js';
import { AccessibleModal } from '../components/AccessibleModal.js';
import { DuelEquipmentSelectionRadio } from '../components/duel/DuelLockerTab.js';
import {
  available,
  equipped,
  remaining,
  slotArtwork,
  slots,
  type Slot,
} from './careerLockerItems.js';
import { formatInventoryResourceAmount } from './inventoryResourceLabels.js';

export function CareerLockerModal({
  state,
  slot,
  close,
}: {
  state: InventoryState;
  slot: Slot;
  close: () => void;
}) {
  const client = useQueryClient();
  const meta = slots[slot];
  const current = equipped(state, slot);
  const save = useMutation({
    mutationFn: (id: string | null) => patchEquipment({ [meta.key]: id }),
    onSuccess: async (data) => {
      await client.cancelQueries({ queryKey: ['inventory', 'me'] });
      client.setQueryData(['inventory', 'me'], data);
      close();
    },
    onError: () => void client.invalidateQueries({ queryKey: ['inventory', 'me'] }),
  });
  return (
    <AccessibleModal
      cardClassName="career-equipment"
      title={meta.title}
      onClose={close}
      closeBlocked={save.isPending}
      headerAction={
        <button
          className="icon-btn"
          type="button"
          aria-label="Закрыть"
          disabled={save.isPending}
          onClick={close}
        >
          <X size={16} />
        </button>
      }
    >
      {slot === 'goalie_protection' && (
        <p className="modal-copy">Щитки, ловушка и клюшка меняются вместе. У них общий ресурс.</p>
      )}
      {slot === 'nutrition' && <p className="modal-copy">Общий запас для хоккеиста и вратаря.</p>}
      <div className="career-options" data-slot={slot}>
        {[undefined, ...available(state, slot)].map((item) => {
          const selected = current?.id === item?.id;
          return (
            <button
              key={item?.id ?? 'base'}
              type="button"
              className="glass duel-equipment-option career-option"
              data-grade={item?.rarity ?? 'club'}
              aria-pressed={selected}
              disabled={save.isPending}
              onClick={() => {
                if (!selected) save.mutate(item?.id ?? null);
              }}
            >
              <img alt="" src={slotArtwork(slot, item)} />
              <span>
                <strong>{item?.title ?? meta.base}</strong>
                <small>
                  {item
                    ? formatInventoryResourceAmount(
                        slot === 'goalie_protection'
                          ? 'stick'
                          : slot === 'goalie_skates'
                            ? 'skates'
                            : slot,
                        item.chargesAvailable,
                        item.resourceUnit,
                      ) +
                      ' · ' +
                      remaining(item, slot)
                    : slot === 'nutrition'
                      ? 'Не расходуется'
                      : 'Без ограничения'}
                </small>
              </span>
              <DuelEquipmentSelectionRadio selected={selected} />
            </button>
          );
        })}
      </div>
      {save.isError && (
        <p role="alert" className="modal-copy">
          Не удалось сохранить выбор. Проверь запас и попробуй ещё раз.
        </p>
      )}
    </AccessibleModal>
  );
}
