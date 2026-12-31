import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Backpack, Shield, Shirt } from 'lucide-react';
import { fetchMyInventory, type EquipmentPatch } from '../api/inventory.js';
import { useGameMenu } from '../city/GameMenuContext.js';
import { CareerMatchGear } from './CareerMatchGear.js';
import { FatigueBar } from './CareerSoloPanel.js';

export function useTrainingInventory(enabled: boolean) {
  return useQuery({ queryKey: ['inventory', 'me'], queryFn: fetchMyInventory, enabled });
}

export function TrainingSetup({
  children,
  mode,
  playerFatigue,
  goalieFatigue,
  disabled,
  gear,
  change,
  error,
}: {
  children?: ReactNode;
  mode: 'beginner' | 'guest' | 'own' | 'goalie';
  playerFatigue?: number;
  goalieFatigue?: number | null | undefined;
  disabled: boolean;
  gear: EquipmentPatch;
  change: (patch: EquipmentPatch) => void;
  error?: string | null;
}) {
  const { setShortcutHost } = useGameMenu();
  const inventory = useTrainingInventory(mode !== 'beginner');
  const joint = mode === 'own';
  const drill = mode === 'goalie';
  const athletes: Array<'player' | 'goalie'> = joint
    ? ['player', 'goalie']
    : [drill ? 'goalie' : 'player'];
  return (
    <div className="training-rink-layer">
      <div className="shortcut-dock training-rink-shortcuts" ref={setShortcutHost} />
      <section
        className="glass career-solo career-solo--gear training-rink-setup"
        data-mode={mode}
        aria-label={drill ? 'Тренировка вратаря' : 'Тренировка хоккеиста'}
      >
        <fieldset className="training-setup-content" disabled={disabled}>
          {children}
          {athletes.map((role) => {
            const goalie = role === 'goalie';
            const fatigue = goalie ? goalieFatigue : playerFatigue;
            const Icon = goalie ? Shield : Shirt;
            return (
              <div
                className="daily-gear-row"
                key={role}
                role="group"
                aria-label={goalie ? 'Подготовка вратаря' : 'Подготовка хоккеиста'}
              >
                {fatigue != null && <FatigueBar value={fatigue} goalie={goalie} />}
                {joint && fatigue == null && (
                  <strong>
                    <Icon size={16} strokeWidth={1.6} aria-hidden="true" />
                    {goalie ? 'Вратарь' : 'Хоккеист'}
                  </strong>
                )}
                {mode !== 'beginner' && inventory.data?.preferences && (
                  <>
                    {!joint && (
                      <strong>
                        <Backpack size={16} strokeWidth={1.6} aria-hidden="true" /> Инвентарь
                      </strong>
                    )}
                    <CareerMatchGear
                      trainingRole={role}
                      solo={!joint}
                      showLabels
                      inventory={inventory.data}
                      selection={{}}
                      disabled={disabled}
                      overrides={gear}
                      change={change}
                    />
                  </>
                )}
              </div>
            );
          })}
          {error && (
            <p className="training-info-error" role="alert">
              {error}
            </p>
          )}
        </fieldset>
      </section>
    </div>
  );
}

export function mergeTrainingGear(current: EquipmentPatch | undefined, patch: EquipmentPatch) {
  return {
    ...current,
    ...patch,
    replacementRules: { ...current?.replacementRules, ...patch.replacementRules },
  };
}
