import { type PracticeMove, amateurSkillLevel } from '@hockey/game-core';
import { FatigueForecast } from './FatigueForecast';
import { drillForecast } from './fatigue';
import { dateKey } from '../gym/model';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { isGameRequestTimeout } from '../api/requestTimeout';
import { ApiError } from '../api/apiFetch';
import { useAuthStore } from '../auth/authStore';
import {
  readSetup,
  startDrill,
  finishDrill,
  historyRow,
  type Receipt,
  type Run,
  type Entry,
} from './keeperApi';
import './style.css';
import { KeeperResult } from './KeeperResult';

import { startingUnits, fullReward, reward, completed } from './rewards';
import { Assets, type Texture } from 'pixi.js';
import { useEffect, useMemo, useState, useRef } from 'react';
import { classicKeeperTime, classicShot } from '@hockey/game-core';
import { IceFatigueRing } from '../game/IceIndicator';
import { boostPercent } from './slalom';
import { SlalomIce } from './SlalomIce';
import { KeeperIce } from './KeeperIce';
import {
  PlayView,
  PERSPECTIVE_GOAL_OPTIONS,
  TRAINING_AMATEUR_GOALIE_OPTIONS,
  TRAINING_STREET_PLAYER_OPTIONS,
  formatMs,
} from '../game/PlayView';
import { AccessibleModal } from '../components/AccessibleModal';
import {
  build,
  gatesPerLap,
  bestResult,
  attempt,
  nextAttemptMs,
  defaults,
  initial,
  timeInfo,
  labels,
  type Plan,
  type Score,
  type Skill,
  type Settings,
} from './drills';
import { useTrainingSessionStore } from '../stores/trainingSessionStore';
import { SegmentedTabs } from '../components/SegmentedTabs';
import { Setup } from './Setup';
import { TrainingPage, TrainingNavigation } from './TrainingPage';
import { TrainingGearRow, mergeTrainingGear, useTrainingInventory } from '../screens/TrainingSetup';
import type { EquipmentPatch } from '../api/inventory';
type PracticeProps = {
  visible?: boolean;
  onPlayer?: () => void;
  course?: (() => void) | undefined;
  onBack?: () => void;
  preview?: {
    Page: typeof TrainingPage;
    speed: number;
    finish: (plan: Plan, ms: number, shots: number, row?: Entry) => void;
    entries?: Entry[];
  };
};
function metrics(plan: Plan, score: Score, ms: number) {
  if (plan.chase)
    return [
      { id: 'hits', label: 'СБИТО', value: score.passed + '/' + plan.target },
      { id: 'streak', label: 'СЕРИЯ', value: String(score.streak) },
      { id: 'boost', label: 'РАЗГОН', value: '+' + boostPercent(score.streak) + '%' },
      {
        id: 'time',
        label: 'ОСТАЛОСЬ',
        value: formatMs(Math.max(0, plan.duration - Math.floor(ms / 1000) * 1000)),
      },
    ];
  if (plan.skill === 'speed')
    return [
      {
        id: 'lap',
        label: 'КРУГ',
        value: Math.min(plan.laps, 1 + Math.floor(score.passed / gatesPerLap)) + '/' + plan.laps,
      },
      { id: 'passed', label: 'ПРОЙДЕНО', value: score.passed + '/' + plan.target },
      { id: 'boost', label: 'РАЗГОН', value: '+' + boostPercent(score.streak) + '%' },
      {
        id: 'time',
        label: plan.limit ? 'ОСТАЛОСЬ' : 'ВРЕМЯ',
        value: ((plan.limit ? Math.max(0, plan.limit.slalomMs - ms) : ms) / 1000).toFixed(1).replace('.', ','),
      },
    ];
  if (plan.skill === 'defense')
    return [
      { id: 'saves', label: 'СЕЙВЫ', value: String(score.saves) },
      { id: 'goals', label: 'ПРОПУЩЕНО', value: String(score.shots - score.saves) },
      { id: 'shots', label: 'БРОСКИ', value: score.shots + '/' + plan.count },
    ];
  const clock = timeInfo(plan, ms);
  if (plan.team.enduranceRampMs) return [
    { id: 'saves', label: 'СЕЙВЫ', value: String(score.saves) },
    { id: 'shots', label: 'БРОСКИ', value: String(score.shots) },
    { id: 'time', label: 'ОСТАЛОСЬ', value: formatMs(clock.remaining * 1000) },
  ];
  return [
    { id: 'round', label: 'СЕРИЯ', value: clock.round + '/' + plan.series },
    { id: 'points', label: 'ОЧКИ', value: score.points + '/' + plan.target },
    { id: 'streak', label: 'ПОДРЯД', value: String(score.streak) },
    { id: 'time', label: 'ОСТАЛОСЬ', value: formatMs(clock.remaining * 1000) },
  ];
}

const sprites = [
  PERSPECTIVE_GOAL_OPTIONS.spriteUrl!,
  TRAINING_AMATEUR_GOALIE_OPTIONS.idleSpriteUrl!,
  TRAINING_AMATEUR_GOALIE_OPTIONS.saveSpriteUrl!,
  ...Object.values(TRAINING_STREET_PLAYER_OPTIONS.spriteUrls!),
  ...Object.values(TRAINING_STREET_PLAYER_OPTIONS.shotSpriteUrls!),
];

async function loadSprite(url: string) {
  const texture = await Assets.load<Texture>(url);
  if (!texture || texture.destroyed || !texture.width || !texture.height) {
    await Assets.unload(url);
    throw new Error('Invalid practice sprite: ' + url);
  }
}

export function Practice(props: PracticeProps) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  useEffect(() => {
    if (status !== 'loading') return;
    let cancelled = false;
    void Promise.all(sprites.map(loadSprite)).then(
      () => {
        if (!cancelled) setStatus('ready');
      },
      () => {
        if (!cancelled) setStatus('error');
      },
    );
    return () => {
      cancelled = true;
    };
  }, [status]);

  if (status === 'ready') return <Drill {...props} />;
  if (props.visible === false) return null;
  return (
    <div className="ice-loading" role="status">
      {status === 'loading' ? (
        'Загрузка площадки…'
      ) : (
        <>
          Не удалось загрузить игроков и ворота
          <button className="btn btn--cta" onClick={() => setStatus('loading')}>
            Повторить загрузку
          </button>
        </>
      )}
    </div>
  );
}

function Drill({ visible = true, onPlayer, onBack, course, preview }: PracticeProps) {
  const Page = preview?.Page ?? TrainingPage;
  const owner = useAuthStore((s) => s.user?.id);
  const day = useTrainingSessionStore((s) => s.data?.day_date);
  const open = useTrainingSessionStore((s) => s.data?.career?.gainedUnits);
  const client = useQueryClient();
  const [gear, setGear] = useState<EquipmentPatch>({});
  const [run, setRun] = useState<Run>();
  const [receipt, setReceipt] = useState<Receipt>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<{ message: string; superseded: boolean } | null>(null);
  const fail = (error: unknown, fallback: string) => {
    const superseded = error instanceof ApiError && error.code === 'keeper_superseded';
    setFailure({
      superseded,
      message: superseded
        ? 'Уже начато другое упражнение. Эта попытка не засчитается.'
        : isGameRequestTimeout(error) ? 'Сервер не ответил. Попробуй ещё раз.'
        : error instanceof Error ? error.message : fallback,
    });
  };
  const sending = useRef(false);
  const requestId = useRef('');
  const moves = useRef<PracticeMove[]>([]);
  const flight = useRef(0);
  const nextTap = useRef(0);
  const [entry, setEntry] = useState<{ id: string; fatigue: number }>();
  const setup = useQuery({
    queryKey: ['keeper-practice', owner, day, gear],
    queryFn: () => readSetup(gear),
    enabled: visible && !preview && !entry,
    retry: false,
  });
  const { data: inventory } = useTrainingInventory(visible && !entry);
  const state = preview ? undefined : setup.data;
  const visit = run?.seed ?? entry?.id ?? '';
  const fallback = useTrainingSessionStore((s) => s.data?.preparation?.goalie) ?? 0;
  const currentFatigue = state?.team.goalie.fatigue ?? fallback;
  const goalieFatigue = run?.plan.team.goalie.fatigue ?? entry?.fatigue ?? currentFatigue;
  const [started, setStarted] = useState(false);
  const seed = started ? visit : '';
  const entries = state?.history ?? preview?.entries ?? [];
  const history = entries.map(historyRow);
  const earned = (id: Skill, today = false) =>
    entries.reduce(
      (n, row) =>
        n + (row.skill === id && (!today || dateKey(row.at) === day) ? row.receipt.gain : 0),
      0,
    );
  const units = state?.units;
  const balance = {
    speed: units?.[0] ?? startingUnits(preview?.speed ?? 20) + earned('speed') + (open?.[3] ?? 0),
    defense: units?.[1] ?? startingUnits(25) + earned('defense') + (open?.[4] ?? 0),
    endurance: units?.[2] ?? startingUnits(30) + earned('endurance') + (open?.[5] ?? 0),
  };
  const speed = amateurSkillLevel(balance.speed);
  const [stopped, setStopped] = useState(false);
  const [skill, select] = useState<Skill>('speed');
  const [options, setOptions] = useState<Record<Skill, Settings>>({
    speed: defaults,
    defense: defaults,
    endurance: defaults,
  });
  const [observed, update] = useState<Score>(initial);
  const score = receipt ? { ...receipt.score, done: true } : observed;
  const [recovery, setRecovery] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [scene, setScene] = useState(0);
  const [records, saveRecords] = useState<Record<string, number>>({});
  const [previewRoute, newRoute] = useState(() => crypto.randomUUID());
  const routeSeed = state?.routeSeed ?? previewRoute;
  const fatigue = useRef<((ms: number) => void) | null>(null);
  const [paused, setPaused] = useState(false);
  const pending = useRef<Score | null>(null);
  const clock = useRef(0);
  const settings = options[skill];
  const available = state?.remaining[skill] ?? Math.max(0, 3900 - earned(skill, true));
  const setupPlan = useMemo(
    () =>
      build(
        skill,
        settings,
        speed,
        amateurSkillLevel(balance.defense),
        amateurSkillLevel(balance.endurance),
        goalieFatigue,
        state?.team,
        routeSeed,
      ),
    [skill, settings, speed, balance.defense, balance.endurance, goalieFatigue, state?.team, routeSeed],
  );
  const plan = run?.plan ?? setupPlan;
  const { team } = plan;
  const recordKey = !preview
    ? null
    : plan.chase
      ? 'preview:cones:v3:' + plan.duration + ':' + Math.floor(speed)
      : skill === 'speed' && plan.route !== 2
        ? 'preview:slalom:v3:' + [plan.route, plan.gap, plan.laps].join(':')
        : null;
  const key =
    recordKey ??
    skill + JSON.stringify(settings) + (skill === 'speed' && plan.route === 2 ? routeSeed : '');
  const stored = useMemo(() => {
    if (!recordKey) return;
    try {
      const value = Number(localStorage.getItem(recordKey));
      if (Number.isFinite(value) && value > 0) return value;
    } catch {
      /* Storage can be disabled in embedded browsers. */
    }
  }, [recordKey]);
  const record = records[key] ?? stored;
  const gain =
    receipt?.gain ?? (score.done ? Math.min(available, reward(plan, balance[skill], score)) : 0);
  const incompleteRoute = skill === 'speed' && !plan.chase && score.passed < plan.target;
  const result = bestResult(plan, score);
  const improved =
    !stopped && !incompleteRoute &&
    record !== undefined &&
    result !== record &&
    bestResult(plan, score, record) === result;

  useEffect(() => {
    if (stopped || incompleteRoute || !recordKey || !score.done || (record !== undefined && !improved) || result <= 0)
      return;
    try {
      localStorage.setItem(recordKey, String(result));
    } catch {
      /* Keep the in-memory result. */
    }
  }, [recordKey, score.done, record, improved, result, stopped, incompleteRoute]);
  const timed = skill === 'endurance';
  const active = !!seed && !score.done;
  const manual = !score.done && !timed;
  const settled = useRef('');
  const activeTime = () => clock.current;
  const submit = async (id: string, ms: number) => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setFailure(null);
    try {
      const answer = await finishDrill(id, ms, moves.current);
      setReceipt(answer);
      void client.invalidateQueries({ queryKey: ['keeper-practice', owner] });
      void client.invalidateQueries({ queryKey: ['inventory', 'me'] });
      void client.invalidateQueries({ queryKey: ['profile'] });
      void client.invalidateQueries({ queryKey: ['career', owner] });
      void useTrainingSessionStore.getState().refresh();
    } catch (error) {
      fail(error, 'Не удалось сохранить результат');
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };
  useEffect(() => {
    if (!score.done || !seed || settled.current === seed) return;
    settled.current = seed;
    if (run) void submit(run.id, score.ms);
    else if (preview) {
      const row = {
        at: new Date().toISOString(),
        skill,
        chase: plan.chase,
        continuous: !!plan.team.enduranceRampMs,
        target: plan.target,
        receipt: { before: balance[skill], score: stopped ? { ...score, done: false } : score, gain },
      };
      setReceipt(row.receipt);
      preview.finish(plan, score.ms, score.shots, row);
    }
  });
  const reset = async (play: boolean) => {
    if (sending.current) return;
    setFailure(null);
    if (play && !preview) {
      sending.current = true;
      setBusy(true);
      requestId.current ||= crypto.randomUUID();
      try {
        const session = await startDrill(requestId.current, skill, settings, gear);
        setRun(session);
      } catch (error) {
        fail(error, 'Не удалось начать упражнение');
        return;
      } finally {
        sending.current = false;
        setBusy(false);
      }
    }
    if (!play) setRun(undefined);
    requestId.current = '';
    moves.current = [];
    flight.current = 0;
    nextTap.current = 0;
    setRecovery(0);
    setReceipt(undefined);
    if (!play || score.done)
      setEntry(play ? { id: crypto.randomUUID(), fatigue: currentFatigue } : undefined);
    setStarted(play);
    setStopped(false);
    if (score.done && !stopped && !incompleteRoute)
      saveRecords((prev) => ({ ...prev, [key]: bestResult(plan, score, prev[key] ?? stored) }));
    // Unmount only when abandoning an in-flight shot with pending result timers.
    if (pending.current) setScene((value) => value + 1);
    pending.current = null;
    setPaused(false);

    clock.current = 0;
    setElapsed(0);
    update(initial());
  };
  if (!visible) return null;
  if (!visit && !preview && !state)
    return (
      <div className="ice-loading" role="status">
        {setup.isError ? (
          <>
            <p>Не удалось загрузить тренировку.</p>
            <button
              className="btn btn--cta"
              onClick={() => {
                setGear({});
                void setup.refetch();
              }}
            >
              Повторить
            </button>
          </>
        ) : (
          'Загрузка тренировки…'
        )}
        <button className="btn btn--ghost" onClick={onBack}>
          Назад
        </button>
      </div>
    );
  if (!visit) {
    const load = drillForecast(plan, routeSeed, goalieFatigue, inventory, gear);
    const potential = fullReward(plan, balance[skill]);
    const cappedToday = available > 0 && available < potential;
    const atMax = balance[skill] >= 624000;
    return (
      <Page
        owner={preview ? undefined : owner}
        guide={skill === 'speed' ? (plan.chase ? 'cones' : 'slalom') : skill}
        navigation={
          <TrainingNavigation
            role="goalie"
            switchRole={onPlayer ?? onBack}
            onBack={onBack ?? (() => {})}
            course={course}
          />
        }
        role="goalie"
        skillSelect={
          <div className="goalie-drill-tabs">
            <SegmentedTabs
              ariaLabel="Навык вратаря"
              activeTab={skill}
              onChange={select}
              items={(Object.keys(labels) as Skill[]).map((id) => ({ id, label: labels[id] }))}
            />
          </div>
        }
        stats={{
          gear: (
            <TrainingGearRow
              role="goalie"
              solo
              inventory={inventory}
              disabled={false}
              gear={gear}
              change={(patch) => setGear((current) => mergeTrainingGear(current, patch))}
            />
          ),
          units: [balance.speed, balance.defense, balance.endurance],
          gains: (['speed', 'defense', 'endurance'] as const).map((id) =>
            skill === id ? Math.min(available, potential) : undefined,
          ),
          forms: team.goalie.forms,
          keeper: {
            protectionBonus: state?.protectionBonus, fatigueAfter: load.rows[0]!.after,
          },
          fatigue: goalieFatigue,
        }}
        history={history}
        switchRole={onPlayer}
        enter={
          !preview && (setup.isFetching || setup.isError)
            ? undefined
            : () => setEntry({ id: crypto.randomUUID(), fatigue: currentFatigue })
        }
        settings={
          <Setup
            plan={plan}
            {...(cappedToday ? { dailyLimit: available } : {})}
            settings={settings}
            change={(next) => {
              if (skill === 'speed' && next.route === 2 && settings.route !== 2)
                newRoute(crypto.randomUUID());
              setOptions({ ...options, [skill]: next });
            }}
          />
        }
      >
        <div id="forecast">
          {atMax ? (
            <p className="training-rink-hint" role="status">Навык уже на максимальном уровне.</p>
          ) : cappedToday ? (
            <p className="training-rink-hint" role="status">
              В прогнозе учтён дневной лимит.
            </p>
          ) : !available && (
            <p className="training-rink-hint" role="status">
              Сегодня этот навык уже получил максимум. Можно продолжить без прироста или выбрать
              другой навык.
            </p>
          )}
          <FatigueForecast {...load} />
        </div>
      </Page>
    );
  }
  return (
    <div data-ready={!seed} className={manual ? 'practice practice--keeper' : 'practice'}>
      <PlayView<Score>
        key={scene}
        suppressedByModal={score.done || manual}
        readyPresence={!seed && timed ? { playerReady: true, goalieReady: true } : undefined}
        active={active && timed}
        showIceCar={false}
        onBack={() => {
          const resolved = pending.current ?? score;
          if (active && (completed(plan, resolved) > 0 || (run && activeTime() > 0))) {
            if (pending.current) setScene((value) => value + 1);
            pending.current = null;
            setStopped(true);
            update({ ...resolved, ms: activeTime(), done: true });
          } else {
            // Leaving without a single save or passed gate skips the result dialog.
            if (active && activeTime() > 0) preview?.finish(plan, activeTime(), resolved.shots);
            reset(false);
          }
        }}
        backLabel="К настройкам"
        hideSoundAction
        inactiveAction={!seed ? () => reset(true) : manual ? () => setPaused((v) => !v) : undefined}
        shotButtonLabel={!seed ? 'НАЧАТЬ' : timed ? (recovery ? 'ОТДЫХ · ' + (recovery / 10).toFixed(1).replace('.', ',') + ' с' : undefined) : paused ? 'ПРОДОЛЖИТЬ' : 'ПАУЗА'}
        seed={seed || null}
        goalieId="rookie"
        periodNumber={1}
        periodSpeedPresets={[
          {
            periodNumber: 1,
            goalFrequency: 0.5,
            goalieFrequency: team.keeperHz,
            shooterFrequency: team.shooterHz,
            puckSpeedPerMs: team.puck,
          },
        ]}
        goals={score.saves}
        shots={score.shots}
        shotResultPauseMs={900}
        freezeShooterInFlight
        scoreboardModel={{ rows: [{ id: 'keeper', metrics: metrics(plan, score, elapsed) }] }}
        iceFatigue={{ ownGoalie: team }}
        playerOptions={TRAINING_STREET_PLAYER_OPTIONS}
        goalieOptions={TRAINING_AMATEUR_GOALIE_OPTIONS}
        cosmeticAppearanceMode="goalie-only"
        rightHudAddon={
          active &&
          manual && <IceFatigueRing key={seed} clockRef={fatigue} ownGoalie={team} initialMs={0} />
        }
        rinkOverlay={
          manual &&
          (skill === 'speed' ? (
            <SlalomIce
              key={seed}
              moves={moves}
              clock={clock}
              seed={run?.seed ?? (plan.chase ? visit : routeSeed)}
              plan={plan}
              paused={!active || paused}
              passed={score.passed}
              update={update}
              setElapsed={setElapsed}
              fatigue={fatigue}
            />
          ) : (
            <KeeperIce
              key={seed}
              plan={plan}
              seed={visit}
              moves={moves}
              clock={clock}
              paused={!active || paused}
              fatigue={fatigue}
              update={update}
            />
          ))
        }
        shooterMotionTime={(ms, pauses) =>
          Math.max(
            0,
            ms -
              pauses.reduce((sum, p) => sum + Math.min(p.flightMs, Math.max(0, ms - p.tapTime)), 0),
          )
        }
        courtMotionTime={(who, t) => (who === 'goalie' ? classicKeeperTime(team, t) : t)}
        canStartAction={() =>
          !pending.current &&
          (!timed || (!timeInfo(plan, clock.current).expired && clock.current >= nextTap.current))
        }
        onSceneClock={(ms) => {
          if (!active || !timed) return;
          const prev = clock.current;
          const wait = Math.max(0, Math.ceil((nextTap.current - ms) / 100));
          if (wait !== recovery && plan.limit?.intervalMs) setRecovery(wait);
          clock.current = Math.min(ms, plan.duration * plan.series);
          if (Math.floor(ms / 1000) !== Math.floor(prev / 1000))
            setElapsed(Math.floor(ms / 1000) * 1000);
          if (ms >= plan.duration * plan.series && !pending.current)
            update((s) => ({ ...s, ms: plan.duration * plan.series, done: true }));
        }}
        shotResolver={(ctx) => {
          const shot = classicShot({
            attack: team,
            defense: team,
            sceneMs: ctx.input.tapTime,
            shooterMs: Math.max(0, ctx.input.tapTime - flight.current),
            seed: ctx.seed,
            index: ctx.shotIndex,
            offsets: ctx.phaseOffsets,
          });
          return { ...shot.result, post: shot.post, contactMs: shot.flightMs, saveBox: shot.saveBox };
        }}
        onShotResolved={({ input, result, flightMs }) => {
          const shooter = Math.max(0, input.tapTime - flight.current);
          moves.current.push([input.tapTime, shooter, 0]);
          flight.current += flightMs ?? 0;
          nextTap.current = nextAttemptMs(plan, input.tapTime, flightMs ?? 0);
          clock.current = Math.max(clock.current, input.tapTime);
          const next = attempt(plan, score, input.tapTime, result.type === 'save');
          if (next.done) next.ms = Math.min(plan.duration * plan.series, nextTap.current);
          pending.current = next;
          if (result.type !== 'save' || team.enduranceRampMs) return null;
          return {
            title: '+' + (next.points - score.points),
          };
        }}
        optimisticAddShot={() => {}}
        submitShot={async ({ claimedResult }) => ({
          serverResult: claimedResult,
          state: pending.current!,
        })}
        applyState={(next) => {
          pending.current = null;
          update(
            timed && timeInfo(plan, clock.current).expired
              ? { ...next, ms: plan.duration * plan.series, done: true }
              : next,
          );
        }}
      />
      {busy && (
        <AccessibleModal
          title={score.done ? 'Сохраняем результат…' : 'Готовим упражнение…'}
          closeBlocked
        >
          <p role="status">Подожди немного</p>
        </AccessibleModal>
      )}
      {failure && (
        <AccessibleModal
          title={failure.superseded ? 'Упражнение сменилось' :
            score.done && !receipt ? 'Результат не сохранён' : 'Не удалось начать упражнение'}
          closeBlocked={failure.superseded || (score.done && !receipt)}
          onClose={() => failure.superseded ? void reset(false) : setFailure(null)}
        >
          <p role="alert">{failure.message}</p>
          {!failure.superseded && (
            <button
              className="btn btn--cta"
              onClick={() =>
                run && score.done && !receipt ? void submit(run.id, score.ms) : void reset(true)
              }
            >
              Повторить
            </button>
          )}
          <button className={failure.superseded ? 'btn btn--cta' : 'btn btn--ghost'} onClick={() => void reset(false)}>
            {!failure.superseded && score.done && !receipt ? 'Выйти без сохранения' : 'К настройкам'}
          </button>
        </AccessibleModal>
      )}
      {score.done && receipt && !busy && !failure && (
        <KeeperResult
          plan={plan}
          receipt={receipt}
          stopped={stopped}
          protectionBonus={state?.protectionBonus}
          reset={reset}
        />
      )}
    </div>
  );
}
