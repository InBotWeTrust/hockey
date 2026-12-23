import { useState } from 'react';
import { Plus } from 'lucide-react';
import type { InventoryState, EquipmentPatch } from '../api/inventory.js';
import type { AmateurDuelLoadoutSelection } from '../api/amateurDuel.js';
import { CareerLockerModal } from './CareerLockerModal.js';
import { equipped, remaining, slots, slotArtwork, type Slot } from './careerLockerItems.js';
import './career-locker-room.css';

export function CareerMatchGear({
  inventory,
  selection,
  overrides,
  change,
  disabled,
  showLabels = false,
  training = false,
  solo = false,
  period = false,
}: {
  showLabels?: boolean;
  training?: boolean;
  solo?: boolean;
  period?: boolean;
  inventory: InventoryState;
  selection: AmateurDuelLoadoutSelection;
  overrides: EquipmentPatch;
  change: (patch: EquipmentPatch) => void;
  disabled: boolean;
}) {
  const [slot, setSlot] = useState<Slot | null>(null);
  if (!inventory.preferences) return null;
  const { replacementRules, nutritionFor, ...gear } = overrides;
  const state: InventoryState = {
    ...inventory,
    equipped: { ...inventory.equipped, ...gear },
    preferences: {
      replacementRules: { ...inventory.preferences.replacementRules, ...replacementRules },
      nutritionFor: nutritionFor ?? inventory.preferences.nutritionFor,
    },
  };
  const playerSlots = ['stick', 'skates', 'nutrition'] as const;
  if (solo && state.preferences) {
    state.preferences.nutritionFor = ['player', 'both'].includes(state.preferences.nutritionFor)
      ? 'player'
      : 'none';
  }
  for (const kind of playerSlots) {
    const id = selection[kind];
    if (id !== undefined) state.equipped[slots[kind].key] = id;
  }
  return (
    <div
      className="career-match-gear"
      aria-label={
        training ? 'Инвентарь на тренировку' : solo ? 'Инвентарь хоккеиста' : 'Инвентарь на дуэль'
      }
    >
      {(solo ? playerSlots : (Object.keys(slots) as Slot[])).map((key) => {
        const item = equipped(state, key);
        const label =
          key === 'nutrition' && state.preferences?.nutritionFor === 'none'
            ? '—'
            : remaining(item, key);
        const empty = key === 'nutrition' && (!item || state.preferences?.nutritionFor === 'none');
        const category = key === 'nutrition' ? 'Спортпитание' : slots[key].title;
        const name = empty ? slots[key].base : item?.title ?? slots[key].base;
        const image = <img src={slotArtwork(key, item)} alt="" />;
        return (
          <button
            key={key}
            className={showLabels ? 'daily-gear-item' : 'glass'}
            type="button"
            disabled={disabled}
            onClick={() => setSlot(key)}
            aria-label={showLabels
              ? [category, name, ...(empty ? [] : [label])].join(' · ')
              : slots[key].title + ' · ' + label}
          >
            {showLabels ? (
              <>
                <span className="daily-gear-category">{category}</span>
                <span className="daily-gear-icon">
                  {empty ? <Plus size={20} strokeWidth={1.7} aria-hidden="true" /> : image}
                  {!empty && <small>{label}</small>}
                </span>
                <span className="daily-gear-caption">
                  {key === 'skates' && !item ? name.replace(' ', '\n') : name}
                </span>
              </>
            ) : (
              <>{image}<small>{label}</small></>
            )}
          </button>
        );
      })}
      {slot && !disabled && (
        <CareerLockerModal
          slot={slot}
          state={state}
          close={() => setSlot(null)}
          training={training}
          solo={solo}
          period={period}
          onMatchChange={change}
        />
      )}
    </div>
  );
}
