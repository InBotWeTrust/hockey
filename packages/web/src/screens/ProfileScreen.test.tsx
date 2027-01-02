import { cosmeticArtworkUrl } from '../app/cosmeticArtwork.js';
import * as publicProfileApi from '../chat/api.js';
import { VenuePanorama } from '../components/VenuePanorama.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ProfileScreen } from './ProfileScreen.js';
import { useAuthStore } from '../auth/authStore.js';
import type { ProfileData } from './profileTypes.js';

vi.mock('../app/devOnlyFeatures.js', () => ({ MARKSMANSHIP_CONSTRUCTOR_ENABLED: true }));

const { preloadArtwork } = vi.hoisted(() => ({ preloadArtwork: vi.fn() }));
const { runWebVibrationDiagnostic, triggerHaptic } = vi.hoisted(() => ({
  runWebVibrationDiagnostic: vi.fn(),
  triggerHaptic: vi.fn(),
}));

vi.mock('../app/artworkCache.js', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return { ...actual, preloadArtwork };
});
vi.mock('../feedback/haptics.js', () => ({ runWebVibrationDiagnostic, triggerHaptic }));

const profile = {
  id: 'u1',
  displayName: 'Alice T',
  registeredAt: '2026-08-14T12:00:00.000Z',
  avatarUrl: 'avatar.png',
  role: 'player',
  grip: 'right' as const,
  competitionLevel: 'beginner' as const,
  beginnerOnboardingCompleted: true,
  amateurUnlockGoalsRequired: 300,
  stats: { shots: 128, goals: 64, accuracy: 50, playStreakDays: 7, bestPlayStreakDays: 12 },
  achievements: [
    {
      id: 'a1',
      photoUrl: '/achievement-1.webp',
      title: 'Снайпер недели',
      description: 'Лучший результат',
      requirement: 'Забить 50 голов',
      isUnlocked: true,
      status: 'claimed' as const,
      completedAt: '2026-08-14T12:00:00.000Z',
    },
  ],
  trophySummary: {
    regularSeasonWins: 4,
    tournamentChampionships: 2,
    tournamentPodiums: 5,
    completedChallenges: 11,
  },
  trophyDetails: {
    regularSeasonWins: [
      {
        id: 'regular-1',
        title: 'Кубок открытия',
        imageUrl: '/cup.webp',
        startsAt: '2026-08-01T10:00:00.000Z',
        endsAt: '2026-08-08T10:00:00.000Z',
        result: 'Победа в регулярном чемпионате',
      },
    ],
    tournamentChampionships: [],
    tournamentPodiums: [
      {
        id: 'podium-1',
        title: 'Кубок лета',
        imageUrl: '/summer.webp',
        startsAt: '2026-07-01T10:00:00.000Z',
        endsAt: '2026-07-08T10:00:00.000Z',
        result: '2-е место',
      },
    ],
    completedChallenges: [
      {
        id: 'challenge-1',
        title: 'Неделя точности',
        startsAt: '2026-08-10T10:00:00.000Z',
        endsAt: '2026-08-17T10:00:00.000Z',
        tasks: [{ title: 'Забросить шайбы', progress: 29, target: 25 }],
      },
    ],
  },
  currencyBalance: 1000,
  starBalance: 3,
  experienceBalance: 77,
} satisfies ProfileData;

function mockProfileRequest(
  status = 200,
  response: Omit<ProfileData, 'currencyBalance' | 'starBalance' | 'experienceBalance'> &
    Partial<
      Pick<ProfileData, 'currencyBalance' | 'starBalance' | 'experienceBalance'>
    > = profile,
  equipped: {
    stickItemId: string | null;
    skatesItemId: string | null;
    nutritionItemId: string | null;
  } = {
    stickItemId: 'stick-1',
    skatesItemId: 'skates-1',
    nutritionItemId: 'food-1',
  },
  recovery: Array<{
    id: string;
    kind: 'recovery';
    title: string;
    imageUrl: string;
    resourceUnit: 'charge';
    chargesAvailable: number;
    effectRecoveryMinutes: number;
  }> = [],
  legacyEquipmentArtwork = false,
  ratingStats: Pick<typeof profile.stats, 'shots' | 'goals' | 'accuracy'> & {
    currentStreakDays?: number;
    recordStreakDays?: number;
  } = profile.stats,
  experienceRating = { value: profile.experienceBalance },
  career = false,
): void {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (/\/api\/me(?:\?|$)/.test(url)) {
      return new Response(status === 200 ? JSON.stringify(response) : 'server error', {
        status,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (url.endsWith('/api/me/career')) {
      const athlete = { fatigue: {total:12}, skills: Array.from({length:3},()=>({units:3000,form:{percent:80,idleDays:0,recentSupport:[]},load:0,workoutQuality:0})) };
      return Response.json({player:athlete,goalie:athlete});
    }
    if (url.endsWith('/api/me/shot-statistics')) return Response.json({recentShots:10,recentGoals:4,aimShots:10,aim:1,perMinute:5,rhythmPercent:null,index:null});
    if (url.endsWith('/api/duel/training/keeper')) return Response.json({team:{width:70,goalie:{levels:[5,5,5],forms:[80,80,80],fatigue:12},kit:{}}});
    if (url.endsWith('/api/referrals/me')) {
      return new Response(
        JSON.stringify({
          code: 'TEAM-77',
          totalInvited: 12,
          qualifiedInvited: 8,
          counts: { beginner: 4, amateur: 5, professional: 3 },
          unclaimedRewardsCount: 2,
          milestones: [
            {
              id: 'reward-10',
              qualifiedReferrals: 10,
              rewardStars: 150,
              unlockId: null,
              unlockedAt: null,
              claimedAt: null,
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    if (url.endsWith('/api/inventory/me')) {
      return new Response(
        JSON.stringify({
          balances: { tokens: 1000, stars: 3, experience: 77 },
          items: {
            stick: [
              {
                id: 'stick-1',
                kind: 'stick',
                title: 'Ледяной клинок',
                imageUrl: legacyEquipmentArtwork ? '/inventory/sticks.webp' : '/stick.webp',
                resourceUnit: 'shot',
                chargesAvailable: 18,
              },
              {
                id: 'stick-2',
                kind: 'stick',
                title: 'Закончившаяся клюшка',
                imageUrl: '/empty-stick.webp',
                chargesAvailable: 0,
              },
            ],
            skates: [
              {
                id: 'skates-1',
                kind: 'skates',
                title: 'Северный ход',
                imageUrl: legacyEquipmentArtwork ? '/inventory/skates.webp' : '/skates.webp',
                resourceUnit: 'distance',
                chargesAvailable: 7,
              },
            ],
            nutrition: [
              {
                id: 'food-1',
                kind: 'nutrition',
                title: 'Энерго-гель',
                imageUrl: '/food.webp',
                resourceUnit: 'energy_ms',
                chargesAvailable: 180_000,
              },
            ],
            recovery,
          },
          ...(career ? { careerCatalog: [{ id: 'kit', kind: 'recovery' }] } : {}),
          equipped,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    if (url.includes('/api/profile/experience-rating')) {
      return new Response(
        JSON.stringify({
          rows: [
            {
              place: 1,
              userId: 'u1',
              displayName: 'Alice T',
              avatarUrl: 'avatar.png',
              experience: experienceRating.value,
            },
          ],
          nextCursor: null,
          currentUser: {
            place: 1,
            userId: 'u1',
            displayName: 'Alice T',
            avatarUrl: 'avatar.png',
            experience: experienceRating.value,
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    if (url.includes('/api/profile/ratings/')) {
      const metric = url.includes('/accuracy')
        ? 'accuracy'
        : url.includes('/streak')
          ? 'streak'
          : 'goals';
      return new Response(
        JSON.stringify({
          metric,
          rows: [
            {
              place: 1,
              userId: 'u1',
              displayName: 'Alice T',
              avatarUrl: 'avatar.png',
              goals: ratingStats.goals,
              shots: ratingStats.shots,
              accuracy: ratingStats.accuracy,
              currentStreakDays: ratingStats.currentStreakDays ?? 7,
              recordStreakDays: ratingStats.recordStreakDays ?? 12,
            },
          ],
          nextCursor: null,
          currentUser: {
            place: 1,
            userId: 'u1',
            displayName: 'Alice T',
            avatarUrl: 'avatar.png',
            goals: ratingStats.goals,
            shots: ratingStats.shots,
            accuracy: ratingStats.accuracy,
            currentStreakDays: ratingStats.currentStreakDays ?? 7,
            recordStreakDays: ratingStats.recordStreakDays ?? 12,
          },
          eligibility:
            metric === 'accuracy'
              ? { eligible: false, goals: 64, requiredGoals: 1000 }
              : { eligible: true },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    if (url.endsWith('/api/me/home-arenas')) {
      return new Response(
        JSON.stringify({
          arenas: [],
          selected_arena: {
            id: 'default',
            selection_id: null,
            slug: 'polar',
            title: 'Полярная ночь',
            artwork_url: '/arena.webp',
            thumbnail_url: '/arena-thumb.webp',
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    return new Response('not found', { status: 404 });
  });
}

function renderProfile(apartment = false): void {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: Number.POSITIVE_INFINITY },
      mutations: { retry: false },
    },
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/profile']}>
        <Routes>
          <Route path="/sections" element={<div>district map</div>} />
          <Route path="/profile" element={apartment ? <VenuePanorama level="beginner" owner="test"><ProfileScreen/></VenuePanorama> : <ProfileScreen />} />
          <Route path="/profile/stats" element={<div>stats screen</div>} />
          <Route path="/profile/equipment" element={<div>equipment screen</div>} />
          <Route path="/profile/achievements" element={<div>achievements screen</div>} />
          <Route path="/profile/settings" element={<div>settings screen</div>} />
          <Route path="/profile/story" element={<div>story screen</div>} />
          <Route path="/profile/marksmanship-constructor" element={<div>constructor screen</div>} />
          <Route path="/inventory" element={<div>inventory shop</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('ProfileScreen', () => {
  it('loads own trophy history only when its category is opened', async () => {
    const {trophyDetails, ...summary} = profile;
    mockProfileRequest(200, summary);
    const history = vi.spyOn(publicProfileApi, 'fetchUserTrophyDetails').mockResolvedValue(trophyDetails);
    renderProfile();
    await screen.findByText('Alice T');
    expect(history).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', {name:/Победы в регулярке/}));
    expect(await screen.findByText('Кубок открытия')).toBeInTheDocument();
    expect(history).toHaveBeenCalledOnce();
  });

  it('shows pending referral rewards on the apartment circle before opening referrals',async()=>{
    mockProfileRequest();renderProfile(true);
    await waitFor(()=>expect(screen.getByRole('tab',{name:'Друзья'})).toHaveTextContent('2'));
  });

  it('shows only the player and qualification progress for a career beginner',async()=>{
    mockProfileRequest(200,{...profile,amateurStarterSet:true,amateurQualifyingGoals:12,amateurUnlockGoalsRequired:100});
    renderProfile(true);
    fireEvent.click(await screen.findByRole('tab',{name:'Профиль'}));
    expect(await screen.findByRole('table',{name:'Навыки хоккеиста'})).toBeVisible();
    expect(screen.getByText(/12 из 100/)).toBeVisible();
    expect(screen.queryByRole('tab',{name:'Вратарь'})).toBeNull();
    expect(vi.mocked(fetch).mock.calls.some(([url])=>String(url).endsWith('/duel/training/keeper'))).toBe(false);
  });

  it('opens athlete skills inline in the apartment and switches to the keeper',async()=>{
    mockProfileRequest(200,{...profile,competitionLevel:'amateur',amateurStarterSet:true});
    renderProfile(true);
    fireEvent.click(await screen.findByRole('tab',{name:'Профиль'}));
    expect(await screen.findByRole('table',{name:'Навыки хоккеиста'})).toHaveTextContent('Сила броска');
    expect(screen.queryByText('Карточки спортсменов')).toBeNull();
    expect(await screen.findByText('40%')).toBeVisible();
    fireEvent.click(screen.getByText('Вратарь'));
    expect(await screen.findByRole('table',{name:'Навыки вратаря'})).toHaveTextContent('Защита');
    expect(screen.getByLabelText('Зона защиты')).toBeVisible();
  });

  it('keeps personal data but removes duplicate apartment destination cards',async()=>{
    mockProfileRequest();renderProfile(true);
    fireEvent.click(await screen.findByRole('tab',{name:'Профиль'}));
    await screen.findByRole('region',{name:'Спортивный паспорт'});
    expect(screen.queryByRole('heading',{name:'Профиль'})).toBeNull();
    await waitFor(()=>expect(screen.getByRole('region',{name:'Спортивный паспорт'})).toBeVisible());
    expect(screen.queryByRole('button',{name:/^Настройки$/})).toBeNull();
    expect(screen.queryByRole('button',{name:'Открыть раздел «Сюжет»'})).toBeNull();
    expect(screen.queryByLabelText('Витрина наград')).toBeNull();
    expect(screen.getByRole('button',{name:'Статистика бросков'})).toBeVisible();
    expect(screen.queryByRole('link',{name:'Открыть канал в Telegram'})).toBeNull();
  });

  it('shows profile title and returns to the district map', async()=>{mockProfileRequest();renderProfile();expect(await screen.findByRole('heading',{name:'Профиль'})).toBeVisible();fireEvent.click(screen.getByRole('button',{name:'Назад'}));expect(screen.getByText('district map')).toBeInTheDocument();});
  beforeEach(() => {
    vi.restoreAllMocks();
    preloadArtwork.mockClear();
    triggerHaptic.mockClear();
    runWebVibrationDiagnostic.mockReset();
    useAuthStore.getState().setSession({
      accessToken: 'access',
      refreshToken: 'refresh',
      user: { id: 'u1', displayName: 'Alice T' },
    });
  });

  it('opens the dev constructor by tapping the profile avatar', async () => {
    mockProfileRequest();
    renderProfile();
    fireEvent.click(await screen.findByRole('button', { name: 'Конструктор меткости' }));
    expect(screen.getByText('constructor screen')).toBeInTheDocument();
  });

  it('shows copy confirmation and a selection haptic after copying a referral code', async () => {
    mockProfileRequest();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    renderProfile();
    const copyButton = await screen.findByRole('button', { name: 'Скопировать код' });
    await act(async () => {
      fireEvent.click(copyButton);
      await Promise.resolve();
    });

    expect(writeText).toHaveBeenCalledWith('TEAM-77');
    expect(screen.getByRole('status')).toHaveTextContent('Скопировано');
    expect(triggerHaptic).toHaveBeenCalledWith('selection');
  });

  it('keeps copy controls separate from the referral card open action', async () => {
    mockProfileRequest();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    renderProfile();

    const copyButton = await screen.findByRole('button', { name: 'Скопировать код' });
    const panel = copyButton.closest('.profile-referral-panel');
    expect(panel).not.toHaveAttribute('role', 'button');
    expect(within(panel as HTMLElement).getByRole('button', { name: 'Открыть карточку приглашений' })).toHaveClass(
      'profile-referral-panel__open',
    );

    await act(async () => {
      fireEvent.click(copyButton);
      await Promise.resolve();
    });

    expect(await screen.findByLabelText('Спортивный паспорт')).toBeInTheDocument();
  });

  it('retains the currently visible profile artwork when its data is loaded', async () => {
    mockProfileRequest();
    renderProfile();

    await screen.findByLabelText('Спортивный паспорт');

    await waitFor(() =>
      expect(preloadArtwork).toHaveBeenCalledWith([
        'avatar.png',
        '/stick.webp',
        '/skates.webp',
        '/food.webp',
        cosmeticArtworkUrl('/locker-room/v1/recovery.webp'),
        '/achievement-1.webp',
        '/icons/vk-community.png',
        '/icons/telegram-community-v2.png',
        '/profile/story-cinema.webp',
      ]),
    );
  });

  it('opens official shot statistics from the passport', async () => {
    mockProfileRequest();
    renderProfile();
    fireEvent.click(await screen.findByRole('button', { name: 'Статистика бросков' }));
    expect(screen.getByText('stats screen')).toBeInTheDocument();
  });

  it('renders a direct profile hub instead of the locker hotspots', async () => {
    mockProfileRequest();

    renderProfile();

    expect(await screen.findByLabelText('Спортивный паспорт')).toBeInTheDocument();
    expect(document.querySelector('main.profile-screen')).toHaveClass('profile-screen--locker-bg');
    expect(document.querySelector('main.profile-screen')).toHaveClass('locker-room-bg--beginner');
    expect(screen.queryByText('Всё по делу')).not.toBeInTheDocument();
    expect(screen.getByText('Alice T')).toBeInTheDocument();
    expect(screen.getByText('Новичок')).toBeInTheDocument();
    expect(screen.getByLabelText('Монеты: 1000')).toBeInTheDocument();
    expect(screen.getByLabelText('Звёзды: 3')).toBeInTheDocument();
    expect(screen.getByLabelText('Опыт: 77')).toBeInTheDocument();
    expect(screen.getByTestId('profile-balance-icon-coins')).toBeInTheDocument();
    expect(screen.getByTestId('profile-balance-icon-stars')).toBeInTheDocument();
    expect(screen.getByTestId('profile-balance-icon-stars')).toHaveAttribute(
      'fill',
      'currentColor',
    );
    expect(screen.getByTestId('profile-balance-icon-experience')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Статистика' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Открыть инвентарь' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Открыть инвентарь' })).toHaveClass(
      'profile-section-label',
    );
    const inventorySection = screen.getByRole('region', { name: 'Инвентарь' });
    const referralSection = screen.getByRole('region', { name: 'Приглашай друзей' });
    expect(inventorySection.compareDocumentPosition(referralSection) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(await screen.findByAltText('Два хоккеиста вместе')).toHaveAttribute(
      'src',
      '/profile/referral-friends.webp',
    );
    expect(screen.getByLabelText('Есть награды за приглашения')).toBeInTheDocument();
    expect(screen.queryByText(/Можно забрать наград/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Открыть приглашённых друзей' })).toHaveTextContent(
      'Приглашай друзей · 12',
    );
    expect(screen.getByText('Играть вместе выгоднее')).toBeInTheDocument();
    expect(screen.queryByText(/Приглашай друзей в приложение и получай/)).not.toBeInTheDocument();
    expect(screen.queryByText('Код приглашения')).not.toBeInTheDocument();
    expect(screen.queryByText('TEAM-77')).not.toBeInTheDocument();
    expect(screen.queryByText('Скопировать')).not.toBeInTheDocument();
    expect(screen.queryByText('Ссылка для приглашения')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Скопировать код' })).toHaveTextContent('Код');
    expect(screen.getByRole('button', { name: 'Скопировать ссылку' })).toHaveTextContent('Ссылка');
    expect(screen.queryByText(/\/invite\/TEAM-77/)).not.toBeInTheDocument();
    expect(screen.queryByText('8 из 10 до 150 звёзд')).not.toBeInTheDocument();
    expect(screen.getByText('Профиль',{selector:'.profile-section-label'})).toHaveClass('profile-section-label');
    expect(screen.getByText('Настройки', { selector: '.profile-settings-card__title' })).toBeInTheDocument();
    expect(screen.queryByText('Профиль и аккаунт')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Домашняя арена' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Задания')).not.toBeVisible();
    expect(screen.queryByRole('button', { name: 'Открыть задания' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Настройки' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Раздевалка игрока')).not.toBeInTheDocument();
  });

  it('explains the early player status from the passport badge', async () => {
    mockProfileRequest();
    renderProfile();

    const statusButton = await screen.findByRole('button', { name: 'Статус: У истоков' });
    expect(screen.queryByText('У истоков')).not.toBeInTheDocument();
    fireEvent.click(statusButton);

    expect(screen.getByTestId('profile-early-player-icon')).toBeInTheDocument();
    expect(screen.getByTestId('profile-early-player-icon')).toHaveAttribute('width', '21');
    expect(screen.getByTestId('profile-early-player-icon')).toHaveAttribute('height', '21');
    expect(screen.getByTestId('profile-early-player-icon')).toHaveAttribute('stroke-width', '1.8');
    expect(screen.getByRole('dialog', { name: 'Ранний игрок' })).toBeInTheDocument();
    expect(
      screen.getByText('Вы присоединились к игре «Ультимейт Хоккей» на старте проекта.'),
    ).toBeInTheDocument();
  });

  it('loads the experience rating only after the experience balance is opened', async () => {
    const experienceRating = { value: 9_001 };
    mockProfileRequest(200, profile, undefined, [], false, profile.stats, experienceRating);
    renderProfile();

    const trigger = await screen.findByRole('button', { name: 'Открыть рейтинг по опыту' });
    expect(
      vi
        .mocked(globalThis.fetch)
        .mock.calls.some(([input]) => String(input).includes('/api/profile/experience-rating')),
    ).toBe(false);

    fireEvent.click(trigger);
    expect(await screen.findByRole('dialog', { name: 'Рейтинг по опыту' })).toBeInTheDocument();
    expect(
      await screen.findAllByRole('row', { name: /^1 Alice T Alice T 9\s001$/ }),
    ).not.toHaveLength(0);
    await waitFor(() => expect(screen.getByLabelText('Опыт: 9001')).toBeInTheDocument());
    expect(
      vi
        .mocked(globalThis.fetch)
        .mock.calls.filter(([input]) => String(input).includes('/api/profile/experience-rating')),
    ).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'Закрыть' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Рейтинг по опыту' })).toBeNull(),
    );
    experienceRating.value = 9_002;
    fireEvent.click(screen.getByRole('button', { name: 'Открыть рейтинг по опыту' }));
    await waitFor(() => expect(screen.getByLabelText('Опыт: 9002')).toBeInTheDocument());
    expect(
      vi
        .mocked(globalThis.fetch)
        .mock.calls.filter(([input]) => String(input).includes('/api/profile/experience-rating')),
    ).toHaveLength(2);
  });

  it.each([
    ['Шайбы', 'Рейтинг по шайбам', 'goals'],
    ['Точность', 'Рейтинг по точности', 'accuracy'],
    ['Дней подряд', 'Рейтинг игровых дней', 'streak'],
  ])('opens the %s rating from sporting metrics', async (label, title, metric) => {
    mockProfileRequest();
    renderProfile();
    fireEvent.click(await screen.findByRole('button', { name: `Открыть рейтинг: ${label}` }));
    const dialog = await screen.findByRole('dialog', { name: title });
    expect(dialog).toBeInTheDocument();
    expect(
      vi
        .mocked(globalThis.fetch)
        .mock.calls.some(([input]) => String(input).includes(`/api/profile/ratings/${metric}`)),
    ).toBe(true);
    expect(await within(dialog).findAllByTestId('stat-rating-current-row')).toHaveLength(1);
    if (metric === 'accuracy') {
      expect(
        await within(dialog).findByText('Вы попадёте в рейтинг точности после 1000 забитых шайб.'),
      ).toBeInTheDocument();
      expect(within(dialog).getByText('У вас 64 из 1000')).toBeInTheDocument();
    }
  });

  it('synchronizes cached profile totals from the current player rating row', async () => {
    const ratingStats = {
      goals: 7_982,
      shots: 10_967,
      accuracy: 72.84,
      currentStreakDays: 15,
      recordStreakDays: 20,
    };
    mockProfileRequest(200, profile, undefined, [], false, ratingStats);
    renderProfile();

    const passport = await screen.findByLabelText('Спортивный паспорт');
    expect(within(passport).getByText('64')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Открыть рейтинг: Шайбы' }));
    await screen.findByRole('dialog', { name: 'Рейтинг по шайбам' });

    await waitFor(() => expect(within(passport).getByText('7 982')).toBeInTheDocument());
    expect(within(passport).getByText('72,8%')).toBeInTheDocument();
    expect(within(passport).queryByText('64')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Закрыть' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Рейтинг по шайбам' })).toBeNull(),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Открыть рейтинг: Дней подряд' }));
    await screen.findByRole('dialog', { name: 'Рейтинг игровых дней' });
    await waitFor(() => expect(passport).toHaveTextContent('15 (20)Дней подряд'));
    expect(
      vi.mocked(globalThis.fetch).mock.calls.filter(([input]) => /\/api\/me(?:\?|$)/.test(String(input))),
    ).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'Закрыть' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Рейтинг по шайбам' })).toBeNull(),
    );
    ratingStats.goals = 8_000;
    ratingStats.shots = 11_000;
    fireEvent.click(screen.getByRole('button', { name: 'Открыть рейтинг: Шайбы' }));

    await waitFor(() => expect(within(passport).getByText('8 000')).toBeInTheDocument());
    expect(
      vi
        .mocked(globalThis.fetch)
        .mock.calls.filter(([input]) => String(input).includes('/api/profile/ratings/goals')),
    ).toHaveLength(2);
  });

  it('routes each direct profile card to its destination', async () => {
    mockProfileRequest();

    renderProfile();

    fireEvent.click(await screen.findByRole('button', { name: 'Открыть инвентарь' }));
    expect(screen.getByText('equipment screen')).toBeInTheDocument();
  });

  it('keeps destination links but moves communities out of the profile', async () => {
    mockProfileRequest(); renderProfile();
    expect(await screen.findByRole('button', {name:'Настройки'})).toBeInTheDocument();
    expect(screen.queryByRole('region', {name:'Сообщества'})).toBeNull();
  });

  it('opens the story destination from the profile story card', async () => {
    mockProfileRequest();
    renderProfile();

    expect(
      await screen.findByText('Сюжет', { selector: '.profile-section-label' }),
    ).toHaveClass('profile-section-label');
    const storyCard = screen.getByRole('button', { name: 'Открыть раздел «Сюжет»' });
    expect(within(storyCard).queryByText('Сюжет')).not.toBeInTheDocument();
    fireEvent.click(storyCard);
    expect(screen.getByText('story screen')).toBeInTheDocument();
  });

  it('opens the matching equipment picker from an equipped item', async () => {
    mockProfileRequest();
    renderProfile();

    fireEvent.click(await screen.findByRole('button', { name: 'Выбрать клюшку' }));

    const dialog = screen.getByRole('dialog', { name: 'Выбрать клюшку' });
    expect(dialog).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Выбрать Обычная клюшка' })).toBeEnabled();
    expect(within(dialog).getByText('Ледяной клинок')).toBeInTheDocument();
    expect(within(dialog).getByText('Осталось: 18 бросков')).toBeInTheDocument();
    expect(within(dialog).queryByText('Закончившаяся клюшка')).not.toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Закрыть' }));
    fireEvent.click(screen.getByRole('button', { name: 'Выбрать коньки' }));
    expect(
      within(screen.getByRole('dialog', { name: 'Выбрать коньки' })).getByText(
        'Осталось: 7 прокатов',
      ),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Закрыть' }));
    fireEvent.click(screen.getByRole('button', { name: 'Выбрать питание' }));
    expect(
      within(screen.getByRole('dialog', { name: 'Выбрать питание' })).getByText(
        'Осталось: 3 минуты энергии',
      ),
    ).toBeInTheDocument();
  });

  it('matches duel locker cards and haptics in the profile equipment picker', async () => {
    mockProfileRequest();
    renderProfile();
    fireEvent.click(await screen.findByRole('button', { name: 'Выбрать клюшку' }));
    const dialog = screen.getByRole('dialog', { name: 'Выбрать клюшку' });
    const selectedOption = within(dialog).getByRole('button', { name: /Ледяной клинок/ });
    const baseOption = within(dialog).getByRole('button', { name: 'Выбрать Обычная клюшка' });

    expect(selectedOption).toHaveClass('duel-equipment-option', 'duel-equipment-option--selected');
    expect(selectedOption.querySelector('.duel-equipment-option__check--selected svg')).toBeInTheDocument();
    expect(baseOption.querySelector('.duel-equipment-option__check:not(.duel-equipment-option__check--selected)')).toBeInTheDocument();

    fireEvent.click(selectedOption);
    expect(triggerHaptic).not.toHaveBeenCalled();
    fireEvent.click(baseOption);
    expect(triggerHaptic).toHaveBeenCalledTimes(1);
    expect(triggerHaptic).toHaveBeenCalledWith('selection');
  });

  it('shows the direct Android vibration diagnostic inside the dev equipment picker', async () => {
    runWebVibrationDiagnostic.mockReturnValue({
      runtime: 'standalone-pwa',
      visibility: 'visible',
      apiAvailable: true,
      result: false,
      error: null,
    });
    mockProfileRequest();
    renderProfile();
    fireEvent.click(await screen.findByRole('button', { name: 'Выбрать клюшку' }));

    fireEvent.click(screen.getByRole('button', { name: 'Проверить вибрацию' }));

    expect(runWebVibrationDiagnostic).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('status')).toHaveTextContent(
      'Режим: standalone-pwa · Страница: visible · API: да · Ответ: false',
    );
  });

  it('opens achievement details from a career award', async () => {
    mockProfileRequest();
    renderProfile();

    fireEvent.click(
      await screen.findByRole('button', { name: 'Открыть задание Снайпер недели', hidden: true }),
    );

    expect(screen.getByRole('dialog', { name: 'Снайпер недели' })).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Снайпер недели' })).toHaveClass(
      'achievement-details-modal',
    );
    expect(screen.getByRole('img', { name: 'Снайпер недели' })).toHaveClass(
      'achievement-details-modal__image',
    );
    expect(screen.queryByText('Выполнено')).not.toBeInTheDocument();
    expect(screen.getByText('Лучший результат')).toBeInTheDocument();
    expect(screen.getByText('Забить 50 голов')).toBeInTheDocument();
  });

  it('uses equipment, career and compact utility actions instead of a card catalog', async () => {
    mockProfileRequest();

    renderProfile();

    const cards = await screen.findByLabelText('Спортивные данные игрока');
    const cardButtons = Array.from(cards.querySelectorAll<HTMLButtonElement>('button'));
    expect(cardButtons.map((button) => button.getAttribute('aria-label'))).toEqual([
      'Открыть инвентарь',
      'Выбрать клюшку',
      'Выбрать коньки',
      'Выбрать питание',
      'Восстановление: 0 минут',
      'Открыть приглашённых друзей',
      'Открыть карточку приглашений',
      'Скопировать код',
      'Скопировать ссылку',
      'Открыть задания',
      'Открыть задание Снайпер недели',
      'Настройки',
      'Открыть раздел «Сюжет»',
    ]);
  });

  it('shows the player trophy showcase under the identity card', async () => {
    mockProfileRequest();
    renderProfile();

    const showcase = await screen.findByLabelText('Витрина наград');
    const passport = screen.getByLabelText('Спортивный паспорт');
    expect(passport).toContainElement(showcase);
    expect(showcase).toHaveTextContent('4Победы в регулярке');
    expect(showcase).toHaveTextContent('2Чемпионства');
    expect(showcase).toHaveTextContent('5Призовые места');
    expect(showcase).toHaveTextContent('11Пройденные челленджи');
    expect(showcase.querySelectorAll('.profile-trophy-showcase__number')).toHaveLength(4);
  });

  it('opens a tournament history modal only for a non-zero trophy section', async () => {
    mockProfileRequest();
    renderProfile();

    fireEvent.click(await screen.findByRole('button', { name: /победы в регулярке/i }));

    const dialog = await screen.findByRole('dialog', { name: 'Победы в регулярке (1)' });
    expect(dialog).toHaveAccessibleName('Победы в регулярке (1)');
    expect(dialog).toHaveTextContent('Кубок открытия');
    expect(dialog).toHaveTextContent('01.08.2026 — 08.08.2026');
    expect(dialog).toHaveTextContent('Победа в регулярном чемпионате');
    expect(screen.getByRole('img', { name: 'Кубок открытия' })).toHaveAttribute('src', '/cup.webp');
  });

  it('reveals tasks for only the selected completed challenge', async () => {
    mockProfileRequest(200, {
      ...profile,
      trophyDetails: {
        ...profile.trophyDetails,
        completedChallenges: [
          ...profile.trophyDetails.completedChallenges,
          {
            id: 'challenge-2',
            title: 'Неделя силы',
            startsAt: '2026-08-17T10:00:00.000Z',
            endsAt: '2026-08-24T10:00:00.000Z',
            tasks: [{ title: 'Сделать силовые броски', progress: 14, target: 10 }],
          },
        ],
      },
    });
    renderProfile();

    fireEvent.click(await screen.findByRole('button', { name: /пройденные челленджи/i }));

    const dialog = await screen.findByRole('dialog', { name: 'Пройденные челленджи (2)' });
    expect(within(dialog).queryByRole('listitem')).not.toBeInTheDocument();
    expect(within(dialog).queryByText('Неделя точности')).not.toBeInTheDocument();

    const firstChallenge = within(dialog).getByRole('button', {
      name: 'Завершён 17 августа, 13:00 МСК',
    });
    expect(firstChallenge).toHaveAttribute('aria-expanded', 'false');
    expect(firstChallenge.querySelector('svg')).toHaveClass(
      'profile-trophy-history__challenge-chevron',
    );

    fireEvent.click(firstChallenge);
    expect(firstChallenge).toHaveAttribute('aria-expanded', 'true');
    expect(within(dialog).getByText('Неделя точности')).toBeInTheDocument();
    expect(within(dialog).getByRole('listitem')).toHaveTextContent('Забросить шайбы');
    expect(within(dialog).getByRole('listitem')).toHaveTextContent('29 / 25');

    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Завершён 24 августа, 13:00 МСК' }),
    );
    expect(within(dialog).queryByText('Забросить шайбы')).not.toBeInTheDocument();
    expect(within(dialog).getByRole('listitem')).toHaveTextContent('Сделать силовые броски');
    expect(within(dialog).getByRole('listitem')).toHaveTextContent('14 / 10');
  });

  it('uses the default tournament artwork when a trophy has no image', async () => {
    mockProfileRequest(200, {
      ...profile,
      trophyDetails: {
        ...profile.trophyDetails,
        regularSeasonWins: [
          {
            ...profile.trophyDetails.regularSeasonWins[0]!,
            title: 'Чемпионат с очень длинным названием',
            imageUrl: null as unknown as string,
          },
        ],
      },
    });
    renderProfile();

    fireEvent.click(await screen.findByRole('button', { name: /победы в регулярке/i }));

    expect(
      screen.getByRole('img', { name: 'Чемпионат с очень длинным названием' }),
    ).toHaveAttribute('src', '/modes/tournaments.webp');
  });

  it('keeps a zero trophy section non-interactive', async () => {
    mockProfileRequest(200, {
      ...profile,
      trophySummary: { ...profile.trophySummary, tournamentChampionships: 0 },
    });
    renderProfile();

    const zeroSection = await screen.findByText('Чемпионства');
    expect(zeroSection.closest('button')).toBeNull();
  });

  it('shows the key sporting metrics inside one passport card', async () => {
    mockProfileRequest();
    renderProfile();

    const passport = await screen.findByLabelText('Спортивный паспорт');
    expect(passport).toHaveTextContent('64Шайбы');
    expect(passport).toHaveTextContent('50,0%Точность');
    expect(passport).toHaveTextContent('7 (12)Дней подряд');
    expect(passport).toHaveTextContent('с14.08.26В игре');
    expect(passport.querySelector('.profile-streak-record')).toHaveTextContent('(12)');
    expect(passport.querySelector('.profile-registration-date')).toHaveTextContent('с14.08.26');
    expect(passport.querySelector('.profile-registration-date__prefix')).toHaveTextContent('с');
    expect(screen.queryByLabelText('Профиль игрока')).not.toBeInTheDocument();
  });

  it('shrinks long profile numbers to keep them inside their cells', async () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.classList.contains('profile-fitted-number') ? 80 : 0;
    });
    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.classList.contains('profile-fitted-number') ? 180 : 0;
    });
    mockProfileRequest(200, {
      ...profile,
      currencyBalance: 99_999_999_999,
      stats: { ...profile.stats, goals: 99_999_999_999 },
    });
    renderProfile();

    await screen.findByLabelText('Спортивный паспорт');
    await waitFor(() => {
      expect(
        screen.getByLabelText('Монеты: 99999999999').querySelector('.profile-fitted-number'),
      ).toHaveStyle({ fontSize: '8px' });
      expect(
        screen.getByLabelText('Главные показатели').querySelector('.profile-fitted-number'),
      ).toHaveStyle({ fontSize: '7.5px' });
    });
  });

  it('shows equipment plus the recovery stock in the inventory strip', async () => {
    mockProfileRequest();
    renderProfile();

    const equipmentCard = await screen.findByLabelText('Инвентарь');
    expect(equipmentCard).toHaveTextContent('18 брКлюшкаЛедяной клинок');
    expect(equipmentCard).toHaveTextContent('7 прКонькиСеверный ход');
    expect(equipmentCard).toHaveTextContent('3 минПитаниеЭнерго-гель');
    expect(equipmentCard).toHaveTextContent('0 минВосстановлениеНет в запасе');
    expect(equipmentCard.querySelector('.profile-loadout')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Ледяной клинок' })).toHaveAttribute(
      'src',
      '/stick.webp',
    );
    expect(screen.getByRole('img', { name: 'Северный ход' })).toHaveAttribute(
      'src',
      '/skates.webp',
    );
    expect(screen.getByRole('img', { name: 'Энерго-гель' })).toHaveAttribute('src', '/food.webp');
    expect(screen.getByRole('img', { name: 'Наборы для восстановления' })).toHaveAttribute(
      'src',
      cosmeticArtworkUrl('/locker-room/v1/recovery.webp'),
    );
  });

  it('shows career recovery as kits and fatigue points', async () => {
    mockProfileRequest(
      200,
      profile,
      undefined,
      [
        {
          id: 'kit',
          kind: 'recovery',
          title: 'Набор',
          imageUrl: '/inventory/recovery-15.webp',
          resourceUnit: 'charge',
          chargesAvailable: 2,
          effectRecoveryMinutes: 15,
        },
      ],
      false,
      undefined,
      undefined,
      true,
    );
    renderProfile();
    fireEvent.click(await screen.findByRole('button', { name: 'Восстановление: 2 набора' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent('до 20 пунктов усталости');
  });

  it('opens recovery stock details instead of the generic equipment page', async () => {
    mockProfileRequest(200, profile, undefined, [
      {
        id: 'recovery-15',
        kind: 'recovery',
        title: 'Малый набор для восстановления',
        imageUrl: '/inventory/recovery-15.webp',
        resourceUnit: 'charge',
        chargesAvailable: 2,
        effectRecoveryMinutes: 15,
      },
      {
        id: 'recovery-60',
        kind: 'recovery',
        title: 'Большой набор для восстановления',
        imageUrl: '/inventory/recovery-60.webp',
        resourceUnit: 'charge',
        chargesAvailable: 1,
        effectRecoveryMinutes: 60,
      },
    ]);
    renderProfile();

    const recovery = await screen.findByRole('button', { name: 'Восстановление: 90 минут' });
    expect(recovery).toHaveTextContent('90');
    expect(recovery).toHaveTextContent('Малый набор для восстановления');
    expect(recovery).not.toHaveTextContent('Минут');
    expect(within(recovery).getByRole('img', { name: 'Малый набор для восстановления' })).toHaveAttribute(
      'src',
      cosmeticArtworkUrl('/locker-room/v1/recovery.webp'),
    );
    fireEvent.click(recovery);

    const dialog = screen.getByRole('dialog', { name: 'Наборы для восстановления' });
    expect(dialog).toHaveTextContent('Малый набор для восстановления');
    expect(dialog).toHaveTextContent('Снимает 15 минут');
    expect(dialog).toHaveTextContent('В запасе: 2');
    expect(dialog).toHaveTextContent('Большой набор для восстановления');
    expect(dialog).toHaveTextContent('Снимает 1 час');
    expect(dialog).toHaveTextContent('В запасе: 1');
    expect(screen.queryByText('equipment screen')).not.toBeInTheDocument();
  });

  it('offers the shop when there are no recovery kits in stock', async () => {
    mockProfileRequest();
    renderProfile();

    fireEvent.click(await screen.findByRole('button', { name: 'Восстановление: 0 минут' }));

    const dialog = screen.getByRole('dialog', { name: 'Наборы для восстановления' });
    expect(dialog).toHaveTextContent('Наборов восстановления пока нет в запасе.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Перейти в магазин' }));
    expect(screen.getByText('inventory shop')).toBeInTheDocument();
  });

  it('shows base equipment artwork without a quantity badge for empty slots', async () => {
    mockProfileRequest(200, profile, {
      stickItemId: null,
      skatesItemId: null,
      nutritionItemId: null,
    });
    renderProfile();

    const equipmentCard = await screen.findByLabelText('Инвентарь');
    expect(equipmentCard).toHaveTextContent('КлюшкаНе выбрано');
    expect(equipmentCard).toHaveTextContent('КонькиНе выбрано');
    expect(equipmentCard).toHaveTextContent('ПитаниеНе выбрано');
    expect(equipmentCard).not.toHaveTextContent('—');
    expect(screen.getByRole('img', { name: 'Базовая клюшка' })).toHaveAttribute(
      'src',
      expect.stringContaining('/locker-room/v1/stick.webp'),
    );
    expect(screen.getByRole('img', { name: 'Базовые коньки' })).toHaveAttribute(
      'src',
      expect.stringContaining('/locker-room/v1/skates.webp'),
    );
    expect(screen.getByRole('img', { name: 'Базовое питание' })).toHaveAttribute(
      'src',
      expect.stringContaining('/locker-room/v1/nutrition-empty.webp'),
    );
  });

  it('replaces legacy equipment artwork in the profile and picker with the current tier art', async () => {
    mockProfileRequest(200, profile, undefined, [], true);
    renderProfile();

    expect(await screen.findByRole('img', { name: 'Ледяной клинок' })).toHaveAttribute(
      'src',
      expect.stringContaining('/locker-room/v1/sticks/bronze.webp'),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Выбрать клюшку' }));
    const dialog = screen.getByRole('dialog', { name: 'Выбрать клюшку' });
    expect(
      within(dialog)
        .getByRole('button', { name: /Ледяной клинок/ })
        .querySelector('img'),
    ).toHaveAttribute('src', expect.stringContaining('/locker-room/v1/sticks/bronze.webp'));
  });

  it('shows the latest earned achievement in the career band', async () => {
    mockProfileRequest();
    renderProfile();

    const career = await screen.findByLabelText('Задания');
    expect(career).toHaveTextContent('Снайпер недели');
    expect(career.querySelector('img')).toHaveAttribute('src', '/achievement-1.webp');
    expect(career.querySelector('.profile-career-list')).toHaveClass('profile-career-list--scroll');
  });

  it('shows the highest completed level on a tiered task in the profile band', async () => {
    mockProfileRequest(200, {
      ...profile,
      achievements: [
        {
          ...profile.achievements[0]!,
          id: 'career-goals',
          title: 'Заброшено шайб',
          status: 'locked',
          isUnlocked: false,
          stage: {
            current: 3,
            total: 8,
            requirement: 'Забросить 10 000 шайб',
            progressValue: 6000,
            targetValue: 10000,
            history: [
              { stageNumber: 1, claimedAt: '2026-09-01T00:00:00.000Z', requirement: '1 000 шайб' },
              { stageNumber: 2, claimedAt: '2026-09-02T00:00:00.000Z', requirement: '5 000 шайб' },
            ],
          },
        },
      ],
    });
    renderProfile();

    const task = await screen.findByRole('button', { name: 'Открыть задание Заброшено шайб', hidden: true });
    expect(within(task).getByText('Ур. 2/8')).toHaveClass('profile-career-award__level');
    expect(screen.getByText('Задания · 0/1, уровни · 2/8')).toBeInTheDocument();

    fireEvent.click(task);
    const details = within(screen.getByRole('dialog', { name: 'Заброшено шайб' }));
    expect(details.getByText('Текущий уровень — 2/8')).toHaveClass('achievement-details-modal__level');
    expect(details.queryByText('Пройдено 2 из 8 уровней')).toBeNull();
    expect(details.getByText('Задание для уровня 3').closest('.achievement-stage-details')?.parentElement).toBe(
      screen.getByRole('dialog', { name: 'Заброшено шайб' }).querySelector(':scope > div:last-child'),
    );
    expect(details.getByText('Задание для уровня 3')).toBeInTheDocument();
    expect(details.getByText('6 000 / 10 000')).toBeInTheDocument();
    expect(details.queryByText('Далее — уровень 4')).toBeNull();
  });

  it('uses the compact achievement title treatment for training monster', async () => {
    mockProfileRequest(200, {
      ...profile,
      achievements: [
        {
          ...profile.achievements[0]!,
          id: 'training-monster',
          title: 'Тренировочный монстр',
        },
      ],
    });
    renderProfile();

    const achievement = await screen.findByRole('button', {
      name: 'Открыть задание Тренировочный монстр',
      hidden: true,
    });
    expect(achievement.querySelector('.profile-achievement-title')).toHaveClass(
      'profile-achievement-title--compact',
    );
  });

  it('orders earned achievements from newest to oldest in the career band', async () => {
    mockProfileRequest(200, {
      ...profile,
      achievements: [
        {
          ...profile.achievements[0]!,
          id: 'older',
          title: 'Первая шайба',
          completedAt: '2026-08-01T10:00:00.000Z',
        },
        {
          ...profile.achievements[0]!,
          id: 'newer',
          title: 'Новая награда',
          completedAt: '2026-09-01T10:00:00.000Z',
        },
        {
          ...profile.achievements[0]!,
          id: 'invalid-date',
          title: 'Награда с неверной датой',
          completedAt: 'неверная дата',
        },
      ],
    });
    renderProfile();

    const career = await screen.findByLabelText('Задания');
    const achievementButtons = within(career).getAllByRole('button', {
      name: /Открыть задание/,
      hidden: true,
    });

    expect(achievementButtons.map((button) => button.textContent)).toEqual([
      'Новая награда',
      'Первая шайба',
      'Награда с неверной датой',
    ]);
  });

  it('shows the empty achievement message directly in the shared career panel', async () => {
    mockProfileRequest(200, { ...profile, achievements: [] });
    renderProfile();

    const career = await screen.findByLabelText('Задания');
    const panel = career.querySelector('.profile-career-panel');
    const emptyCopy = screen.getByText('Первая награда ещё впереди');

    expect(emptyCopy.parentElement).toBe(panel);
    expect(emptyCopy).toHaveClass('profile-career-empty-copy');
    expect(emptyCopy).not.toHaveClass('glass');
  });

  it('uses the shared glass surface treatment for the new profile sections', async () => {
    mockProfileRequest();

    renderProfile();

    const profileCard = await screen.findByLabelText('Инвентарь');
    expect(profileCard.querySelector('.profile-equipment-panel')).toHaveClass('glass');
    expect(profileCard).not.toHaveClass('section-card-surface');
  });

  it('shows a retryable profile error instead of fabricated balances', async () => {
    mockProfileRequest(500);

    renderProfile();

    expect(await screen.findByRole('alert')).toHaveTextContent('Не удалось загрузить профиль');
    expect(screen.getByRole('button', { name: 'Повторить' })).toBeInTheDocument();
    expect(screen.queryByLabelText(/Монеты:/)).not.toBeInTheDocument();
  });

  it('does not substitute zero balances when the profile response is incomplete', async () => {
    const { currencyBalance, starBalance, experienceBalance, ...incompleteProfile } = profile;
    void currencyBalance;
    void starBalance;
    void experienceBalance;
    mockProfileRequest(200, incompleteProfile);

    renderProfile();

    expect(await screen.findByRole('alert')).toHaveTextContent('Не удалось загрузить профиль');
    expect(screen.queryByLabelText(/Монеты:/)).not.toBeInTheDocument();
  });
});
