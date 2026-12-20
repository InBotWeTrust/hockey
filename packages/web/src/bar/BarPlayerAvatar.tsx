import { UserAvatar } from '../chat/components/UserAvatar.js';
import { isLastSeenOnline } from '../chat/lastSeen.js';

type Player = {
  displayName: string;
  avatarUrl: string | null;
  lastSeenAt?: string | null;
  busy?: boolean;
};

export function opponentLabel(player: Player) {
  return player.busy ? `${player.displayName}, в игре` : `Выбрать соперника ${player.displayName}`;
}

export function BarPlayerAvatar({ player, size = 44 }: { player: Player; size?: number }) {
  const online = isLastSeenOnline(player.lastSeenAt);
  return (
    <span style={{ position: 'relative', display: 'inline-flex', flexShrink: 0 }}>
      <UserAvatar avatarUrl={player.avatarUrl} name={player.displayName} size={size} fontSize={16} style={{ color: 'var(--liquid-ink)' }} />
      <span
        aria-label={`${online ? 'В сети' : 'Не в сети'}: ${player.displayName}`}
        style={{
          position: 'absolute', right: 1, bottom: player.busy ? 'auto' : 1, top: player.busy ? 1 : 'auto',
          width: 11, height: 11, borderRadius: 999, background: online ? '#22c55e' : '#94a3b8',
          border: '2px solid rgba(226,240,252,.98)',
        }}
      />
      {player.busy && (
        <span style={{
          position: 'absolute', left: '50%', bottom: -2, transform: 'translateX(-50%)',
          background: '#24364c', color: '#fff', fontSize: 10, lineHeight: '14px',
          padding: '0 4px', borderRadius: 7, whiteSpace: 'nowrap', fontWeight: 600,
        }}>В игре</span>
      )}
    </span>
  );
}
