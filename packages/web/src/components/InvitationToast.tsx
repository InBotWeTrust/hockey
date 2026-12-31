import { ChevronRight } from 'lucide-react';
import './navigation-geometry.css';
import type { ReactNode } from 'react';
import { UserAvatar } from '../chat/components/UserAvatar.js';
export function InvitationCard({
  name,
  avatarUrl,
  description,
  children,
  onCompare,
  onInspect,
  inspectName,
}: {
  inspectName?: string;
  onCompare?: () => void;
  onInspect?: () => void;
  name: string;
  avatarUrl: string | null | undefined;
  description: string;
  children: ReactNode;
}) {
  const avatar = (
    <UserAvatar
      avatarUrl={avatarUrl}
      name={name}
      size={42}
      fontSize={16}
      style={{
        border: 'var(--navigation-selected-border)',
        boxShadow: 'var(--navigation-selected-shadow)',
      }}
    />
  );
  const label = (
    <span style={{ display: 'block', minWidth: 0 }}>
      <span
        style={{
          display: 'block',
          color: 'var(--ink)',
          fontSize: 14,
          fontWeight: 950,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
      >
        {name}
      </span>
      <span
        style={{
          display: 'block',
          color: 'var(--muted)',
          fontSize: 12,
          fontWeight: 760,
          marginTop: 2,
        }}
      >
        {description}
      </span>
    </span>
  );
  return (
    <div className="glass" style={{ borderRadius: 22, padding: 12, display: 'grid', gap: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
        {onInspect ? (
          <button
            type="button"
            aria-label={'Профиль игрока ' + (inspectName ?? name)}
            style={{ display: 'flex', padding: 0, border: 0, background: 'none' }}
            onClick={onInspect}
          >
            {avatar}
          </button>
        ) : (
          avatar
        )}
        {onCompare ? (
          <button
            type="button"
            aria-label="Сравнить составы"
            onClick={onCompare}
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 4,
              minWidth: 0,
              flex: 1,
              minHeight: 42,
              textAlign: 'left',
              font: 'inherit',
              padding: 0,
              border: 0,
              background: 'none',
              color: 'var(--muted)',
            }}
          >
            {label}
            <ChevronRight aria-hidden size={18} style={{ flexShrink: 0 }} />
          </button>
        ) : (
          label
        )}
      </div>
      {children}
    </div>
  );
}
export function InvitationToast(props: Parameters<typeof InvitationCard>[0]) {
  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        position: 'fixed',
        top: 'calc(var(--app-safe-top) + 10px)',
        left: '50%',
        transform: 'translateX(-50%)',
        width: 'min(402px, calc(100vw - 24px))',
        zIndex: 700,
        pointerEvents: 'auto',
      }}
    >
      <InvitationCard {...props} />
    </div>
  );
}
