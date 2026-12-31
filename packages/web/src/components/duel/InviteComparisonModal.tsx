import { useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { previewDuelComparison, type AmateurDuelMatchState } from '../../api/amateurDuel.js';
import { useAuthStore } from '../../auth/authStore.js';
import { AccessibleModal } from '../AccessibleModal.js';
import { CareerComparison } from './CareerComparison.js';

export default function InviteComparisonModal({
  opponentId,
  match,
  actions,
  onClose,
}: {
  opponentId: string;
  match: Pick<AmateurDuelMatchState, 'me' | 'opponent' | 'head_to_head' | 'rules'> | undefined;
  actions?: React.ReactNode;
  onClose: () => void;
}) {
  const owner = useAuthStore((state) => state.user?.id);
  const loaded =
    match?.head_to_head &&
    (match.me.classic ?? match.me.team) &&
    (match.opponent.classic ?? match.opponent.team)
      ? match
      : null;
  const preview = useQuery({
    queryKey: ['amateur-duel', 'comparison', owner, opponentId],
    queryFn: ({ signal }) => previewDuelComparison(opponentId, signal),
    enabled: !loaded,
    retry: false,
    gcTime: 0,
  });
  const pair = loaded ?? preview.data?.comparison;
  if (pair)
    return (
      <CareerComparison
        actions={actions}
        match={{ ...pair, status: 'invited', ...(match?.rules ? { rules: match.rules } : {}) }}
        onClose={onClose}
      />
    );
  return (
    <AccessibleModal
      title="Сравнение составов"
      onClose={onClose}
      backdropStyle={{ zIndex: 950 }}
      headerAction={
        <button type="button" className="icon-btn" aria-label="Закрыть" onClick={onClose}>
          <X size={16} />
        </button>
      }
    >
      <p className="modal-copy" role="status">
        {preview.isFetching
          ? 'Загружаем составы…'
          : preview.isError
            ? 'Не удалось загрузить составы.'
            : 'Сравнение доступно, когда у обоих игроков есть свой вратарь.'}
      </p>
      <div className="modal-actions">
        {preview.isError && (
          <button type="button" className="btn btn--ghost" onClick={() => void preview.refetch()}>
            Повторить
          </button>
        )}
        <button type="button" className="btn btn--ghost" onClick={onClose}>
          Назад
        </button>
      </div>
      {actions}
    </AccessibleModal>
  );
}
