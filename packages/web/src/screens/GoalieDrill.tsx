import { TrainingReward } from './TrainingReward.js';
import type { EquipmentPatch } from '../api/inventory.js';
import { TrainingSetup, mergeTrainingGear } from './TrainingSetup.js';
import { useEffect, useRef, useState } from 'react';
import {
  classicCondition,
  classicKeeperTime,
  classicMotion,
  classicShot,
  type ClassicTeam,
  type DailyPeriodSpeedPreset,
  type ShotResult,
} from '@hockey/game-core';
import { apiFetch } from '../api/apiFetch.js';
import { AccessibleModal } from '../components/AccessibleModal.js';
import { SegmentedTabs } from '../components/SegmentedTabs.js';
import { SectionLoading } from '../components/SectionLoading.js';
import {
  PlayView,
  TRAINING_AMATEUR_GOALIE_OPTIONS,
  TRAINING_STREET_PLAYER_OPTIONS,
  formatMs,
} from '../game/PlayView.js';

const labels = { speed: 'Скорость', defense: 'Защита', endurance: 'Выносливость' };
type Skill = keyof typeof labels;
type Rules = Record<
  Skill,
  { goal: number; shots: number; rounds: number; limit: number; rewardUnits?: number; skillUnits?: number }
>;
type Drill =
  | { state: 'idle'; rules: Rules }
  | {
      state: 'active' | 'closed';
      id: string;
      team: ClassicTeam;
      skill: Skill;
      seed: string;
      rules: Rules;
      speeds: DailyPeriodSpeedPreset;
      shots: number;
      saves: number[];
      earned: number;
      target: number;
      gains: number[];
      sceneMs: number;
      shooterMs: number;
      serverMs: number;
      contactMs: number | null;
      result?: ShotResult['type'];
      receivedAt: number;
    };
async function request(body: object) {
  const data = await apiFetch<Drill & {builder?:boolean}>('/duel/training/goalie', {
    method: 'POST',
    body: JSON.stringify(body),
  });
  return { ...data, receivedAt: performance.now() };
}
export const readGoalieDrill = () => request({ action: 'state' });

export function GoalieDrill({
  onBack,
  fatigue,
}: {
  onBack: () => void;
  fatigue?: number | null | undefined;
}) {
  const [gear, setGear] = useState<EquipmentPatch>();
  const [confirmExit, setConfirmExit] = useState(false);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState('');
  const [data, setData] = useState<Drill | null>(null);
  const [selected, select] = useState<Skill>('speed');
  const [error, setError] = useState('');
  const [elapsed, setElapsed] = useState(0);
  const submitting = useRef(false);
  useEffect(() => {
    let alive = true;
    void readGoalieDrill()
      .then((next) => {
        if (alive && next.builder) onBack();
        else if (alive) setData(next);
      })
      .catch((e) => {
        if (alive) setError(e.message);
      });
    return () => {
      alive = false;
    };
  }, []);
  const game = data && data.state !== 'idle' ? data : null;
  const active = game?.state === 'active';
  const skill = game?.skill ?? selected;
  const rule = data?.rules[skill];
  useEffect(() => {
    if (!active || !rule?.limit || !game) return;
    let alive = true;
    const wait =
      rule.limit - game.sceneMs + Math.max(0, (game.contactMs ?? 0) + 1000 - game.serverMs);
    const timeout = window.setTimeout(
      async () => {
        if (!alive || submitting.current) return;
        try {
          const next = await request({ action: 'state' });
          if (alive) setData(next);
        } catch (e) {
          if (alive) setError((e as Error).message);
        }
      },
      Math.max(100, wait + 60 - (performance.now() - game.receivedAt)),
    );
    return () => {
      alive = false;
      window.clearTimeout(timeout);
    };
  }, [active, rule, game]);
  const start = async () => {
    if (submitting.current || data?.state !== 'idle') return;
    submitting.current = true;
    setStarting(true);
    setStartError('');
    try {
      setData(await request({ action: 'start', skill, gear }));
    } catch (e) {
      setStartError(e instanceof Error ? e.message : 'Не удалось начать тренировку');
    } finally {
      submitting.current = false;
      setStarting(false);
    }
  };
  const back = async () => {
    setConfirmExit(false);
    if (submitting.current) return;
    if (active && game) {
      submitting.current = true;
      try {
        const next = await request({ action: 'leave', id: game.id });
        if (next.state === 'closed') {
          setData(next);
          return;
        }
      } catch (e) {
        setError((e as Error).message);
        return;
      } finally {
        submitting.current = false;
      }
    }
    onBack();
  };
  if (error)
    return (
      <AccessibleModal title="Тренировка вратаря" copy={error} onClose={onBack}>
        <div className="modal-actions">
          <button className="btn btn--cta" onClick={onBack}>
            К тренировкам
          </button>
        </div>
      </AccessibleModal>
    );
  if (!data || !rule) return <SectionLoading />;
  const team = game?.team;
  const shots = game?.shots ?? 0;
  const round = Math.min(rule.rounds - 1, Math.floor(shots / rule.shots));
  const saves = game?.saves[round] ?? 0;
  const goal =
    rule.rounds > 1
      ? 'По ' + rule.goal + ' сейвов за ' + rule.shots + ' бросков в каждом из трёх периодов'
      : rule.goal +
        ' сейвов за ' +
        (rule.limit
          ? rule.limit / 1000 + ' секунд · до ' + rule.shots + ' бросков'
          : rule.shots + ' бросков');
  return (
    <>
      <PlayView<Drill>
        suppressedByModal={!active}
        inactiveAction={data.state === 'idle' && !starting ? start : undefined}
        rinkCover={
          data.state === 'idle' && (
            <TrainingSetup
              mode="goalie"
              goalieFatigue={fatigue}
              gear={gear ?? {}}
              change={(patch) => setGear((prev) => mergeTrainingGear(prev, patch))}
              disabled={starting}
              error={startError}
            >
              <div className="goalie-drill-tabs">
                <SegmentedTabs
                  ariaLabel="Задание вратаря"
                  items={Object.entries(labels).map(([id, label]) => ({ id, label }))}
                  activeTab={skill}
                  onChange={(id) => select(id as Skill)}
                  disabled={starting}
                />
              </div>
              <div className="training-goalie-task" aria-live="polite">
                <strong>Управляй тренером и бросай во вратаря</strong>
                <span>{goal}</span>
                <span>
                  {rule.limit
                    ? 'Пока показан результат броска, таймер стоит.'
                    : 'Время не ограничено.'}
                </span>
              </div>
              {rule.rewardUnits != null && (
                <TrainingReward rows={[{ name: labels[skill], gain: rule.rewardUnits, units: rule.skillUnits }]} />
              )}
            </TrainingSetup>
          )
        }
        showIceCar={false}
        active={active}
        onBack={() => {
          if (!submitting.current && active && game.earned > 0) setConfirmExit(true);
          else void back();
        }}
        backLabel="К тренировкам"
        seed={game?.seed ?? null}
        goalieId="rookie"
        periodNumber={1}
        periodSpeedPresets={game ? [game.speeds] : undefined}
        goals={saves}
        shots={shots}
        shotsTotal={rule.shots * rule.rounds}
        shotResultPauseMs={1000}
        waitForShotResponseBeforeResultClose
        initialSceneElapsedMs={game?.sceneMs}
        initialShooterElapsedMs={game?.shooterMs}
        freezeShooterInFlight
        serverNow={game ? new Date(game.serverMs).toISOString() : undefined}
        receivedAtPerformanceMs={game?.receivedAt}
        resultPauseStartsAt={game?.contactMs ? new Date(game.contactMs).toISOString() : undefined}
        resultPauseEndsAt={
          game?.contactMs ? new Date(game.contactMs + 1000).toISOString() : undefined
        }
        onSceneClock={(scene) => {
          if (rule.limit) setElapsed(Math.floor(scene / 1000) * 1000);
        }}
        scoreboardModel={() => ({
          rows: [
            {
              id: 'keeper',
              metrics: [
                { id: 'saves', label: 'СЕЙВЫ', value: saves + '/' + rule.goal },
                {
                  id: 'shots',
                  label: 'БРОСКИ',
                  value: shots - round * rule.shots + '/' + rule.shots,
                },
                ...(rule.limit
                  ? [
                      {
                        id: 'time',
                        label: 'ОСТАЛОСЬ',
                        value: formatMs(Math.max(0, rule.limit - elapsed)),
                      },
                    ]
                  : []),
                ...(rule.rounds > 1
                  ? [{ id: 'round', label: 'ПЕРИОД', value: round + 1 + '/' + rule.rounds }]
                  : []),
              ],
            },
          ],
        })}
        iceFatigue={team ? { ownGoalie: team } : undefined}
        shotButtonLabel={active ? undefined : 'НАЧАТЬ'}
        playerOptions={TRAINING_STREET_PLAYER_OPTIONS}
        goalieOptions={TRAINING_AMATEUR_GOALIE_OPTIONS}
        cosmeticAppearanceMode="goalie-only"
        shooterMotionTime={
          team ? (_scene, _pauses, ms) => classicMotion(team, ms).motion : undefined
        }
        duelCondition={
          team ? (ms, _speeds, _reusable, t) => classicCondition(team, t ?? ms) : undefined
        }
        courtMotionTime={
          team
            ? (target, ms) => (target === 'goalie' ? classicKeeperTime(team, ms) : ms)
            : undefined
        }
        shotResolver={
          team
            ? (ctx) => {
                const shot = classicShot({
                  attack: team,
                  defense: team,
                  sceneMs: ctx.input.tapTime,
                  shooterMs: ctx.input.shooterTapTime ?? ctx.input.tapTime,
                  seed: ctx.seed,
                  index: ctx.shotIndex,
                  offsets: ctx.phaseOffsets,
                });
                return { ...shot.result, post: shot.post, contactMs: shot.flightMs, saveBox: shot.saveBox };
              }
            : undefined
        }
        optimisticAddShot={() => {}}
        submitShot={async ({ shotIndex, input, claimedResult }) => {
          if (!game) return null;
          submitting.current = true;
          try {
            const next = await request({
              action: 'shot',
              id: game.id,
              index: shotIndex,
              tapTime: input.tapTime,
              shooterMs: input.shooterTapTime ?? input.tapTime,
            });
            if (next.state === 'idle') return null;
            return { state: next, serverResult: next.result ?? claimedResult };
          } catch (e) {
            setError((e as Error).message);
            return null;
          } finally {
            submitting.current = false;
          }
        }}
        applyState={setData}
      />
      {confirmExit && game?.state === 'active' && (
        <AccessibleModal title="Завершить тренировку?" onClose={() => setConfirmExit(false)}>
          <p className="modal-copy">
            Зачтено сейвов {game.earned} из {game.target}. Прогресс сохранится. Следующая
            тренировка откроется завтра.
          </p>
          <div className="modal-actions">
            <button className="btn btn--cta" onClick={() => setConfirmExit(false)}>
              Продолжить
            </button>
            <button className="btn btn--ghost" onClick={() => void back()}>
              Завершить
            </button>
          </div>
        </AccessibleModal>
      )}
      {game?.state === 'closed' && (
        <AccessibleModal title="Тренировка вратаря завершена" onClose={onBack}>
          <p className="modal-copy">
            {labels[skill]} · Зачтено сейвов {game.earned} из {game.target}
          </p>
          {rule.rounds > 1 && <p className="modal-copy">По периодам · {game.saves.join(' / ')}</p>}
          <TrainingReward
            title="Прогресс вратаря" preview={false}
            rows={[{ name: labels[skill], units: rule.skillUnits, gain: game.gains[{ speed: 0, defense: 1, endurance: 2 }[skill]] ?? 0 }]}
          />
          <div className="modal-actions">
            <button className="btn btn--cta" onClick={onBack}>
              К тренировкам
            </button>
          </div>
        </AccessibleModal>
      )}
    </>
  );
}
