import { OpenKeeperHint } from './OpenKeeperHint.js';
import { amateurSkillLevel, type ClassicTeam } from '@hockey/game-core';
import { useState, type ReactElement } from 'react';
import { SegmentedTabs } from '../components/SegmentedTabs';
import { DailyShots } from './IceStats';
import { CareerMatchGear } from '../screens/CareerMatchGear';
import { useTrainingInventory, mergeTrainingGear } from '../screens/TrainingSetup';
import { openRewardGains } from '../screens/TrainingReward';

import { useTrainingSessionStore } from '../stores/trainingSessionStore';
import type { EquipmentPatch } from '../api/inventory';

import { FatigueForecast } from './FatigueForecast';
import { openForecast } from './fatigue';
import { TrainingPage, TrainingNavigation, type HistoryRow } from './TrainingPage';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuthStore } from '../auth/authStore';
import { TrainingHistorySection } from '../components/TrainingHistorySection';
import { readSetup } from './keeperApi';
import { startingUnits } from './rewards';
import { useGameplayLockRefresh } from '../hooks/useGameplayLockRefresh';
import { gameplayLockCopy } from '../api/gameplayLock';

type Athlete = ClassicTeam['player'];
type Keeper = 'guest' | 'own';
type Props = {
  visible?: boolean;
  onGoalie: () => void;
  onBack: () => void;
  course?: (() => void) | undefined;
  daily?: () => void;
  rink: (prepared: { keeper: Keeper; gear: EquipmentPatch }, back: () => void) => ReactElement;
  preview?: {
    Page: typeof TrainingPage;
    player: Athlete;
    goalie: Athlete;
    skillUnits: number[];
    history: HistoryRow[];
  };
};
export function OpenPractice({
  visible = true,
  onGoalie,
  onBack,
  course,
  daily,
  rink,
  preview,
}: Props) {
  const Page = preview?.Page ?? TrainingPage;
  const data = useTrainingSessionStore((s) => s.data);
  const pending = useTrainingSessionStore((s) => s.inFlight);
  const owner = useAuthStore((s) => s.user?.id);
  const client = useQueryClient();
  const [onIce, enter] = useState(false);
  const [keeper, select] = useState<Keeper>('guest');
  const [showGoalie, setShowGoalie] = useState(false);
  const [gear, setGear] = useState<Partial<Record<Keeper, EquipmentPatch>>>({});
  const amateur = !!data?.career?.amateur;
  const own = amateur && keeper === 'own';
  const { data: inventory } = useTrainingInventory(visible && amateur && !onIce);
  const { goalieSkatesItemId, goalieProtectionItemId } = gear.own ?? {};
  const kit = {
    ...(goalieSkatesItemId !== undefined ? { goalieSkatesItemId } : {}),
    ...(goalieProtectionItemId !== undefined ? { goalieProtectionItemId } : {}),
  };
  const setup = useQuery({
    queryKey: ['keeper-practice', owner, data?.day_date, kit],
    queryFn: () => readSetup(kit),
    enabled: visible && !preview && own && !onIce,
    retry: false,
    staleTime: 0,
  });
  useGameplayLockRefresh(visible && !onIce ? data?.gameplay_lock : undefined);
  const career = data?.career;
  if (!visible || !data || !career) return null;
  if (onIce) {
    const back = () => {
      if (!preview) {
        void useTrainingSessionStore.getState().refresh();
        for (const key of ['inventory', 'profile', 'career', 'keeper-practice', 'training'])
          void client.invalidateQueries({ queryKey: [key] });
      }
      enter(false);
    };
    return rink({ keeper: own ? 'own' : 'guest', gear: gear[keeper] ?? {} }, back);
  }
  const available = Math.max(0, data.shots_limit - data.shots_taken);
  const gains = available
    ? openRewardGains(
        available,
        own,
        data.preparation?.playerRewards,
        data.preparation?.goalieRewards,
      )
    : [];
  const skillUnits =
    preview?.skillUnits ??
    data.preparation?.skillUnits ??
    career.skater.player.levels.map(startingUnits);
  const player = preview?.player ?? {
    ...career.skater.player,
    levels: skillUnits.slice(0, 3).map(amateurSkillLevel),
    fatigue: data.preparation?.player ?? career.skater.player.fatigue,
  };
  const goalie = preview?.goalie ?? setup.data?.team.goalie;
  const load = available
    ? openForecast(
        available, data.shots_taken, career.activeMs, player, own ? goalie : undefined,
        amateur ? inventory : undefined, gear[keeper],
      )
    : null;
  const equipment = (role: 'player' | 'goalie') =>
    amateur &&
    inventory?.preferences && (
      <div className="career-solo training-rink-setup ice-gear">
        <div
          className="daily-gear-row"
          role="group"
          aria-label={role === 'goalie' ? 'Подготовка вратаря' : 'Подготовка хоккеиста'}
        >
          <CareerMatchGear
            trainingRole={role}
            solo={!own}
            showLabels
            inventory={inventory}
            selection={{}}
            overrides={gear[keeper] ?? {}}
            disabled={!available}
            change={(patch) =>
              setGear((prev) => ({ ...prev, [keeper]: mergeTrainingGear(prev[keeper], patch) }))
            }
          />
        </div>
      </div>
    );
  return (
    <Page
      role="player"
      stats={{
        units: skillUnits.slice(0, 3),
        gains: gains.slice(0, 3),
        forms: player.forms,
        fatigue: player.fatigue,
        gear: equipment('player'),
      }}
      keeperSelect={
        <div className="duel-section">
          {amateur && available > 0 && (
            <h2 className="section-label duel-section-title runTitle">Вратарь</h2>
          )}
          <div className="duel-creation-card">
            {amateur && available > 0 && (
              <SegmentedTabs
                ariaLabel="Вратарь"
                items={[
                  { id: 'guest', label: 'Случайный' },
                  { id: 'own', label: 'Свой' },
                ]}
                activeTab={keeper}
                onChange={(next) => {
                  setShowGoalie(false);
                  select(next);
                }}
              />
            )}
            <section
              className="mode-setup-card training-config-card ice-keeper"
              aria-label="Броски за сегодня"
            >
              <DailyShots
                taken={data.shots_taken}
                limit={data.shots_limit}
                goals={data.goals}
                resetAt={data.next_day_starts_at}
              />
              {amateur && available > 0 && (
                <OpenKeeperHint key={owner} owner={preview ? undefined : owner} own={own}/>
              )}
            </section>
          </div>
        </div>
      }
      keeperStats={
        own && goalie
          ? {
              active: showGoalie,
              select: setShowGoalie,
              gear: equipment('goalie'),
              units: setup.data?.units ?? skillUnits.slice(3),
              gains: gains.slice(3),
              forms: goalie.forms,
              keeper: {
                protectionBonus: setup.data?.protectionBonus,
                fatigueAfter: load?.rows[1]?.after ?? goalie.fatigue,
              },
              fatigue: goalie.fatigue,
            }
          : undefined
      }
      shotLimit={data.shots_limit}
      switchRole={amateur ? onGoalie : undefined}
      novice={!amateur}
      navigation={
        <TrainingNavigation
          role="player"
          switchRole={amateur ? onGoalie : undefined}
          onBack={onBack}
          daily={!amateur ? daily : undefined}
          course={course}
        />
      }
      history={preview?.history ?? []}
      historyContent={
        preview ? undefined : <TrainingHistorySection currentDayDate={data.day_date} />
      }
      enter={
        !data.gameplay_lock?.blocked && available && (!own || !!goalie) && !pending
          ? () => enter(true)
          : undefined
      }
    >
      {own && setup.isError && (
        <button
          className="btn btn--ghost"
          onClick={() => {
            setGear({});
            void setup.refetch();
          }}
        >
          Повторить загрузку вратаря
        </button>
      )}
      {data.gameplay_lock?.blocked && <p role="status">{gameplayLockCopy(data.gameplay_lock)}</p>}
      <section className="ice-setup" aria-label="Открытая тренировка">
        <div className="training-setup-content">
          {load ? (
            <div id="forecast">
              <FatigueForecast {...load} />
            </div>
          ) : (
            <strong>Тренировка на сегодня завершена</strong>
          )}
        </div>
      </section>
    </Page>
  );
}
