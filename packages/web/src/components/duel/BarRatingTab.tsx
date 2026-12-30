import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { apiFetch } from '../../api/apiFetch.js';
type BarRating = {
  available_seasons: string[];
  rating: Array<{
    user_id: string;
    display_name: string;
    avatar_url: string | null;
    place: number;
    matches_played: number;
    wins: number;
    losses: number;
    draws: number;
    points: number;
  }>;
};
import type { UserPickerItem } from '../../chat/api.js';
import { DuelRatingTable } from './DuelRatingTable.js';
import { GAME_CHOICES as RATING_SCOPES } from '../../bar/barLobbyNavigation.js';
import type { OnlineBarGame as RatingScope } from '../../bar/barLobbyNavigation';
import { AccessibleModal } from '../AccessibleModal.js';

function monthLabel(key: string): string {
  const [year, month] = key.split('-').map(Number);
  if (!year || !month) return key;
  const label = new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric' }).format(
    new Date(Date.UTC(year, month - 1, 1)),
  );
  return `${label.charAt(0).toUpperCase()}${label.slice(1).replace(/\s*г\.$/, '')}`;
}

export function BarRatingTab({
  scope,
  currentUserId,
  seasonKey,
  setSeasonKey,
  rulesOpen,
  closeRules,
  onOpenProfile,
}: {
  scope: RatingScope;
  currentUserId: string | null;
  seasonKey: string;
  setSeasonKey: (key: string) => void;
  rulesOpen: boolean;
  closeRules: () => void;
  onOpenProfile: (profile: UserPickerItem) => void;
}): JSX.Element {
  const rating = useQuery({
    queryKey: ['bar', 'rating', currentUserId, seasonKey, scope],
    queryFn: () => apiFetch<BarRating>(`/bar/rating?season_key=${seasonKey}&scope=${scope}`),
    refetchInterval: 30000,
  });
  const data = rating.data;
  const seasons = Array.from(new Set([seasonKey, ...(data?.available_seasons ?? [])])).sort();
  const seasonIndex = seasons.indexOf(seasonKey);
  const previousSeason = seasonIndex > 0 ? seasons[seasonIndex - 1] : undefined;
  const nextSeason = seasonIndex >= 0 ? seasons[seasonIndex + 1] : undefined;
  const rows = (data?.rating ?? []).map((row, index) => ({
    ...row,
    rank: row.place ?? index + 1,
    played: row.matches_played,
  }));

  return (
    <section className="duel-section" aria-label="Рейтинг бара">
      <section
        className="glass tournament-details__content duel-rating-table-card"
        aria-label="Таблица рейтинга бара"
      >
        <div className="daily-calendar__header duel-rating-month-nav">
          <button
            type="button"
            className="icon-btn daily-calendar__nav"
            aria-label="Предыдущий месяц рейтинга"
            disabled={previousSeason === undefined}
            onClick={() => previousSeason && setSeasonKey(previousSeason)}
          >
            <ChevronLeft size={16} />
          </button>
          <h2 className="daily-calendar__month">{monthLabel(seasonKey)}</h2>
          <button
            type="button"
            className="icon-btn daily-calendar__nav"
            aria-label="Следующий месяц рейтинга"
            disabled={nextSeason === undefined}
            onClick={() => nextSeason && setSeasonKey(nextSeason)}
          >
            <ChevronRight size={16} />
          </button>
        </div>
        <div className="bar-rating-scroll" key={scope + seasonKey}>
          {rating.isLoading ? (
            <div className="duel-state-card">Загрузка рейтинга…</div>
          ) : rating.isError ? (
            <div className="duel-state-card duel-state-card--error">
              Не удалось загрузить рейтинг.
            </div>
          ) : rows.length === 0 ? (
            <p className="duel-rating-empty">
              Рейтинг появится после первых завершённых игр между пользователями.
            </p>
          ) : rows.length > 0 ? (
            <DuelRatingTable
              rows={rows}
              currentUserId={currentUserId}
              onPlayerClick={(row) =>
                onOpenProfile({
                  userId: String(row.user_id),
                  displayName: String(row.display_name),
                  avatarUrl: typeof row.avatar_url === 'string' ? row.avatar_url : null,
                })
              }
            />
          ) : null}
        </div>
      </section>
      {rulesOpen && (
        <AccessibleModal
          title={`Рейтинг: ${RATING_SCOPES.find((item) => item.id === scope)?.label ?? scope}`}
          onRequestClose={closeRules}
          cardClassName="duel-rating-info-modal"
          backdropStyle={{
            background: 'var(--liquid-inset-bg)',
            backdropFilter: 'blur(8px)',
            WebkitBackdropFilter: 'blur(8px)',
          }}
        >
          <p>
            В зачёт идут только завершённые партии между игроками. Игры с персонажами не
            учитываются.
          </p>
          <p>
            Игрок попадает в таблицу после первой завершённой партии в этой дисциплине за месяц.
          </p>
          <p>Места определяются по очкам, затем по очным встречам, числу матчей и победам.</p>
          <p>Награда за 1-е место за месяц — 30 звёзд и 30 опыта.</p>
          <button
            type="button"
            className="btn btn--cta duel-rating-info-modal__confirm"
            onClick={closeRules}
          >
            Понятно
          </button>
        </AccessibleModal>
      )}
    </section>
  );
}
