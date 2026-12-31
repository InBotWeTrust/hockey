import { ChevronRight } from 'lucide-react';
import { type ReactNode, lazy, Suspense, useState } from 'react';
import type { AmateurDuelMatch } from '../../api/amateurDuel.js';
import { ChunkLoadBoundary } from '../../app/ChunkLoadBoundary.js';

const Preview = lazy(() => import('./InviteComparisonModal.js'));

type Props = { opponentId: string; match?: AmateurDuelMatch; actions?: ReactNode };

export function InviteComparisonDialog({
  opponentId,
  match,
  actions,
  onClose,
}: Props & { onClose: () => void }) {
  return (
    <ChunkLoadBoundary>
      <Suspense
        fallback={
          <div className="duel-challenge-toast" role="status">
            Загружаем составы…{actions}
          </div>
        }
      >
        <Preview opponentId={opponentId} match={match} actions={actions} onClose={onClose} />
      </Suspense>
    </ChunkLoadBoundary>
  );
}

export function InviteComparison({ name, ...props }: Props & { name?: string }) {
  const { match, opponentId } = props;
  const [selected, setSelected] = useState<string | null>(null);
  const key = match?.id ?? opponentId;
  if (!opponentId || (match && match.status !== 'invited')) return null;
  return (
    <div
      style={name ? { minWidth: 0, flex: 1 } : { gridColumn: '1 / -1' }}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
      }}
    >
      <button
        type="button"
        aria-label="Сравнить составы"
        className={name ? undefined : 'btn btn--ghost'}
        style={
          name
            ? {
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                gap: 4,
                background: 'none',
                border: 0,
                padding: 0,
                color: 'var(--ink)',
                fontSize: 15,
                fontWeight: 900,
                textAlign: 'left',
              }
            : { width: '100%', minHeight: 36, fontSize: 12, padding: '7px 12px' }
        }
        onClick={() => setSelected(key)}
      >
        {name ? (
          <>
            <span
              className="duel-card-opponent-name"
              style={{
                minWidth: 0,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {name}
            </span>
            <ChevronRight aria-hidden size={16} style={{ flexShrink: 0, color: 'var(--muted)' }} />
          </>
        ) : (
          'Сравнить составы'
        )}
      </button>
      {selected === key && <InviteComparisonDialog {...props} onClose={() => setSelected(null)} />}
    </div>
  );
}
