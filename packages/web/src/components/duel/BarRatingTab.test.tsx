import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { apiFetch } from '../../api/apiFetch.js';
import { BarRatingTab } from './BarRatingTab.js';

vi.mock('../../api/apiFetch.js', () => ({ apiFetch: vi.fn() }));

it('uses the selected discipline, real player id and available rating months', async () => {
  vi.mocked(apiFetch).mockResolvedValue({
    available_seasons: ['2026-10', '2026-12'],
    rating: [{ user_id: 'p7', display_name: 'Игрок', place: 7, matches_played: 4, points: 9 }],
  });
  const setSeasonKey = vi.fn();
  const onOpenProfile = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <BarRatingTab scope="darts" currentUserId="p7" seasonKey="2026-12"
        setSeasonKey={setSeasonKey} rulesOpen={false} closeRules={vi.fn()} onOpenProfile={onOpenProfile} />
    </QueryClientProvider>,
  );
  const player = await screen.findByRole('button', { name: 'Открыть профиль Игрок' });
  expect(apiFetch).toHaveBeenCalledWith('/bar/rating?season_key=2026-12&scope=darts');
  expect(player.closest('tr')).toHaveClass('tournament-standing-table__current-user');
  fireEvent.click(player);
  expect(onOpenProfile).toHaveBeenCalledWith(expect.objectContaining({userId: 'p7'}));
  fireEvent.click(screen.getByRole('button', {name:'Предыдущий месяц рейтинга'}));
  expect(setSeasonKey).toHaveBeenCalledWith('2026-10');
});
