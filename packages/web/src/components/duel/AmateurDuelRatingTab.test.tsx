import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { AmateurDuelRatingTab } from './AmateurDuelRatingTab.js';
import { fetchAmateurRating } from '../../api/amateurDuel.js';

vi.mock('../../api/amateurDuel.js', () => ({ fetchAmateurRating: vi.fn() }));

beforeEach(() => {
  vi.mocked(fetchAmateurRating).mockReset();
  vi.mocked(fetchAmateurRating).mockResolvedValue({
    season_key: '2026-09', scope: 'overall', rating_visible: true,
    available_seasons: ['2026-09'],
    rating: [], me_rank: null,
  } as never);
});

it('distinguishes the live podium, maximum and personal total',async()=>{
 const prize={coins:0,stars:15,tokens:0,experience:15};
 vi.mocked(fetchAmateurRating).mockResolvedValue({season_key:'2026-09',scope:'overall',rating_visible:true,available_seasons:[],rating:[],me_rank:1,
 fund:{enabled:true,closed:false,matches:200,target:400,total:{...prize,stars:145},personal:[{scope:'classic',place:1,value:prize}],awards:[{place:1,current:prize}],maxima:[{...prize,stars:260}]}});
 render(<QueryClientProvider client={new QueryClient()}><AmateurDuelRatingTab currentUserId="p" initialSeasonKey="2026-09" onOpenProfile={()=>undefined}/></QueryClientProvider>);
 fireEvent.click(await screen.findByText('Сейчас 1-е место'));
 fireEvent.click(screen.getByText('Максимум'));
 await waitFor(()=>expect(screen.getByLabelText('Звёзды 260')).toBeVisible());
 fireEvent.click(screen.getByText('Мои призы'));
 expect(screen.getByLabelText('Звёзды 145')).toBeVisible();
 expect(screen.getByText('Классика · 1-е')).toBeVisible();
});

it('switches between six duel rating scopes while retaining the selected month', async () => {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AmateurDuelRatingTab currentUserId={null} initialSeasonKey="2026-09" onOpenProfile={() => undefined} />
    </QueryClientProvider>,
  );
  expect(await screen.findByRole('tab', { name: 'Экспресс' })).toBeInTheDocument();
  const ratingHeading = screen.getByText('Рейтинг');
  expect(ratingHeading).toHaveClass('duel-section-title--with-action');
  expect(screen.getByRole('button', { name: 'Правила рейтинга дуэлей' }))
    .toHaveClass('duel-section-info-btn');
  fireEvent.click(screen.getByRole('tab', { name: 'Экспресс' }));
  await waitFor(() => expect(fetchAmateurRating).toHaveBeenCalledWith('2026-09', 'express'));
  expect(screen.getByText('Сентябрь 2026')).toBeInTheDocument();
  for (const label of ['Общий', 'Экспресс', 'Микс', 'Классика', 'Снайпер', 'Марафон']) {
    expect(screen.getByRole('tab', { name: label })).toBeInTheDocument();
  }
});

it('opens rules with rewards but no match threshold', async () => {
  vi.mocked(fetchAmateurRating).mockResolvedValue({
    season_key: '2026-09', scope: 'overall', rating_visible: true,
    available_seasons: ['2026-09'], rating: [], me_rank: null,
    reward_rules: {
      enabled: true,
      first: { coins: 15000, stars: 300, experience: 0, tokens: 10 },
    },
  });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AmateurDuelRatingTab currentUserId={null} initialSeasonKey="2026-09" onOpenProfile={() => undefined} />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Правила рейтинга дуэлей' }));
  const dialog = screen.getByRole('dialog', { name: 'Рейтинг: Общий' });
  expect(dialog).toHaveClass('duel-rating-info-modal');
  expect(dialog).not.toHaveTextContent('30 дуэлей');
  expect(dialog).toHaveTextContent('300 звёзд');
  expect(screen.queryByRole('button', { name: 'Закрыть правила' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Понятно' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});

it('shows a player with one completed match directly in the standings', async () => {
  vi.mocked(fetchAmateurRating).mockResolvedValue({
    season_key: '2026-09', scope: 'overall', rating_visible: true,
    available_seasons: ['2026-09'], rating: [{
      user_id: 'player-1', display_name: 'Новичок рейтинга', avatar_url: null,
      points: 3, wins: 1, draws: 0, losses: 0, goals_for: 2, goals_against: 1,
      matches_played: 1, active_duration_seconds: 180, eligible: false,
      matches_to_qualify: 29, place: 1,
    }], me_rank: 1,
  } as never);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AmateurDuelRatingTab currentUserId={null} initialSeasonKey="2026-09" onOpenProfile={() => undefined} />
    </QueryClientProvider>,
  );
  expect(await screen.findByRole('table')).toHaveTextContent('Новичок рейтинга');
  expect(screen.queryByText('Пока вне зачёта')).not.toBeInTheDocument();
});


it('exposes all six rating scopes in a horizontal scroll row and requests the new formats', async () => {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <AmateurDuelRatingTab currentUserId={null} initialSeasonKey="2026-09" onOpenProfile={() => undefined} />
  </QueryClientProvider>);
  const tabs = await screen.findByRole('tablist', { name: 'Зачёт рейтинга дуэлей' });
  expect(tabs).toHaveClass('segmented-tabs--scrollable');
  for (const [label, scope] of [['Снайпер', 'sniper'], ['Марафон', 'marathon']] as const) {
    fireEvent.click(screen.getByRole('tab', { name: label }));
    await waitFor(() => expect(fetchAmateurRating).toHaveBeenCalledWith('2026-09', scope));
    expect(screen.getByRole('tab', { name: label })).toHaveAttribute('aria-selected', 'true');
  }
});

it('pins the offscreen player and removes the pin on return or scope change', async () => {
  let notify: (visible: boolean) => void = () => {};
  const disconnect = vi.fn();
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback: IntersectionObserverCallback) {
      notify = (visible) => callback([{
        isIntersecting: visible, intersectionRatio: visible ? 1 : 0,
      } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
    }
    observe() {}
    disconnect = disconnect;
  });
  try {
    vi.mocked(fetchAmateurRating).mockResolvedValueOnce({
      available_seasons: ['2026-09'],
      rating: [{ user_id: 'me', display_name: 'Я', place: 12, points: 15, matches_played: 7 }],
    } as never);
    const open = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AmateurDuelRatingTab currentUserId="me" initialSeasonKey="2026-09" onOpenProfile={open} />
      </QueryClientProvider>,
    );
    await screen.findByText('Я');
    act(() => notify(false));
    const pin = screen.getByTestId('duel-rating-pinned-current');
    expect(pin).toHaveTextContent('12Я7');
    fireEvent.click(within(pin).getByRole('button'));
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ userId: 'me' }));
    act(() => notify(true));
    expect(screen.queryByTestId('duel-rating-pinned-current')).toBeNull();
    act(() => notify(false));
    fireEvent.click(screen.getByRole('tab', { name: 'Микс' }));
    await screen.findByText(/Рейтинг появится/);
    expect(screen.queryByTestId('duel-rating-pinned-current')).toBeNull();
    expect(disconnect).toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});
