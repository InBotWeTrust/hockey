import { CircleDollarSign, Star, TrendingUp, Ticket } from 'lucide-react';
import { rewardColor, type RewardTone } from '../app/rewardColors.js';
import { AchievementLevelBadge, AchievementStageDetails } from './AchievementStageDetails.js';
import type { ProfileAchievement } from '../screens/profileTypes.js';

type DetailsAchievement = Pick<
  ProfileAchievement,
  | 'title'
  | 'photoUrl'
  | 'description'
  | 'requirement'
  | 'stage'
  | 'status'
  | 'rewardCurrency'
  | 'rewardStars'
  | 'rewardExperience'
> & { rewardTokens?: number };

export function AchievementDetailsContent({
  achievement,
}: {
  achievement: DetailsAchievement;
}): JSX.Element {
  return (
    <>
      <div className="achievement-details-modal__content">
        <div className="achievement-details-modal__artwork">
          <img
            className="achievement-details-modal__image"
            src={achievement.photoUrl}
            alt={achievement.title}
          />
          {achievement.stage && (
            <AchievementLevelBadge stage={achievement.stage} status={achievement.status} />
          )}
        </div>
        <p className="achievement-details-modal__description">{achievement.description}</p>
      </div>
      {achievement.stage ? (
        <AchievementStageDetails stage={achievement.stage} status={achievement.status} />
      ) : (
        <div className="achievement-stage-details">
          <div className="achievement-stage-details__current">
            <strong>Задание</strong>
            <span>{achievement.requirement}</span>
          </div>
        </div>
      )}
      <div
        aria-label="Награда"
        style={{ marginTop: 14, display: 'flex', gap: 8, flexWrap: 'wrap' }}
      >
        <RewardChip
          icon={<CircleDollarSign size={13} />}
          value={achievement.rewardCurrency ?? 0}
          tone="coin"
        />
        <RewardChip
          icon={<Star size={13} fill="currentColor" />}
          value={achievement.rewardStars ?? 0}
          tone="star"
        />
        <RewardChip
          icon={<TrendingUp size={13} />}
          value={achievement.rewardExperience ?? 0}
          tone="experience"
        />
        <RewardChip
          icon={<Ticket size={13} />}
          value={achievement.rewardTokens ?? 0}
          tone="token"
        />
      </div>
    </>
  );
}

function RewardChip({
  icon,
  value,
  tone,
}: {
  icon: JSX.Element;
  value: number;
  tone: RewardTone;
}): JSX.Element | null {
  if (value <= 0) return null;
  return (
    <span
      className="pill"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 5,
        padding: '6px 9px',
        fontSize: 11,
        fontWeight: 900,
        color: rewardColor(tone),
      }}
    >
      {icon}
      {value}
    </span>
  );
}
