import { EquipmentArt } from '../components/EquipmentArt.js';
import { equipmentTier } from '../screens/inventoryArtwork.js';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { spendAmateurSlot, type AmateurItem } from '@hockey/game-core';
import { patchEquipment, type EquipmentPatch, type InventoryState } from '../api/inventory.js';
import { AccessibleModal } from '../components/AccessibleModal.js';
import { GlassSelect } from '../components/GlassSelect.js';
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

const equipmentEffects = {
  stick: 'Улучшенная клюшка ускоряет шайбу.',
  skates: 'В улучшенных коньках хоккеист быстрее перемещается по льду.',
  goalie_skates: 'В улучшенных коньках вратарь быстрее перемещается между штангами.',
  goalie_protection: 'Улучшенная защита расширяет зону сейва и уменьшает просвет между щитками.',
  nutrition: 'Спортпитание снижает усталость во время игры.',
};

const rules = [
  { value: 'off', label: 'Выключена' },
  { value: 'same', label: 'Тот же класс' },
  { value: 'sameOrLower', label: 'Тот же или ниже' },
  { value: 'best', label: 'Лучший доступный' },
] as const;
const recipients = { both: 'Обоим', player: 'Хоккеисту', goalie: 'Вратарю', none: 'Никому' };

export function nextItem(state: InventoryState, slot: Slot) {
  const active = equipped(state, slot);
  if (!active) return;
  const items = available(state, slot);
  const toItem = (item: typeof active): AmateurItem => ({
    id: item.id,
    tier: item.rarity === 'common' ? 1 : item.rarity === 'rare' ? 2 : 3,
    remaining: item.chargesAvailable,
  });
  const result = spendAmateurSlot(
    toItem(active),
    items.filter((i) => i.id !== active.id).map(toItem)
      .filter((i) => state.replacementAllowed?.[slot]?.[i.tier - 1] !== false),
    active.chargesAvailable,
    state.preferences?.replacementRules[slot],
  );
  return items.find((i) => i.id === result.equipped?.id);
}

export function CareerLockerModal({
  state,
  slot,
  close,
  saveEquipment = patchEquipment,
  onMatchChange,
  training = false,
  goalieOnly = false,
  solo = false,
  period = false,
  periodHint,
}: {
  saveEquipment?: typeof patchEquipment;
  training?: boolean;
  goalieOnly?: boolean;
  solo?: boolean;
  period?: boolean;
  periodHint?: string | undefined;
  onMatchChange?: (patch: EquipmentPatch) => void;
  state: InventoryState;
  slot: Slot;
  close: () => void;
}) {
  const client = useQueryClient();
  const meta = slots[slot];
  const current = equipped(state, slot);
  const changes = state.lastWear?.changes.filter((change) => change.slot === slot) ?? [];
  const save = useMutation({
    mutationFn: (patch: EquipmentPatch) => saveEquipment(patch),
    onSuccess: async (data, patch) => {
      await client.cancelQueries({ queryKey: ['inventory', 'me'] });
      client.setQueryData(['inventory', 'me'], data);
      void client.invalidateQueries({ queryKey: ['career'] });
      if (meta.key in patch) close();
    },
    onError: () => void client.invalidateQueries({ queryKey: ['inventory', 'me'] }),
  });
  const change = (patch: EquipmentPatch) => {
    if (!onMatchChange) return save.mutate(patch);
    onMatchChange(patch);
    if (meta.key in patch) close();
  };
  const prefs = state.preferences;
  const rule = prefs?.replacementRules[slot] ?? 'off';
  const next = onMatchChange ? undefined : nextItem(state, slot);
  const singleRecipient = goalieOnly ? 'goalie' : 'player';
  const hasGoalie = !solo && state.goalieItems !== undefined;
  return (
    <AccessibleModal
      cardClassName="career-equipment career-gear-picker"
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
      <div className="career-equipment-body">
        {!onMatchChange && changes.length > 0 && (
          <p className="modal-copy">
            {state.lastWear?.source === 'duel' ? 'После дуэли' : 'Последняя замена'} —{' '}
            {changes.map((change) => change.title ?? meta.base).join(' → ')}
          </p>
        )}
        {onMatchChange && (
          <p className="modal-copy">
            {training
              ? 'Только на этот выход на лёд'
              : period
                ? periodHint ?? 'На этот период'
                : solo
                  ? 'На все периоды ежедневной игры'
                  : 'Только на эту дуэль'}
          </p>
        )}
        {slot === 'goalie_protection' && (
          <p className="modal-copy">Щитки, ловушка и клюшка меняются вместе. У них общий ресурс.</p>
        )}
        {slot === 'nutrition' && hasGoalie && (
          <p className="modal-copy">Общий запас для хоккеиста и вратаря.</p>
        )}
        {!onMatchChange && <p className="modal-copy">{equipmentEffects[slot]}</p>}
        <div className="career-options" data-slot={slot}>
          {[undefined, ...available(state, slot)].map((item) => {
            const selected = current?.id === item?.id;
            const percent = remaining(item, slot);
            return (
              <button
                key={item?.id ?? 'base'}
                type="button"
                className="glass duel-equipment-option career-option"
                data-grade={item?.rarity ?? 'club'}
                aria-pressed={selected}
                disabled={save.isPending}
                onClick={() => {
                  if (!selected) change({ [meta.key]: item?.id ?? null });
                }}
              >
                <span className="career-option-art">
                  <EquipmentArt src={slotArtwork(slot, item)} tier={equipmentTier(item)} size={50} />
                </span>
                <span>
                  <strong>{item?.title ?? meta.base}</strong>
                  <small>
                    {percent === '∞' && <span aria-hidden="true">∞ </span>}
                    {item
                      ? (item.resourceUnit === 'shot' || item.resourceUnit === 'distance') &&
                        !Number.isInteger(item.chargesAvailable)
                          ? item.chargesAvailable.toLocaleString('ru-RU', {
                              maximumFractionDigits: 4,
                            }) + (item.resourceUnit === 'shot' ? ' броска' : ' проката')
                          : formatInventoryResourceAmount(
                              slot === 'goalie_protection'
                                ? 'stick'
                                : slot === 'goalie_skates'
                                  ? 'skates'
                                  : slot,
                              item.chargesAvailable,
                              item.resourceUnit,
                            )
                      : slot === 'nutrition'
                        ? 'Не расходуется'
                        : 'Без ограничения'}
                    {item && percent !== '—' && ` · ${percent}`}
                  </small>
                </span>
                <DuelEquipmentSelectionRadio selected={selected} />
              </button>
            );
          })}
        </div>
        {prefs && !period && (
          <>
            {slot === 'nutrition' && (
              <fieldset className="career-rules">
                <legend>Кому давать питание</legend>
                {(Object.keys(recipients) as (keyof typeof recipients)[])
                  .filter((key) => hasGoalie || key === singleRecipient || key === 'none')
                  .map((key) => (
                    <button
                      type="button"
                      className="glass"
                      key={key}
                      disabled={save.isPending}
                      aria-pressed={
                        (hasGoalie
                          ? prefs.nutritionFor
                          : prefs.nutritionFor === 'none'
                            ? 'none'
                            : singleRecipient) === key
                      }
                      onClick={() => change({ nutritionFor: key })}
                    >
                      {recipients[key]}
                    </button>
                  ))}
              </fieldset>
            )}
            <fieldset className="career-rules career-replacement" disabled={save.isPending}>
              <legend>Автозамена из запаса</legend>
              <GlassSelect
                ariaLabel="Автозамена из запаса"
                value={rule}
                options={rules}
                onChange={(key) => {
                  if (key !== rule) change({ replacementRules: { [slot]: key } });
                }}
              />
            </fieldset>
            {!onMatchChange && (
              <p className="modal-copy" aria-live="polite">
                {!current || (slot === 'nutrition' && prefs.nutritionFor === 'none')
                  ? 'Запас не расходуется.'
                  : 'Дальше — ' +
                    (next ? next.title + ' · ' + remaining(next, slot) : meta.base.toLowerCase()) +
                    '.'}{' '}
                {rule === 'best' && state.replacementAllowed?.[slot]?.[2] !== false ? 'Включая элитные вещи. ' : ''}Без покупок.
              </p>
            )}
          </>
        )}
        {save.isError && (
          <p role="alert" className="modal-copy">
            Не удалось сохранить выбор. Проверь запас и попробуй ещё раз.
          </p>
        )}
      </div>
    </AccessibleModal>
  );
}
