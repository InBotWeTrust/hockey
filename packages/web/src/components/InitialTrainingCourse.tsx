import {useFunnelObservation} from '../analytics/noviceFunnel.js';
import { useState } from 'react';
import { AppToast } from './AppToast.js';
import { Check, ChevronRight, Star, TrendingUp } from 'lucide-react';
import { rewardColor } from '../app/rewardColors.js';
import type {
  InitialTrainingCatalogResponse,
  InitialTrainingExercise,
  InitialTrainingExerciseKey,
  InitialTrainingFeedbackCode,
} from '../api/initialTraining.js';
import { advancedTrainingVisible } from './venueScenes.js';
import { AdvancedTrainingHubCard } from './AdvancedTrainingCourse.js';

const exerciseSkill: Record<InitialTrainingExerciseKey, string> = {
  'first-shot': 'Точность',
  'three-positions': 'Позиция',
  'follow-the-goal': 'Фокус',
  'moving-goal': 'Позиция',
  'find-the-gap': 'Вратарь',
  'pressure-window': 'Чередование',
  'game-pace': 'Игра',
};

export const INITIAL_TRAINING_HUB_ARTWORK = [
  '/sprites/initial-training-course-cover.webp',
  ...(advancedTrainingVisible() ? ['/sprites/advanced-training-course-cover.webp'] : []),
  '/modes/training-evening.webp',
] as const;

export function preloadInitialTrainingHubArtwork(): void {
  if (typeof Image === 'undefined') return;
  for (const src of INITIAL_TRAINING_HUB_ARTWORK) {
    const image = new Image();
    image.src = src;
  }
}

export const INITIAL_TRAINING_HUB_LOADING_CATALOG: InitialTrainingCatalogResponse = {
  enabled: true,
  completed_count: 0,
  beginner_training_completed: false,
  total_count: 7,
  open_training_unlocked: false,
  open_training_unlock_source: null,
  gameplay_lock: null,
  exercises: [],
  advanced_training: {
    enabled: true,
    access: {
      amateur_completed: false,
      beginner_training_completed: false,
      unlocked: false,
    },
    completed_count: 0,
    total_count: 8,
    exercises: [],
  },
};

export function initialTrainingFeedbackCopy(
  code: InitialTrainingFeedbackCode,
  requiredZone?: 'right' | 'left' | 'center' | null,
): string {
  if (code === 'goal_wrong_zone' || code === 'shot_wrong_zone') {
    const side = requiredZone === 'left' ? 'слева' : requiredZone === 'center' ? 'по центру' : 'справа';
    return code === 'goal_wrong_zone'
      ? `Гол не засчитан: сейчас нужно бросать ${side}.`
      : `Бросок не в нужной зоне – бросай ${side}.`;
  }
  if (code === 'miss_left') return 'Возьми чуть правее';
  if (code === 'miss_right') return 'Возьми чуть левее';
  if (code === 'goalie_blocked') return 'Этот угол перекрыл вратарь.\nДождись свободной стороны.';
  return 'Точный тайминг – продолжай в том же ритме!';
}

export function InitialTrainingHub({
  onGoalie,
  catalog,
  onOpenCourse,
  onOpenTraining,
  onOpenAdvanced,
  loading = false,
}: {
  catalog: InitialTrainingCatalogResponse;
  onGoalie?: (() => void) | undefined;
  onOpenCourse: () => void;
  onOpenTraining: () => void;
  onOpenAdvanced: () => void;
  loading?: boolean;
}): JSX.Element {
  const advanced = catalog.advanced_training;
  const exercisesEnabled = import.meta.env.DEV || import.meta.env.VITE_TRAINING_EXERCISES_ENABLED === true;
  const [developmentToast,setDevelopmentToast] = useState(false);
  const openExercise = (action:()=>void) => { if (!exercisesEnabled) {setDevelopmentToast(true);return;} action(); };
  return (
    <div className="initial-training-hub">
      {developmentToast && <AppToast message="В разработке" onDismiss={()=>setDevelopmentToast(false)}/>}
      <button
        type="button"
        className="section-card-surface amateur-hub-card initial-training-mode-card"
        aria-disabled={loading}
        onClick={() => {
          if (!loading) openExercise(onOpenCourse);
        }}
        aria-label={`Начальный уровень, пройдено ${catalog.completed_count} из ${catalog.total_count} упражнений`}
      >
        <span className="amateur-hub-card__art" aria-hidden="true">
          <img src="/sprites/initial-training-course-cover.webp" alt="" draggable={false} />
        </span>
        <span className="amateur-hub-card__copy">
          <strong>Начальный уровень</strong>
          <span>
            {loading
              ? 'Загрузка прогресса…'
              : `${catalog.completed_count} из ${catalog.total_count} упражнений`}
          </span>
        </span>
        <ChevronRight className="card-chevron" size={20} strokeWidth={2.7} aria-hidden="true" />
      </button>

      {onGoalie && <button type="button" className="section-card-surface amateur-hub-card initial-training-mode-card"
        onClick={onGoalie} disabled={loading}>
        <span className="amateur-hub-card__art" aria-hidden="true">
          <img src="/modes/amateur-game.webp" alt="" draggable={false} />
        </span>
        <span className="amateur-hub-card__copy">
          <strong>Тренировка вратаря</strong><span>Реакция, защита и выносливость</span>
        </span>
        <ChevronRight className="card-chevron" size={20} strokeWidth={2.7} aria-hidden="true" />
      </button>}

      {advancedTrainingVisible() && <AdvancedTrainingHubCard
        completedCount={advanced.completed_count}
        totalCount={advanced.total_count}
        unlocked={!loading && advanced.enabled && advanced.access.unlocked}
        access={advanced.access}
        onOpen={()=>openExercise(onOpenAdvanced)}
        inDevelopment={!exercisesEnabled}
        loading={loading}
      />}

      <button
        type="button"
        className="section-card-surface amateur-hub-card initial-training-mode-card initial-training-mode-card--open"
        disabled={!loading && !catalog.open_training_unlocked}
        aria-disabled={loading || !catalog.open_training_unlocked}
        onClick={() => {
          if (!loading && catalog.open_training_unlocked) onOpenTraining();
        }}
        aria-label="Открытая тренировка"
      >
        <span className="amateur-hub-card__art" aria-hidden="true">
          <img src="/modes/training-evening.webp" alt="" draggable={false} />
        </span>
        <span className="amateur-hub-card__copy">
          <strong>Открытая тренировка</strong>
          <span>
            {loading
              ? 'Загрузка доступа…'
              : catalog.open_training_unlocked
              ? 'Свободный режим и история тренировок'
              : `Откроется после ${catalog.total_count} упражнений`}
          </span>
        </span>
        <ChevronRight className="card-chevron" size={20} strokeWidth={2.7} aria-hidden="true" />
      </button>
    </div>
  );
}

function ExercisePreview({ exercise }: { exercise: InitialTrainingExercise }): JSX.Element {
  return (
    <>
      <img
        className="initial-training-preview__court"
        src="/sprites/initial-training-course-cover.webp"
        alt="Дворовая сцена упражнения"
        draggable={false}
      />
      <span className="initial-training-preview__number" aria-label={`Упражнение ${exercise.position}`}>
        {exercise.position}
      </span>
    </>
  );
}

export function InitialTrainingCatalog({
  catalog,
  onStart,
}: {
  catalog: InitialTrainingCatalogResponse;
  onStart: (key: InitialTrainingExerciseKey) => void;
}): JSX.Element {
  useFunnelObservation('novice_course_opened');
  const progressPercent =
    catalog.total_count > 0 ? (catalog.completed_count / catalog.total_count) * 100 : 0;

  const renderExercise = (exercise: InitialTrainingExercise) => {
    const locked = !catalog.enabled || exercise.state === 'locked';
    const completed = exercise.state === 'completed';
    const statusClass = completed
      ? 'training-exercise-card__stage--complete'
      : locked
        ? 'training-exercise-card__stage--locked'
        : 'training-exercise-card__stage--available';
    const statusText = completed ? 'Пройдено' : locked ? 'Закрыто' : 'Не пройдено';
    return (
      <article
        key={exercise.key}
        className="achievement-card achievement-card--list"
        aria-label={`Упражнение ${exercise.position}: ${exercise.title}`}
      >
        <button
          type="button"
          className="achievement-card__open"
          disabled={locked}
          aria-label={`${locked ? 'Недоступно' : completed ? 'Повторить' : 'Начать'}: ${exercise.title}`}
          onClick={() => onStart(exercise.key)}
        >
          <div className="achievement-card__thumbnail initial-training-preview">
            <ExercisePreview exercise={exercise} />
            {completed ? (
              <span
                className="achievement-card__status achievement-card__status--claimed initial-training-exercise-card__completion"
                aria-label="Упражнение пройдено"
              >
                <Check size={12} strokeWidth={3} aria-hidden="true" />
              </span>
            ) : null}
          </div>
          <div className="achievement-card__body">
            <div className="achievement-card__heading">
              <strong className="achievement-card__title" title={exercise.title}>
                {exercise.title}
              </strong>
              <span
                className={`achievement-card__stage initial-training-exercise-card__stage ${statusClass}`}
              >
                {statusText}
              </span>
            </div>
            <span
              className={`achievement-card__rewards achievement-card__rewards--inline${
                completed ? ' initial-training-exercise-card__rewards--claimed' : ''
              }`}
              data-testid="initial-training-reward-slot"
              aria-label={
                completed
                  ? 'Награда получена'
                  : `Награда: ${exercise.rewardStars} звезда и ${exercise.rewardExperience} опыт`
              }
            >
              <span style={completed ? undefined : { color: rewardColor('star') }}>
                <Star size={12} fill="currentColor" data-testid="initial-training-reward-star" aria-hidden="true" />
                {exercise.rewardStars}
              </span>
              <span style={completed ? undefined : { color: rewardColor('experience') }}>
                <TrendingUp size={12} data-testid="initial-training-reward-experience" aria-hidden="true" />
                {exercise.rewardExperience}
              </span>
            </span>
            <div className="initial-training-exercise-card__meta">
              <span className="initial-training-exercise-card__skill">{exerciseSkill[exercise.key]}</span>
              <span aria-hidden="true">·</span>
              <span>Цель: {exercise.targetGoals} забитых шайб</span>
            </div>
          </div>
        </button>
      </article>
    );
  };

  return (
    <div className="initial-training-catalog">
      {!catalog.enabled && (
        <div role="status" className="section-card-surface initial-training-notice">
          Начальное обучение временно недоступно
        </div>
      )}
      <section className="initial-training-course-summary" aria-labelledby="initial-training-progress-title">
        <h2 id="initial-training-progress-title" className="section-label section-label--page">
          Прогресс
        </h2>
        <div
          className="initial-training-course-progress"
          role="progressbar"
          aria-label="Прогресс начального обучения"
          aria-valuemin={0}
          aria-valuenow={catalog.completed_count}
          aria-valuemax={catalog.total_count}
        >
          <span style={{ width: `${progressPercent}%` }} />
          <strong>{catalog.completed_count} / {catalog.total_count}</strong>
        </div>
      </section>
      <div className="section-label section-label--page">Упражнения</div>
      <div className="initial-training-exercise-list">
        {catalog.exercises.map(renderExercise)}
      </div>
    </div>
  );
}
