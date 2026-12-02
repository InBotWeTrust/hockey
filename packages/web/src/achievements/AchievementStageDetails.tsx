import { formatAchievementProgress } from './formatProgress.js';
import { highestCompletedLevel } from './progressSummary.js';

interface AchievementStage {
  current: number;
  total: number;
  requirement: string;
  progressValue: number;
  targetValue: number;
  history: Array<{ stageNumber: number }>;
}

function completedLevelCount(
  stage: AchievementStage,
  status: 'locked' | 'completed_unclaimed' | 'claimed' | undefined,
): number {
  return status === 'claimed' && stage.current >= stage.total
    ? stage.total
    : highestCompletedLevel({ stage, ...(status === undefined ? {} : { status }) });
}

export function AchievementLevelBadge({
  stage,
  status,
}: {
  stage: AchievementStage;
  status: 'locked' | 'completed_unclaimed' | 'claimed' | undefined;
}): JSX.Element | null {
  if (stage.total <= 1) return null;
  return (
    <span className="achievement-details-modal__level">
      Текущий уровень — {completedLevelCount(stage, status)}/{stage.total}
    </span>
  );
}

export function AchievementStageDetails({
  stage,
}: {
  stage: AchievementStage;
  status: 'locked' | 'completed_unclaimed' | 'claimed' | undefined;
}): JSX.Element {
  const singleTask = stage.total <= 1;
  const progressPercent =
    stage.targetValue > 0
      ? Math.min(100, Math.max(0, (stage.progressValue / stage.targetValue) * 100))
      : 0;

  return (
    <div className="achievement-stage-details">
      <div className="achievement-stage-details__current">
        <strong>{singleTask ? 'Задание' : `Задание для уровня ${stage.current}`}</strong>
        <span>{stage.requirement}</span>
      </div>

      {!singleTask && stage.targetValue > 0 && (
        <div
          className="achievement-card__stage-progress"
          role="progressbar"
          aria-label="Прогресс текущего уровня"
          aria-valuemin={0}
          aria-valuenow={stage.progressValue}
          aria-valuemax={stage.targetValue}
        >
          <div
            className="achievement-card__stage-progress-fill"
            style={{ width: `${progressPercent}%` }}
          />
          <strong>
            {formatAchievementProgress(stage.progressValue)} / {formatAchievementProgress(stage.targetValue)}
          </strong>
        </div>
      )}
    </div>
  );
}
