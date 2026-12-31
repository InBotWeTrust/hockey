import { useArrival, sound } from '../audio/world.js';
import {countRhythmBoardContacts,getSessionPhaseOffsets,projectRhythm, getBonusChallengeShooterMotionTime as rhythmMotionTime} from '@hockey/game-core';
import {FittedNotice} from '../game/FittedNotice.js';
import { EnduranceTimer, enduranceTimerTone } from '../components/EnduranceTimer.js';
import { MarksmanshipScoreNotice, formatMarksmanshipPoints, marksmanshipResultPresentation } from '../components/MarksmanshipScoreNotice.js';
import { ChallengeFinale } from '../game/ChallengeFinale.js';
import { formatBonusDuration, formatBonusRecord } from '../profile/BonusRecordsModal.js';
import {CyberpunkEffects} from '../game/CyberpunkEffects';
import {cyberpunkNotice} from '../game/cyberpunkNotice';
import {cyberpunkEarliestTap,sampleCyberpunkEnvironment,cyberpunkCrossings,cyberpunkShooterMotion,cyberpunkEnvironmentForHistory,type CyberpunkPanelEvent} from '@hockey/game-core';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  bonusShotEffects, classicCondition, classicMotion, classicRhythmPosition, type ClassicSkater,
  createSkiAttemptSampler, resolveSkiCourtShot, skiVisualAt, skiNotice, skiSnowStrength,
  type BonusChallengeShotPause,
  beachCleanupRules, beachWindMotion, beachWindClock, activeWind, sampleBeachPuddles,
  classifyMarksmanshipShot,
  getBonusChallengeCondition,
  createBonusChallengeMotionSampler,
  GOAL_OPENING,
  PERSPECTIVE_COURT_GOALIE_VISUAL_X_SCALE,
  PERSPECTIVE_COURT_GOALIE_VISUAL_Y_OFFSET,
  PERSPECTIVE_COURT_VISUAL_Y_SCALE,
  PUCK_START,
  STICK_NEUTRAL,
  type BonusChallengeEnvironmentRules,
  type GoalieConfig,
  type MarksmanshipShotClassification,
  type MarksmanshipSeriesGoal,
  type DuelPlayerCondition,
} from '@hockey/game-core';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CircleDollarSign, Star, TrendingUp } from 'lucide-react';
import type {
  BonusGameAttempt,
  BonusPeriodLoadoutSelection,
  BonusPeriodRule,
} from '../api/bonusGames.js';
import { startBonusAttempt } from '../api/bonusGames.js';
import { CareerMatchGear } from './CareerMatchGear.js';
import { CareerSoloPanel, CareerGains } from './CareerSoloPanel.js';
import { fetchMyInventory, type InventoryEquipmentKind } from '../api/inventory.js';
import { AccessibleModal } from '../components/AccessibleModal.js';
import type { GameScoreboardModel } from '../components/ScoreBoard.js';
import { SkiSnowfall } from '../game/SkiSnowfall.js';
import { SKI_ENTITY_SHEAR } from '../game/skiVisualProjection.js';
import { skiNoticeTone } from '../game/skiNotice.js';
import { PlayView, LONG_COURT_GAME_LAYER_STYLE } from '../game/PlayView.js';
import {
  deriveBonusGameClockBasis,
  bonusPendingFlightMs,
  deriveBonusGameClockEpoch,
  deriveEnduranceClock,
  futureBonusPeriodDurationMs,
} from '../game/bonusGameTiming.js';
import type { SpeedOverrides } from '../game/loop.js';
import type { GoalieOptions } from '../game/renderer/Goalie.js';
import { useBonusGameStore } from '../stores/bonusGameStore.js';
import { formatRussianCount } from '../lib/russianPlural.js';
import { useOnboardingGate } from '../onboarding/OnboardingGate.js';
import {
  qualificationProgress,
} from '../game/bonusGameQualification.js';
import { versionBonusGameArtwork, versionBonusGameGoalkeeper } from '../game/bonusGameArtwork.js';

const BONUS_GAME_GOALIE_OPTIONS: Omit<GoalieOptions, 'idleSpriteUrl' | 'saveSpriteUrl'> = {
  visualYScale: PERSPECTIVE_COURT_VISUAL_Y_SCALE,
  visualYOffset: PERSPECTIVE_COURT_GOALIE_VISUAL_Y_OFFSET,
  visualXScale: PERSPECTIVE_COURT_GOALIE_VISUAL_X_SCALE,
  sizeScale: 1.134,
  idleSizeScale: 1.22,
  saveSizeScale: 0.96,
  saveVisualYOffset: 10,
};

// PlayView normally applies the deferred server DTO at the end of the puck animation.
// Keep a screen-level fallback so a throttled/lost animation callback cannot leave the
// accepted shot locked forever and prevent the next (possibly qualifying) shot.
const BONUS_PENDING_SHOT_FALLBACK_PADDING_MS = 1_250;
const BONUS_PENDING_SHOT_FALLBACK_MIN_DELAY_MS = 250;

function bonusGoalieOptions(attempt: BonusGameAttempt): GoalieOptions {
  return {
    ...BONUS_GAME_GOALIE_OPTIONS,
    idleSpriteUrl: versionBonusGameGoalkeeper(attempt.goalkeeper_ready_url),
    saveSpriteUrl: versionBonusGameGoalkeeper(attempt.goalkeeper_save_url),
  };
}

function formatCountdown(ms: number): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1_000));
  const minutes = String(Math.floor(totalSeconds / 60)).padStart(2, '0');
  const seconds = String(totalSeconds % 60).padStart(2, '0');
  return `${minutes}:${seconds}`;
}


function authoritativeRemainingMs(
  endsAt: string | null,
  serverNow: string,
  receivedAtPerformanceMs: number | null,
): number {
  if (endsAt === null) return 0;
  const end = Date.parse(endsAt);
  const server = Date.parse(serverNow);
  if (!Number.isFinite(end) || !Number.isFinite(server)) return 0;
  const receivedAt = receivedAtPerformanceMs ?? performance.now();
  return Math.max(0, end - server - Math.max(0, performance.now() - receivedAt));
}

function ModeState({
  title = 'Бонусная игра',
  text,
  role,
  actionLabel,
  onAction,
  busy = false,
}: {
  title?: string;
  text: string;
  role?: 'status' | 'alert';
  actionLabel?: string;
  onAction?: () => void;
  busy?: boolean;
}): JSX.Element {
  return (
    <main className="screen bonus-game-mode-state">
      <section className="bonus-game-mode-card" {...(role ? { role } : {})}>
        <h1>{title}</h1>
        <p>{text}</p>
        {actionLabel && onAction ? (
          <button type="button" className="btn btn--cta" disabled={busy} onClick={onAction}>
            {actionLabel}
          </button>
        ) : null}
      </section>
    </main>
  );
}

function BonusReconcileOverlay({
  loading,
  onRetry,
}: {
  loading: boolean;
  onRetry: () => void;
}): JSX.Element {
  return (
    <div className="bonus-game-reconcile" role="status" aria-live="polite">
      <span className="bonus-game-reconcile__spinner" aria-hidden="true" />
      <span>Проверяем результат броска…</span>
      {!loading ? (
        <button
          type="button"
          className="bonus-game-reconcile__retry"
          aria-label="Повторить проверку"
          onClick={onRetry}
        >
          Повторить
        </button>
      ) : null}
    </div>
  );
}

function BonusBreak({
  attempt,
  receivedAtPerformanceMs,
  onElapsed,
}: {
  attempt: BonusGameAttempt;
  receivedAtPerformanceMs: number | null;
  onElapsed: () => void | Promise<void>;
}): JSX.Element {
  const [remainingMs, setRemainingMs] = useState(() =>
    authoritativeRemainingMs(attempt.break_ends_at, attempt.server_now, receivedAtPerformanceMs),
  );
  const elapsedRef = useRef(false);

  useEffect(() => {
    const update = (): void => {
      const remaining = authoritativeRemainingMs(
        attempt.break_ends_at,
        attempt.server_now,
        receivedAtPerformanceMs,
      );
      setRemainingMs(remaining);
      if (remaining === 0 && !elapsedRef.current) {
        elapsedRef.current = true;
        void onElapsed();
      }
    };
    update();
    const id = window.setInterval(update, 250);
    return () => window.clearInterval(id);
  }, [attempt.break_ends_at, attempt.server_now, onElapsed, receivedAtPerformanceMs]);

  return (
    <AccessibleModal
      title="Перерыв"
      copy="До следующего периода"
      closeBlocked={true}
      onClose={() => undefined}
      cardClassName="bonus-game-break-modal"
    >
      <strong className="bonus-game-break-timer" role="timer" aria-label="До конца перерыва">
        {formatCountdown(remainingMs)}
      </strong>
    </AccessibleModal>
  );
}

function BonusBreakReady({
  attempt,
  busy,
  onStart,
}: {
  attempt: BonusGameAttempt;
  busy: boolean;
  onStart: () => void | Promise<unknown>;
}): JSX.Element {
  return (
    <AccessibleModal
      title="Перерыв окончен"
      copy={`Период ${attempt.current_period} завершён. Можно начинать период ${attempt.current_period + 1}.`}
      closeBlocked={true}
      onClose={() => undefined}
      cardClassName="bonus-game-break-modal"
    >
      <p className="bonus-game-break-progress">
        {qualificationProgress(attempt.rules.qualification_rules, {
          goals: attempt.goals,
          shots: attempt.shots_taken,
          currentStreak: attempt.current_goal_streak,
          bestStreak: attempt.best_goal_streak,
        })}
      </p>
      <div className="modal-actions">
        <button
          type="button"
          className="modal-primary btn btn--cta"
          disabled={busy}
          onClick={() => void onStart()}
        >
          {busy ? 'Начинаем…' : 'Начать следующий период'}
        </button>
      </div>
    </AccessibleModal>
  );
}

export function BonusResult({
  kind,
  attempt,
  onCatalog,
  onRetry,
  retrying,
  survivedTimeMs,
}: {
  kind: 'failed' | 'completed' | 'abandoned';
  attempt: BonusGameAttempt;
  onCatalog: () => void;
  onRetry: () => void;
  retrying: boolean;
  survivedTimeMs?: number;
}): JSX.Element {
  // Persisted results retain their original awards after the reward change.
  const equalRecordRewards = attempt.record?.stars === attempt.record?.experience;
  useArrival(kind==='abandoned'?null:kind==='failed'?'loss':attempt.record?.personalImproved?'record':'win');
  const title = kind === 'completed' ? 'Игра пройдена' : 'Попытка завершена';
  const enduranceRules =
    attempt.rules.qualification_rules.type === 'survive_goal_windows'
      ? attempt.rules.qualification_rules
      : null;
  let copy: string;
  if (kind === 'failed') copy = enduranceRules ? 'Не успел забить' : 'Цель не достигнута';
  else if (kind === 'abandoned') copy = 'Прогресс попытки потерян';
  else if (attempt.reward_granted) copy = 'Награда за первое прохождение';
  else if ((attempt.record?.stars ?? 0) > 0) copy = 'Награда за рекорд';
  else copy = 'Повтор завершён без награды';
  const accuracy =
    attempt.shots_taken > 0 ? Math.round((attempt.goals / attempt.shots_taken) * 100) : 0;
  const marksmanshipRules =
    attempt.rules.qualification_rules.type === 'points_in_time'
      ? attempt.rules.qualification_rules
      : null;
  const periodStartedAtMs = Date.parse(attempt.period_started_at ?? '');
  const closedAtMs = Date.parse(attempt.closed_at ?? '');
  const derivedSurvivedTimeMs =
    Number.isFinite(periodStartedAtMs) && Number.isFinite(closedAtMs)
      ? Math.max(0, closedAtMs - periodStartedAtMs)
      : survivedTimeMs;
  const enduranceDurationMs =
    enduranceRules === null
      ? null
      : kind === 'completed'
        ? enduranceRules.activeTimeMs
        : Math.min(enduranceRules.activeTimeMs, derivedSurvivedTimeMs ?? 0);
  const averageEnduranceGoalMs =
    enduranceDurationMs !== null && attempt.goals > 0
      ? enduranceDurationMs / attempt.goals
      : null;
  const averageEnduranceGoalText =
    averageEnduranceGoalMs === null
      ? '—'
      : formatBonusDuration(averageEnduranceGoalMs);
  const awardedReward = {
    coins: attempt.reward_granted ? attempt.reward.coins : 0,
    stars: (attempt.reward_granted ? attempt.reward.stars : 0) + (attempt.record?.stars ?? 0),
    experience: (attempt.reward_granted ? attempt.reward.experience : 0) + (attempt.record?.experience ?? 0),
  };
  const rewardParts = [
    awardedReward.coins > 0
      ? {
          label: 'Монеты',
          value: awardedReward.coins,
          text: formatRussianCount(awardedReward.coins, 'монета', 'монеты', 'монет'),
          tone: 'coin' as const,
          icon: <CircleDollarSign size={15} strokeWidth={2.4} aria-hidden="true" />,
        }
      : null,
    awardedReward.stars > 0
      ? {
          label: 'Звёзды',
          value: awardedReward.stars,
          text: formatRussianCount(awardedReward.stars, 'звезда', 'звезды', 'звёзд'),
          tone: 'star' as const,
          icon: <Star size={15} fill="currentColor" strokeWidth={2.4} aria-hidden="true" />,
        }
      : null,
    awardedReward.experience > 0
      ? {
          label: 'Опыт',
          value: awardedReward.experience,
          text: formatRussianCount(
            awardedReward.experience,
            'очко опыта',
            'очка опыта',
            'очков опыта',
          ),
          tone: 'experience' as const,
          icon: <TrendingUp size={15} strokeWidth={2.4} aria-hidden="true" />,
        }
      : null,
  ].filter((part): part is NonNullable<typeof part> => part !== null);

  const finaleLocation = attempt.rules.skill_code === 'challenge'
    ? ({ 'challenge-beach': 'beach', 'challenge-ski-resort': 'ski', 'challenge-cyberpunk-yard': 'cyberpunk' } as const)[attempt.rules.slug as 'challenge-beach' | 'challenge-ski-resort' | 'challenge-cyberpunk-yard']
    : undefined;
  const showFinale = finaleLocation !== undefined && kind !== 'abandoned';
  return (
    <AccessibleModal
      title={title}
      copy={showFinale ? undefined : copy}
      closeBlocked={true}
      onClose={() => undefined}
      cardClassName="bonus-game-result-modal"
      backdropStyle={{
        background: 'var(--liquid-inset-bg)',
        backdropFilter: 'blur(8px)',
        WebkitBackdropFilter: 'blur(8px)',
      }}
    >
      {showFinale && <ChallengeFinale key={attempt.id} outcome={kind as 'completed' | 'failed'} location={finaleLocation} />}
      {enduranceRules && enduranceDurationMs !== null ? (
        <div
          className="bonus-game-result-metrics bonus-game-result-metrics--endurance"
          aria-label={`Время ${formatCountdown(enduranceDurationMs)}, голов ${attempt.goals}`}
        >
          <BonusResultMetric
            label={kind === 'completed' ? 'Время' : 'Продержался'}
            value={formatCountdown(enduranceDurationMs)}
          />
          <BonusResultMetric label="В среднем на гол" value={averageEnduranceGoalText} />
        </div>
      ) : attempt.rules.qualification_rules.type==='rhythm_in_time' ? (
        <div className="bonus-game-result-metrics" aria-label="Результат Ритма">
          <BonusResultMetric label="Засчитано" value={String(attempt.total_points)}/>
          <BonusResultMetric label="Цель" value={String(attempt.rules.qualification_rules.targetPoints)}/>
          <BonusResultMetric label="Лучшая серия" value={String(attempt.best_goal_streak)}/>
          <BonusResultMetric label="Попадания" value={`${accuracy}%`}/>
          <BonusResultMetric label="Голы" value={String(attempt.goals)}/>
          <BonusResultMetric label="Броски" value={String(attempt.shots_taken)}/>
        </div>
      ) : marksmanshipRules ? (
        <div
          className="bonus-game-result-metrics"
          aria-label={`Итого: ${formatMarksmanshipPoints(attempt.total_points, marksmanshipRules.scoring)} очков, цель ${formatMarksmanshipPoints(marksmanshipRules.targetPoints, marksmanshipRules.scoring)}`}
        >
          <BonusResultMetric label="Набрано" value={formatMarksmanshipPoints(attempt.total_points, marksmanshipRules.scoring)} />
          <BonusResultMetric label="Цель" value={formatMarksmanshipPoints(marksmanshipRules.targetPoints, marksmanshipRules.scoring)} />
          <BonusResultMetric
            label="Не хватило"
            value={formatMarksmanshipPoints(Math.max(0, marksmanshipRules.targetPoints - attempt.total_points), marksmanshipRules.scoring)}
          />
        </div>
      ) : (
        <div
          className="bonus-game-result-metrics"
          aria-label={`Итого: ${attempt.goals} голов из ${attempt.shots_taken} бросков, точность ${accuracy}%`}
        >
          <BonusResultMetric label="Голы" value={String(attempt.goals)} />
          <BonusResultMetric label="Броски" value={String(attempt.shots_taken)} />
          <BonusResultMetric label="Точность" value={`${accuracy}%`} />
        </div>
      )}
      {enduranceRules || marksmanshipRules ? (
        <div
          className="bonus-game-result-metrics bonus-game-result-metrics--shot-stats bonus-game-result-metrics--shot-stats-three"
          aria-label={marksmanshipRules
            ? `Броски ${attempt.shots_taken}, голов ${attempt.goals}, попадания ${accuracy}%`
            : `Броски ${attempt.shots_taken}, голов ${attempt.goals}, попадания ${accuracy}%`}
        >
          <BonusResultMetric label="Броски" value={String(attempt.shots_taken)} />
          <BonusResultMetric label="Голы" value={String(attempt.goals)} />
          <BonusResultMetric label="Попадания" value={`${accuracy}%`} />
        </div>
      ) : null}
      <CareerGains levels={attempt.career?.gainedLevels} units={attempt.career?.gainedUnits}/>
      {kind === 'completed' && attempt.record && <dl className="bonus-game-record-result">
        {!enduranceRules && <div><dt>Время прохождения</dt><dd>{formatBonusRecord('speed',attempt.record)}</dd></div>}
        <div><dt>Личный рекорд</dt><dd>{formatBonusRecord(attempt.rules.skill_code,attempt.record.personalBest)}</dd></div>
        <div><dt>Место в рейтинге</dt><dd>{attempt.record.place}</dd></div>
      </dl>}
      {kind === 'completed' && rewardParts.length > 0 ? (
        <div className="bonus-game-result-reward">
          <span className="bonus-game-result-reward-label">Награда</span>
          <div className="bonus-game-result-reward-values">
            {rewardParts.map((part) => (
              <span
                key={part.tone}
                className="bonus-game-result-reward-value"
                aria-label={`${part.label}: ${part.value}`}
                style={{ color: `var(--reward-${part.tone})` }}
              >
                {part.icon}
                {part.tone === 'coin' ? part.text : part.value}
              </span>
            ))}
          </div>
          {(attempt.record?.personalImproved || attempt.record?.globalImproved) && (
            <div className="bonus-game-result-reward-sources bonus-game-result-reward-breakdown">
              {[
                ...(attempt.reward_granted ? [{ label: 'За прохождение', ...attempt.reward }] : []),
                ...(attempt.record.personalImproved ? [{ label: 'Ты побил свой личный рекорд', coins: 0, stars: equalRecordRewards ? 10 : 2, experience: 10 }] : []),
                ...(attempt.record.globalImproved ? [{ label: 'Ты показал лучший результат среди всех игроков', coins: 0, stars: equalRecordRewards ? 30 : 10, experience: 30 }] : []),
              ].map((source) => (
                <div key={source.label}>
                  <span>{source.label === 'Ты показал лучший результат среди всех игроков' ? <>Ты показал лучший результат<br />среди всех игроков</> : source.label}</span>
                  <div className="bonus-game-result-reward-values">
                    {source.coins > 0 && <span className="bonus-game-result-reward-value" style={{ color: 'var(--reward-coin)' }}><CircleDollarSign size={15} aria-hidden="true" />{formatRussianCount(source.coins, 'монета', 'монеты', 'монет')}</span>}
                    {source.stars > 0 && <span className="bonus-game-result-reward-value" style={{ color: 'var(--reward-star)' }}><Star size={15} fill="currentColor" aria-hidden="true" />{source.stars}</span>}
                    {source.experience > 0 && <span className="bonus-game-result-reward-value" style={{ color: 'var(--reward-experience)' }}><TrendingUp size={15} aria-hidden="true" />{source.experience}</span>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : null}
      {kind === 'completed' && attempt.record && (
        <p className="bonus-game-result-reward-sources">Улучшай свой результат и побей общий рекорд, чтобы снова получить звёзды и опыт.</p>
      )}
      <div className="modal-actions bonus-game-result-actions">
        {kind === 'failed' && marksmanshipRules ? (
          <button type="button" className="btn btn--ghost" disabled={retrying} onClick={onRetry}>
            {retrying ? 'Начинаем…' : 'Повторить'}
          </button>
        ) : null}
        <button type="button" className="modal-primary btn btn--cta" onClick={onCatalog}>
          К бонусным играм
        </button>
      </div>
    </AccessibleModal>
  );
}

function BonusResultMetric({ label, value }: { label: string; value: string }): JSX.Element {
  return (
    <div className="bonus-game-result-metric">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function ruleForPeriod(attempt: BonusGameAttempt, periodNumber: number): BonusPeriodRule | null {
  return (
    attempt.rules.periods.find((candidate) => candidate.period_number === periodNumber) ?? null
  );
}

function goalieConfigFor(attempt: BonusGameAttempt, rule: BonusPeriodRule): GoalieConfig {
  return {
    id: `bonus:${attempt.game_slug}:p${rule.period_number}`,
    name: attempt.game_title,
    pattern: rule.goalie_pattern,
    hp: 0,
    baseReward: 0,
    firstClearBonus: 0,
    speed: 0,
    amplitude: rule.goalie_amplitude,
    frequency: rule.goalie_frequency,
    goalAmplitude: rule.goal_amplitude,
    goalFrequency: rule.goal_frequency,
  };
}

function speedOverridesFor(
  rule: BonusPeriodRule,
  loadout: BonusGameAttempt['current_loadout'],
  skater?: ClassicSkater,
): SpeedOverrides {
  if (skater) return {
    goalFreq: rule.goal_frequency, goalieFreq: rule.goalie_frequency,
    shooterFreq: skater.shooterHz, puckSpeed: skater.puck,
  };
  const effects = loadout?.items.map((item) => item.effects) ?? [];
  const sum = (key: keyof (typeof effects)[number]): number =>
    effects.reduce((total, effect) => total + effect[key], 0);
  return {
    goalFreq: Math.max(0.1, rule.goal_frequency + sum('goalFrequencyDelta')),
    goalieFreq: Math.max(0.1, rule.goalie_frequency + sum('goalieFrequencyDelta')),
    shooterFreq: Math.max(0.1, rule.shooter_frequency + sum('shooterFrequencyDelta')),
    puckSpeed: Math.max(0.2, rule.puck_speed_per_ms + sum('puckSpeedDelta')),
  };
}

function BonusInventoryPicker({
  selection,
  onChange,
  onCancel,
  onStart,
  busy,
}: {
  selection: BonusPeriodLoadoutSelection;
  onChange: (selection: BonusPeriodLoadoutSelection) => void;
  onCancel: () => void;
  onStart: () => void | Promise<unknown>;
  busy: boolean;
}): JSX.Element {
  const inventory = useQuery({ queryKey: ['inventory', 'me'], queryFn: fetchMyInventory });
  const kinds: Array<{ kind: InventoryEquipmentKind; label: string }> = [
    { kind: 'stick', label: 'Клюшка' },
    { kind: 'skates', label: 'Коньки' },
    { kind: 'nutrition', label: 'Питание' },
  ];
  return (
    <AccessibleModal
      title="Инвентарь на период"
      copy="Выбор необязателен. Пустой слот использует базовые параметры."
      closeBlocked={busy}
      onClose={onCancel}
      cardClassName="bonus-game-inventory-modal"
    >
      {inventory.isLoading ? <p className="modal-copy">Загружаем инвентарь…</p> : null}
      {inventory.isError ? (
        <p className="modal-copy" role="alert">
          Не удалось загрузить инвентарь.
        </p>
      ) : null}
      {inventory.data?.preferences ? (
        <div className="bonus-career-gear">
          <CareerMatchGear inventory={inventory.data} solo period overrides={{}}
            selection={{stick:null,skates:null,nutrition:null,...selection}} disabled={busy}
            change={patch=>onChange({
              ...selection,
              ...(patch.stickItemId !== undefined ? {stick:patch.stickItemId} : {}),
              ...(patch.skatesItemId !== undefined ? {skates:patch.skatesItemId} : {}),
              ...(patch.nutritionItemId !== undefined ? {nutrition:patch.nutritionItemId} : {}),
            })}/>
          <p className="modal-copy">Автозамена и питание по настройкам раздевалки.</p>
        </div>
      ) : <div className="bonus-game-inventory-fields">
        {kinds.map(({ kind, label }) => (
          <label key={kind}>
            <span>{label}</span>
            <select
              value={selection[kind] ?? ''}
              disabled={busy || inventory.isLoading}
              onChange={(event) => onChange({ ...selection, [kind]: event.target.value || null })}
            >
              <option value="">Без предмета</option>
              {(inventory.data?.items[kind] ?? [])
                .filter((item) => item.chargesAvailable > 0)
                .map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.title} · {item.chargesAvailable}
                  </option>
                ))}
            </select>
          </label>
        ))}
      </div>}
      <div className="modal-actions">
        <button type="button" className="btn btn--ghost" disabled={busy} onClick={onCancel}>
          Назад
        </button>
        <button
          type="button"
          className="modal-primary btn btn--cta"
          disabled={busy || inventory.isLoading || inventory.isError}
          onClick={() => void onStart()}
        >
          {busy ? 'Начинаем…' : 'Начать период'}
        </button>
      </div>
    </AccessibleModal>
  );
}

export function BonusGamePlayScreen(): JSX.Element {
  const navigate = useNavigate();
  const { refreshAfterGameExit } = useOnboardingGate();
  const queryClient = useQueryClient();
  const { gameId } = useParams<{ gameId: string }>();
  const [searchParams] = useSearchParams();
  const routeAttemptId = searchParams.get('attempt');
  const attempt = useBonusGameStore((state) => state.attempt);
  const loading = useBonusGameStore((state) => state.loading);
  const error = useBonusGameStore((state) => state.error);
  const errorHandledByAmateurToast = useBonusGameStore((state) => state.errorHandledByAmateurToast);
  const errorCode = useBonusGameStore((state) => state.errorCode);
  const inFlight = useBonusGameStore((state) => state.inFlight);
  const needsReconcile = useBonusGameStore((state) => state.needsReconcile);
  const receivedAtPerformanceMs = useBonusGameStore((state) => state.receivedAtPerformanceMs);
  const pendingShot = useBonusGameStore((state) => state.pendingShot);
  const optimisticBase = useBonusGameStore((state) => state.optimisticShotBase);
  const loadCurrent = useBonusGameStore((state) => state.loadCurrent);
  const loadAttempt = useBonusGameStore((state) => state.loadAttempt);
  const applyPendingShot = useBonusGameStore((state) => state.applyPendingShot);
  const startPeriod = useBonusGameStore((state) => state.startPeriod);
  const acknowledgePreview = useBonusGameStore((state) => state.acknowledgePreview);
  const optimisticAddShot = useBonusGameStore((state) => state.optimisticAddShot);
  const submitShot = useBonusGameStore((state) => state.submitShot);
  const abandon = useBonusGameStore((state) => state.abandon);
  const [confirmAbandon, setConfirmAbandon] = useState(false);
  const [inventoryOpen, setInventoryOpen] = useState(false);
  const rhythmPendingRef=useRef<{index:number;travel:number;boardContacts?:number;goal:boolean}|null>(null);
  const [rhythmWindowTravel, setRhythmWindowTravel] = useState<{attemptId:string;index:number;travel:number;boardContacts?:number}|null>(null);
  const [rhythmVisible,setRhythmVisible]=useState<{attemptId:string;index:number;travel:number;boardContacts?:number;goal:boolean}|null>(null);
  const [rhythmExpired,setRhythmExpired]=useState<string|null>(null);
  const [rhythmAnimating,setRhythmAnimating]=useState(false);
  const [inventorySelection, setInventorySelection] = useState<BonusPeriodLoadoutSelection>({});
  const [isConfirmingAbandon, setIsConfirmingAbandon] = useState(false);
  const [isRetrying, setIsRetrying] = useState(false);
  const [enduranceEntranceAttemptId, setEnduranceEntranceAttemptId] = useState<string | null>(null);
  const [marksmanshipScoreParts, setMarksmanshipScoreParts] = useState<
    readonly { points: number; label: string }[] | null
  >(null);
  const marksmanshipScoreTimeoutRef = useRef<number | null>(null);
  const marksmanshipResultVisibleRef = useRef(false);
  const pendingMarksmanshipScoreRef = useRef<readonly { points: number; label: string }[] | null>(null);
  const abandonRequestRef = useRef(false);
  const loadedRouteRef = useRef<string | null>(null);
  const mountedRef = useRef(true);
  const beachCleanupCacheRef = useRef<{ source: BonusChallengeEnvironmentRules;
    events: BonusGameAttempt['current_period_cleanup_events']; environment: BonusChallengeEnvironmentRules } | null>(null);
  const cyberRuntimeRef=useRef<{key:string;env:BonusChallengeEnvironmentRules;time:number;taps:readonly CyberpunkPanelEvent[];pauses:readonly BonusChallengeShotPause[]}|null>(null);
  const [cyberUi,setCyberUi]=useState<ReturnType<typeof cyberpunkNotice>|null>(null);
  useEffect(()=>{const timer=window.setInterval(()=>{const r=cyberRuntimeRef.current;if(!r)return;const next=cyberpunkNotice(r.env,r.time,r.taps,r.pauses);setCyberUi(old=>JSON.stringify(old)===JSON.stringify(next)?old:next);},100);return()=>window.clearInterval(timer);},[]);
  const skiRuntimeRef=useRef<{key:string;sampler:ReturnType<typeof createSkiAttemptSampler>;pauses:readonly BonusChallengeShotPause[];time:number}|null>(null);
  const [skiUi,setSkiUi]=useState<{notice:string|null;heavy:boolean;tone:ReturnType<typeof skiNoticeTone>}>({notice:null,heavy:false,tone:'warning'});
  useEffect(()=>{const timer=window.setInterval(()=>{
    const runtime=skiRuntimeRef.current;if(!runtime)return;
    const sample=runtime.sampler.player(runtime.time,runtime.pauses),events=runtime.sampler.events(runtime.pauses);
    const next={notice:skiNotice(runtime.time,sample,events),heavy:skiSnowStrength(events,runtime.time)==='heavy',tone:skiNoticeTone({resting:sample.fatigue.level==='resting',slipping:!!skiVisualAt(events,runtime.time),recovering:sample.recovering,slowdownPercent:sample.slowdownPercent})};
    setSkiUi(old=>old.notice===next.notice&&old.heavy===next.heavy&&old.tone===next.tone?old:next);
  },100);return()=>window.clearInterval(timer);},[]);
  const motionSamplerRef = useRef<{
    rules: unknown; history: unknown; frequency: number; period: number; attemptId: string;
    sample: ReturnType<typeof createBonusChallengeMotionSampler>;
  } | null>(null);
  const predictedMarksmanshipRef = useRef<{
    shotIndex: number;
    classification: MarksmanshipShotClassification;
  } | null>(null);
  const earliestMarksmanshipTapRef = useRef(0);
  const marksmanshipGoalInputsRef = useRef<MarksmanshipSeriesGoal[]>([]);
  const lastEnduranceElapsedMsRef = useRef<number | undefined>(undefined);
  const isAuthoritativeBreak = attempt?.status === 'active' && attempt.state === 'break_active';

  useEffect(() => {
    if (attempt?.status === 'active' && attempt.preview_required && !inFlight) {
      void acknowledgePreview(false);
    }
  }, [acknowledgePreview, attempt?.id, attempt?.preview_required, attempt?.status, inFlight]);

  useEffect(() => {
    rhythmPendingRef.current = null;
    setRhythmVisible(null);
    setRhythmExpired(null);
    setRhythmAnimating(false);
    predictedMarksmanshipRef.current = null;
    earliestMarksmanshipTapRef.current = 0;
    marksmanshipGoalInputsRef.current = [];
  }, [attempt?.current_period, attempt?.id]);

  useEffect(() => {
    setMarksmanshipScoreParts(null);
    marksmanshipResultVisibleRef.current = false;
    pendingMarksmanshipScoreRef.current = null;
    if (marksmanshipScoreTimeoutRef.current !== null) {
      window.clearTimeout(marksmanshipScoreTimeoutRef.current);
      marksmanshipScoreTimeoutRef.current = null;
    }
    return () => {
      if (marksmanshipScoreTimeoutRef.current !== null) {
        window.clearTimeout(marksmanshipScoreTimeoutRef.current);
        marksmanshipScoreTimeoutRef.current = null;
      }
    };
  }, [attempt?.id]);

  const showMarksmanshipScore = useCallback((parts: readonly { points: number; label: string }[]) => {
    if (marksmanshipScoreTimeoutRef.current !== null) {
      window.clearTimeout(marksmanshipScoreTimeoutRef.current);
    }
    if(parts) sound('technique',.28);
    setMarksmanshipScoreParts(parts);
    marksmanshipScoreTimeoutRef.current = window.setTimeout(() => {
      setMarksmanshipScoreParts(null);
      marksmanshipScoreTimeoutRef.current = null;
    }, 2_000);
  }, []);

  useEffect(() => {
    if (pendingShot === null) return;
    const pendingAttempt = pendingShot.attempt;
    const pendingRule = ruleForPeriod(pendingAttempt, pendingAttempt.current_period);
    if (pendingRule === null) return;
    const current = useBonusGameStore.getState().attempt;
    const skater = current?.id === pendingAttempt.id && current.current_period === pendingAttempt.current_period
      ? current.career?.skater : undefined;
    const puckSpeed = speedOverridesFor(pendingRule, pendingAttempt.current_loadout, skater).puckSpeed;
    const dryFlightMs = (PUCK_START.y - GOAL_OPENING.y) / puckSpeed;
    const flightMs = pendingAttempt.rules.challenge_environment?.beach
      ? bonusPendingFlightMs(pendingAttempt, dryFlightMs) : dryFlightMs;
    const applyAtPerformanceMs =
      pendingShot.receivedAtPerformanceMs + flightMs + BONUS_PENDING_SHOT_FALLBACK_PADDING_MS;
    const delayMs = Math.max(
      BONUS_PENDING_SHOT_FALLBACK_MIN_DELAY_MS,
      applyAtPerformanceMs - performance.now(),
    );
    const timeoutId = window.setTimeout(() => {
      const currentPending = useBonusGameStore.getState().pendingShot;
      if (currentPending?.attempt !== pendingAttempt) return;
      applyPendingShot(pendingAttempt);
    }, delayMs);
    return () => window.clearTimeout(timeoutId);
  }, [applyPendingShot, pendingShot]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      useBonusGameStore.getState().applyPendingShot();
    };
  }, []);

  const reconcileAttempt = useCallback(async (): Promise<void> => {
    const id = attempt?.id ?? routeAttemptId;
    if (id) await loadAttempt(id);
    else await loadCurrent();
  }, [attempt?.id, loadAttempt, loadCurrent, routeAttemptId]);

  useEffect(() => {
    if (needsReconcile) return;
    const routeKey = `${gameId ?? ''}:${routeAttemptId ?? ''}`;
    if (loadedRouteRef.current === routeKey) return;
    loadedRouteRef.current = routeKey;
    if (routeAttemptId) {
      void loadAttempt(routeAttemptId);
      return;
    }
    const current = useBonusGameStore.getState().attempt;
    if (current && current.game_id === gameId) {
      void loadAttempt(current.id);
      return;
    }
    void loadCurrent();
  }, [gameId, loadAttempt, loadCurrent, needsReconcile, routeAttemptId]);

  useEffect(() => {
    if (!needsReconcile) return;
    void reconcileAttempt();
  }, [needsReconcile, reconcileAttempt]);

  const catalogPath = attempt ? `/bonus-games?skill=${encodeURIComponent(attempt.rules.skill_code)}` : '/bonus-games';
  const navigateToCatalog = useCallback(() => navigate(catalogPath), [navigate,catalogPath]);
  const leavePlaySurface = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ['bonus-games'], refetchType: 'none' });
    void queryClient.invalidateQueries({ queryKey: ['weekly-challenge'] });
    void queryClient.invalidateQueries({ queryKey: ['achievements'] });
    navigate(catalogPath);
    void refreshAfterGameExit();
  }, [navigate, catalogPath, queryClient, refreshAfterGameExit]);
  useEffect(() => {
    if (!isAuthoritativeBreak) return;
    setConfirmAbandon(false);
  }, [isAuthoritativeBreak]);

  const refreshAttempt = useCallback(async (): Promise<void> => {
    if (attempt) await loadAttempt(attempt.id);
  }, [attempt, loadAttempt]);
  useEffect(() => {
    if (!attempt || rhythmExpired !== attempt.id || rhythmAnimating || attempt.status !== 'active') return;
    const timer = window.setInterval(() => { void refreshAttempt(); }, 1000);
    return () => window.clearInterval(timer);
  }, [attempt?.id, attempt?.status, rhythmExpired, rhythmAnimating, refreshAttempt]);
  const activeEnduranceAttempt =
    attempt?.status === 'active' &&
    attempt.state === 'period_active' &&
    attempt.rules.qualification_rules.type === 'survive_goal_windows'
      ? attempt
      : null;
  const recordEnduranceClock = useCallback(
    (totalRemainingMs: number): void => {
      if (activeEnduranceAttempt === null) return;
      const enduranceRules = activeEnduranceAttempt.rules.qualification_rules;
      if (enduranceRules.type !== 'survive_goal_windows') return;
      lastEnduranceElapsedMsRef.current = Math.max(
        0,
        enduranceRules.activeTimeMs - totalRemainingMs,
      );
    },
    [activeEnduranceAttempt],
  );
  const [enduranceClock, setEnduranceClock] = useState<ReturnType<
    typeof deriveEnduranceClock
  > | null>(null);
  const [enduranceGoalTimerPaused, setEnduranceGoalTimerPaused] = useState(false);
  const frozenEnduranceGoalMsRef = useRef<number | null>(null);
  const enduranceElapsedRequestedRef = useRef(false);
  useEffect(() => {
    enduranceElapsedRequestedRef.current = false;
  }, [
    activeEnduranceAttempt?.id,
    activeEnduranceAttempt?.period_ends_at,
    activeEnduranceAttempt?.goal_window_ends_at,
  ]);
  useEffect(() => {
    if (activeEnduranceAttempt === null) {
      setEnduranceClock(null);
      frozenEnduranceGoalMsRef.current = null;
      return;
    }
    const receivedAt = receivedAtPerformanceMs ?? performance.now();
    const update = (): void => {
      const authoritativeClock = deriveEnduranceClock(
        activeEnduranceAttempt,
        receivedAt,
        performance.now(),
      );
      const nextClock = enduranceGoalTimerPaused
        ? {
            ...authoritativeClock,
            goalRemainingMs: frozenEnduranceGoalMsRef.current ?? authoritativeClock.goalRemainingMs,
          }
        : authoritativeClock;
      setEnduranceClock(nextClock);
      recordEnduranceClock(authoritativeClock.totalRemainingMs);
      const deadlineElapsed =
        authoritativeClock.totalRemainingMs === 0 ||
        (!enduranceGoalTimerPaused && authoritativeClock.goalRemainingMs === 0);
      if (!deadlineElapsed || enduranceElapsedRequestedRef.current) return;
      // A shot can lock reads between ticks. Recheck the live snapshot before consuming
      // the deadline: applying a miss can keep both timestamps unchanged.
      const current = useBonusGameStore.getState();
      if (
        current.attempt !== activeEnduranceAttempt ||
        current.inFlight ||
        current.pendingShot !== null ||
        current.needsReconcile ||
        current.loading
      ) return;
      enduranceElapsedRequestedRef.current = true;
      void refreshAttempt();
    };
    update();
    const intervalId = window.setInterval(update, 100);
    return () => window.clearInterval(intervalId);
  }, [
    activeEnduranceAttempt,
    enduranceGoalTimerPaused,
    receivedAtPerformanceMs,
    recordEnduranceClock,
    refreshAttempt,
  ]);
  const handleEnduranceResultVisibility = useCallback(
    (visible: boolean): void => {
      if (visible && activeEnduranceAttempt !== null) {
        const receivedAt = receivedAtPerformanceMs ?? performance.now();
        const currentClock =
          enduranceClock ??
          deriveEnduranceClock(activeEnduranceAttempt, receivedAt, performance.now());
        frozenEnduranceGoalMsRef.current = currentClock.goalRemainingMs;
      } else {
        frozenEnduranceGoalMsRef.current = null;
      }
      setEnduranceGoalTimerPaused(visible);
    },
    [activeEnduranceAttempt, enduranceClock, receivedAtPerformanceMs],
  );
  useEffect(() => {
    if (activeEnduranceAttempt === null) return;
    const reconcile = (): void => {
      void loadAttempt(activeEnduranceAttempt.id);
    };
    const reconcileWhenVisible = (): void => {
      if (document.visibilityState === 'visible') reconcile();
    };
    window.addEventListener('online', reconcile);
    document.addEventListener('visibilitychange', reconcileWhenVisible);
    return () => {
      window.removeEventListener('online', reconcile);
      document.removeEventListener('visibilitychange', reconcileWhenVisible);
    };
  }, [activeEnduranceAttempt, loadAttempt]);
  const handleStartPeriod = useCallback(async (): Promise<BonusGameAttempt | null> => {
    if (inFlight) return null;
    const result = await startPeriod(attempt?.rules.use_inventory ? inventorySelection : undefined);
    if (result !== null) {
      setInventoryOpen(false);
      if (attempt?.career) setInventorySelection({});
    }
    return result;
  }, [attempt?.rules.use_inventory, attempt?.career, inFlight, inventorySelection, startPeriod]);
  const requestStartPeriod = useCallback(async (): Promise<BonusGameAttempt | null> => {
    if (attempt?.rules.use_inventory) {
      setInventoryOpen(true);
      return null;
    }
    const result = await handleStartPeriod();
    if (result === null) setEnduranceEntranceAttemptId(null);
    return result;
  }, [attempt?.rules.use_inventory, handleStartPeriod]);

  const confirmAndAbandon = useCallback(async (): Promise<void> => {
    if (abandonRequestRef.current) return;
    abandonRequestRef.current = true;
    setIsConfirmingAbandon(true);
    const result = await abandon();
    if (result?.status === 'abandoned') {
      await queryClient.invalidateQueries({ queryKey: ['bonus-games'] });
      leavePlaySurface();
      return;
    }
    abandonRequestRef.current = false;
    setIsConfirmingAbandon(false);
  }, [abandon, leavePlaySurface, queryClient]);

  const retryAttempt = useCallback(async (): Promise<void> => {
    if (isRetrying || attempt === null) return;
    setIsRetrying(true);
    try {
      const response = await startBonusAttempt(attempt.game_id);
      useBonusGameStore.getState().applyState(response.attempt);
      navigate(
        `/bonus-games/${response.attempt.game_id}/play?attempt=${encodeURIComponent(response.attempt.id)}`,
        { replace: true },
      );
    } finally {
      setIsRetrying(false);
    }
  }, [attempt, isRetrying, navigate]);

  if (needsReconcile && attempt === null) {
    return (
      <ModeState
        role="status"
        text="Проверяем результат броска…"
        {...(!loading
          ? {
              actionLabel: 'Повторить проверку',
              onAction: () => void reconcileAttempt(),
            }
          : {})}
      />
    );
  }
  if (loading && attempt === null) {
    return <ModeState role="status" text="Загружаем бонусную игру…" />;
  }
  if (attempt === null) {
    return (
      <ModeState
        {...(error ? { role: 'alert' as const } : {})}
        text={error ?? 'Активная попытка не найдена.'}
        actionLabel="К бонусным играм"
        onAction={navigateToCatalog}
      />
    );
  }
  if (attempt.game_id !== gameId) {
    return (
      <ModeState
        role="alert"
        text="Открыта другая бонусная попытка. Вернитесь в каталог."
        actionLabel="К бонусным играм"
        onAction={navigateToCatalog}
      />
    );
  }
  const terminalKind =
    attempt.status === 'failed' || attempt.status === 'completed' || attempt.status === 'abandoned'
      ? attempt.status
      : null;
  const isTerminal = terminalKind !== null;
  const isBreak = !isTerminal && attempt.state === 'break_active';
  const isIdle = attempt.state === 'idle';
  const isPeriodActive = attempt.state === 'period_active';
  const isBetweenPeriods = isIdle && attempt.current_period > 0;
  const previewRequired = !isTerminal && attempt.preview_required;
  const periodNumber =
    isIdle || isBreak
      ? Math.min(attempt.current_period + 1, attempt.rules.total_periods)
      : attempt.current_period;
  const rule = ruleForPeriod(attempt, periodNumber);
  if (rule === null || (isPeriodActive && attempt.period_started_at === null)) {
    return <ModeState role="alert" text="Не удалось прочитать правила активного периода." />;
  }
  const skater = attempt.career?.skater;
  const careerEffects = skater ? bonusShotEffects(attempt.game_core_version, skater) : undefined;
  const clockBasis = deriveBonusGameClockBasis(skater && optimisticBase ? optimisticBase : attempt);
  const pauseStart = Date.parse(clockBasis.resultPauseStartsAt ?? '');
  const pauseEnd = Date.parse(clockBasis.resultPauseEndsAt ?? '');
  const serverMs = Date.parse(attempt.server_now);
  const currentMs = () => serverMs + Math.max(0, performance.now() - (receivedAtPerformanceMs ?? performance.now()));
  const periodEndsAt = isPeriodActive && attempt.period_ends_at
    ? Date.parse(attempt.period_ends_at)
    : undefined;
  const scoreboardEndsAt =
    periodEndsAt === undefined
      ? undefined
      : periodEndsAt + futureBonusPeriodDurationMs(attempt);
  const idleTimerMs =
    attempt.rules.skill_code === 'speed' ? futureBonusPeriodDurationMs(attempt) : rule.duration_ms;
  const goalieConfig = goalieConfigFor(attempt, rule);
  const speedOverrides = speedOverridesFor(rule, attempt.current_loadout, skater);
  const initialEnvironment = attempt.rules.challenge_environment ?? null;
  const cleanupCache = beachCleanupCacheRef.current;
  if (initialEnvironment?.beach?.interactive && (cleanupCache?.source !== initialEnvironment ||
    cleanupCache?.events !== attempt.current_period_cleanup_events)) {
    beachCleanupCacheRef.current = { source: initialEnvironment, events: attempt.current_period_cleanup_events,
      environment: { ...initialEnvironment, beach: { ...initialEnvironment.beach,
        puddles: beachCleanupRules(initialEnvironment.beach.puddles, attempt.current_period_cleanup_events ?? [], Infinity) } } };
  }
  const challengeEnvironment = initialEnvironment?.beach?.interactive
    ? beachCleanupCacheRef.current!.environment : initialEnvironment;
  const cyberRules=attempt.game_core_version>=76&&attempt.rules.slug==='challenge-cyberpunk-yard'?challengeEnvironment?.cyberpunk:undefined;
  cyberRuntimeRef.current=cyberRules?{key:`${attempt.id}:${periodNumber}`,env:challengeEnvironment!,time:cyberRuntimeRef.current?.key===`${attempt.id}:${periodNumber}`?cyberRuntimeRef.current.time:clockBasis.sceneElapsedMs,taps:attempt.current_period_panel_events??[],pauses:attempt.current_period_shot_pauses??[]}:null;
  const cyberUiNow=cyberUi??(cyberRules?cyberpunkNotice(challengeEnvironment!,clockBasis.sceneElapsedMs,attempt.current_period_panel_events??[]):null);
  const useMotionClock = attempt.game_core_version >= 71 && challengeEnvironment !== null;
  const skiRules=attempt.game_core_version>=75&&attempt.rules.slug==='challenge-ski-resort'?challengeEnvironment?.ski:undefined;
  const skiKey=`${attempt.id}:${periodNumber}:${speedOverrides.goalFreq}:${speedOverrides.goalieFreq}:${speedOverrides.shooterFreq}`;
  if(!skiRules) skiRuntimeRef.current=null;
  else if(skiRuntimeRef.current?.key!==skiKey) skiRuntimeRef.current={key:skiKey,sampler:createSkiAttemptSampler(skiRules,{goal:speedOverrides.goalFreq,goalie:speedOverrides.goalieFreq,player:speedOverrides.shooterFreq}),pauses:attempt.current_period_shot_pauses??[],time:clockBasis.sceneElapsedMs};
  const skiRuntime=skiRuntimeRef.current;
  const skiPauses=(local:readonly BonusChallengeShotPause[])=>[...(attempt.current_period_shot_pauses??[]),...local.filter(p=>!(attempt.current_period_shot_pauses??[]).some(a=>Math.abs(a.tapTime-p.tapTime)<.001))];

  if (useMotionClock && (motionSamplerRef.current?.rules !== challengeEnvironment
    || motionSamplerRef.current?.history !== attempt.current_period_shot_pauses
    || motionSamplerRef.current?.frequency !== speedOverrides.shooterFreq
    || motionSamplerRef.current?.period !== periodNumber
    || motionSamplerRef.current?.attemptId !== attempt.id)) {
    motionSamplerRef.current = {
      rules: challengeEnvironment, history: attempt.current_period_shot_pauses,
      frequency: speedOverrides.shooterFreq, period: periodNumber, attemptId: attempt.id,
      sample: challengeEnvironment?.beach?.interactive
        ? (time, local) => beachWindMotion(challengeEnvironment, time, speedOverrides.shooterFreq,
            [...(attempt.current_period_shot_pauses ?? []), ...local.filter(pause =>
              !(attempt.current_period_shot_pauses ?? []).some(accepted => Math.abs(accepted.tapTime - pause.tapTime) < .001))],
            challengeEnvironment.beach!.interactive!.wind)
        : createBonusChallengeMotionSampler(challengeEnvironment!, speedOverrides.shooterFreq,
          attempt.current_period_shot_pauses ?? []),
    };
  }
  const challengeCondition = challengeEnvironment === null
    ? undefined
    : (
        elapsedMs: number,
        speeds: SpeedOverrides,
        reusable?: DuelPlayerCondition,
      ) => {
        const condition = getBonusChallengeCondition(
          cyberRules?cyberpunkEnvironmentForHistory(challengeEnvironment,cyberRuntimeRef.current?.pauses??[]):challengeEnvironment,
          elapsedMs,
          reusable,
        );
        if(skiRuntime) {const sample=skiRuntime.sampler.player(elapsedMs,skiRuntime.pauses);condition.canShoot=sample.canShoot;if(sample.fatigue.level==='resting'){condition.status='exhausted_stop';condition.fatigueLevel='resting';}}
        condition.puckSpeedDelta = speeds.puckSpeed * (condition.puckSpeedMultiplier - 1);
        return condition;
      };
  const stickItem = skater ? undefined : attempt.current_loadout?.items.find((item) => item.kind === 'stick');
  const arenaArtworkUrl = versionBonusGameArtwork(skiRules?'/bonus-games/arenas/ski-resort-slope.webp':attempt.arena.artwork_url);
  const goalieOptions = bonusGoalieOptions(attempt);
  const preloadAssets = [
    arenaArtworkUrl,
    goalieOptions.idleSpriteUrl!,
    goalieOptions.saveSpriteUrl!,
  ];
  const epoch = deriveBonusGameClockEpoch(attempt);
  const clockRebaseKey = skater ? `${epoch}:${attempt.career?.lastTapMs ?? ''}` : epoch;
  const terminalShotsTotal = attempt.rules.periods.reduce(
    (total, period) => total + (period.shots_limit ?? 0),
    0,
  );
  const marksmanshipRules =
    attempt.rules.qualification_rules.type === 'points_in_time'
      ? attempt.rules.qualification_rules
      : null;
  const isMarksmanship = marksmanshipRules !== null;
  const rhythmRules=attempt.rules.qualification_rules.type==='rhythm_in_time'?attempt.rules.qualification_rules:null;
  const rhythmHistory=(attempt.rhythm_shots??[]).slice(0,rhythmVisible?.attemptId===attempt.id?rhythmVisible.index:undefined);
  if(rhythmVisible?.attemptId===attempt.id && rhythmHistory.length<rhythmVisible.index) rhythmHistory.push({travel:rhythmVisible.travel,boardContacts:rhythmVisible.boardContacts??0,goal:rhythmVisible.goal});
  const rhythmProjection=rhythmRules?projectRhythm({shots:rhythmHistory,travel:rhythmWindowTravel?.attemptId===attempt.id && rhythmWindowTravel.index===rhythmHistory.length ? rhythmWindowTravel.travel : rhythmHistory.at(-1)?.travel??0,minimumSeries:rhythmRules.minimumSeries,breakOnMiss:rhythmRules.breakOnMiss??false,...(rhythmRules.boardContactLimit ? {boardContactLimit:rhythmRules.boardContactLimit,currentBoardContacts:rhythmWindowTravel?.attemptId===attempt.id && rhythmWindowTravel.index===rhythmHistory.length ? rhythmWindowTravel.boardContacts??0 : rhythmHistory.at(-1)?.boardContacts??0} : {})}):null;
  const rhythmNotice=rhythmHistory.at(-1)?.goal && rhythmProjection!.currentSeries>0 ? (rhythmProjection!.currentSeries>1?`Серия ${rhythmProjection!.currentSeries}`:'Серия началась'):null;

  const isEndurance = attempt.rules.qualification_rules.type === 'survive_goal_windows';
  const marksmanshipTarget = marksmanshipRules?.targetPoints ?? null;
  const enduranceRules =
    attempt.rules.qualification_rules.type === 'survive_goal_windows'
      ? attempt.rules.qualification_rules
      : null;
  const showEnduranceTimer =
    isEndurance &&
    (isPeriodActive || (isIdle && enduranceEntranceAttemptId === attempt.id));
  const visibleEnduranceClock =
    activeEnduranceAttempt === null
      ? null
      : (enduranceClock ??
        deriveEnduranceClock(
          activeEnduranceAttempt,
          receivedAtPerformanceMs ?? performance.now(),
          performance.now(),
        ));
  const enduranceScoreboardModel:
    | ((counters: { goals: number; shots: number }) => GameScoreboardModel)
    | undefined =
    enduranceRules === null
      ? undefined
      : ({ goals: visibleGoals, shots: visibleShots }) => ({
          rows: [
            {
              id: 'summary',
              metrics: [
                { id: 'period', label: 'ПЕРИОД', value: `${periodNumber}/1` },
                {
                  id: 'goals',
                  label: 'ГОЛЫ',
                  value: String(visibleGoals),
                },
                {
                  id: 'shots',
                  label: 'БРОСКИ',
                  value: String(visibleShots),
                },
                {
                  id: 'total-time',
                  label: 'ВРЕМЯ',
                  value: formatCountdown(
                    visibleEnduranceClock?.totalRemainingMs ?? enduranceRules.activeTimeMs,
                  ),
                  tone: 'timer',
                },
              ],
            },
          ],
        });
  const marksmanshipScoreboardModel:
    | ((counters: { goals: number; shots: number; timer: string }) => GameScoreboardModel)
    | undefined =
    marksmanshipTarget === null
      ? undefined
      : ({ timer: visibleTimer }) => ({
          rows: [
            {
              id: 'summary',
              metrics: [
                {
                  id: 'period',
                  label: 'ПЕРИОД',
                  value: `${periodNumber}/${attempt.rules.total_periods}`,
                },
                { id: 'points', label: 'ОЧКИ', value: formatMarksmanshipPoints(attempt.total_points, marksmanshipRules!.scoring) },
                { id: 'target', label: 'НУЖНО', value: formatMarksmanshipPoints(marksmanshipTarget, marksmanshipRules!.scoring) },
                { id: 'time', label: 'ВРЕМЯ', value: visibleTimer, tone: 'timer' },
              ],
            },
          ],
        });

  return (
    <>
      {skiRuntime && <style>{`img[src*="ski-resort-slope.webp"] {top:-7.5%!important;height:107.5%!important;object-fit:fill!important;}`}</style>}
      <PlayView
        key={attempt.id}
        suppressedByModal={
          inventoryOpen || previewRequired || isBetweenPeriods || isBreak || isTerminal
        }
        showIceCar={isBreak || isTerminal}
        maintenanceMode={isBreak ? 'scrape' : 'flood'}
        onBack={() => setConfirmAbandon(true)}
        backLabel="К бонусным играм"
        active={isPeriodActive && (!rhythmRules || rhythmExpired!==attempt.id || rhythmAnimating)}
        holdSceneAfterResult={!!rhythmRules && (rhythmExpired===attempt.id || isTerminal)}
        seed={attempt.attempt_seed}
        goalieId={null}
        goalieConfig={goalieConfig}
        goalieOptions={goalieOptions}
        cosmeticAppearanceMode={attempt.rules.skill_code === 'challenge' ? 'none' : 'player-only'}
        preloadAssets={preloadAssets}
        periodNumber={periodNumber}
        periodsTotal={attempt.rules.total_periods}
        speedOverrides={speedOverrides}
        beachEnvironment={attempt.game_core_version >= 72 && attempt.rules.slug === 'challenge-beach'
          ? challengeEnvironment?.beach : undefined}
        iceFatigue={skater ? { skater } : undefined}
        duelCondition={skater ? (elapsed, _speeds, _reuse, ms) => classicCondition(skater, ms ?? elapsed) : challengeCondition}
        freezeShooterInFlight={!!skater}
        initialFlightRemainingMs={clockBasis.flightRemainingMs}
        shotResultPauseMs={skater?.resultMs}
        resultPauseStartsAt={clockBasis.resultPauseStartsAt}
        resultPauseEndsAt={clockBasis.resultPauseEndsAt}
        sceneTimeScale={skater ? () => {
          const now = currentMs();
          return now >= pauseStart && now < pauseEnd ? 0 : 1;
        } : undefined}
        cyberpunkEnvironment={cyberRules?{rules:cyberRules,taps:attempt.current_period_panel_events??[]}:undefined}
        scoreboardDimmed={Boolean(cyberRules && cyberUiNow?.scene.outage)}
        rinkUnderlay={cyberRules&&cyberUiNow?<CyberpunkEffects scene={cyberUiNow.scene} layer="ice"/>:undefined}
        shooterMotionTime={skater ? (_scene, _pauses, ms) => classicMotion(skater, ms).motion
          : attempt.rules.skill_code==='rhythm' ? (time,local)=>rhythmMotionTime({},time,speedOverrides.shooterFreq,[...(attempt.current_period_shot_pauses??[]),...local.filter(p=>!(attempt.current_period_shot_pauses??[]).some(a=>Math.abs(a.tapTime-p.tapTime)<.001))]) : cyberRules ? (time,local)=>{const r=cyberRuntimeRef.current!;r.time=time;r.pauses=[...(attempt.current_period_shot_pauses??[]),...local.filter(p=>!(attempt.current_period_shot_pauses??[]).some(a=>Math.abs(a.tapTime-p.tapTime)<.001))];return cyberpunkShooterMotion(challengeEnvironment!,time,speedOverrides.shooterFreq,r.pauses);} : skiRuntime ? (time,local)=>{skiRuntime.time=time;skiRuntime.pauses=skiPauses(local);return skiRuntime.sampler.player(time,skiRuntime.pauses).clock;} : useMotionClock ? motionSamplerRef.current!.sample : undefined}
        canStartAction={skater || cyberRules || challengeEnvironment?.beach?.interactive ? () => {
          if (skater && currentMs() < pauseEnd) return false;
          const state = useBonusGameStore.getState();
          return !state.inFlight && !state.needsReconcile && !state.pendingShot;
        } : undefined}
        courtMotionTime={skiRuntime ? (target,time)=>skiRuntime.sampler.court(target,time,skiRuntime.pauses) : challengeEnvironment?.beach?.interactive ? (target, time) =>
          beachWindClock(challengeEnvironment.beach!.interactive!.wind, target, time) : undefined}
        beachGust={challengeEnvironment?.beach?.interactive ? time =>
          activeWind(challengeEnvironment.beach!.interactive!.wind, time) : undefined}
        beachCleanupHint={Boolean(challengeEnvironment?.beach?.interactive) && !attempt.current_period_cleanup_events?.length}
        onBeachWaterTap={challengeEnvironment?.beach?.interactive ? (x, y, time) => {
          const puddle = sampleBeachPuddles(challengeEnvironment.beach!.puddles, time).reverse().find(p => p.active &&
            ((x - p.x) / p.radiusX) ** 2 + ((y - p.y) / p.radiusY) ** 2 <= 1);
          if (!puddle) return false;
          if (time < (attempt.current_period_cleanup_events?.at(-1)?.tapTime ?? -Infinity) + 180) return true;
          return useBonusGameStore.getState().cleanupPuddle({eventId: crypto.randomUUID(), period: periodNumber,
            puddleId: puddle.id, tapTime: time, expectedShots: attempt.current_period_shots_taken,
            expectedCleanups: attempt.current_period_cleanup_events?.length ?? 0});
        } : undefined}
        skidVisual={skiRuntime ? time=>{const e=skiVisualAt(skiRuntime.sampler.events(skiRuntime.pauses),time);return e?.target?{target:e.target,ageMs:time-e.startMs}:null;} : undefined}
        conditionNoticeOverride={!!skiRuntime || !!cyberRules}
        rinkOverlay={cyberRules&&cyberUiNow?<CyberpunkEffects scene={cyberUiNow.scene} layer="panel" busy={inFlight || needsReconcile || !!pendingShot} onTap={()=>{
 const r=cyberRuntimeRef.current!;const scene=sampleCyberpunkEnvironment(cyberRules,r.time,r.taps);if(!scene.activeStrip)return;
 void useBonusGameStore.getState().tapPanel({eventId:crypto.randomUUID(),stripEventId:scene.activeStrip.id,period:periodNumber,tapTime:r.time,expectedShots:attempt.current_period_shots_taken,expectedPanels:r.taps.length});
}}/>:skiRuntime ? <SkiSnowfall heavy={skiUi.heavy}/> : undefined}
        {...(skiRuntime ? {gameLayerStyle:{...LONG_COURT_GAME_LAYER_STYLE,transform:`matrix(1, ${SKI_ENTITY_SHEAR}, 0, 1, 0, 0)`,transformOrigin:'50% 50%'}} : {})}
        shotResolver={skiRules && skiRuntime ? ({input,goalieConfig,seed,shotIndex,stickEffects})=>resolveSkiCourtShot(input,goalieConfig,seed,shotIndex,skiRules,skiRuntime.pauses,stickEffects) : undefined}
        statusNotice={cyberRules?cyberUiNow?.notice:skiRuntime ? skiUi.notice??skiRuntime.sampler.player(0,[]).notice : challengeEnvironment?.baseModifiers?.label}
        statusNoticeTone={cyberRules?cyberUiNow?.tone:skiRuntime ? skiUi.tone : undefined}
        statusNoticeClassName="bonus-challenge-environment-notice"
        statusNoticeUnderScoreboard={!!cyberRules || !!skiRuntime || challengeEnvironment?.baseModifiers !== undefined}
        stickEffects={careerEffects ?? {
          ...STICK_NEUTRAL,
          shotZoneMultiplier: stickItem?.effects.shotZoneMultiplier ?? 1,
        }}
        goals={attempt.goals}
        shots={attempt.shots_taken}
        shotIndexBase={attempt.current_period_shots_taken}
        shotsTotal={terminalShotsTotal > 0 ? terminalShotsTotal : undefined}
        scoreboardNotice={
          isEndurance || isMarksmanship || rhythmRules
            ? undefined
            : qualificationProgress(attempt.rules.qualification_rules, {
                  goals: attempt.goals,
                  shots: attempt.shots_taken,
                  totalPoints: attempt.total_points,
                  currentStreak: attempt.current_goal_streak,
                  bestStreak: attempt.best_goal_streak,
              })
        }
        scoreboardModel={rhythmRules ? ({timer})=>({rows:[{id:'summary',metrics:[{id:'score',label:'СЧЁТ',value:String(rhythmProjection?.score??attempt.total_points)},{id:'target',label:'НУЖНО',value:String(rhythmRules.targetPoints)},{id:'series',label:'СЕРИЯ',value:`${rhythmProjection?.currentSeries??0}/${rhythmRules.minimumSeries}`},{id:'time',label:'ВРЕМЯ',value:timer,tone:'timer'}]}]}) : enduranceScoreboardModel ?? marksmanshipScoreboardModel}
        scoreboardAccessory={
          rhythmRules && rhythmNotice && !isTerminal && rhythmExpired!==attempt.id ? <FittedNotice fit role="status" className={`duel-stumble-notice initial-training-feedback-notice initial-training-feedback-notice--scoreboard${rhythmProjection!.currentSeries < rhythmRules.minimumSeries ? ' initial-training-feedback-notice--warning' : ''}`}>{rhythmNotice}</FittedNotice> : showEnduranceTimer ? (
            <EnduranceTimer windowMs={enduranceRules!.goalWindowMs} remainingMs={visibleEnduranceClock?.goalRemainingMs ?? enduranceRules!.goalWindowMs}
              tone={enduranceTimerTone(visibleEnduranceClock?.goalRemainingMs ?? enduranceRules!.goalWindowMs)} />
          ) : marksmanshipScoreParts?.length ? (
            <MarksmanshipScoreNotice parts={marksmanshipScoreParts} scoring={marksmanshipRules!.scoring} />
          ) : undefined
        }
        timer={isTerminal ? '00:00' : isIdle ? formatCountdown(idleTimerMs) : undefined}
        shotButtonLabel={
          needsReconcile
            ? 'ПРОВЕРЯЕМ...'
            : rhythmRules && rhythmExpired === attempt.id && !isTerminal
              ? 'ПОДВОДИМ ИТОГИ'
            : isTerminal
              ? 'ИГРА ЗАВЕРШЕНА'
              : isBreak
                ? 'ЛЁД ГОТОВИТСЯ'
                : isIdle
                  ? inFlight
                    ? 'НАЧИНАЕМ...'
                    : 'НАЧАТЬ'
                  : undefined
        }
        rinkCover={isIdle && !isBetweenPeriods && !previewRequired && !inventoryOpen && attempt.career ?
          <CareerSoloPanel skater={attempt.career}/> : null}
        primaryActionBlocked={needsReconcile || Boolean(challengeEnvironment?.beach?.interactive && inFlight && !pendingShot)}
        inactiveAction={
          isIdle && !isBetweenPeriods && !previewRequired ? requestStartPeriod : undefined
        }
        onInactiveActionStart={
          isEndurance ? () => setEnduranceEntranceAttemptId(attempt.id) : undefined
        }
        entranceBeforeInactiveAction={true}
        goalsOnlyWhileInactive={true}
        sessionStartedAt={attempt.period_started_at}
        serverNow={attempt.server_now}
        receivedAtPerformanceMs={receivedAtPerformanceMs ?? undefined}
        initialSceneElapsedMs={clockBasis.sceneElapsedMs}
        initialShooterElapsedMs={clockBasis.shooterElapsedMs}
        clockRebaseKey={clockRebaseKey}
        periodEndsAt={periodEndsAt}
        scoreboardEndsAt={scoreboardEndsAt}
        onSceneClock={rhythmRules ? (_scene, shooter) => {
          const phase = getSessionPhaseOffsets(attempt.attempt_seed).shooter;
          const { travel, boardContacts } = skater ? classicRhythmPosition(skater, shooter, phase) : {
            travel: shooter * rule.shooter_frequency * 2 / 1000,
            boardContacts: countRhythmBoardContacts(shooter, rule.shooter_frequency, phase),
          };
          const lastGoalContacts=rhythmHistory.filter(shot=>shot.goal).at(-1)?.boardContacts??0;
          const expired=rhythmRules.boardContactLimit ? boardContacts-lastGoalContacts>=rhythmRules.boardContactLimit : travel-rhythmProjection!.lastGoalTravel>2+1e-9;
          if (rhythmProjection!.currentSeries > 0 && expired) {
            setRhythmWindowTravel({attemptId:attempt.id,index:rhythmHistory.length,travel,boardContacts});
          }
        } : undefined}
        onTimerExpired={isPeriodActive && !isEndurance ? rhythmRules ? ()=>{if(rhythmExpired===attempt.id)return;setRhythmExpired(attempt.id);if(!rhythmAnimating) void refreshAttempt();} : refreshAttempt : undefined}
        optimisticAddShot={optimisticAddShot}
        submitShot={async ({ shotIndex, input, claimedResult }) => {
          if (input.shooterTapTime === undefined) return null;
          const result = await submitShot(
            {
              claimed_shot_index: shotIndex,
              input: {
                tapTime: input.tapTime,
                shooterTapTime: input.shooterTapTime,
                ...(input.puckSpeedPerMs !== undefined
                  ? { puckSpeedPerMs: input.puckSpeedPerMs }
                  : {}),
                ...(input.shooterFrequency !== undefined
                  ? { shooterFrequency: input.shooterFrequency }
                  : {}),
                ...(input.goalieFrequency !== undefined
                  ? { goalieFrequency: input.goalieFrequency }
                  : {}),
                ...(input.goalFrequency !== undefined
                  ? { goalFrequency: input.goalFrequency }
                  : {}),
              },
              claimed_result: claimedResult,
            },
            {
              deferApply: true,
              ...(isMarksmanship
                ? {
                    predictedMarksmanship:
                      predictedMarksmanshipRef.current?.shotIndex === shotIndex
                        ? predictedMarksmanshipRef.current.classification
                        : null,
                  }
                : {}),
            },
          );
          if (rhythmRules && rhythmPendingRef.current?.index === shotIndex && (!result || result.isCurrent?.() !== false)) {
            if (!result || result.attempt.current_period_shots_taken < shotIndex) {
              rhythmPendingRef.current = null;
              setRhythmVisible(null);
            } else if (result.serverResult !== claimedResult) {
              const confirmed = result.attempt.rhythm_shots?.[shotIndex - 1];
              rhythmPendingRef.current = confirmed ? {index:shotIndex,...confirmed} : null;
              setRhythmVisible(confirmed ? {attemptId:attempt.id,index:shotIndex,...confirmed} : null);
            }
          }
          if (!mountedRef.current) applyPendingShot();
          const resultPresentation =
            result && isMarksmanship
              ? marksmanshipResultPresentation({
                  serverResult: result.serverResult,
                  awardedPoints: result.awardedPoints,
                  difficultyCode: result.difficultyCode,
                  counterDirection: result.counterDirection,
                  scoreDetails: result.scoreDetails,
                  scoring: marksmanshipRules!.scoring,
                })
              : null;
          if (result && isMarksmanship && mountedRef.current && result.isCurrent?.() !== false) {
            const parts =
              result.serverResult === 'goal' && result.awardedPoints > 0
                ? resultPresentation?.breakdown ?? null
                : null;
            pendingMarksmanshipScoreRef.current = parts;
            if (parts?.length && marksmanshipResultVisibleRef.current) showMarksmanshipScore(parts);
          }
          return result
            ? {
                serverResult: result.serverResult,
                state: result.attempt,
                resultPresentation: isMarksmanship ? null : undefined,
                ...(result.isCurrent === undefined ? {} : { isCurrent: result.isCurrent }),
              }
            : null;
        }}
        onShotResolved={
          rhythmRules ? context=>{
            setRhythmAnimating(true);
            const motion = context.input.shooterMotionTime ?? context.input.shooterTapTime ?? 0;
            const hz = skater?.shooterHz ?? rule.shooter_frequency;
            rhythmPendingRef.current = {
              index: context.shotIndex, travel: motion * hz * 2 / 1000,
              boardContacts: countRhythmBoardContacts(motion, hz, getSessionPhaseOffsets(attempt.attempt_seed).shooter),
              goal: context.result.type === 'goal',
            };
            return {details:[]};
          } : isMarksmanship
            ? (context) => {
                const classification = classifyMarksmanshipShot({
                  shotInput: context.input,
                  ...(careerEffects ? { stickEffects: careerEffects } : {}),
                  goalie: context.goalieConfig,
                  seed: context.seed,
                  shotIndex: context.shotIndex,
                  phaseOffsets: context.phaseOffsets,
                  earliestTapTime: skater && attempt.career?.lastTapMs != null
                    ? attempt.career.lastTapMs + (PUCK_START.y - GOAL_OPENING.y) / skater.puck
                    : cyberRules ? Math.max(earliestMarksmanshipTapRef.current,cyberpunkEarliestTap(attempt.current_period_shot_pauses??[])) : earliestMarksmanshipTapRef.current,
                  shooterMotionAt: skater
                    ? time => classicMotion(skater, Math.max(0, time - context.input.tapTime + (context.input.shooterTapTime ?? context.input.tapTime))).motion
                    : cyberRules?time=>cyberpunkShooterMotion(challengeEnvironment!,time,speedOverrides.shooterFreq,cyberRuntimeRef.current?.pauses??[]):undefined,
                  courtCrossings:cyberRules?shot=>cyberpunkCrossings(shot,cyberRules,attempt.current_period_panel_events??[],context.phaseOffsets):undefined,
                  scoring: marksmanshipRules!.scoring,
                  previousGoals: marksmanshipGoalInputsRef.current,
                });
                predictedMarksmanshipRef.current = {
                  shotIndex: context.shotIndex,
                  classification,
                };
                earliestMarksmanshipTapRef.current =
                  context.input.tapTime +
                  (cyberRules && context.flightMs !== undefined ? context.flightMs : (PUCK_START.y - GOAL_OPENING.y) /
                    (context.input.puckSpeedPerMs ?? speedOverrides.puckSpeed));
                if (classification.result.type === 'goal') {
                  marksmanshipGoalInputsRef.current = [
                    ...marksmanshipGoalInputsRef.current,
                    {
                      tapTime: context.input.tapTime,
                      shooterTapTime: context.input.shooterTapTime ?? context.input.tapTime,
                    },
                  ];
                }
                return null;
              }
            : undefined
        }
        resultCopy={isMarksmanship ? { goal: 'ГОЛ', save: 'СЭЙВ', miss: 'МИМО' } : undefined}
        onResultVisibilityChange={(visible) => {
          if(rhythmRules) {
            if(visible && rhythmPendingRef.current) {if(rhythmPendingRef.current.goal)sound('series',.33);setRhythmVisible({attemptId:attempt.id,...rhythmPendingRef.current});}
            if(!visible){setRhythmAnimating(false);if(rhythmExpired===attempt.id)void refreshAttempt();}
          }
          if (isEndurance && isPeriodActive) handleEnduranceResultVisibility(visible);
          if (!isMarksmanship) return;
          marksmanshipResultVisibleRef.current = visible;
          if (visible && pendingMarksmanshipScoreRef.current?.length) {
            showMarksmanshipScore(pendingMarksmanshipScoreRef.current);
          }
          if (!visible) pendingMarksmanshipScoreRef.current = null;
        }}
        applyState={() => undefined}
        applyResolvedState={(next) => applyPendingShot(next)}
        overlayControls={
          needsReconcile ? (
            <BonusReconcileOverlay loading={loading} onRetry={() => void reconcileAttempt()} />
          ) : isIdle && errorCode === 'bonus_daily_attempt_limit' && error ? (
            <div className="bonus-game-reconcile" role="alert">
              <span>{error}</span>
            </div>
          ) : undefined
        }
        longCourtBackground={arenaArtworkUrl}
        rinkBorderRadius={28}
      />

      {terminalKind ? (
        <BonusResult
          kind={terminalKind}
          attempt={attempt}
          onCatalog={leavePlaySurface}
          onRetry={() => void retryAttempt()}
          retrying={isRetrying}
          {...(lastEnduranceElapsedMsRef.current === undefined
            ? {}
            : { survivedTimeMs: lastEnduranceElapsedMsRef.current })}
        />
      ) : null}

      {isBreak ? (
        <BonusBreak
          attempt={attempt}
          receivedAtPerformanceMs={receivedAtPerformanceMs}
          onElapsed={refreshAttempt}
        />
      ) : null}

      {isBetweenPeriods && !previewRequired ? (
        <BonusBreakReady attempt={attempt} busy={inFlight} onStart={requestStartPeriod} />
      ) : null}

      {inventoryOpen && !previewRequired && !isBreak && !isTerminal ? (
        <BonusInventoryPicker
          selection={inventorySelection}
          onChange={setInventorySelection}
          onCancel={() => setInventoryOpen(false)}
          onStart={handleStartPeriod}
          busy={inFlight}
        />
      ) : null}

      {confirmAbandon && !isBreak && !isTerminal ? (
        <AccessibleModal
          title="Выйти из бонусной игры?"
          copy="При выходе текущая попытка завершится, а прогресс потеряется."
          closeBlocked={isConfirmingAbandon}
          onClose={() => setConfirmAbandon(false)}
        >
          {error && !errorHandledByAmateurToast ? (
            <p role="alert" className="bonus-game-abandon-error">
              {error}
            </p>
          ) : null}
          <div className="modal-actions">
            <button
              type="button"
              className="btn btn--ghost"
              disabled={isConfirmingAbandon}
              onClick={() => setConfirmAbandon(false)}
            >
              Остаться
            </button>
            <button
              type="button"
              className="modal-primary btn btn--cta"
              disabled={isConfirmingAbandon}
              onClick={() => void confirmAndAbandon()}
            >
              {isConfirmingAbandon ? 'Выходим…' : 'Выйти'}
            </button>
          </div>
        </AccessibleModal>
      ) : null}
    </>
  );
}
