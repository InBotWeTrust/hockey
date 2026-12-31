import { TrainingReward } from '../screens/TrainingReward.js';
import {useFunnelObservation} from '../analytics/noviceFunnel.js';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Star, TrendingUp } from 'lucide-react';
import {
  resolvePerspectiveCourtEmptyGoalShot,
  resolvePerspectiveCourtShot,
  type ShotResult,
} from '@hockey/game-core';
import {
  startInitialTrainingExercise,
  submitInitialTrainingShot,
  type InitialTrainingExerciseKey,
  type InitialTrainingFeedbackCode,
  type InitialTrainingRun,
  type InitialTrainingShotState,
} from '../api/initialTraining.js';
import {
  PlayView,
  TRAINING_AMATEUR_GOALIE_OPTIONS,
  TRAINING_COURSE_GOAL_OPTIONS,
  TRAINING_STREET_PLAYER_OPTIONS,
  type PlayShotResolver,
} from '../game/PlayView.js';
import { TRAINING_LONG_COURT_BACKGROUND } from '../game/trainingNewCourt.js';
import { rewardColor } from '../app/rewardColors.js';
import { AccessibleModal } from './AccessibleModal.js';
import { initialTrainingFeedbackCopy } from './InitialTrainingCourse.js';

function exerciseGoalDisplay(run: InitialTrainingRun): { label: string; value: string } {
  const zone = run.required_zone;
  if (zone === null) return { label: 'ЦЕЛЬ', value: `${run.goals}/${run.target_goals}` };
  const label = zone === 'right' ? 'СПРАВА' : zone === 'left' ? 'СЛЕВА' : 'ЦЕНТР';
  if (run.exercise.key === 'moving-goal' || run.exercise.key === 'find-the-gap') {
    const goalsPerZone = run.target_goals / 3;
    return { label, value: `${run.goals % goalsPerZone}/${goalsPerZone}` };
  }
  return { label, value: `${run.goals}/${run.target_goals}` };
}

function exerciseBriefingGoal(key: InitialTrainingExerciseKey, targetGoals: number): string {
  if (key === 'moving-goal' || key === 'find-the-gap') {
    return `Цель: по ${targetGoals / 3} гола справа, слева и по центру — в этом порядке`;
  }
  if (key === 'pressure-window' || key === 'game-pace') {
    return `Цель: ${targetGoals / 2} пары голов справа и слева, чередуя стороны`;
  }
  return `Цель: забить ${targetGoals} голов`;
}

export function resolveInitialTrainingClientShot(
  hasGoalie: boolean,
  context: Parameters<PlayShotResolver>[0],
): ShotResult {
  if (!hasGoalie) {
    return resolvePerspectiveCourtEmptyGoalShot(
      context.input,
      context.goalieConfig,
      context.phaseOffsets,
    );
  }
  return resolvePerspectiveCourtShot(
    context.input,
    context.goalieConfig,
    context.seed,
    context.shotIndex,
    context.stickEffects,
    context.phaseOffsets,
  );
}

function LessonRewards({ units, base, preview = false }: {
  units: number[];
  base: number[] | undefined;
  preview?: boolean;
}) {
  if (!base) return null;
  return (
    <TrainingReward
      title={preview ? 'Награда за тренировку' : 'Получено за тренировку'}
      preview={preview}
      rows={['Сила броска', 'Скорость', 'Выносливость'].map((name, i) => ({
        name, gain: units[i] ?? 0, units: base[i],
      }))}
    />
  );
}

export function InitialTrainingResult({
  gains,
  base,
  exercisePosition,
  reward,
  onNext,
  onCourse,
  onOpenTraining,
}: {
  exercisePosition: number;
  gains?: number[] | undefined;
  base?: number[] | undefined;
  reward: { stars: number; experience: number } | null;
  onNext: () => void;
  onCourse: () => void;
  onOpenTraining: () => void;
}): JSX.Element {
  const isFinal = exercisePosition === 7;
  return (
    <div className="modal-backdrop initial-training-result-backdrop">
      <section
        role="dialog"
        aria-modal="true"
        aria-label="Упражнение завершено"
        className="modal-card duel-result-card initial-training-result"
      >
        <div className="section-label" style={{ margin: 0, padding: 0 }}>
          Результат
        </div>
        <h2 className="modal-title">Упражнение завершено</h2>
        {gains && <LessonRewards units={gains} base={base} />}
        {reward ? (
          <div className="initial-training-result__rewards" aria-label="Полученная награда">
            <span aria-label={`Звёзды: +${reward.stars}`} style={{ color: rewardColor('star') }}>
              <Star data-testid="initial-training-result-star" fill="currentColor" aria-hidden="true" />
              +{reward.stars}
            </span>
            <span aria-label={`Опыт: +${reward.experience}`} style={{ color: rewardColor('experience') }}>
              <TrendingUp data-testid="initial-training-result-experience" aria-hidden="true" />
              +{reward.experience}
            </span>
          </div>
        ) : (
          <p className="modal-copy">Повтор завершён без награды</p>
        )}
        <div className="modal-actions">
          <button type="button" className="modal-primary btn btn--cta" onClick={isFinal ? onOpenTraining : onNext}>
            {isFinal ? 'В открытую тренировку' : 'Следующий уровень'}
          </button>
          <button type="button" className="btn btn--ghost" onClick={onCourse}>
            К упражнениям
          </button>
        </div>
      </section>
    </div>
  );
}

export function InitialTrainingPlay({
  exerciseKey,
  onBack,
  onNext,
  onCourse,
  onOpenTraining,
  onCatalogRefresh,
}: {
  exerciseKey: InitialTrainingExerciseKey;
  onBack: () => void;
  onNext: () => void;
  onCourse: () => void;
  onOpenTraining: () => void;
  onCatalogRefresh: (completedKey: InitialTrainingExerciseKey) => void;
}): JSX.Element {
  useFunnelObservation('novice_course_opened');
  const [run, setRun] = useState<InitialTrainingRun | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<InitialTrainingFeedbackCode | null>(null);
  const [completion, setCompletion] = useState<{
    reward: { stars: number; experience: number } | null;
  } | null>(null);
  const [gains, setGains] = useState<number[]>();
  const [showPartial, setShowPartial] = useState(false);
  const [showBriefing, setShowBriefing] = useState(true);
  const [showResult, setShowResult] = useState(false);
  const completionRef = useRef(completion);
  completionRef.current = completion;
  const resultAnimationCompleteRef = useRef(false);
  const feedbackTimerRef = useRef<number | null>(null);
  const startRequestRef = useRef<{
    exerciseKey: InitialTrainingExerciseKey;
    request: ReturnType<typeof startInitialTrainingExercise>;
  } | null>(null);

  const clearFeedback = useCallback(() => {
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
      feedbackTimerRef.current = null;
    }
    setFeedback(null);
  }, []);

  useEffect(
    () => () => {
      if (feedbackTimerRef.current !== null) window.clearTimeout(feedbackTimerRef.current);
    },
    [],
  );

  useEffect(() => {
    let active = true;
    setRun(null);
    setError(null);
    clearFeedback();
    setCompletion(null);
    setGains(undefined);
    setShowPartial(false);
    setShowBriefing(true);
    setShowResult(false);
    if (startRequestRef.current?.exerciseKey !== exerciseKey) {
      startRequestRef.current = {
        exerciseKey,
        request: startInitialTrainingExercise(exerciseKey),
      };
    }
    void startRequestRef.current.request
      .then((next) => {
        if (active) setRun(next);
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : 'Не удалось начать упражнение');
      });
    return () => {
      active = false;
    };
  }, [clearFeedback, exerciseKey]);

  const speedOverrides = useMemo(() => {
    if (!run) return undefined;
    return {
      shooterFreq: run.scene.speeds.shooter_frequency,
      goalieFreq: run.scene.speeds.goalie_frequency,
      goalFreq: run.scene.speeds.goal_frequency,
      puckSpeed: run.scene.speeds.puck_speed_per_ms,
    };
  }, [run]);

  const optimisticAddShot = useCallback((claimed: ShotResult['type']) => {
    resultAnimationCompleteRef.current = false;
    setRun((current) =>
      current
        ? {
            ...current,
            shots_taken: current.shots_taken + 1,
            goals: current.goals + (claimed === 'goal' && current.required_zone === null ? 1 : 0),
          }
        : current,
    );
  }, []);

  const applyShotState = useCallback((next: InitialTrainingShotState) => {
    setRun((current) =>
      current
        ? {
            ...current,
            shots_taken: next.shots_taken,
            goals: next.goals,
            target_goals: next.target_goals,
            required_zone: next.required_zone,
            scene: next.scene,
          }
        : current,
    );
  }, []);

  const submitShot = useCallback(
    async ({
      shotIndex,
      input,
      claimedResult,
    }: {
      shotIndex: number;
      input: Parameters<typeof submitInitialTrainingShot>[1]['input'];
      claimedResult: ShotResult['type'];
    }) => {
      if (!run) return null;
      try {
        const response = await submitInitialTrainingShot(exerciseKey, {
          run_id: run.run_id,
          shot_index: shotIndex,
          input,
          claimed_result: claimedResult,
        });
        clearFeedback();
        const earned = response.skill_gains;
        if (earned?.some(Boolean)) setGains(current => earned.map((n,i)=>n+(current?.[i]??0)));
        setFeedback(response.feedback_code);
        feedbackTimerRef.current = window.setTimeout(() => {
          feedbackTimerRef.current = null;
          setFeedback(null);
        }, 3_500);
        if (response.completed) {
          const nextCompletion = { reward: response.reward_granted };
          completionRef.current = nextCompletion;
          setCompletion(nextCompletion);
          onCatalogRefresh(exerciseKey);
          if (resultAnimationCompleteRef.current) setShowResult(true);
        }
        return {
          serverResult: response.server_result,
          state: response.state,
          isCurrent: () => true,
        };
      } catch (cause) {
        setRun((current) =>
          current
            ? {
                ...current,
                shots_taken: Math.max(0, current.shots_taken - 1),
                goals: Math.max(0, current.goals - (claimedResult === 'goal' && current.required_zone === null ? 1 : 0)),
              }
            : current,
        );
        setError(cause instanceof Error ? cause.message : 'Не удалось проверить бросок');
        return null;
      }
    },
    [clearFeedback, exerciseKey, onCatalogRefresh, run],
  );

  if (error && !run) {
    return (
      <main className="screen initial-training-play-state" role="alert">
        <strong>Упражнение не запустилось</strong>
        <span>{error}</span>
        <button type="button" className="btn btn--ghost" onClick={onCourse}>К упражнениям</button>
      </main>
    );
  }
  if (!run || !speedOverrides) {
    return <main className="screen initial-training-play-state">Готовим дворовую площадку…</main>;
  }

  const shotResolver: PlayShotResolver = (context) =>
    resolveInitialTrainingClientShot(run.scene.has_goalie, context);
  const goalDisplay = exerciseGoalDisplay(run);

  return (
    <>
      <PlayView<InitialTrainingShotState>
        suppressedByModal={showBriefing || showResult || showPartial}
        showIceCar={false}
        onBack={() => gains && !completion ? setShowPartial(true) : onBack()}
        active={!showBriefing && !showResult && !showPartial}
        seed={run.seed}
        goalieId={run.scene.goalie_id}
        goalieConfig={run.scene.goalie_config}
        periodNumber={1}
        periodLabel="УПРАЖНЕНИЕ"
        scoreboardPeriodNumber={run.exercise.position}
        scoreboardPeriodsTotal={7}
        speedOverrides={speedOverrides}
        sessionStartedAt={run.started_at}
        serverNow={run.server_now}
        goals={run.goals}
        shots={run.shots_taken}
        timer={goalDisplay.value}
        timerLabel={goalDisplay.label}
        backLabel="К упражнениям"
        optimisticAddShot={optimisticAddShot}
        submitShot={submitShot}
        applyState={applyShotState}
        longCourtBackground={TRAINING_LONG_COURT_BACKGROUND}
        playerOptions={TRAINING_STREET_PLAYER_OPTIONS}
        goalOptions={TRAINING_COURSE_GOAL_OPTIONS}
        goalieOptions={TRAINING_AMATEUR_GOALIE_OPTIONS}
        cosmeticAppearanceMode="training"
        hideGoalie={!run.scene.has_goalie}
        shotResolver={shotResolver}
        resultCopy={{
          goal: 'ГОЛ',
          save: 'СЭЙВ',
          miss: 'МИМО',
        }}
        statusNotice={feedback ? initialTrainingFeedbackCopy(feedback, run.required_zone) : error}
        statusNoticeTone={feedback && feedback !== 'goal_timing' ? 'error' : error ? 'error' : 'success'}
        statusNoticeDelayMs={500}
        statusNoticeUnderScoreboard
        onResultComplete={() => {
          resultAnimationCompleteRef.current = true;
          if (completionRef.current) setShowResult(true);
        }}
      />
      <AccessibleModal
        open={showBriefing}
        title={run.exercise.title}
        onRequestClose={onCourse}
        cardClassName="bonus-game-preview-modal initial-training-briefing-modal"
      >
        <p className="modal-copy bonus-game-preview-modal__story">{run.exercise.description}</p>
        <p className="bonus-game-preview-modal__condition">
          {exerciseBriefingGoal(run.exercise.key, run.target_goals)}
        </p>
        {run.skill_rewards && <LessonRewards units={run.skill_rewards} base={run.skill_units} preview />}
        <div className="modal-actions">
          <button type="button" className="modal-primary btn btn--cta" onClick={() => setShowBriefing(false)}>
            Начать
          </button>
        </div>
      </AccessibleModal>
      {showPartial && gains && !completion && <AccessibleModal title="Прогресс сохранён" onClose={onCourse}>
        <p className="modal-copy">Зачтено голов · {run.goals} из {run.target_goals}</p>
        <LessonRewards units={gains} base={run.skill_units} />
        <div className="modal-actions"><button type="button" className="btn btn--cta" onClick={onCourse}>К упражнениям</button></div>
      </AccessibleModal>}
      {showResult && completion && (
        <InitialTrainingResult
          gains={gains}
          base={run.skill_units}
          exercisePosition={run.exercise.position}
          reward={completion.reward}
          onNext={onNext}
          onCourse={onCourse}
          onOpenTraining={onOpenTraining}
        />
      )}
    </>
  );
}
