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
import { CareerGains, IceIndicator } from './CareerSoloPanel.js';

const labels = { speed: 'Реакция', defense: 'Защита', endurance: 'Выносливость' };
type Skill = keyof typeof labels;
type Rules = Record<Skill, { goal: number; shots: number; rounds: number; limit: number }>;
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
  const data = await apiFetch<Drill>('/duel/training/goalie', {
    method: 'POST',
    body: JSON.stringify(body),
  });
  return { ...data, receivedAt: performance.now() };
}
export function GoalieDrill({ onBack }: { onBack: () => void }) {
  const [data, setData] = useState<Drill | null>(null);
  const [selected, select] = useState<Skill>('speed');
  const [error, setError] = useState('');
  const [elapsed, setElapsed] = useState(0);
  const submitting = useRef(false);
  useEffect(() => {
    let alive = true;
    void request({ action: 'state' })
      .then((next) => {
        if (alive) setData(next);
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
  const back = async () => {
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
        showIceCar={false}
        active={active}
        onBack={() => void back()}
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
        rinkCover={
          data.state === 'idle' ? (
            <>
              <div className="career-keeper-choice goalie-drill-tabs">
                <SegmentedTabs
                  ariaLabel="Задание вратаря"
                  items={Object.entries(labels).map(([id, label]) => ({ id, label }))}
                  activeTab={skill}
                  onChange={(id) => select(id as Skill)}
                />
              </div>
              <section className="glass career-solo goalie-drill-rule">
                <strong>Бросай во вратаря</strong>
                <span>{goal}</span>
                <small>
                  {rule.limit ? 'Показ результата не отнимает время.' : 'Время не ограничено.'} Одно
                  завершённое занятие в день.
                </small>
              </section>
            </>
          ) : undefined
        }
        rightHudAddon={
          team &&
          active && (
            <IceIndicator
              goalie
              value={team.goalie.fatigue}
              label={'Усталость вратаря · ' + Math.round(team.goalie.fatigue) + '%'}
            />
          )
        }
        shotButtonLabel={active ? undefined : 'НАЧАТЬ'}
        inactiveAction={
          data.state === 'idle'
            ? async () => {
                try {
                  setData(await request({ action: 'start', skill }));
                } catch (e) {
                  setError((e as Error).message);
                }
              }
            : undefined
        }
        playerOptions={TRAINING_STREET_PLAYER_OPTIONS}
        goalieOptions={TRAINING_AMATEUR_GOALIE_OPTIONS}
        cosmeticAppearanceMode="training"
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
                return { ...shot.result, post: shot.post, contactMs: shot.flightMs };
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
      {game?.state === 'closed' && (
        <AccessibleModal title="Тренировка вратаря завершена" onClose={onBack}>
          <p className="modal-copy">
            {labels[skill]} · Зачтено сейвов {game.earned} из {game.target}
          </p>
          {rule.rounds > 1 && <p className="modal-copy">По периодам · {game.saves.join(' / ')}</p>}
          <CareerGains goalie units={game.gains} />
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
