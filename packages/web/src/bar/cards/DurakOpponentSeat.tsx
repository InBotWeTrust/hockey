import type { ReactNode } from 'react';
import { UserAvatar } from '../../chat/components/UserAvatar.js';
import { CardPlayerName } from './FittedMenuLabel.js';

export function DurakOpponentSeat({
  reaction,
  onStats,
  name,
  avatarUrl,
  count,
  active,
  defender = false,
  status,
  description,
  avatarSize = 36,
  showCount = true,
  seatLabel,
  self = false,
  taking = false,
}: {
  reaction?: ReactNode;
  onStats?: () => void;
  name: string;
  avatarUrl: string | null;
  count: number;
  active: boolean;
  defender?: boolean;
  status: string;
  description: string;
  avatarSize?: number;
  showCount?: boolean;
  seatLabel?: string;
  self?: boolean;
  taking?: boolean;
}) {
  return (
    <div
      className="durak-multi-seat game-scoreboard game-scoreboard--stable-surface"
      data-active={active}
      aria-current={active ? 'step' : undefined}
      data-defender={defender}
      data-status={status}
      data-self={self}
      data-taking={taking}
    >
      {seatLabel && <span className="durak-seat-position">{seatLabel}</span>}
      <div className="pool-reaction-avatar">
        {' '}
        {onStats ? (
          <button
            className="party-avatar"
            aria-label={'Личные встречи · ' + name}
            onClick={onStats}
          >
            <UserAvatar name={name} avatarUrl={avatarUrl} size={avatarSize} />
          </button>
        ) : (
          <UserAvatar name={name} avatarUrl={avatarUrl} size={avatarSize} />
        )}
        {reaction}
      </div>
      <CardPlayerName name={name} count={showCount ? count : undefined} />
      <span>{description}</span>
    </div>
  );
}
