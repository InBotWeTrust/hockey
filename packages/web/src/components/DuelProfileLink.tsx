import { useState, type ReactNode } from 'react';
import { UserProfileSheet } from '../chat/components/UserProfileSheet.js';

export function DuelProfileLink({
  id,
  name,
  avatar,
  children,
}: {
  id: string | undefined;
  name: string;
  avatar?: string | null | undefined;
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  if (!id) return <>{children ?? name}</>;
  return (
    <span
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
      style={{ display: 'contents' }}
    >
      <button
        type="button"
        aria-label={'Профиль игрока ' + name}
        onClick={() => setOpen(true)}
        style={{
          display: 'block',
          font: 'inherit',
          color: 'inherit',
          padding: 0,
          border: 0,
          background: 'none',
          cursor: 'pointer',
          maxWidth: '100%',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
          textAlign: 'inherit',
          pointerEvents: 'auto',
        }}
      >
        {children ?? name}
      </button>
      {open && (
        <UserProfileSheet
          inspectingDuel
          sender={{ userId: id, displayName: name, avatarUrl: avatar ?? null }}
          onClose={() => setOpen(false)}
        />
      )}
    </span>
  );
}
