import { useAuthStore } from '../auth/authStore.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within, type RenderResult } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { InventoryState } from '../api/inventory.js';
import {
  ProfileArenaScreen,
  ProfileEquipmentScreen,
  ProfileStoryScreen,
  ProfileStatsScreen,
} from './ProfileDestinationScreens.js';

const { triggerHaptic } = vi.hoisted(() => ({ triggerHaptic: vi.fn() }));
vi.mock('../feedback/haptics.js', () => ({ triggerHaptic }));

const profile = {
  id: 'u1',
  displayName: 'Alice',
  grip: 'right' as const,
  competitionLevel: 'beginner' as const,
  beginnerOnboardingCompleted: false,
  amateurUnlockGoalsRequired: 300,
  stats: { shots: 120, goals: 48, accuracy: 40, playStreakDays: 3, bestPlayStreakDays: 8 },
  achievements: [],
};
let storyCompleted = false;

function renderDestination(path: string, element: JSX.Element): RenderResult {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path={path} element={element} />
          <Route path="/inventory" element={<div>inventory screen</div>} />
          <Route path="/profile" element={<div>profile screen</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

let inventoryResponse: InventoryState;

beforeEach(() => {
  vi.unstubAllEnvs();
  useAuthStore.setState({user:{id:'u1',displayName:'Alice'}});
  storyCompleted = false;
  inventoryResponse = {
    balances: { tokens: 1, stars: 2, experience: 3 },
    equipped: { stickItemId: 'stick-1', skatesItemId: null, nutritionItemId: null },
    items: {
      stick: [
        {
          id: 'stick-1',
          kind: 'stick',
          title: 'Точная клюшка',
          description: '',
          imageUrl: null,
          currencyPrice: 0,
          chargesPerPurchase: 0,
          rarity: 'common',
          powerScore: 0,
          duelPeriodCost: 0,
          chargesAvailable: 25,
          chargesReserved: 0,
        },
      ],
      skates: [],
      nutrition: [],
      recovery: [],
    },
  };
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  useAuthStore.setState({user:{id:'u1',displayName:'Alice'}});
  triggerHaptic.mockClear();
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url.split('?')[0]!.endsWith('/api/me')) {
      return new Response(
        JSON.stringify({ ...profile, beginnerOnboardingCompleted: storyCompleted }),
        { status: 200 },
      );
    }
    if (url.endsWith('/api/me/shot-statistics')) {
      return Response.json({recentShots:80, recentGoals:30, rhythmPercent:60, rateShots:120, rateGoals:42, rate:9.55, indexGames:0, bestIndex:null, disciplineDetails:{points:24,target:48,today:2,days:28}, aim:7.2, aimShots:80, shots:80, goals:30, edge:4, precise:2, perMinute:5.25, best:8, rhythm:4, index:null, discipline:50});
    }
    if (url.endsWith('/api/inventory/me')) {
      return new Response(JSON.stringify(inventoryResponse), { status: 200 });
    }
    if (url.endsWith('/api/me/home-arenas')) {
      return new Response(
        JSON.stringify({
          arenas: [
            {
              id: 'a1',
              selection_id: null,
              slug: 'default',
              title: 'Главный лёд',
              artwork_url: 'arena.webp',
              thumbnail_url: 'arena-thumb.webp',
            },
          ],
          selected_arena: {
            id: 'a1',
            selection_id: null,
            slug: 'default',
            title: 'Главный лёд',
            artwork_url: 'arena.webp',
            thumbnail_url: 'arena-thumb.webp',
          },
        }),
        { status: 200 },
      );
    }
    return new Response('not found', { status: 404 });
  });
});

describe('profile destination screens', () => {
  it('uses the standard page header for the story catalog', async () => {
    renderDestination('/profile/story', <ProfileStoryScreen />);

    const title = await screen.findByRole('heading', { name: 'Сюжет' });
    expect(title).toHaveClass('page-header-standard__title');
    expect(screen.getByRole('button', { name: 'Назад' })).toHaveClass('page-header-standard__back');
  });

  it('renders the story placeholder and returns to profile', async () => {
    renderDestination('/profile/story', <ProfileStoryScreen />);

    expect(await screen.findByRole('heading', { name: 'Сюжет' })).toBeInTheDocument();
    expect(screen.getAllByRole('article', { name: /Серия \d+: закрыто/ })).toHaveLength(10);
    for (let series = 1; series <= 10; series += 1) {
      const card = screen.getByRole('article', { name: `Серия ${series}: закрыто` });
      expect(screen.getByRole('heading', { name: `Серия ${series}` })).toHaveClass(
        'section-label--page',
      );
      expect(card).toHaveTextContent(`Серия ${series}`);
      expect(card).toHaveTextContent('В разработке');
    }
    expect(screen.getAllByTestId('profile-story-series-lock')).toHaveLength(10);
    fireEvent.click(screen.getByRole('button', { name: 'Назад' }));
    expect(screen.getByText('profile screen')).toBeInTheDocument();
  });

  it('unlocks the completed first series with approved copy and navigation', async () => {
    storyCompleted = true;
    renderDestination('/profile/story', <ProfileStoryScreen />);

    const card = await screen.findByRole('button', { name: 'Открыть серию «Путь со двора»' });
    expect(card).toHaveTextContent('Путь со двора');
    expect(card).toHaveTextContent('Последняя шайба и случайная встреча.');
    expect(card).toHaveTextContent('Просмотрено');
    expect(card.querySelector('img')).toHaveAttribute(
      'src',
      '/onboarding/story/scene-01-court.webp',
    );
    expect(screen.getAllByTestId('profile-story-series-lock')).toHaveLength(9);
  });

  it('opens the second series on dev without marking onboarding completed', async () => {
    vi.stubEnv('VITE_DEV_AMATEUR_STORY_UNLOCKED', 'true');
    renderDestination('/profile/story', <ProfileStoryScreen />);
    expect(await screen.findByRole('button', { name: 'Открыть серию «Обещанный разговор»' })).toBeInTheDocument();
    expect(profile.beginnerOnboardingCompleted).toBe(false);
  });

  it('shows aggregate statistics without inventing mode totals', async () => {
    renderDestination('/profile/stats', <ProfileStatsScreen />);
    expect(await screen.findByRole('heading', { name: 'Статистика' })).toBeInTheDocument();
    expect(screen.getByText('120')).toBeInTheDocument();
    expect((await screen.findByText('Меткость')).parentElement).toHaveTextContent('7,2%');
    expect(screen.getByText(/Учтено 80 из 1 000/)).toHaveTextContent('8% от расчётной меткости');
    expect(screen.getByText('Текущая точность').parentElement).toHaveTextContent('37,5%');
    expect(screen.getByText('Ритм').parentElement).toHaveTextContent('60%');
    expect(screen.getByText('Дисциплина').parentElement).toHaveTextContent('сегодня 2 из 3');
    expect(screen.getByText('Скорострельность').parentElement).toHaveTextContent('5,25');
    expect(screen.getByText('Скорострельность').parentElement).toHaveTextContent('120 из 1 000');
    expect(screen.getByText('Скорострельность').parentElement).toHaveTextContent('9,55 из 100');
    expect(screen.getByText('Индекс выносливости').parentElement).toHaveTextContent('—');
    expect(screen.getByText('Дисциплина').parentElement).toHaveTextContent('50%');
    expect(
      screen.getByText(
        'Каждый уникальный бросок учитывается один раз — результаты турниров не дублируют ежедневную игру.',
      ),
    ).toBeInTheDocument();
  });

  it('keeps the lifetime totals and allows retrying just the detailed statistics', async () => {
    const fetchNormally = vi.mocked(fetch).getMockImplementation()!;
    let attempts = 0;
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      if (String(input).endsWith('/me/shot-statistics') && ++attempts === 1) {
        return Response.json({ error: 'unavailable' }, { status: 503 });
      }
      return fetchNormally(input, init);
    });
    renderDestination('/profile/stats', <ProfileStatsScreen />);
    const retry = await screen.findByRole('button', { name: 'Повторить' });
    expect(screen.getByText('120')).toBeVisible();
    expect(screen.queryByText('Меткость')).toBeNull();
    fireEvent.click(retry);
    expect(await screen.findByText('Меткость')).toBeVisible();
    expect(attempts).toBe(2);
  });

  it('does not present unmeasured historical goals as zero marksmanship', async () => {
    const fetchNormally = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (input, init) =>
      String(input).endsWith('/me/shot-statistics')
        ? Response.json({ shots: 0, goals: 0, edge: 0, precise: 0, discipline: null })
        : fetchNormally(input, init),
    );
    renderDestination('/profile/stats', <ProfileStatsScreen />);
    expect(await screen.findByText(/Подробности появятся/)).toBeVisible();
    expect(screen.getByText('120')).toBeVisible();
    expect(screen.queryByText('Меткость')).toBeNull();
    expect(screen.queryByText('Дисциплина')).toBeNull();
  });

  it('shows equipped items and links to the existing shop', async () => {
    renderDestination('/profile/equipment', <ProfileEquipmentScreen />);
    expect(await screen.findByRole('heading', { name: 'Инвентарь' })).toBeInTheDocument();
    expect(await screen.findByText('Точная клюшка')).toBeInTheDocument();
    expect(screen.getByText('Клюшка')).toBeInTheDocument();
    expect(screen.getByText('Коньки')).toBeInTheDocument();
    expect(screen.getByText('Питание')).toBeInTheDocument();
    expect(screen.getByText('Обычные коньки')).toBeInTheDocument();
    expect(screen.getByText('Без питания')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'В магазин' }));
    expect(screen.getByText('inventory screen')).toBeInTheDocument();
  });

  it('reuses the interactive duel locker layout on the profile inventory page', async () => {
    const view = renderDestination('/profile/equipment', <ProfileEquipmentScreen />);
    const heading = await screen.findByRole('heading', { name: 'Инвентарь' });

    expect(heading).toHaveClass('bonus-games-catalog__title');
    expect(view.container.querySelectorAll('.duel-locker-slot')).toHaveLength(4);
    expect(screen.getByText('Осталось 25 бросков')).toBeInTheDocument();
    expect(screen.getByText('Наборы для восстановления')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Клюшка: Точная клюшка/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Клюшка' });
    const selectedOption = within(dialog).getByRole('button', { name: /Точная клюшка/ });
    expect(selectedOption.querySelector('[data-tier]')).toBeInTheDocument();
    expect(selectedOption.querySelector('.duel-equipment-option__check--selected svg')).toBeInTheDocument();
    fireEvent.click(selectedOption);
    expect(triggerHaptic).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: /Обычная клюшка/ }));
    expect(triggerHaptic).toHaveBeenCalledTimes(1);
    expect(triggerHaptic).toHaveBeenCalledWith('selection');
  });

  it('shows base artwork for every empty beginner equipment slot', async () => {
    inventoryResponse = {
      ...inventoryResponse,
      equipped: { stickItemId: null, skatesItemId: null, nutritionItemId: null },
    };

    const view = renderDestination('/profile/equipment', <ProfileEquipmentScreen />);
    expect(await screen.findByRole('heading', { name: 'Инвентарь' })).toBeInTheDocument();
    expect(view.container.querySelector('img[src*="/locker-room/v1/stick.webp"]')).not.toBeNull();
    expect(view.container.querySelector('img[src*="/locker-room/v1/skates.webp"]')).not.toBeNull();
    expect(
      view.container.querySelector('img[src*="/locker-room/v1/nutrition-empty.webp"]'),
    ).not.toBeNull();
  });

  it('replaces a broken equipped item image with its base artwork without retrying it', async () => {
    const stick = inventoryResponse.items.stick[0];
    if (stick === undefined) throw new Error('stick fixture is missing');
    inventoryResponse = {
      ...inventoryResponse,
      items: {
        ...inventoryResponse.items,
        stick: [{ ...stick, imageUrl: '/inventory/broken-stick.webp' }],
      },
    };

    const view = renderDestination('/profile/equipment', <ProfileEquipmentScreen />);
    expect(await screen.findByText('Точная клюшка')).toBeInTheDocument();
    const image = view.container.querySelector<HTMLImageElement>(
      'img[src^="/inventory/broken-stick.webp"]',
    );
    expect(image).not.toBeNull();

    fireEvent.error(image!);
    expect(image).toHaveAttribute('src', expect.stringContaining('/locker-room/v1/stick.webp'));
    const fallbackSource = image!.getAttribute('src');
    fireEvent.error(image!);
    expect(image).toHaveAttribute('src', fallbackSource);
  });

  it('shows the selected arena and opens the existing picker', async () => {
    renderDestination('/profile/arena', <ProfileArenaScreen />);
    expect(await screen.findByText('Главный лёд')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Выбрать площадку' }));
    expect(await screen.findByRole('dialog', { name: 'Домашняя площадка' })).toBeInTheDocument();
  });
});

it.each([
 ['/profile/story', <ProfileStoryScreen />, 'Сюжет'],
 ['/profile/stats', <ProfileStatsScreen />, 'Статистика'],
 ['/profile/equipment', <ProfileEquipmentScreen />, 'Инвентарь'],
])('uses compact account metadata on %s', async (path, element, title) => {
 renderDestination(path as string, element as JSX.Element);
 await screen.findByRole('heading',{name:title as string});
 expect(vi.mocked(fetch).mock.calls.some(([url])=>String(url).includes('/me?summary=true&countersOnly=true'))).toBe(true);
 expect(vi.mocked(fetch).mock.calls.some(([url])=>String(url).endsWith('/api/me'))).toBe(false);
});
