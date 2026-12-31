import { EquipmentArt } from '../components/EquipmentArt.js';
import { equipmentTier } from '../screens/inventoryArtwork.js';
import { useState } from 'react';
import { Plus } from 'lucide-react';
import type { InventoryState, EquipmentPatch } from '../api/inventory.js';
import type { AmateurDuelLoadoutSelection, BreakGear } from '../api/amateurDuel.js';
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
  trainingRole,
  duelRole,
  solo = false,
  period = false,
  breakGear,
  balances,
  periodHint,
}: {
  showLabels?: boolean;
  duelRole?: 'player' | 'goalie';
  trainingRole?: 'player' | 'goalie';
  solo?: boolean;
  period?: boolean;
  breakGear?: BreakGear;
  balances?: Record<string, number> | undefined;
  periodHint?: string;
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
  const goalieOnly = solo && trainingRole === 'goalie';
  const visibleSlots: readonly Slot[] = duelRole === 'goalie'
    ? ['goalie_skates', 'goalie_protection']
    : duelRole === 'player' ? playerSlots
    : trainingRole === 'goalie'
    ? ['goalie_skates', 'goalie_protection', 'nutrition']
    : solo || trainingRole === 'player' ? playerSlots : Object.keys(slots) as Slot[];
  if (solo && state.preferences) {
    const recipient = goalieOnly ? 'goalie' : 'player';
    state.preferences.nutritionFor = [recipient, 'both'].includes(state.preferences.nutritionFor)
      ? recipient
      : 'none';
  }
  const foodFor = state.preferences?.nutritionFor;
  const receivesFood = trainingRole
    ? foodFor === 'both' || foodFor === trainingRole
    : foodFor !== 'none';
  for (const kind of playerSlots) {
    const id = selection[kind];
    if (id !== undefined) state.equipped[slots[kind].key] = id;
  }
  if (breakGear) {
    for (const key of visibleSlots) state.equipped[slots[key].key] = breakGear[key]?.id ?? null;
    const projected = <T extends {id:string; chargesAvailable:number}>(item:T) => {
      const remaining = balances?.[item.id];
      return remaining === undefined ? item : {...item, chargesAvailable:remaining};
    };
    state.items = {...inventory.items};
    for (const kind of playerSlots) state.items[kind] = inventory.items[kind].map(projected);
    if (inventory.goalieItems) state.goalieItems = inventory.goalieItems.map(projected);
  }
  return (
    <div
      className={duelRole ? 'career-match-gear career-match-gear--duel' : 'career-match-gear'}
      aria-label={
        duelRole === 'goalie' ? 'Инвентарь вратаря' :
        trainingRole ? 'Инвентарь на тренировку' : solo || duelRole === 'player' ? 'Инвентарь хоккеиста' : 'Инвентарь на дуэль'
      }
    >
      {visibleSlots.map((key) => {
        const item = equipped(state, key);
        const actual = breakGear?.[key];
        const empty = breakGear ? key === 'nutrition' && !actual : key === 'nutrition' && (!item || !receivesFood);
        const value = actual && actual.capacity > 0 ? 100 * actual.remaining / actual.capacity : undefined;
        const label = value === undefined ? (empty ? '—' : remaining(item, key))
          : value === 0 ? '0%' : value < 1 ? '<1%' : Math.min(100,Math.floor(value)) + '%';
        const category = key === 'nutrition' ? 'Спортпитание' : slots[key].title;
        const name = empty ? slots[key].base : item?.title ?? slots[key].base;
        const twoLines =
          !item &&
          ((trainingRole === 'player' && key === 'stick') ||
            key === 'skates' ||
            key === 'goalie_skates' ||
            key === 'goalie_protection');
        const art = actual ?? item;
        const image = <EquipmentArt src={slotArtwork(key, art)} tier={equipmentTier(art)} size="100%" />;
        return (
          <button
            key={key}
            className={showLabels ? 'daily-gear-item' : 'compact-gear-item'}
            type="button"
            disabled={disabled}
            onClick={() => setSlot(key)}
            aria-label={showLabels
              ? [category, name, ...(empty ? [] : [label])].join(' · ')
              : slots[key].title + ' · ' + label}
          >
            {showLabels ? (
              <>
                <span className="daily-gear-category">{category.replace(' вратаря', '')}</span>
                <span className="daily-gear-icon" data-slot={key}>
                  {empty ? <Plus size={20} strokeWidth={1.7} aria-hidden="true" /> : image}
                  {!empty && <small>{label}</small>}
                </span>
                <span className="daily-gear-caption">
                  {twoLines ? name.replace(' ', '\n') : name}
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
          training={!!trainingRole}
          goalieOnly={goalieOnly}
          solo={solo}
          period={period}
          periodHint={periodHint}
          onMatchChange={change}
        />
      )}
    </div>
  );
}
