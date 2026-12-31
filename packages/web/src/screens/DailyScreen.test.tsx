import { FloatingShortcut } from '../components/FloatingShortcut.js';
import * as venueScenes from '../components/venueScenes.js';
import {classicTeam,classicShot,getSessionPhaseOffsets,DEFAULT_MARKSMANSHIP_V6_SCORING_RULES} from '@hockey/game-core';
import {GameMenuProvider,useGameMenu} from '../city/GameMenuContext.js';
import { arenaDuelCtaLabel } from '../city/GameHub.js';
import {GameEntryRoute} from '../app/GameEntryRoute.js';
import {VenuePanorama} from '../components/VenuePanorama.js';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

vi.hoisted(() => {
  const prototype = globalThis.HTMLCanvasElement?.prototype;
  if (prototype === undefined) return;
  Object.defineProperty(prototype, 'getContext', {
    configurable: true,
    value: () => null,
  });
});
import { render, screen, waitFor, fireEvent, act, within, cleanup } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation, useNavigate } from 'react-router-dom';
import { Suspense } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createDuelStumbleRandomness,
  DAILY_PERIOD_SPEED_PRESETS,
  DEFAULT_DUEL_INVENTORY_TIMING,
  STICK_NEUTRAL,
  getGoalie,
} from '@hockey/game-core';

const designSystemCss = readFileSync(resolve(process.cwd(), 'src/app/design-system.css'), 'utf8');
import {
  DailyScreen,
  DuelListCard,
  AmateurDuelPlayView,
  DuelInventoryMiniHud,
  GameHub,
  DEMO_SPEED_OVERRIDES,
  DemoCompletionModal,
  DUEL_INVENTORY_ICON_GLASS_STYLE,
  createClassicTournamentCondition,
  dailyCharacterVisuals,
  demoCharacterVisuals,
  duelBackLabel,
  duelAdmissionErrorCopy,
  duelEquipmentEffectLabel,
  duelEventTiming,
  duelRinkPrimaryLabel,
  duelExpiredPeriodPresentation,
  duelInventoryBadgeLabel,
  duelInventoryItemRemaining,
  duelScoreboardOpponent,
  duelRinkReadyPresenceForMatch,
  initialGameRouteState,
  initialTrainingCatalogAfterRefresh,
  initialTrainingCatalogAfterCompletion,
  isDuelInventoryLow,
  isDuelLoadoutEditable,
  isDuelReadyPresenceState,
  tournamentNextGameDisplay,
  tournamentAttemptRefetchInterval,
  tournamentDuelBackPath,
  trainingProgressLabel,
  trainingDebugSettingsForHost,
} from './DailyScreen.js';
import * as PlayViewModule from '../game/PlayView.js';
import { dailyGoalkeeperOptions } from '../game/dailyGoalkeeper.js';
import { PlayView, duelFatigueNoticeLabel, duelPrimaryButtonLabel } from '../game/PlayView.js';
import { useAuthStore } from '../auth/authStore.js';
import { useDailyStore } from '../stores/dailyStore.js';
import { setLastSeenAt } from '../stores/seenPeriods.js';
import { useTrainingSessionStore } from '../stores/trainingSessionStore.js';
import { useClassicTournamentStore } from '../stores/classicTournamentStore.js';
import { useAmateurDuelStore } from '../stores/amateurDuelStore.js';
import type { DailyStateResponse, PeriodLogEntry } from '../api/duel.js';
import type { TrainingStateResponse } from '../api/training.js';
import type { InitialTrainingCatalogResponse } from '../api/initialTraining.js';
import type { AmateurDuelMatchState } from '../api/amateurDuel.js';
import type { BonusGameCard } from '../api/bonusGames.js';
import type { ClassicTournamentState } from '../api/tournamentClassic.js';
import { useAmateurAccessToastStore } from '../amateur/amateurAccessStore.js';
import { ApiError } from '../api/apiFetch.js';
import { splitDuelResultRows } from '../components/duel/AmateurDuelHistoryTab.js';

vi.mock('../api/cosmetics.js', () => ({
  fetchCosmetics: vi.fn(async () => ({
    products: [], selectedUniformId: null, selectedArenaId: null,
    balances: { coins: 0, stars: 0 }, amateur: true,
  })),
}));
vi.mock('../components/OpenWindowTrainingPlay.js', () => ({
  OpenWindowTrainingPlay: ({ stepKey }: { stepKey: string }) =>
    <div data-testid="open-window-training-play">Новый курс: {stepKey}</div>,
}));
vi.mock('../components/OpenWindowObservationPlay.js', () => ({
  OpenWindowObservationPlay: ({ stepKey }: { stepKey: string }) =>
    <div data-testid="open-window-observation-play">Наблюдение: {stepKey}</div>,
}));

describe('demo pace', () => {
  it('uses the approved faster puck speed while leaving character pacing distinct', () => {
    expect(DEMO_SPEED_OVERRIDES.puckSpeed).toBe(1);
    expect(DEMO_SPEED_OVERRIDES.shooterFreq).toBe(0.45);
    expect(DEMO_SPEED_OVERRIDES.goalieFreq).toBe(0.4);
  });

  it('keeps every moving element slower than each ordinary game period', () => {
    for (const preset of DAILY_PERIOD_SPEED_PRESETS) {
      expect(DEMO_SPEED_OVERRIDES.goalFreq).toBeLessThan(preset.goalFrequency);
      expect(DEMO_SPEED_OVERRIDES.goalieFreq).toBeLessThan(preset.goalieFrequency);
      expect(DEMO_SPEED_OVERRIDES.shooterFreq).toBeLessThan(preset.shooterFrequency);
      expect(DEMO_SPEED_OVERRIDES.puckSpeed).toBeLessThan(preset.puckSpeedPerMs);
    }
  });
});

describe('duel history calendar result rows', () => {
  it.each([
    [5, [5]],
    [6, [4, 2]],
    [8, [4, 4]],
    [22, [11, 11]],
  ])('splits %i results into at most two stable rows', (count, expectedRowSizes) => {
    expect(splitDuelResultRows(Array.from({ length: count }, (_, index) => index)))
      .toEqual(expectedRowSizes.map((size, rowIndex) => {
        const offset = expectedRowSizes.slice(0, rowIndex).reduce((total, value) => total + value, 0);
        return Array.from({ length: size }, (_, index) => index + offset);
      }));
  });
});

describe('demo completion', () => {
  it('keeps the final two words of the explanation together', () => {
    render(
      <DemoCompletionModal
        goals={0}
        shots={30}
        botUsername=""
        telegramPending={false}
        telegramError={null}
        vkPending={false}
        vkError={null}
        onTelegramAuth={vi.fn()}
        onVkLogin={vi.fn()}
      />,
    );
    expect(screen.getByRole('dialog', { name: 'Демо завершено' }).textContent).toContain(
      'режимы\u00a0игры',
    );
  });

  it('uses the shared result modal and login button styling', () => {
    render(
      <DemoCompletionModal
        goals={4}
        shots={30}
        botUsername=""
        telegramPending={false}
        telegramError={null}
        vkPending={false}
        vkError={null}
        onTelegramAuth={vi.fn()}
        onVkLogin={vi.fn()}
      />,
    );
    const dialog = screen.getByRole('dialog', { name: 'Демо завершено' });
    expect(dialog).toHaveClass('modal-backdrop');
    expect(within(dialog).getByText('Первый период сыгран')).toHaveClass('modal-title');
    const vkButton = within(dialog).getByRole('button', { name: 'Войти через ВКонтакте' });
    expect(vkButton).toHaveClass('login-screen__auth-button', 'login-screen__auth-button--vk');
    expect(vkButton.querySelector('.login-screen__auth-icon')).not.toBeNull();
  });
});

describe('duel admission conflict copy', () => {
  it('shows the structured limit and Moscow retry time', () => {
    expect(duelAdmissionErrorCopy(new ApiError(409, 'conflict', 'Ошибка', {
      duelLimit: { reason: 'daily', retryAt: '2026-09-22T21:00:00Z' },
    }))).toContain('Дневной лимит дуэлей исчерпан. Снова доступно 23.09.2026, 00:00:00 (МСК).');
  });

  it('explains the outgoing invitation limit without a retry time', () => {
    expect(duelAdmissionErrorCopy(new ApiError(409, 'conflict', 'Ошибка', {
      duelLimit: { reason: 'outgoing' },
    }))).toBe('Достигнут лимит исходящих вызовов.');
  });
});

vi.mock('../game/PixiStage.js', () => ({
  PixiStage: () => <div data-testid="pixi-stage-stub" />,
}));
vi.mock('../game/RinkSvg.js', () => ({
  RinkSvg: () => <div data-testid="rink-svg-stub" />,
}));

const refreshAfterGameExit = vi.hoisted(() => vi.fn(async () => undefined));

vi.mock('../onboarding/OnboardingGate.js', () => ({
  useOnboardingGate: () => ({ refreshAfterGameExit }),
}));

const baseState: DailyStateResponse = {
  state: 'idle',
  current_period: 0,
  current_period_shots: 0,
  current_period_goals: 0,
  daily_total_shots: 0,
  daily_total_goals: 0,
  lifetime_total_shots: 0,
  lifetime_total_goals: 0,
  amateur_unlock_goals_required: 300,
  period_started_at: null,
  period_ends_at: null,
  break_ends_at: null,
  day_date: '2026-04-25',
  next_day_starts_at: '2026-04-26T00:00:00.000Z',
  server_now: '2026-04-25T12:00:00.000Z',
  daily_seed: null,
  goalie_id: 'rookie',
  shots_per_period: 30,
  total_periods: 3,
  period_speed_presets: [...DAILY_PERIOD_SPEED_PRESETS],
  recent_periods: [],
  previous_game: null,
  training_cooldown_ends_at: null,
};

const trainingIdleState: TrainingStateResponse = {
  state: 'idle',
  selected_period: null,
  shots_taken: 0,
  goals: 0,
  shots_limit: 500,
  day_date: '2026-04-25',
  next_day_starts_at: '2026-04-26T00:00:00.000Z',
  training_seed: null,
  started_at: null,
  server_now: '2026-04-25T12:00:00.000Z',
  goalie_id: 'rookie',
  period_speed_presets: [...DAILY_PERIOD_SPEED_PRESETS],
  tournament_day_locked: false,
  tournament_day_starts_at: null,
};

const trainingActiveState: TrainingStateResponse = {
  ...trainingIdleState,
  state: 'active',
  selected_period: 2,
  shots_taken: 12,
  goals: 5,
  training_seed: 'a'.repeat(64),
  started_at: '2026-04-25T11:55:00.000Z',
};

const initialTrainingCatalog: InitialTrainingCatalogResponse = {
  enabled: true,
  completed_count: 0,
  beginner_training_completed: false,
  total_count: 7,
  open_training_unlocked: false,
  open_training_unlock_source: null,
  gameplay_lock: null,
  advanced_training: {
    enabled: true,
    access: {
      amateur_completed: true,
      beginner_training_completed: false,
      unlocked: false,
    },
    completed_count: 0,
    total_count: 8,
    exercises: [],
  },
  exercises: [
    ['first-shot', 'Первый бросок', 'available', 10],
    ['three-positions', 'Три позиции', 'locked', 9],
    ['follow-the-goal', 'Следи за воротами', 'locked', 10],
    ['moving-goal', 'Три зоны', 'locked', 9],
    ['find-the-gap', 'Три зоны с вратарём', 'locked', 9],
    ['pressure-window', 'Меняй стороны', 'locked', 6],
    ['game-pace', 'Игровой темп', 'locked', 6],
  ].map(([key, title, state, targetGoals], index) => ({
    key,
    position: index + 1,
    title,
    description: `Описание: ${title}`,
    targetGoals,
    rewardStars: 1,
    rewardExperience: 1,
    state,
  })) as InitialTrainingCatalogResponse['exercises'],
};

describe('daily character visuals', () => {
  it('uses street characters only for the beginner court', () => {
    expect(dailyCharacterVisuals(false)).toMatchObject({
      playerOptions: {
        spriteUrls: {
          left: '/sprites/street-player-left.webp',
          right: '/sprites/street-player-right.webp',
        },
      },
      goalieOptions: {
        idleSpriteUrl: '/sprites/training-goalie-amateur.webp',
        saveSpriteUrl: '/sprites/training-goalie-amateur-save.webp',
      },
    });
    expect(dailyCharacterVisuals(true)).toMatchObject({
      cosmeticAppearanceMode: 'player-only',
      goalieOptions: { idleSpriteUrl: '/sprites/test-goalie-black.webp', saveSpriteUrl: '/sprites/test-goalie-black-save.webp' },
    });
  });
});

describe('daily and training appearance routing', () => {
  it('keeps shortcuts floating outside the training header and history', async () => {
    vi.mocked(fetch).mockImplementation(async input => {
      const url = String(input);
      if (url.includes('training/course')) return Response.json(initialTrainingCatalog);
      if (url.includes('training/history')) return Response.json({sessions: [], nextOffset: null});
      return Response.json(url.includes('training/state') ? {...trainingIdleState, career: {amateur: true}} : baseState);
    });
    render(<QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={['/?view=training&section=open&from=sections']}>
        <GameMenuProvider>
          <DailyScreen />
          {['games', 'chat'].map(name => <FloatingShortcut key={name} storagePrefix={name}
            label={name} count={1} badgeLabel={name} icon={name} onOpen={() => {}} />)}
        </GameMenuProvider>
      </MemoryRouter>
    </QueryClientProvider>);
    const header = (await screen.findByRole('heading', {name:'Тренировка'})).parentElement!;
    expect(header).not.toContainElement(screen.getByRole('button', {name:'games'}));
    fireEvent.click(screen.getByRole('tab', {name:'История'}));
    expect(header).not.toContainElement(screen.getByRole('button', {name:'chat'}));
  });

  const trainingGear = {
    equipped: {}, items: { stick: [], skates: [], nutrition: [
      { id: 'charge', kind: 'nutrition', title: 'Заряд', chargesAvailable: 60000, resourceCapacity: 120000, rarity: 'rare' },
    ] },
    preferences: { replacementRules: {}, nutritionFor: 'both' },
    goalieItems: [{ id: 'storm', kind: 'goalie_skates', title: 'Шторм', chargesAvailable: 50, resourceCapacity: 100, rarity: 'rare' }],
  };

  it.each([true, false, undefined])('keeps the rink button disabled after the shot limit (amateur=%s)', async amateur => {
    const closed = {
      ...trainingActiveState, state: 'closed', shots_taken: 100, shots_limit: 100, goals: 44,
      ...(amateur === undefined ? {} : { career: { amateur } }),
    };
    vi.mocked(fetch).mockImplementation(async input => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('training/course')) return Response.json(initialTrainingCatalog);
      if (url.includes('training/state')) return Response.json(closed);
      if (url.includes('training/goalie')) return Response.json({ state: 'idle' });
      return Response.json(baseState);
    });
    renderWith(['/?view=training&section=open&from=sections']);
    await screen.findByText(/Тренировка на сегодня завершена/);
    const button = screen.getByRole('button', { name: 'На лёд' });
    expect(button).toBeVisible();
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(screen.getByText('44%')).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Настройка тренировки' })).toBeNull();
    if (amateur) {
      fireEvent.click(screen.getByRole('tab', { name: 'Вратарь' }));
      await waitFor(() => expect(screen.getByRole('button', { name: 'На лёд' })).toBeEnabled());
    }
  });

  it.each([false,true])('uses the career open setup before entering the rink (amateur=%s)',async amateur=>{
    const player={levels:[0,0,0],forms:[80,80,80],fatigue:0};
    const team=classicTeam(player,player,{});
    const requests:string[]=[];
    const state={...trainingIdleState,career:{amateur,skater:team,ownGoalie:false,team:null,activeMs:0},
      preparation:{player:0,goalie:amateur?0:null,skillUnits:amateur?[0,0,0,0,0,0]:[0,0,0]}};
    vi.mocked(fetch).mockImplementation(async input=>{
      const url=String(input);requests.push(url);
      if(url.includes('training/course'))return Response.json(initialTrainingCatalog);
      if(url.includes('training/state'))return Response.json(state);
      if(url.includes('inventory/me'))return Response.json(trainingGear);
      if(url.includes('training/keeper'))return Response.json({team,units:[0,0,0],history:[]});
      return Response.json(baseState);
    });
    let props:PlayViewModule.PlayViewProps<TrainingStateResponse>|undefined;
    vi.spyOn(PlayViewModule,'PlayView').mockImplementation(p=>{props=p as PlayViewModule.PlayViewProps<TrainingStateResponse>;return <div data-testid="ready-rink"/>});
    renderWith(['/?view=training&section=open&from=sections']);
    await screen.findByRole('heading',{name:'Открытая тренировка'});
    expect(screen.getByRole('button',{name:'Назад'})).toHaveAttribute('data-section-back');
    expect(screen.getByRole('table',{name:'Навыки хоккеиста'})).toBeVisible();
    if(amateur){
      fireEvent.click(screen.getByRole('tab',{name:'Свой'}));
      fireEvent.click(await screen.findByRole('button',{name:'Показатели вратаря'}));
      expect(await screen.findByRole('region',{name:'Награда вратаря'})).toBeVisible();
      fireEvent.click(screen.getByRole('tab',{name:'Случайный'}));
      expect(screen.queryByRole('button',{name:'Показатели вратаря'})).toBeNull();
    }else{
      expect(screen.queryByRole('tab',{name:/Вратарь|Свой|Случайный/})).toBeNull();
      expect(requests.some(url=>/training\/(goalie|keeper)|inventory\/me/.test(url))).toBe(false);
    }
    fireEvent.click(screen.getByRole('button',{name:'На лёд'}));
    await screen.findByTestId('ready-rink');
    expect(props?.rinkCover).toBeFalsy();
    expect(props?.readyPresence).toEqual({playerReady:true,goalieReady:true});
  });

  it('uses the career open setup from the quick games panel',async()=>{
    const player={levels:[0,0,0],forms:[80,80,80],fatigue:0};
    const state={...trainingIdleState,career:{amateur:false,skater:classicTeam(player,player,{}),ownGoalie:false,team:null,activeMs:0}, preparation:{player:0,goalie:null,skillUnits:[0,0,0]}};
    vi.mocked(fetch).mockImplementation(async input=>Response.json(String(input).includes('training/state')?state:baseState));
    vi.spyOn(PlayViewModule,'PlayView').mockImplementation(()=> <div data-testid="old-rink"/>);
    renderWith(['/?view=training&play=1']);
    await screen.findByRole('heading',{name:'Открытая тренировка'});
    expect(screen.queryByTestId('old-rink')).toBeNull();
    expect(screen.queryByRole('tab',{name:'Свой'})).toBeNull();
  });

  it('redirects a novice from a legacy keeper URL without requesting the keeper',async()=>{
    const calls:string[]=[];
    vi.mocked(fetch).mockImplementation(async input=>{
      const url=String(input);calls.push(url);
      if(url.includes('training/course'))return Response.json(initialTrainingCatalog);
      return Response.json(url.includes('training/state')?{...trainingIdleState,career:{amateur:false}}:baseState);
    });
    renderWith(['/?view=training&section=keeper&play=1']);
    await screen.findByRole('region',{name:'Информация о тренировке'});
    expect(calls.some(url=>/training\/(goalie|keeper)/.test(url))).toBe(false);
  });

  it('uses the live keeper builder from the training tab and returns to open practice',async()=>{
    const {Assets}=await import('pixi.js');
    const assets=vi.spyOn(Assets,'load').mockResolvedValue({width:90,height:110});
    const athlete={levels:[0,0,0],forms:[80,80,80],fatigue:0};
    vi.mocked(fetch).mockImplementation(async input=>{
      const url=input instanceof Request?input.url:String(input);
      if(url.includes('training/course'))return Response.json(initialTrainingCatalog);
      if(url.includes('training/state'))return Response.json({...trainingIdleState,career:{amateur:true}});
      if(url.includes('training/goalie'))return Response.json({state:'idle',builder:true});
      if(url.includes('inventory/me'))return Response.json(trainingGear);
      if(url.includes('training/keeper'))return Response.json({team:classicTeam(athlete,athlete,{}),units:[0,0,0],remaining:{speed:3900,defense:3900,endurance:3900},history:[]});
      return Response.json(baseState);
    });
    try{
      renderWith(['/?view=training&section=open&from=sections']);
      fireEvent.click(await screen.findByRole('tab',{name:'Вратарь'}));
      expect(await screen.findByRole('button',{name:'Слалом'})).toBeVisible();
      expect(document.querySelector('.shortcut-dock')).toBeNull();
      for (const name of ['Скорость', 'Защита', 'Выносливость']) {
        fireEvent.click(screen.getByRole('tab', {name}));
        const gear = await screen.findByRole('group', {name: 'Подготовка вратаря'});
        expect(gear.closest('.ice-athlete')).not.toBeNull();
        expect(within(gear).getByText('Клубная защита')).toBeVisible();
        expect(screen.queryByRole('heading', {name: 'Инвентарь'})).toBeNull();
      }
      fireEvent.click(within(screen.getByRole('tablist',{name:'Вид тренировки'})).getByRole('tab',{name:'Тренировка'}));
      expect(await screen.findByRole('tab',{name:'Хоккеист'})).toHaveAttribute('aria-selected','true');
    }finally{assets.mockRestore()}
  });

  it.each([true, false])('selects the training athlete before entering the rink (%s)', async (amateur) => {
    const calls: string[] = [];
    vi.mocked(fetch).mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      calls.push(url);
      if (url.includes('training/course')) return Response.json(initialTrainingCatalog);
      if (url.includes('training/state')) return Response.json({ ...trainingIdleState, career: { amateur } });
      if (url.includes('training/history')) return Response.json({ sessions: [], nextOffset: null });
      if (url.includes('training/goalie')) return Response.json({
        state: 'idle', rules: { speed: { goal: 18, shots: 40, rounds: 1, limit: 40000 } },
      });
      return Response.json(baseState);
    });
    renderWith(['/?view=training&section=open&from=sections']);
    await screen.findByRole('button', { name: 'На лёд' });
    expect(document.querySelector('.shortcut-dock')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Тренировка вратаря' })).toBeNull();
    if (!amateur) {
      expect(screen.queryByRole('tab', { name: 'Вратарь' })).toBeNull();
      return;
    }
    expect(screen.getByRole('tab', { name: 'Хоккеист' })).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByRole('tab', { name: 'Вратарь' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'История' }));
    await waitFor(() => expect(calls.some(url => url.includes('training/history') && url.includes('athlete=goalie'))).toBe(true));
    fireEvent.click(screen.getByRole('tab', { name: 'Сегодня' }));
    fireEvent.click(await screen.findByRole('button', { name: 'На лёд' }));
    await screen.findByRole('region', { name: 'Тренировка вратаря' });
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'К тренировкам' }));
    expect(await screen.findByRole('tab', { name: 'Вратарь' })).toHaveAttribute('aria-selected', 'true');
  });

  it.each(['speed', 'defense', 'endurance', 'own'])('connects ice fatigue only for participating athletes in %s training', async skill => {
    const player = { levels: [0, 0, 0], forms: [80, 80, 80], fatigue: 13 };
    const team = classicTeam(player, { ...player, fatigue: 37 }, {});
    const career = { amateur: true, ownGoalie: true, skater: team, team, activeMs: 0 };
    const drill = {
      state: 'active', skill, team, serverMs: Date.now(), shots: 0, saves: [0],
      rules: { [skill]: { goal: 12, shots: 30, rounds: 1, limit: 0 } },
    };
    vi.mocked(fetch).mockImplementation(async input => Response.json(
      String(input).includes('training/goalie') ? drill : { ...trainingActiveState, career },
    ));
    const seen = vi.spyOn(PlayViewModule, 'PlayView').mockImplementation(() => <div data-testid="ice-training" />);
    renderWith(['/?view=training&section=' + (skill === 'own' ? 'open' : 'keeper') + '&play=1']);
    await screen.findByTestId('ice-training');
    const props = seen.mock.lastCall?.[0];
    expect(props?.iceFatigue).toEqual(skill === 'own' ? { skater: team, ownGoalie: team } : { ownGoalie: team });
    if (skill !== 'own') {
      expect(props?.cosmeticAppearanceMode).toBe('goalie-only');
      expect(props?.playerOptions).toEqual(PlayViewModule.TRAINING_STREET_PLAYER_OPTIONS);
    }
  });

  it('shows independent keeper targets and the completed daily receipt', async () => {
    const rules={
      speed:{goal:16,rewardUnits:3900,skillUnits:187200,shots:40,rounds:1,limit:40000},
      defense:{goal:17,rewardUnits:0,shots:30,rounds:1,limit:0},
      endurance:{goal:12,rewardUnits:3900,skillUnits:187200,shots:30,rounds:3,limit:0},
    };
    let sent: unknown;
    vi.mocked(fetch).mockImplementation(async(input,init)=>{
      const url=String(input);
      if(url.includes('inventory/me')) return Response.json(trainingGear);
      const drill=url.includes('training/goalie');
      const body=drill?JSON.parse(String(init?.body)):{};
      if (body.action === 'start') sent = body;
      const response=body.action==='start'?{state:'closed',skill:body.skill,rules,earned:27,target:36,
        speeds:{periodNumber:1,goalFrequency:0.5,goalieFrequency:0.52,shooterFrequency:0.45,puckSpeedPerMs:0.7},
        shots:90,saves:[21,3,12],gains:[0,0,2925],serverMs:Date.now()}:{state:'idle',rules};
      return new Response(JSON.stringify(drill?response:url.includes('training/state')?trainingIdleState:baseState),
        {status:200,headers:{'content-type':'application/json'}});
    });
    renderWith(['/?view=training&section=keeper&play=1']);
    const modal = await screen.findByRole('region', { name: 'Тренировка вратаря' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(within(modal).getByText(/тренер/i)).toBeVisible();
    expect(within(modal).getByText(/16 сейвов за 40 секунд/)).toBeVisible();
    expect(within(modal).getByRole('region',{name:'Награда за тренировку'})).toHaveTextContent('Скорость+0,52Уровень 50 → 50,52');
    fireEvent.click(within(modal).getByRole('tab', { name: 'Защита' }));
    expect(within(modal).getByText(/17 сейвов за 30 бросков/)).toBeVisible();
    expect(within(modal).getByRole('region',{name:'Награда за тренировку'})).toHaveTextContent('ЗащитаМаксимум');
    const skates = await within(modal).findByRole('button', { name: /Коньки вратаря.*Клубные коньки/ });
    expect(within(skates).getByText('Клубные коньки').textContent).toBe('Клубные\nконьки');
    const pads = within(modal).getByRole('button', { name: /Защита вратаря.*Клубная защита/ });
    expect(within(pads).getByText('Клубная защита').textContent).toBe('Клубная\nзащита');
    expect(within(modal).queryByRole('button', { name: /Клюшка/ })).toBeNull();
    fireEvent.click(skates);
    fireEvent.click(await screen.findByRole('button', { name: /Шторм/ }));
    expect(sent).toBeUndefined();
    fireEvent.click(within(modal).getByRole('tab', { name: 'Выносливость' }));
    expect(within(modal).getByRole('region',{name:'Награда за тренировку'})).toHaveTextContent('Выносливость+0,52');
    expect(screen.getByText(/По 12 сейвов за 30 бросков/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'НАЧАТЬ' }));
    expect(await screen.findByText(/Зачтено сейвов 27 из 36/)).toBeInTheDocument();
    expect(sent).toMatchObject({ skill: 'endurance', gear: { goalieSkatesItemId: 'storm' } });
    await waitFor(() => expect(screen.getByText('Прогресс вратаря')).toBeVisible());
    expect(screen.getByText('+0,39')).toBeInTheDocument();
  });

  it.each(['daily','training'] as const)('supplies guest gear for a new %s period', async mode => {
    const athlete = {levels:[0,0,0],forms:[80,80,80],fatigue:0};
    const team = classicTeam(athlete, athlete, { stick:3, skates:3 });
    const career = { ...team, gearVersion:151, amateur:true, skater:team, team:null, ownGoalie:false, activeMs:0 };
    const seen = vi.spyOn(PlayViewModule, 'PlayView').mockImplementation(() => <div data-testid="gear-shot" />);
    vi.mocked(fetch).mockImplementation(async input => new Response(JSON.stringify(
      String(input).includes('training/state') ? {...trainingActiveState,career} :
        {...baseState,state:'period_active',current_period:1,daily_seed:'test',career,aim:82.2}
    ),{status:200,headers:{'content-type':'application/json'}}));
    renderWith([mode==='daily'?'/?view=daily&play=1':'/?view=training&section=open&play=1']);
    await screen.findByTestId('gear-shot');
    expect(seen.mock.lastCall?.[0].stickEffects?.aim).toBe(mode==='daily'?82.2:undefined);
    expect(seen.mock.lastCall?.[0].stickEffects?.career).toEqual({edge:1,postCut:0.25});
    expect(seen.mock.lastCall?.[0].iceFatigue?.skater?.player.fatigue).toBe(0);
    expect(seen.mock.lastCall?.[0].iceFatigue?.ownGoalie ?? null).toBeNull();
  });

  it('keeps daily shot count, goals and accuracy on returning to open ice', async()=>{
    const athlete={levels:[0,0,0],forms:[80,80,80],fatigue:0};
    const career={amateur:true,ownGoalie:false,skater:classicTeam(athlete,athlete,{}),team:null,activeMs:32000};
    const session={...trainingActiveState,career,shots_limit:100,shots_taken:2,goals:1};
    vi.mocked(fetch).mockImplementation(async input=>Response.json(String(input).includes('training/state')?session:baseState));
    renderWith(['/?view=training&section=open&play=1']);
    const board=await screen.findByRole('region',{name:'Игровое табло'});
    expect(await screen.findByRole('region',{name:'Награда хоккеиста'})).toBeVisible();
    expect(screen.queryByText(/к приросту выносливости|За оставшиеся 98 бросков/)).toBeNull();
    expect(screen.queryByText('Статистика бросков')).toBeNull();
    expect(board).toHaveTextContent('2/100');
    expect(board).toHaveTextContent(/ТОЧНОСТЬ\s*50%/);
    expect(board).toHaveTextContent(/ГОЛЫ\s*1/);
    expect(board).toHaveTextContent(/НА ЛЬДУ\s*00:00/);
  });

  it('prepares an open career session on the rink without a period picker', async()=>{
    const team=classicTeam({levels:[0,0,0],forms:[80,80,80],fatigue:0},{levels:[0,0,0],forms:[80,80,80],fatigue:0},{});
    const career={amateur:true,ownGoalie:false,skater:team,team:null,activeMs:0};
    let sent:unknown;
    vi.mocked(fetch).mockImplementation(async(input,init)=>{
      const url=String(input);
      if(url.includes('inventory/me')) return Response.json(trainingGear);
      if(url.includes('training/start')) sent=JSON.parse(String(init?.body));
      return new Response(JSON.stringify(url.includes('training/start')?{...trainingActiveState,career:{...career,gearVersion:158,ownGoalie:true,team}}:
        url.includes('training/state')?{...trainingIdleState,career,preparation:{player:13,goalie:37,playerRewards:[600,1500,600],goalieRewards:[1200,300,1200],skillUnits:[0,0,73440,0,623700,0]}}:baseState),
        {status:200,headers:{'content-type':'application/json'}});
    });
    renderWith(['/?view=training&section=open&play=1']);
    const modal = await screen.findByRole('region', { name: 'Тренировка хоккеиста' });
    expect(screen.queryByRole('dialog')).toBeNull();
    const skates = await within(modal).findByRole('button', { name: /Коньки · Клубные коньки/ });
    expect(within(skates).getByText('Клубные коньки').textContent).toBe('Клубные\nконьки');
    expect(within(modal).queryByRole('button', { name: /Коньки вратаря/ })).toBeNull();
    expect(sent).toBeUndefined();
    expect(modal).toHaveTextContent('Стандартный вратарь лиги');
    expect(modal).not.toHaveTextContent('За оставшиеся 100 бросков');
    expect(modal).not.toHaveTextContent('к приросту выносливости');
    expect(within(modal).getByRole('region',{name:'Награда хоккеиста'})).toHaveTextContent('Скорость+2,5');
    expect(within(modal).queryByRole('region',{name:'Награда вратаря'})).toBeNull();
    expect(within(modal).queryByRole('slider')).toBeNull();
    fireEvent.click(within(modal).getByRole('tab', { name: 'Свой' }));
    const keeperReward = within(modal).getByRole('region', { name: 'Награда вратаря' });
    expect(keeperReward).toHaveTextContent('Защита+0,0399,97 → 100');
    expect(within(modal).getByRole('region', { name: 'Награда хоккеиста' }).nextElementSibling).toBe(keeperReward);
    expect(keeperReward.nextElementSibling).toBeNull();
    expect(screen.getByRole('progressbar',{name:'Усталость вратаря'})).toHaveAttribute('aria-valuenow','37');
    expect(screen.getByRole('progressbar',{name:'Усталость'})).toHaveAttribute('aria-valuenow','13');
    expect(screen.queryByText('1 период')).toBeNull();
    expect(within(modal).getAllByText('Клубные коньки')).toHaveLength(2);
    const player = within(within(modal).getByRole('group', {name:'Подготовка хоккеиста'}));
    const goalie = within(within(modal).getByRole('group', {name:'Подготовка вратаря'}));
    const emptyFood = 'Спортпитание · Без питания';
    const food = 'Спортпитание · Заряд · 50%';
    expect(player.getByRole('button', {name:emptyFood})).toBeInTheDocument();
    fireEvent.click(goalie.getByRole('button', {name:emptyFood}));
    fireEvent.click(screen.getByRole('button', {name:'Вратарю'}));
    fireEvent.click(screen.getByRole('button', {name:/Заряд/}));
    expect(goalie.getByRole('button', {name:food})).toBeInTheDocument();
    fireEvent.click(player.getByRole('button', {name:emptyFood}));
    fireEvent.click(screen.getByRole('button', {name:'Обоим'}));
    fireEvent.click(screen.getByRole('button', {name:'Закрыть'}));
    expect(within(modal).getAllByRole('button', {name:food})).toHaveLength(2);
    fireEvent.click(goalie.getByRole('button', {name:food}));
    fireEvent.click(screen.getByRole('button', {name:'Никому'}));
    fireEvent.click(screen.getByRole('button', {name:'Закрыть'}));
    expect(within(modal).getAllByRole('button', {name:emptyFood})).toHaveLength(2);
    fireEvent.click(player.getByRole('button', {name:emptyFood}));
    fireEvent.click(screen.getByRole('button', {name:'Хоккеисту'}));
    fireEvent.click(screen.getByRole('button', {name:'Закрыть'}));
    expect(player.getByRole('button', {name:food})).toBeInTheDocument();
    expect(goalie.getByRole('button', {name:emptyFood})).toBeInTheDocument();
    fireEvent.click(within(modal).getByRole('button', { name: /Коньки вратаря/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Шторм/ }));
    fireEvent.click(within(modal).getByRole('tab', { name: 'Клубный' }));
    expect(within(modal).queryByText('Шторм')).toBeNull();
    fireEvent.click(within(modal).getByRole('tab', { name: 'Свой' }));
    expect(within(modal).getByText('Шторм')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'НАЧАТЬ' }));
    await waitFor(()=>expect(sent).toMatchObject({goalie:'own',gear:{goalieSkatesItemId:'storm',nutritionFor:'player',nutritionItemId:'charge'}}));
    expect(await screen.findByRole('button',{name:'БРОСОК'})).toBeInTheDocument();
    expect(screen.getByText('ТОЧНОСТЬ')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', {name:'К тренировке'}));
    await waitFor(() => {
      const exit = vi.mocked(fetch).mock.calls.find(([url]) => String(url).endsWith('/training/presence'));
      expect(JSON.parse(String(exit?.[1]?.body))).toEqual({ training_seed: trainingActiveState.training_seed, active: false });
    });
  });

  it('lets an amateur pick only skater gear for this daily game', async () => {
    const daily = {...baseState,career:{amateur:true,player:{fatigue:24,forms:[80,80,80],levels:[0,0,0]}}};
    const inventory = {equipped:{stickItemId:'a'},items:{stick:[{id:'a',kind:'stick',rarity:'common',
      title:'Лёд',chargesAvailable:10,chargesPerPurchase:20,resourceUnit:'shot'}],skates:[],nutrition:[]},
      preferences:{replacementRules:{},nutritionFor:'both'},goalieItems:[]};
    let releaseInventory!: () => void;
    const loadingInventory = new Promise<void>(resolve => { releaseInventory = resolve; });
    let body:unknown;
    vi.mocked(fetch).mockImplementation(async (input,init) => {
      const url=String(input);
      if (url.includes('inventory/me')) await loadingInventory;
      if(url.includes('period/start')) body=JSON.parse(String(init?.body??'{}'));
      return new Response(JSON.stringify(url.includes('inventory/me')?inventory:url.includes('/duel/training/state')?trainingIdleState:daily),
        {status:200,headers:{'content-type':'application/json'}});
    });
    renderWith(['/?view=daily&play=1']);
    const panel = await screen.findByRole('region', { name: 'Подготовка хоккеиста' });
    expect(panel).toHaveClass('career-solo--gear');
    expect(within(panel).queryByRole('group', { name: 'Инвентарь' })).toBeNull();
    releaseInventory();
    const gear = await within(panel).findByRole('group', { name: 'Инвентарь' });
    expect(within(gear).getByText('Инвентарь')).toBeVisible();
    expect(within(gear).getAllByRole('button')).toHaveLength(3);
    const stick = within(gear).getByRole('button', { name: /Клюшка.*Лёд.*50%/ });
    for (const kind of ['Клюшка', 'Коньки', 'Спортпитание']) {
      const category = within(gear).getByText(kind);
      expect(category).toBeVisible();
      expect(category.nextElementSibling).toHaveClass('daily-gear-icon');
      expect(category.nextElementSibling?.nextElementSibling).toHaveClass('daily-gear-caption');
    }
    expect(within(stick).getByText('Лёд')).toBeVisible();
    expect(within(stick).getByText('50%').closest('.daily-gear-icon')).not.toBeNull();
    const skates = within(gear).getByRole('button', { name: 'Коньки · Клубные коньки · ∞' });
    expect(within(skates).getByText('Клубные коньки').textContent).toBe('Клубные\nконьки');
    expect(within(gear).getByText('∞').closest('.daily-gear-icon')).not.toBeNull();
    expect(within(gear).getByText('Без питания')).toBeVisible();
    expect(within(gear).queryByRole('progressbar')).toBeNull();
    expect(screen.getByRole('progressbar', { name: 'Усталость' })).toHaveAttribute('aria-valuenow', '24');
    fireEvent.click(stick);
    expect(screen.getByText('На все периоды ежедневной игры')).toBeInTheDocument();
    expect(screen.queryByText(/на эту дуэль/i)).toBeNull();
    const picker = within(screen.getByRole('dialog'));
    const item = within(picker.getByRole('button', { name: /Лёд/ }));
    await waitFor(() => expect(item.getByText('10 бросков · 50%')).toBeVisible());
    expect(item.getByText('10 бросков · 50%').closest('button')?.querySelector('[data-tier]')).toBeInTheDocument();
    expect(picker.getByText('∞')).toBeVisible();
    expect(picker.queryByText(/Без покупок/)).toBeNull();
    const rule = picker.getByRole('combobox', { name: 'Автозамена из запаса' });
    fireEvent.click(rule);
    fireEvent.keyDown(rule, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(rule).toBeVisible();
    fireEvent.click(rule);
    fireEvent.click(screen.getByRole('option', { name: 'Лучший доступный' }));
    expect(rule).toHaveTextContent('Лучший доступный');
    fireEvent.click(screen.getByText('Клубная клюшка'));
    expect(within(stick).getByText('Клубная клюшка')).toBeVisible();
    expect(within(stick).getByText('∞')).toBeVisible();
    expect(screen.queryByRole('button',{name:/Защита вратаря/})).toBeNull();
    expect(screen.getByText('24%')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:'НАЧАТЬ'}));
    await waitFor(()=>expect(body).toMatchObject({gear:{stickItemId:null}}),{timeout:3000});
  });

  it.each([
    { amateur: true, day: '2026-12-08', period: 1 },
    { amateur: true, day: '2026-12-08', period: 3 },
    { amateur: true, day: '2026-12-09', period: 1 },
    { amateur: false, day: '2026-12-08', period: 1 },
  ])('passes the server date keeper for amateur=$amateur, $day period $period', async ({ amateur, day, period }) => {
    let props: PlayViewModule.PlayViewProps<DailyStateResponse> | undefined;
    vi.spyOn(PlayViewModule, 'PlayView').mockImplementation(value => {
      props = value as PlayViewModule.PlayViewProps<DailyStateResponse>;
      return <div data-testid="daily-appearance" />;
    });
    const level = amateur ? 'amateur' : 'beginner';
    useAuthStore.setState({ user: { id: 'u1', displayName: 'Tester', competitionLevel: level } });
    const daily = { ...baseState, state: 'period_active', day_date: day, current_period: period,
      daily_seed: 'daily-appearance', lifetime_total_goals: amateur ? 1000 : 0 };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async input => new Response(JSON.stringify(
      String(input).includes('/me') ? { competitionLevel: level } : String(input).includes('/duel/training/state') ? trainingIdleState : daily,
    ), { status: 200, headers: { 'content-type': 'application/json' } }));
    renderWith(['/?view=daily&play=1']);
    await screen.findByTestId('daily-appearance');
    await waitFor(() => expect(props?.goalieOptions).toEqual(amateur
      ? dailyGoalkeeperOptions(day) : PlayViewModule.TRAINING_AMATEUR_GOALIE_OPTIONS));
    expect(props?.cosmeticAppearanceMode).toBe(amateur ? 'player-only' : undefined);
    if (!amateur) expect(props?.playerOptions).toEqual(PlayViewModule.TRAINING_STREET_PLAYER_OPTIONS);
  });

  it('enables equipped player and goalkeeper uniforms on the training route', async () => {
    let props: PlayViewModule.PlayViewProps<TrainingStateResponse> | undefined;
    vi.spyOn(PlayViewModule, 'PlayView').mockImplementation(value => {
      props = value as PlayViewModule.PlayViewProps<TrainingStateResponse>;
      return <div data-testid="training-appearance" />;
    });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async input => new Response(JSON.stringify(
      String(input).includes('/duel/training/state') ? trainingActiveState : baseState,
    ), { status: 200, headers: { 'content-type': 'application/json' } }));
    renderWith(['/?view=training&section=open&play=1']);
    await screen.findByTestId('training-appearance');
    expect(props?.cosmeticAppearanceMode).toBe('training');
  });
});

describe('demo character visuals', () => {
  it('uses the beginner courtyard player and goalie sprites', () => {
    expect(demoCharacterVisuals()).toMatchObject({
      playerOptions: {
        spriteUrls: {
          left: '/sprites/street-player-left.webp',
          right: '/sprites/street-player-right.webp',
        },
      },
      goalieOptions: {
        idleSpriteUrl: '/sprites/training-goalie-amateur.webp',
        saveSpriteUrl: '/sprites/training-goalie-amateur-save.webp',
      },
    });
  });
});

describe('training progress label', () => {
  it('does not present an unhydrated training limit as a factual score', () => {
    expect(trainingProgressLabel(null)).toBe('Загрузка тренировки…');
    expect(trainingProgressLabel(trainingIdleState)).toBe('0/500 бросков сегодня');
  });
});

const challengeTemplates = [
  {
    id: 'classic-template',
    title: 'Классика',
    duel_kind: 'classic',
    total_periods: 3,
    shots_per_period: 30,
    period_duration_ms: 1_200_000,
    period_rules: [1, 2, 3].map((periodNumber) => ({
      periodNumber,
      mode: 'quota',
      durationMs: 1_200_000,
      shotsLimit: 30,
    })),
  },
  {
    id: 'mix-template',
    title: 'Микс',
    duel_kind: 'express_plus',
    total_periods: 2,
    shots_per_period: 30,
    period_duration_ms: 180_000,
    period_rules: [
      { periodNumber: 1, mode: 'quota', durationMs: 180_000, shotsLimit: 30 },
      { periodNumber: 2, mode: 'time_attack', durationMs: 180_000, shotsLimit: null },
    ],
  },
  {
    id: 'express-template',
    title: 'Экспресс',
    duel_kind: 'express',
    total_periods: 1,
    shots_per_period: 30,
    period_duration_ms: 180_000,
    period_rules: [{ periodNumber: 1, mode: 'time_attack', durationMs: 180_000, shotsLimit: null }],
  },
];

const classicIdleState: ClassicTournamentState = {
  ...baseState,
  tournament_id: 'classic-1',
  tournament_title: 'Кубок классики',
  tournament_day: 1,
  player_id: '00000000-0000-4000-8000-000000000902',
  session_id: 'classic-session-1',
  expired: false,
  closes_at: '2030-09-01T21:00:00.000Z',
  period_duration_ms: 1_200_000,
  break_duration_ms: 900_000,
  base_period_speed_presets: [...DAILY_PERIOD_SPEED_PRESETS],
  daily_seed: 'classic-seed',
  loadout: { items: [] },
  loadout_editable: true,
  inventory_available: [],
  inventory_consumption: [],
  current_period_inventory_consumption: [],
  result: null,
};

const settledDuelMatch: AmateurDuelMatchState = {
  id: 'match-1',
  template_id: 'template-1',
  status: 'settled',
  source: 'challenge',
  venue_role: 'neutral',
  ranked: true,
  season_key: '2026-05',
  duel_kind: 'express',
  home_user_id: 'u1',
  venue_policy: 'direct_challenge',
  arena: {
    id: 'arena-beach',
    slug: 'beach',
    title: 'Пляж',
    artwork_url: '/bonus-games/arenas/beach.webp',
    thumbnail_url: '/bonus-games/arenas/beach.webp',
  },
  starts_at: '2026-05-16T10:00:00.000Z',
  ends_at: '2026-05-16T12:00:00.000Z',
  ready_expires_at: null,
  cooldown_user_id: null,
  cooldown_until: null,
  stake_amount: 0,
  entry_fee_amount: 0,
  bank_amount: 0,
  winner_user_id: 'u1',
  outcome: 'challenger_win',
  settled_reason: 'completed',
  earned_reward: { stars: 3, experience: 3 },
  accepted_at: '2026-05-16T10:00:00.000Z',
  settled_at: '2026-05-16T10:03:00.000Z',
  created_at: '2026-05-16T09:55:00.000Z',
  server_now: '2026-05-16T10:03:00.000Z',
  period_started_at: null,
  period_ends_at: null,
  break_ends_at: null,
  rules: {
    templateId: 'template-1',
    title: 'Экспресс',
    description: '',
    difficulty: 'easy',
    duelKind: 'express',
    duelVariant: 'time_attack',
    rankedEnabled: true,
    matchmakingEnabled: true,
    totalPeriods: 1,
    shotsPerPeriod: 30,
    periodDurationMs: 180000,
    breakDurationMs: 0,
    periodRules: [{ periodNumber: 1, mode: 'time_attack', durationMs: 180000, shotsLimit: null }],
    challengeTtlMs: 1800000,
    readyDurationMs: 300000,
    readyNoShowCooldownMs: 900000,
    matchmakingTimeoutMs: 180000,
    rankedDailyLimit: 100,
    rankedSameOpponentLimit: 100,
    powerCap: 100,
    goalieId: 'rookie',
    periodSpeedPresets: [...DAILY_PERIOD_SPEED_PRESETS],
    noInventoryTiming: {
      skates: DEFAULT_DUEL_INVENTORY_TIMING,
      nutrition: DEFAULT_DUEL_INVENTORY_TIMING,
    },
    stakeAmount: 0,
    entryFeeAmount: 0,
    requiredInventoryItemId: null,
    inventoryChargesPerPeriod: 0,
    winPoints: 3,
    drawPoints: 1,
    winCurrencyReward: 0,
    drawCurrencyReward: 0,
    winStarReward: 0,
  },
  me: {
    user_id: 'u1',
    display_name: 'Tester',
    avatar_url: null,
    side: 'challenger',
    state: 'completed',
    current_period: 1,
    shots_taken: 12,
    goals: 3,
    accuracy: 25,
    active_duration_ms: 180000,
    active_duration_seconds: 180,
    result_points: 3,
    current_period_shots: 0,
    current_period_goals: 0,
    ready_at: null,
    period_started_at: null,
    period_ends_at: null,
    break_ends_at: null,
    loadout: { items: [], powerScore: 0, powerCap: 100 },
    inventory_available: [],
    inventory_report: [],
  },
  opponent: {
    user_id: 'u2',
    display_name: 'Duel Opponent',
    avatar_url: null,
    side: 'opponent',
    state: 'completed',
    current_period: 1,
    shots_taken: 10,
    goals: 1,
    accuracy: 10,
    active_duration_ms: 180000,
    active_duration_seconds: 180,
    result_points: 0,
    current_period_shots: 0,
    current_period_goals: 0,
    ready_at: null,
    period_started_at: null,
    period_ends_at: null,
    break_ends_at: null,
    loadout: { items: [], powerScore: 0, powerCap: 100 },
    inventory_available: [],
    inventory_report: [],
  },
  match_seed: 'seed',
  current_period_shots: 12,
  current_period_goals: 3,
  period_speed_presets: [...DAILY_PERIOD_SPEED_PRESETS],
  stick_effects: STICK_NEUTRAL,
  recent_periods: [
    {
      period_number: 1,
      shots_taken: 12,
      goals: 3,
      duration_ms: 180000,
      closed_reason: 'quota',
      ended_at: '2026-05-16T10:03:00.000Z',
    },
  ],
  opponent_recent_periods: [
    {
      period_number: 1,
      shots_taken: 10,
      goals: 1,
      duration_ms: 180000,
      closed_reason: 'quota',
      ended_at: '2026-05-16T10:03:00.000Z',
    },
  ],
};

function LocationProbe(): JSX.Element {
  const location = useLocation();
  return <div aria-label="location">{`${location.pathname}${location.search}`}</div>;
}

function renderWith(
  initialEntries: string[] = ['/'],
  routeControl?: JSX.Element,
  client = new QueryClient({
    defaultOptions: { mutations: { retry: false }, queries: { retry: false } },
  }),
  panorama=false,
) {
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter
        initialEntries={initialEntries}
        future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
      >
        {panorama ? <VenuePanorama level="amateur" owner="u1"><DailyScreen/></VenuePanorama> : <DailyScreen />}
        <LocationProbe />
        {routeControl}
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

async function findArenaCta(articleName: string): Promise<HTMLElement> {
  await screen.findByRole('article', { name: articleName });
  return screen.getByRole('button', { name: 'На лёд' });
}

beforeEach(() => {
  refreshAfterGameExit.mockClear();
  localStorage.clear();
  useAuthStore.getState().setSession({
    accessToken: 'token',
    refreshToken: 'r',
    user: { id: 'u1', displayName: 'Tester', competitionLevel: 'amateur' },
  });
  useDailyStore.setState({
    data: null,
    deferredState: null,
    loading: false,
    inFlight: false,
    error: null,
  });
  useTrainingSessionStore.setState({ data: null, loading: false, inFlight: false, error: null });
  useClassicTournamentStore.setState({
    tournamentId: null,
    data: null,
    loading: false,
    inFlight: false,
    error: null,
  });
  useAmateurDuelStore.setState({
    match: null,
    loading: false,
    inFlight: false,
    error: null,
  });
  useAmateurAccessToastStore.setState({ toast: null, sequence: 0 });
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = input instanceof Request ? input.url : String(input);
    return new Response(
      JSON.stringify(url.includes('/duel/training/state') ? trainingIdleState : baseState),
      {
        status: 200,
        headers: { 'content-type': 'application/json' },
      },
    );
  });
});

afterEach(() => {
  act(() => cleanup());
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('arena level presentation', () => {
  it('raises only the amateur cube on regular and compact viewports', () => {
    expect(designSystemCss).toMatch(
      /\.arena-video-cube__plate--amateur\s*\{[^}]*top:\s*-11\.8vh;[^}]*width:\s*min\(85\.5%,\s*374px\);/s,
    );
    expect(designSystemCss).toMatch(
      /@media \(max-height:\s*700px\)[\s\S]*?\.arena-video-cube__plate--amateur\s*\{[^}]*top:\s*-7vh;[^}]*width:\s*min\(84%,\s*344px\);/s,
    );
    expect(designSystemCss).toMatch(
      /\.arena-video-cube__plate--beginner\s*\{\s*top:\s*-1vh;\s*\}/s,
    );
  });
});

describe('DailyScreen', () => {
  it.each(['break_active', 'accepted'] as const)('keeps spent skates visible between career Mix periods in %s', async state => {
    const now = Date.now();
    const athlete = { levels: [0, 0, 0], forms: [80, 80, 80], fatigue: 0 };
    const skates = {
      id: 'my-skates', kind: 'skates', title: 'Коньки', rarity: 'common',
      powerScore: 0, duelPeriodCost: 0, chargesReserved: 0, resourceUnit: 'distance',
    } as const;
    const totals = {played:0,wins:0,draws:0,goals:0,shots:0,saves:0,activeMs:0,recent:[]};
    const match: AmateurDuelMatchState = {
      ...settledDuelMatch, source: 'challenge', status: 'active', outcome: null, settled_at: null,
      opponent: {...settledDuelMatch.opponent, team:classicTeam(athlete, athlete, {})},
      head_to_head: {me:totals, opponent:totals},
      rules: { ...settledDuelMatch.rules, duelKind: 'express_plus', totalPeriods: 2 },
      server_now: new Date(now).toISOString(),
      starts_at: new Date(now - 100000).toISOString(), ends_at: new Date(now + 600000).toISOString(),
      break_ends_at: state === 'break_active' ? new Date(now + 60000).toISOString() : null,
      me: {
        ...settledDuelMatch.me, state, current_period: 1,
        team: classicTeam(athlete, athlete, { skates: 1 }),
        loadout: { powerScore: 0, powerCap: 100, items: [{ ...skates, resourceAvailable: 50 }] },
        inventory_available: [{ ...skates, description: '', imageUrl: null, chargesAvailable: 50 }],
        inventory_report: [{ periodNumber: 1, consumed: [{ ...skates, charges: 12, remainingReserved: 38 }] }],
      },
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async input => new Response(JSON.stringify(
      String(input).includes('/matches/') ? { match } : { items: [] }),
      { status: 200, headers: { 'content-type': 'application/json' } }));
    renderWith(['/?view=amateur&match=match-1&play=1']);
    const button = await screen.findByRole('button', { name: /^Коньки:/ });
    expect(button).toBeDisabled();
    await waitFor(() => expect(button).toHaveTextContent('38'));
    fireEvent.click(screen.getByRole('button', {name: /Сравнить с Duel Opponent/}));
    expect(screen.getByText('Личные встречи')).toBeInTheDocument();
  });

  it.each([1,2])('shows both break gear groups during opponent period %i and switches only match gear', async opponentPeriod => {
    const { inventoryWithItems } = await import('../section-preview/fixtures.js');
    const now = Date.now();
    const inventory = structuredClone(inventoryWithItems);
    inventory.preferences = {replacementRules:{}, nutritionFor:'both'};
    const stick = inventory.items.stick[0]!;
    Object.assign(stick, {chargesAvailable:10, resourceCapacity:20});
    const athlete = { levels:[0,0,0], forms:[80,80,80], fatigue:0 };
    const match = {
      ...settledDuelMatch, source:'challenge', status:'active', outcome:null, settled_at:null,
      rules:{...settledDuelMatch.rules, duelKind:'express_plus', totalPeriods:2},
      server_now:new Date(now).toISOString(), starts_at:new Date(now-30000).toISOString(),
      ends_at:new Date(now+600000).toISOString(), break_ends_at:new Date(now+60000).toISOString(),
      opponent:{...settledDuelMatch.opponent,state:'period_active',current_period:opponentPeriod},
      me:{...settledDuelMatch.me, state:'break_active',current_period:1,
        classic:classicTeam(athlete,athlete,{}),break_balances:{[stick.id]:9},break_gear:{
          stick:{id:stick.id,remaining:9,capacity:20,rarity:stick.rarity},
          goalie_protection:{id:'pads',remaining:1,capacity:200,rarity:'rare'},
        }},
    };
    const writes: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (init?.method === 'PATCH') {
        writes.push(url);
        const {loadout} = JSON.parse(String(init.body));
        expect(loadout).toMatchObject({slot:'stick',id:null,period:1});
        Reflect.deleteProperty(match.me.break_gear, 'stick');
      }
      return Response.json(url.includes('/matches/') ? {match} : inventory);
    });
    renderWith(['/?view=amateur&match=match-1&play=1']);
    const player = await screen.findByLabelText('Инвентарь хоккеиста');
    const goalie = screen.getByLabelText('Инвентарь вратаря');
    const pads = within(goalie).getByLabelText('Защита вратаря · <1%');
    expect(pads).toBeVisible();
    if (opponentPeriod === 2) expect(pads).toBeDisabled();
    else {
      fireEvent.click(pads);
      await waitFor(() => expect(screen.getByText('Со 2-го периода соперника')).toBeVisible());
      fireEvent.click(screen.getByRole('button',{name:'Закрыть'}));
    }
    expect(within(goalie).getByLabelText('Коньки вратаря · ∞')).toBeVisible();
    expect(within(player).getByLabelText('Питание · —')).toBeVisible();
    fireEvent.click(within(player).getByLabelText('Клюшка · 45%'));
    await waitFor(() => expect(screen.getByText('Со 2-го периода')).toBeVisible());
    expect(screen.getByRole('button',{name:/Бронзовая клюшка.*45%/})).toBeVisible();
    fireEvent.click(await screen.findByRole('button',{name:/Клубная клюшка/}));
    expect(await screen.findByLabelText('Клюшка · ∞')).toBeVisible();
    expect(writes.some(url=>url.includes('/inventory/equipment'))).toBe(false);
  });

  it('updates the Mix break countdown across second boundaries between polls', async () => {
    vi.useFakeTimers();
    const now = Date.now();
    vi.spyOn(performance, 'now').mockImplementation(() => Date.now() - now);
    let props: PlayViewModule.PlayViewProps<AmateurDuelMatchState> | undefined;
    vi.spyOn(PlayViewModule, 'PlayView').mockImplementation(value => {
      props = value as PlayViewModule.PlayViewProps<AmateurDuelMatchState>;
      return <div />;
    });
    const snapshot: AmateurDuelMatchState = {
      ...settledDuelMatch, status: 'active', outcome: null, settled_at: null,
      rules: {...settledDuelMatch.rules, duelKind: 'express_plus', totalPeriods: 2, breakDurationMs: 60000},
      server_now: new Date(now).toISOString(), received_at_performance_ms: 0,
      starts_at: new Date(now - 100000).toISOString(), ends_at: new Date(now + 600000).toISOString(),
      period_started_at: null, period_ends_at: null, break_ends_at: new Date(now + 59200).toISOString(),
      me: {...settledDuelMatch.me, state: 'break_active', current_period: 1},
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async input => new Response(JSON.stringify(
      String(input).includes('/matches/') ? {match: snapshot} : {sticks: [], skates: [], nutrition: [], inventory: [], items: []}),
      {status: 200, headers: {'content-type': 'application/json'}}));
    renderWith(['/?view=amateur&match=match-1&play=1']);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(props!.timer).toBe('00:59');
    await act(async () => { await vi.advanceTimersByTimeAsync(250); });
    expect(props!.timer).toBe('00:58');
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(props!.timer).toBe('00:57');
  });

  it.each(['break_active', 'completed', 'settled'] as const)('keeps the final Mix shot on the ice when polling confirms %s before puck contact', async(transition)=>{
    let props: PlayViewModule.PlayViewProps<AmateurDuelMatchState> | undefined;
    vi.spyOn(PlayViewModule,'PlayView').mockImplementation(value=>{
      props=value as PlayViewModule.PlayViewProps<AmateurDuelMatchState>;
      return <div data-testid="mix-last-shot"/>;
    });
    const now=Date.now();
    const snapshot:AmateurDuelMatchState={...settledDuelMatch,status:'active',outcome:null,settled_at:null,state_revision:1,
      rules:{...settledDuelMatch.rules,duelKind:'express_plus',totalPeriods:2,breakDurationMs:60000},
      server_now:new Date(now).toISOString(),starts_at:new Date(now-100000).toISOString(),ends_at:new Date(now+600000).toISOString(),
      period_started_at:new Date(now-100000).toISOString(),period_ends_at:new Date(now+80000).toISOString(),
      current_period_shots:29,current_period_goals:28,
      me:{...settledDuelMatch.me,state:'period_active',current_period:transition === 'break_active' ? 1 : 2,current_period_shots:29,current_period_goals:28,shots_taken:29,goals:28}};
    vi.spyOn(globalThis,'fetch').mockImplementation(async input=>new Response(JSON.stringify(
      String(input).includes('/matches/')?{match:snapshot}:{sticks:[],skates:[],nutrition:[],inventory:[],items:[]}),
      {status:200,headers:{'content-type':'application/json'}}));
    renderWith(['/?view=amateur&match=match-1&play=1']);await screen.findByTestId('mix-last-shot');
    act(()=>{props!.onShotSubmissionCountChange?.(1);props!.onShotResolved?.({shotIndex:30,result:{type:'goal'}} as Parameters<NonNullable<PlayViewModule.PlayViewProps<AmateurDuelMatchState>['onShotResolved']>>[0]);});
    act(()=>useAmateurDuelStore.getState().applyState({...snapshot,state_revision:2,status:transition === 'settled' ? 'settled' : 'active',period_started_at:null,period_ends_at:null,
      break_ends_at:transition === 'break_active' ? new Date(now+60000).toISOString() : null,current_period_shots:0,current_period_goals:0,
      me:{...snapshot.me,state:transition === 'break_active' ? 'break_active' : 'completed',current_period_shots:0,current_period_goals:0,shots_taken:30,goals:29}}));
    expect(props!.active).toBe(true);
    expect(props!.periodNumber).toBe(snapshot.me.current_period);
    expect(props!.timerLabel).not.toBe('Перерыв');
    act(()=>{props!.onShotSubmissionCountChange?.(0);props!.onResultVisibilityChange?.(false);});
    expect(props!.active).toBe(false);
    if (transition === 'break_active') expect(props!.timerLabel).toBe('Перерыв');
  });

  it('samples continuous duel time at the tap, without waiting for another React render', async () => {
    const now = Date.now();
    let monotonic = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => monotonic);
    let sample: (() => number) | undefined;
    vi.spyOn(PlayViewModule, 'PlayView').mockImplementation(props => {
      sample = props.getPeriodElapsedMs;
      return <div data-testid="clock-probe" />;
    });
    const snapshot: AmateurDuelMatchState = {...settledDuelMatch, status: 'active',
      server_now: new Date(now).toISOString(), received_at_performance_ms: 1000,
      ends_at: new Date(now + 600000).toISOString(), period_ends_at: new Date(now + 149000).toISOString(),
      rules: {...settledDuelMatch.rules, duelKind: 'sniper', scoredClockVersion: 2, shotResultPauseMs: 1000},
      me: {...settledDuelMatch.me, state: 'period_active', clock: {periodElapsedMs: 1000, totalActiveMs: 1000, remainingMs: 149000, running: true}},
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async input => {
      const url = input instanceof Request ? input.url : String(input);
      return new Response(JSON.stringify(url.includes('/matches/') ? {match: snapshot} :
        {sticks: [], skates: [], nutrition: [], inventory: [], items: []}),
        {status: 200, headers: {'content-type': 'application/json'}});
    });
    const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
    render(<QueryClientProvider client={client}><MemoryRouter>
      <AmateurDuelPlayView matchId={snapshot.id} tournamentId={null} tournamentFixtureId={null} onBack={() => {}} />
    </MemoryRouter></QueryClientProvider>);
    await waitFor(() => expect(sample).toBeTypeOf('function'));
    const before = sample!();
    monotonic += 750;
    expect(sample!() - before).toBe(750);
  });

  it.each((['classic', 'express', 'express_plus', 'sniper', 'marathon', 'rhythm'] as const)
    .flatMap(duelKind => (['challenge', 'tournament'] as const).map(source => ({ duelKind, source }))))(
    'career $source $duelKind runs the same clock, keeper and shot as the server without showing rival fatigue',
    async ({ duelKind, source }) => {
    const a = classicTeam(
      { levels: duelKind === 'sniper' || duelKind === 'rhythm' ? [0, 100, 0] : [100, 100, 100], forms: [100, 100, 100], fatigue: 0 },
      { levels: [0, 0, 0], forms: [80, 80, 80], fatigue: 0 },
      {},
    );
    const b = classicTeam(a.goalie, a.goalie, {});
    let props: PlayViewModule.PlayViewProps<AmateurDuelMatchState> | undefined;
    vi.spyOn(PlayViewModule, 'PlayView').mockImplementation((value) => {
      props = value as PlayViewModule.PlayViewProps<AmateurDuelMatchState>;
      return <div data-testid="classic-probe">{props.scoreboardAccessory}</div>;
    });
    const now = Date.now();
    const snapshot: AmateurDuelMatchState = {
      ...settledDuelMatch,
      source,
      status: 'active',
      outcome: null,
      settled_at: null,
      state_revision: 0,
      match_seed: 'ice',
      stick_effects: {...STICK_NEUTRAL,aim:82.2,adaptiveGap:true},
      ...(duelKind === 'rhythm' ? { current_period_shots: 5 } : {}),
      server_now: new Date(now).toISOString(),
      ends_at: new Date(now + 600000).toISOString(),
      rules: {
        ...settledDuelMatch.rules,
        duelKind,
        ...(duelKind === 'sniper' ? { sniperScoring: DEFAULT_MARKSMANSHIP_V6_SCORING_RULES } : {}),
        ...(duelKind === 'marathon' ? { marathonWindowMs: 4000 as const } : {}),
        ...(duelKind === 'rhythm' ? { rhythmVersion: 4 as const } : {}),
        scoredClockVersion: 2,
        shotResultPauseMs: 700,
      },
      me: {
        ...settledDuelMatch.me,
        classic: a,
        ...(duelKind === 'rhythm' ? { rhythm_shots: [
          { tapTime: 385, flightMs: 502 / 0.7, goal: false, travel: 0.5005, boardContacts: 0 },
          ...[1610, 2915, 4160, 5510].map((tapTime, i) => ({
            tapTime, flightMs: 520 / 0.7, goal: true,
            travel: (tapTime - (502 + i * 520) / 0.7) * 0.0013, boardContacts: [1, 2, 2, 3][i]!,
          })),
        ] } : {}),
        state: 'period_active',
        clock: { periodElapsedMs: 0, totalActiveMs: 0, remainingMs: 60000, running: true },
      },
      opponent: { ...settledDuelMatch.opponent, classic: b },
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input) =>
        new Response(
          JSON.stringify(String(input).includes('/matches/') ? { match: snapshot } : { items: [] }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
    );
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <AmateurDuelPlayView
            matchId={snapshot.id}
            tournamentId={null}
            tournamentFixtureId={null}
            onBack={() => {}}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await waitFor(() => expect(props?.shotResultPauseMs).toBe(700));
    expect(props?.separatePeriodClock).toBe(true);
    expect(props?.iceFatigue).toEqual({ skater: a });
    expect(props?.rightHudAddon).toBeUndefined();
    expect(props?.courtMotionTime?.('goalie', 8000)).toBe(7850);
    expect(props?.courtMotionTime?.('goal', 8000)).toBe(8000);
    expect(props?.canStartAction?.()).toBe(true);
    const current = useAmateurDuelStore.getState().match!;
    const after = Date.now();
    const pauseEnd = new Date(after + 650).toISOString();
    act(() =>
      useAmateurDuelStore
        .getState()
        .applyState({
          ...current,
          state_revision: 25,
          server_now: new Date(after).toISOString(),
          received_at_performance_ms: performance.now(),
          me: {
            ...current.me,
            result_pause_starts_at: new Date(after - 50).toISOString(),
            result_pause_ends_at: pauseEnd,
          },
        }),
    );
    expect(props?.canStartAction?.()).toBe(false);
    expect(props?.sceneTimeScale?.(1000)).toBe(0);
    for (const ms of [50, 777, 2000, 3000, 8900, ...Array.from({length:200},(_,i)=>i*47)]) {
      const offsets = getSessionPhaseOffsets('ice');
      const expected = classicShot({
        attack: a,
        defense: b,
        aim:82.2,adaptiveGap:true,
        sceneMs: ms,
        shooterMs: ms,
        seed: 's',
        index: 1,
        offsets,
      });
      expect(
        props?.shotResolver?.({
          input: { tapTime: ms, shooterTapTime: ms },
          seed: 's',
          shotIndex: 1,
          phaseOffsets: offsets,
        } as PlayViewModule.PlayShotContext),
      ).toEqual({ ...expected.result, post: expected.post, contactMs: expected.flightMs, saveBox: expected.saveBox });
    }
    if (duelKind === 'rhythm') {
      expect(screen.getByText('Серия 4')).toBeInTheDocument();
      const elapsed = (ms: number) => act(() => {
        props!.onSceneClock!(ms - 3500, ms - 3500 - (502 + 4 * 520) / 0.7);
      });
      elapsed(11613);
      expect(screen.getByText('Серия 4')).toBeInTheDocument();
      elapsed(11614);
      expect(screen.queryByText('Серия 4')).toBeNull();
    }
    if (duelKind === 'sniper') {
      const notify = (scene: number, shooter: number, index: number) => act(() => {
        props!.shotResolver!({
          input: { tapTime: scene, shooterTapTime: shooter }, seed: 's',
          shotIndex: index, phaseOffsets: getSessionPhaseOffsets('ice'),
        } as PlayViewModule.PlayShotContext);
        props!.onResultVisibilityChange?.(true);
      });
      notify(1615, 1615 - 502 / 0.7, 2);
      expect(screen.getByLabelText('Очки за бросок')).toHaveTextContent('Меткий+1,4');
      notify(385, 385, 1);
      expect(screen.queryByLabelText('Очки за бросок')).toBeNull();
    }
  });

  it('waits for all queued shots before leaving or explicitly finishing an expired period', async () => {
    let props: PlayViewModule.PlayViewProps<AmateurDuelMatchState> | undefined;
    vi.spyOn(PlayViewModule,'PlayView').mockImplementation(value=>{
      props=value as PlayViewModule.PlayViewProps<AmateurDuelMatchState>;
      return <div data-testid="queued-period-end"/>;
    });
    const now=Date.now();
    const snapshot: AmateurDuelMatchState={...settledDuelMatch,status:'active',outcome:null,settled_at:null,state_revision:0,
      rules:{...settledDuelMatch.rules,duelKind:'marathon',scoredClockVersion:2,shotResultPauseMs:1000},
      server_now:new Date(now).toISOString(),starts_at:new Date(now-1000).toISOString(),ends_at:new Date(now+600000).toISOString(),
      period_started_at:new Date(now-1000).toISOString(),period_ends_at:new Date(now+239000).toISOString(),
      current_period_shots:0,current_period_goals:0,
      me:{...settledDuelMatch.me,state:'period_active',current_period:1,current_period_shots:0,current_period_goals:0,
        clock:{periodElapsedMs:1000,totalActiveMs:1000,remainingMs:239000,running:true}}};
    const fetch=vi.spyOn(globalThis,'fetch').mockImplementation(async input=>{
      if(String(input).endsWith('/period/finish'))return new Promise<Response>(()=>{});
      return new Response(JSON.stringify(String(input).includes('/matches/')?{match:snapshot}:
        {sticks:[],skates:[],nutrition:[],inventory:[],items:[]}),{status:200,headers:{'content-type':'application/json'}});
    });
    renderWith(['/?view=amateur&match=match-1&play=1']);await screen.findByTestId('queued-period-end');
    act(()=>props!.onShotSubmissionCountChange?.(2));
    act(()=>useAmateurDuelStore.getState().applyState({...snapshot,state_revision:1,
      period_ends_at:new Date(now-1).toISOString(),
      me:{...snapshot.me,clock:{periodElapsedMs:240000,totalActiveMs:240000,remainingMs:0,running:false}}}));
    expect(props!.active).toBe(true);
    expect(fetch.mock.calls.some(([input])=>String(input).endsWith('/period/finish'))).toBe(false);
  });

  it('keeps the second Marathon pause when the first queued shot is acknowledged', async () => {
    let props: PlayViewModule.PlayViewProps<AmateurDuelMatchState> | undefined;
    vi.spyOn(PlayViewModule,'PlayView').mockImplementation(value=>{
      props=value as PlayViewModule.PlayViewProps<AmateurDuelMatchState>;
      return <div data-testid="queued-marathon"/>;
    });
    let monotonic=1000;vi.spyOn(performance,'now').mockImplementation(()=>monotonic);
    const now=Date.now();
    const snapshot: AmateurDuelMatchState={...settledDuelMatch,status:'active',outcome:null,settled_at:null,state_revision:0,
      rules:{...settledDuelMatch.rules,duelKind:'marathon',scoredClockVersion:2,shotResultPauseMs:1000,marathonWindowMs:4000},
      server_now:new Date(now).toISOString(),starts_at:new Date(now-1000).toISOString(),ends_at:new Date(now+600000).toISOString(),
      period_started_at:new Date(now-2000).toISOString(),period_ends_at:new Date(now+238000).toISOString(),
      current_period_shots:0,current_period_goals:0,
      me:{...settledDuelMatch.me,state:'period_active',current_period:1,current_period_shots:0,current_period_goals:0,
        shots_taken:0,goals:0,result_pause_ends_at:null,
        clock:{periodElapsedMs:2000,totalActiveMs:2000,remainingMs:238000,running:true}}};
    vi.spyOn(globalThis,'fetch').mockImplementation(async input=>new Response(JSON.stringify(
      String(input).includes('/matches/')?{match:snapshot}:{sticks:[],skates:[],nutrition:[],inventory:[],items:[]}),
      {status:200,headers:{'content-type':'application/json'}}));
    renderWith(['/?view=amateur&match=match-1&play=1']);await screen.findByTestId('queued-marathon');
    const context=(index:number)=>({shotIndex:index,input:{tapTime:index*2000},flightMs:416,result:{type:'goal'}} as
      Parameters<NonNullable<PlayViewModule.PlayViewProps<AmateurDuelMatchState>['onShotResolved']>>[0]);
    act(()=>{props!.onShotResolved!(context(1));props!.optimisticAddShot('goal');});
    const firstStart=props!.resultPauseStartsAt!;
    monotonic+=2000;
    act(()=>{props!.onShotResolved!(context(2));props!.optimisticAddShot('goal');});
    const secondStart=props!.resultPauseStartsAt!;expect(secondStart).not.toBe(firstStart);
    act(()=>useAmateurDuelStore.getState().applyState({...snapshot,state_revision:1,current_period_shots:1,current_period_goals:1,
      me:{...snapshot.me,current_period_shots:1,current_period_goals:1,shots_taken:1,goals:1,
        result_pause_starts_at:firstStart,result_pause_ends_at:new Date(Date.parse(firstStart)+1000).toISOString()}}));
    expect(props!.resultPauseStartsAt).toBe(secondStart);
  });

  it.each(['express','express_plus','classic','sniper','marathon','rhythm'] as const)(
    'enables the bounded shot pipeline for %s duels', async duelKind => {
      vi.spyOn(PlayViewModule, 'PlayView').mockImplementation(props =>
        <div data-testid="duel-pipeline-capacity">{props.maxPendingShots}</div>);
      const now=Date.now();
      const snapshot: AmateurDuelMatchState={...settledDuelMatch,status:'active',outcome:null,settled_at:null,
        rules:{...settledDuelMatch.rules,duelKind},server_now:new Date(now).toISOString(),
        starts_at:new Date(now-1000).toISOString(),ends_at:new Date(now+600000).toISOString(),
        period_started_at:new Date(now-1000).toISOString(),period_ends_at:new Date(now+179000).toISOString(),
        me:{...settledDuelMatch.me,state:'period_active',current_period:1}};
      vi.spyOn(globalThis,'fetch').mockImplementation(async input=>new Response(JSON.stringify(
        String(input).includes('/matches/')?{match:snapshot}:{sticks:[],skates:[],nutrition:[],inventory:[],items:[]}),
        {status:200,headers:{'content-type':'application/json'}}));
      renderWith(['/?view=amateur&match=match-1&play=1']);
      expect(await screen.findByTestId('duel-pipeline-capacity')).toHaveTextContent('2');
    },
  );

  it('keeps Express playable after an older shot acknowledgement arrives behind a newer poll', async () => {
    const epoch = Date.now();
    const iso = (ms: number) => new Date(epoch + ms).toISOString();
    let monotonic = 178500;
    vi.spyOn(performance, 'now').mockImplementation(() => monotonic);
    vi.spyOn(PlayViewModule, 'PlayView').mockImplementation(props =>
      <div data-testid="express-play-state">{props.active ? 'playing' : 'waiting'}</div>);
    const snapshot: AmateurDuelMatchState = {...settledDuelMatch, status: 'active', state_revision: 1,
      server_now: iso(178500), received_at_performance_ms: 178500,
      starts_at: iso(0), ends_at: iso(600000), period_started_at: iso(0), period_ends_at: iso(180000),
      rules: {...settledDuelMatch.rules, duelKind: 'express', totalPeriods: 1,
        periodRules: [{periodNumber: 1, mode: 'time_attack', durationMs: 180000, shotsLimit: null}]},
      me: {...settledDuelMatch.me, state: 'period_active', current_period: 1},
      opponent: {...settledDuelMatch.opponent, state: 'completed'},
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async input => {
      const url = input instanceof Request ? input.url : String(input);
      return new Response(JSON.stringify(url.includes('/matches/') ? {match: snapshot} :
        {sticks: [], skates: [], nutrition: [], inventory: [], items: []}),
        {status: 200, headers: {'content-type': 'application/json'}});
    });
    const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
    render(<QueryClientProvider client={client}><MemoryRouter>
      <AmateurDuelPlayView matchId={snapshot.id} tournamentId={null} tournamentFixtureId={null} onBack={() => {}} />
    </MemoryRouter></QueryClientProvider>);
    expect(await screen.findByTestId('express-play-state')).toHaveTextContent('playing');
    monotonic = 179000;
    act(() => useAmateurDuelStore.getState().applyState({...snapshot,
      state_revision: 2, server_now: iso(176000), received_at_performance_ms: 176000}));
    expect(screen.getByTestId('express-play-state')).toHaveTextContent('playing');
  });

  it('keeps my next-period countdown ahead of the opponent timer after my break', () => {
    const now = Date.now();
    const match = {...settledDuelMatch, status: 'active' as const,
      starts_at: new Date(now - 1000).toISOString(), ends_at: new Date(now + 600000).toISOString(),
      server_now: new Date(now).toISOString(),
      me: {...settledDuelMatch.me, state: 'accepted' as const, current_period: 1, ready_at: new Date(now).toISOString()},
      opponent: {...settledDuelMatch.opponent, state: 'period_active' as const, current_period: 1, period_ends_at: new Date(now + 120000).toISOString()}};
    expect(duelEventTiming(match, now).label).toBe('До технического поражения');
    expect(duelRinkPrimaryLabel(match, now)).toBe('Начать');
  });

  it('keeps both Marathon clocks advancing when a delayed snapshot reaches the rendered rink', async () => {
    const now = Date.now();
    let elapsed = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => elapsed);
    const activeMatch: AmateurDuelMatchState = {
      ...settledDuelMatch, status: 'active', settled_at: null, outcome: null,
      winner_user_id: null, settled_reason: null, state_revision: 1,
      server_now: new Date(now).toISOString(), received_at_performance_ms: 0,
      starts_at: new Date(now - 2000).toISOString(), ends_at: new Date(now + 3600000).toISOString(),
      period_started_at: new Date(now - 2000).toISOString(), period_ends_at: new Date(now + 238000).toISOString(),
      current_period_shots: 0, current_period_goals: 0,
      rules: {...settledDuelMatch.rules, duelKind: 'marathon', marathonWindowMs: 4000,
        scoredClockVersion: 2, shotResultPauseMs: 1000, periodDurationMs: 240000,
        periodRules: [{periodNumber: 1, mode: 'time_attack', durationMs: 240000, shotsLimit: null}]},
      me: {...settledDuelMatch.me, state: 'period_active', shots_taken: 0, goals: 0, active_duration_ms: 0,
        clock: {periodElapsedMs: 2000, totalActiveMs: 2000, remainingMs: 238000, running: true},
        marathon_window_started_at: new Date(now - 2000).toISOString(),
        marathon_window_ends_at: new Date(now + 2000).toISOString()},
      opponent: {...settledDuelMatch.opponent, state: 'period_active'},
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async input => {
      const url = input instanceof Request ? input.url : String(input);
      return new Response(JSON.stringify(url.includes('/matches/') ? {match: activeMatch} :
        {sticks: [], skates: [], nutrition: [], inventory: [], items: []}),
        {status: 200, headers: {'content-type': 'application/json'}});
    });
    const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
    render(<QueryClientProvider client={client}><MemoryRouter>
      <AmateurDuelPlayView matchId={activeMatch.id} tournamentId={null} tournamentFixtureId={null} onBack={() => {}} />
    </MemoryRouter></QueryClientProvider>);
    expect(await screen.findByRole('timer', {name: 'До обязательного гола'})).toHaveTextContent('2,0');
    expect(screen.getByText('03:58')).toBeInTheDocument();
    elapsed = 1000;
    act(() => useAmateurDuelStore.getState().applyState({...activeMatch,
      server_now: new Date(now + 200).toISOString(), received_at_performance_ms: 1000,
      me: {...activeMatch.me, clock: {periodElapsedMs: 2200, totalActiveMs: 2200, remainingMs: 237800, running: true}},
    }));
    expect(screen.getByRole('timer', {name: 'До обязательного гола'})).toHaveTextContent('1,0');
    expect(screen.getByText('03:57')).toBeInTheDocument();
  });

  it('disables persisted training debug settings on production', () => {
    const savedSpeeds = {
      goalFreq: 1.1,
      goalieFreq: 1.2,
      shooterFreq: 1.3,
      puckSpeed: 1.4,
    };

    expect(trainingDebugSettingsForHost('hockey.inbotwetrust.ru', true, savedSpeeds)).toEqual({
      enabled: false,
      hitboxesVisible: false,
      speedOverrides: null,
    });
    expect(trainingDebugSettingsForHost('dev.ultimatehockey.ru', true, savedSpeeds)).toEqual({
      enabled: true,
      hitboxesVisible: true,
      speedOverrides: savedSpeeds,
    });
  });

  it.each([
    {name:'beginner below threshold',session:'beginner',profile:'beginner',goals:116,allowed:false},
    {name:'login without level after qualification',session:null,profile:'amateur',goals:300,allowed:true},
    {name:'stale beginner session after qualification',session:'beginner',profile:'amateur',goals:300,allowed:true},
    {name:'server level-2 player below goal threshold',session:null,profile:'amateur',goals:40,allowed:true},
  ] as const)('checks matchmaking access for $name', async ({session,profile,goals,allowed}) => {
    useAuthStore.setState({user:{id:'u1',displayName:'Tester',...(session?{competitionLevel:session}:{})}});
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (/\/me(?:\?|$)/.test(url)) {
        return new Response(JSON.stringify({ id:'u1',competitionLevel:profile,amateurUnlockGoalsRequired:300,stats:{goals} }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/templates')) {
        return new Response(JSON.stringify({ templates: challengeTemplates }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/matches')) {
        return new Response(JSON.stringify({ matches: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/rating')) {
        return new Response(
          JSON.stringify({ season_key: '2026-09', rating_visible: true, rows: [] }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.includes('/duel/amateur/history')) {
        return new Response(JSON.stringify({ matches: [], next_cursor: null }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingIdleState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/daily/state')) {
        return new Response(
          JSON.stringify({
            ...baseState,
            lifetime_total_goals: goals,
            amateur_unlock_goals_required: 300,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({}), {
        status: init?.method === 'POST' ? 201 : 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=amateur&section=duels&from=sections']);

    expect(await screen.findByRole('heading', { name: 'Дуэли' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Рейтинг' }));
    expect(await screen.findByRole('tab', { name: 'Рейтинг' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    fireEvent.click(screen.getByRole('tab', { name: 'История' }));
    expect(screen.getByRole('tab', { name: 'История' })).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByRole('tab', { name: 'Игра' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Начать поиск' }));

    await waitFor(()=>expect(fetchMock.mock.calls.some(([input,init])=>String(input).includes('/duel/amateur/matchmaking/join')&&init?.method==='POST')).toBe(allowed));
    if(allowed)expect(useAmateurAccessToastStore.getState().toast).toBeNull();
    else expect(useAmateurAccessToastStore.getState().toast).toMatchObject({goalsRemaining:184,unlockGoalsRequired:300});
  });

  it('maps a stale Amateur matchmaking rejection to the shared toast', async () => {
    useAuthStore.getState().updateUser({ competitionLevel: 'amateur' });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/duel/amateur/matchmaking/join')) {
        return new Response(
          JSON.stringify({
            error: {
              code: 'amateur_level_required',
              message: 'internal access policy',
              details: { goalsRemaining: 184, unlockGoalsRequired: 300 },
            },
          }),
          { status: 403, headers: { 'content-type': 'application/json' } },
        );
      }
      if (/\/me(?:\?|$)/.test(url)) {
        return new Response(JSON.stringify({ competitionLevel: 'amateur' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/templates')) {
        return new Response(JSON.stringify({ templates: challengeTemplates }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/matches')) {
        return new Response(JSON.stringify({ matches: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/rating')) {
        return new Response(
          JSON.stringify({ season_key: '2026-09', rating_visible: true, rows: [] }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingIdleState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({
          ...baseState,
          lifetime_total_goals: 300,
          amateur_unlock_goals_required: 300,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });

    renderWith(['/?view=amateur&section=duels']);
    fireEvent.click(await screen.findByRole('button', { name: 'Начать поиск' }));

    await waitFor(() =>
      expect(useAmateurAccessToastStore.getState().toast).toMatchObject({
        goalsRemaining: 184,
        unlockGoalsRequired: 300,
      }),
    );
    expect(useAmateurAccessToastStore.getState().sequence).toBe(1);
  });
  it('pauses tournament-attempt polling while a duel period is actively rendering', () => {
    expect(tournamentAttemptRefetchInterval('period_active')).toBe(false);
    expect(tournamentAttemptRefetchInterval('accepted')).toBe(1_000);
    expect(tournamentAttemptRefetchInterval(undefined)).toBe(1_000);
  });

  it('shows tomorrow in Moscow instead of a multi-hour next-game countdown', () => {
    expect(
      tournamentNextGameDisplay('2026-09-06T10:00:00.000Z', Date.parse('2026-09-05T10:50:00.000Z')),
    ).toEqual({ label: 'Следующая игра:', value: 'Завтра в 13:00 (мск)', countdown: false });
  });

  it('shows the Moscow date when the next game is later than tomorrow', () => {
    expect(
      tournamentNextGameDisplay('2026-09-08T10:00:00.000Z', Date.parse('2026-09-05T10:50:00.000Z')),
    ).toEqual({ label: 'Следующая игра:', value: '8 сентября в 13:00 (мск)', countdown: false });
  });

  it('switches from tomorrow to a countdown exactly at Moscow midnight', () => {
    const next = '2026-09-05T21:03:00.000Z';
    expect(tournamentNextGameDisplay(next, Date.parse('2026-09-05T20:59:59.999Z')))
      .toEqual({ label: 'Следующая игра:', value: 'Завтра в 00:03 (мск)', countdown: false });
    expect(tournamentNextGameDisplay(next, Date.parse('2026-09-05T21:00:00Z')))
      .toEqual({ label: 'Следующая игра через:', value: '03:00', countdown: true });
  });

  it('keeps the countdown for the next game on the same Moscow day', () => {
    expect(
      tournamentNextGameDisplay('2026-09-05T11:00:00.000Z', Date.parse('2026-09-05T10:55:10.000Z')),
    ).toEqual({ label: 'Следующая игра через:', value: '04:50', countdown: true });
  });

  it('does not load the ordinary daily game from a completed classic tournament URL', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      const body = url.includes('/tournaments/classic-1/game-context')
        ? {
            action: 'waiting_playoff',
            tournamentDay: 1,
            result: { goals: 24, shots: 90, accuracy: 0.26667, completed: true },
            message: 'Регулярный сезон завершён. Ожидаем начала плей-офф.',
          }
        : baseState;
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=classic&section=tournaments&tournament=classic-1&tab=schedule']);

    expect(
      await screen.findByText('Регулярный сезон завершён. Ожидаем начала плей-офф.'),
    ).toBeInTheDocument();
    expect(screen.getByText('24 шайбы · 90 бросков · точность 26,67%')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /брос/i })).not.toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some(([input]) => String(input).includes('/duel/daily/state')),
    ).toBe(false);
  });

  it('opens a classic tournament game after the context guard without loading daily state', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      const body = url.includes('/tournaments/classic-1/game-context')
        ? { action: 'play_classic', tournamentDay: 1, result: null, message: null }
        : url.includes('/tournaments/classic-1/classic/state')
          ? {...classicIdleState,careerFatigue:24}
          : baseState;
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=classic&section=tournaments&tournament=classic-1&tab=schedule']);

    expect(await screen.findByText('Кубок классики · 1-й тур')).toBeInTheDocument();
    expect(screen.getByRole('progressbar',{name:'Усталость'})).toHaveAttribute('aria-valuenow','24');
    expect(screen.getByRole('button', { name: 'НАЧАТЬ' })).toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some(([input]) => String(input).includes('/duel/daily/state')),
    ).toBe(false);
  });

  it('guards Classic period start locally for a known beginner', async () => {
    useAuthStore.getState().updateUser({ competitionLevel: 'beginner' });
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, _init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/tournaments/classic-1/classic/state')) {
        return new Response(JSON.stringify(classicIdleState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingIdleState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({
          ...baseState,
          lifetime_total_goals: 116,
          amateur_unlock_goals_required: 300,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });

    renderWith(['/?view=classic&tournament=classic-1']);
    const start = await screen.findByRole('button', { name: 'НАЧАТЬ' });
    await act(async () => {
      fireEvent.click(start);
      await Promise.resolve();
    });

    expect(useAmateurAccessToastStore.getState().toast).toMatchObject({
      goalsRemaining: 184,
      unlockGoalsRequired: 300,
    });
    expect(
      fetchMock.mock.calls.some(
        ([input, init]) =>
          String(input).endsWith('/classic/period/start') && init?.method === 'POST',
      ),
    ).toBe(false);
  });

  it('guards Classic shots locally for a known beginner', async () => {
    useAuthStore.getState().updateUser({ competitionLevel: 'beginner' });
    const activeState: ClassicTournamentState = {
      ...classicIdleState,
      state: 'period_active',
      current_period: 1,
      period_started_at: new Date(Date.now() - 60_000).toISOString(),
      period_ends_at: new Date(Date.now() + 19 * 60_000).toISOString(),
    };
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, _init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/tournaments/classic-1/classic/state')) {
        return new Response(JSON.stringify(activeState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingIdleState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({
          ...baseState,
          lifetime_total_goals: 116,
          amateur_unlock_goals_required: 300,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });

    renderWith(['/?view=classic&tournament=classic-1']);
    const shot = await screen.findByRole('button', { name: 'БРОСОК' });
    await act(async () => {
      fireEvent.click(shot);
      await Promise.resolve();
    });

    expect(useAmateurAccessToastStore.getState().toast).toMatchObject({
      goalsRemaining: 184,
      unlockGoalsRequired: 300,
    });
    expect(
      fetchMock.mock.calls.some(
        ([input, init]) => String(input).endsWith('/classic/shot') && init?.method === 'POST',
      ),
    ).toBe(false);
  });

  it('guards Classic recovery-kit usage locally for a known beginner', async () => {
    useAuthStore.getState().updateUser({ competitionLevel: 'beginner' });
    const lockedState: ClassicTournamentState = {
      ...classicIdleState,
      gameplay_lock: {
        blocked: true,
        reason: 'recent_gameplay',
        ends_at: new Date(Date.now() + 45 * 60_000).toISOString(),
        tournament_starts_at: null,
      },
    };
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, _init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/tournaments/classic-1/classic/state')) {
        return new Response(JSON.stringify(lockedState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingIdleState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({
          ...baseState,
          lifetime_total_goals: 116,
          amateur_unlock_goals_required: 300,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });

    renderWith(['/?view=classic&tournament=classic-1']);
    const recover = await screen.findByRole('button', { name: 'ЛЁД ГОТОВИТСЯ' });
    await act(async () => {
      fireEvent.click(recover);
      await Promise.resolve();
    });

    expect(useAmateurAccessToastStore.getState().toast).toMatchObject({
      goalsRemaining: 184,
      unlockGoalsRequired: 300,
    });
    expect(screen.queryByRole('dialog', { name: 'Сократить восстановление' })).toBeNull();
    expect(
      fetchMock.mock.calls.some(
        ([input, init]) =>
          String(input).includes('/inventory/recovery/use') && init?.method === 'POST',
      ),
    ).toBe(false);
  });

  it('resolves a classic tournament game when the tournament URL still says daily', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      const body = url.includes('/tournaments/classic-1/game-context')
        ? { action: 'play_classic', tournamentDay: 1, result: null, message: null }
        : url.includes('/tournaments/classic-1/classic/state')
          ? classicIdleState
          : baseState;
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=daily&section=tournaments&tournament=classic-1&tab=schedule']);

    expect(await screen.findByText('Кубок классики · 1-й тур')).toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some(([input]) => String(input).includes('/duel/daily/state')),
    ).toBe(false);
  });

  it('does not route a removed daily tournament context into the ordinary daily game', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      const body = url.includes('/tournaments/stale-daily/game-context')
        ? { action: 'play_daily', tournamentDay: 1, result: null, message: null }
        : baseState;
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=daily&section=tournaments&tournament=stale-daily&tab=schedule']);

    expect(await screen.findByRole('heading', { name: 'Турнирная игра' })).toBeInTheDocument();
    expect(screen.getByText('Не удалось проверить доступ к турнирной игре.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'БРОСОК' })).not.toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some(([input]) => String(input).includes('/duel/daily/state')),
    ).toBe(false);
  });

  it.each(
    (['challenge', 'tournament'] as const).flatMap(source =>
      (['loadout_pending', 'break_active'] as const).flatMap(state =>
        (['express', 'express_plus', 'classic', 'sniper', 'marathon', 'rhythm'] as const).flatMap(duelKind =>
          (['empty', 'exhausted', 'stocked'] as const).map(stock => ({ source, state, duelKind, stock })),
        ),
      ),
    ),
  )('opens all rink inventory slots in $source $duelKind during $state with $stock stock', async ({source, state, duelKind, stock}) => {
    const now = Date.now();
    const items = (['skates', 'stick', 'nutrition'] as const).map((kind, index) => ({
      id: `item-${kind}`, itemId: `item-${kind}`, instanceId: null, kind,
      title: `Запасной предмет ${index}`, description: '', imageUrl: null, rarity: 'rare' as const,
      powerScore: 10, duelPeriodCost: 0, resourceUnit: 'shot' as const, lowStockThreshold: 0,
      chargesAvailable: stock === 'stocked' ? 20 : 0, chargesReserved: 0,
    }));
    const match: AmateurDuelMatchState = {
      ...settledDuelMatch,
      source, status: state === 'loadout_pending' ? 'ready_check' : 'active',
      rules: {...settledDuelMatch.rules, duelKind, totalPeriods: 3},
      outcome: null, winner_user_id: null, settled_at: null, settled_reason: null,
      starts_at: new Date(now - 1000).toISOString(), ends_at: new Date(now + 3600000).toISOString(),
      ready_expires_at: new Date(now + 600000).toISOString(), server_now: new Date(now).toISOString(),
      break_ends_at: state === 'break_active' ? new Date(now + 60000).toISOString() : null,
      me: {...settledDuelMatch.me, state, current_period: state === 'break_active' ? 1 : 0,
        inventory_available: stock === 'empty' ? [] : items, loadout: {items: [], powerScore: 0, powerCap: 100}},
      opponent: {...settledDuelMatch.opponent, state: 'loadout_pending', current_period: 0},
    };
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async input => {
      const url = input instanceof Request ? input.url : String(input);
      return new Response(JSON.stringify(url.includes('/matches/') ? {match} :
        {sticks: [], skates: [], nutrition: [], inventory: [], items: []}),
        {status: 200, headers: {'content-type': 'application/json'}});
    });
    renderWith(['/?view=amateur&match=match-1&play=1']);
    const slots = await screen.findByLabelText('Выбор инвентаря');
    if (source === 'tournament' && state === 'loadout_pending') {
      const hint = await screen.findByRole('dialog', {name: 'Подтвердите участие'});
      fireEvent.click(within(hint).getByRole('button', {name: 'Понятно'}));
      await waitFor(() => expect(screen.queryByRole('dialog', {name: 'Подтвердите участие'})).not.toBeInTheDocument());
    }
    for (const [label, title, base] of [
      [/^Коньки:/, 'Коньки', 'Обычные коньки'],
      [/^Клюшка:/, 'Клюшка', 'Обычная клюшка'],
      [/^Энергия:/, 'Питание', 'Без питания'],
    ] as const) {
      const button = await within(slots).findByRole('button', {name: label});
      expect(button).toBeEnabled();
      fireEvent.click(button);
      const dialog = await screen.findByRole('dialog', {name: title});
      const shop = within(dialog).queryByRole('button', {name: 'Перейти в магазин'});
      if (stock === 'stocked') expect(shop).not.toBeInTheDocument();
      else expect(shop).toBeEnabled();
      const selectedTitle = stock === 'stocked'
        ? items.find(item => item.kind === (title === 'Клюшка' ? 'stick' : title === 'Коньки' ? 'skates' : 'nutrition'))!.title
        : base;
      fireEvent.click(within(dialog).getByRole('button', {name: new RegExp(selectedTitle)}));
      await waitFor(() => expect(screen.queryByRole('dialog', {name: title})).not.toBeInTheDocument());
      expect(within(slots).getByRole('button', {name: new RegExp(selectedTitle)})).toBeEnabled();
    }
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
  });

  it('splits duel gear between the player and goalie sides before readiness', async () => {
    const { inventoryWithItems } = await import('../section-preview/fixtures.js');
    const now = Date.now();
    const match: AmateurDuelMatchState = {
      ...settledDuelMatch, status: 'ready_check', outcome: null, settled_at: null,
      winner_user_id: null, settled_reason: null, server_now: new Date(now).toISOString(),
      ready_expires_at: new Date(now + 60000).toISOString(), ends_at: new Date(now + 600000).toISOString(),
      me: {...settledDuelMatch.me, state: 'loadout_pending', current_period: 0},
    };
    const inventory = {...inventoryWithItems, preferences:{replacementRules:{}, nutritionFor:'both'}};
    vi.spyOn(globalThis, 'fetch').mockImplementation(async input => {
      const url = input instanceof Request ? input.url : String(input);
      return Response.json(url.includes('/matches/') ? {match} : inventory);
    });
    renderWith(['/?view=amateur&match=match-1&play=1']);
    const player = await screen.findByLabelText('Инвентарь хоккеиста');
    const goalie = screen.getByLabelText('Инвентарь вратаря');
    expect(within(player).getAllByRole('button')).toHaveLength(3);
    expect(within(player).getByRole('button', {name:/^Питание/})).toBeEnabled();
    expect(within(goalie).getAllByRole('button')).toHaveLength(2);
    expect(within(goalie).getByRole('button', {name:/^Коньки вратаря/})).toBeEnabled();
    expect(within(goalie).getByRole('button', {name:/^Защита вратаря/})).toBeEnabled();
    expect(player).toHaveClass('career-match-gear--duel');
    expect(goalie).toHaveClass('career-match-gear--duel');
    expect(player.parentElement?.style.left).toBeTruthy();
    expect(goalie.parentElement?.style.right).toBeTruthy();
  });

  it.each(['challenge', 'tournament'] as const)(
    'locks rink inventory after readiness and hides it during an active period in %s', async source => {
      const now = Date.now();
      const match: AmateurDuelMatchState = {
        ...settledDuelMatch, source, status: 'ready_check',
        outcome: null, winner_user_id: null, settled_at: null, settled_reason: null,
        starts_at: new Date(now - 1000).toISOString(), ends_at: new Date(now + 3600000).toISOString(),
        ready_expires_at: new Date(now + 600000).toISOString(), server_now: new Date(now).toISOString(),
        me: {...settledDuelMatch.me, state: 'ready', current_period: 0},
        opponent: {...settledDuelMatch.opponent, state: 'loadout_pending', current_period: 0},
      };
      vi.spyOn(globalThis, 'fetch').mockImplementation(async input => {
        const url = input instanceof Request ? input.url : String(input);
        return new Response(JSON.stringify(url.includes('/matches/') ? {match} :
          {sticks: [], skates: [], nutrition: [], inventory: [], items: []}),
          {status: 200, headers: {'content-type': 'application/json'}});
      });
      renderWith(['/?view=amateur&match=match-1&play=1']);
      const slots = await screen.findByLabelText('Выбор инвентаря');
      for (const button of within(slots).getAllByRole('button')) expect(button).toBeDisabled();
      act(() => useAmateurDuelStore.getState().applyState({
        ...match, status: 'active', period_started_at: new Date(now).toISOString(),
        period_ends_at: new Date(now + 180000).toISOString(),
        me: {...match.me, state: 'period_active', current_period: 1},
      }));
      await waitFor(() => expect(screen.queryByLabelText('Выбор инвентаря')).toBeNull());
      expect(screen.queryByLabelText('Инвентарь дуэли')).toBeNull();
    },
  );

  it.each(
    (['duel', 'classic'] as const).flatMap(mode =>
      (['stick', 'skates', 'nutrition'] as const).map(kind => ({mode, kind})),
    ),
  )('opens the $kind shop from an empty $mode rink inventory slot', async ({mode, kind}) => {
    const now = Date.now();
    const match: AmateurDuelMatchState = {
      ...settledDuelMatch, status: 'active', outcome: null, settled_at: null,
      winner_user_id: null, settled_reason: null,
      starts_at: new Date(now - 1000).toISOString(), ends_at: new Date(now + 3600000).toISOString(),
      server_now: new Date(now).toISOString(),
      me: {...settledDuelMatch.me, state: 'accepted', current_period: 0, inventory_available: []},
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async input => {
      const url = input instanceof Request ? input.url : String(input);
      return new Response(JSON.stringify(url.includes('/matches/') ? {match} :
        url.includes('/classic/') ? classicIdleState :
        {sticks: [], skates: [], nutrition: [], inventory: [], items: []}),
        {status: 200, headers: {'content-type': 'application/json'}});
    });
    renderWith([mode === 'duel' ? '/?view=amateur&match=match-1&play=1' : '/?view=classic&tournament=classic-1']);
    const label = kind === 'stick' ? /^Клюшка:/ : kind === 'skates' ? /^Коньки:/ : /^Энергия:/;
    fireEvent.click(await screen.findByRole('button', {name: label}));
    const title = kind === 'stick' ? 'Клюшка' : kind === 'skates' ? 'Коньки' : 'Питание';
    const dialog = await screen.findByRole('dialog', {name: title});
    fireEvent.click(within(dialog).getByRole('button', {name: 'Перейти в магазин'}));
    await waitFor(() => expect(screen.getByLabelText('location')).toHaveTextContent(`/inventory?category=${kind}`));
    expect(screen.queryByRole('dialog', {name: title})).not.toBeInTheDocument();
  });

  it('shows classic inventory circles and leaves untouched slots to the server at period start', async () => {
    const stick = {
      id: '00000000-0000-4000-8000-000000000901',
      itemId: '00000000-0000-4000-8000-000000000901',
      instanceId: null,
      kind: 'stick' as const,
      title: 'Тестовая клюшка',
      imageUrl: null,
      resourceUnit: 'shot' as const,
      resourceAvailable: 20,
      effectPuckSpeedPoints: 10,
      effectShooterFrequencyDelta: 0,
      effectGoalieFrequencyDelta: 0,
      effectGoalFrequencyDelta: 0,
    };
    const state = {
      ...classicIdleState,
      loadout: { items: [stick] },
      inventory_available: [stick],
    };
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.endsWith('/classic/period/start')) {
        return new Response(
          JSON.stringify({ ...state, state: 'period_active', current_period: 1 }),
          {
            status: 200,
            headers: { 'content-type': 'application/json' },
          },
        );
      }
      return new Response(JSON.stringify(state), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=classic&tournament=classic-1']);

    expect(await screen.findByLabelText(/Клюшка: Тестовая клюшка/)).toBeEnabled();
    expect(screen.getByLabelText(/Коньки: Обычные коньки/)).toBeEnabled();
    expect(screen.getByLabelText(/Энергия: Без питания/)).toBeEnabled();
    fireEvent.click(screen.getByLabelText(/Клюшка: Тестовая клюшка/));
    expect(screen.getByRole('dialog', { name: 'Клюшка' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Закрыть' }));
    fireEvent.click(screen.getByRole('button', { name: 'НАЧАТЬ' }));
    await waitFor(() => {
      const startCall = fetchMock.mock.calls.find(([input]) =>
        String(input).endsWith('/classic/period/start'),
      );
      expect(startCall?.[1]?.body).toBe(JSON.stringify({ loadout: {} }));
    });
  });

  it('shows artwork and drawback copy for every base classic tournament item', async () => {
    const inventoryAvailable: ClassicTournamentState['inventory_available'] = [
      {
        id: 'classic-stick',
        itemId: 'classic-stick',
        instanceId: null,
        kind: 'stick',
        title: 'Клюшка Профи',
        imageUrl: '/inventory/stick-gold.webp',
        resourceUnit: 'shot',
        resourceAvailable: 20,
        effectPuckSpeedPoints: 40,
        effectShooterFrequencyDelta: 0,
        effectGoalieFrequencyDelta: 0,
        effectGoalFrequencyDelta: 0,
      },
      {
        id: 'classic-skates',
        itemId: 'classic-skates',
        instanceId: null,
        kind: 'skates',
        title: 'Коньки Профи',
        imageUrl: '/inventory/skates-gold.webp',
        resourceUnit: 'distance',
        resourceAvailable: 20,
        effectPuckSpeedPoints: 0,
        effectShooterFrequencyDelta: 0,
        effectGoalieFrequencyDelta: 0,
        effectGoalFrequencyDelta: 0,
      },
      {
        id: 'classic-nutrition',
        itemId: 'classic-nutrition',
        instanceId: null,
        kind: 'nutrition',
        title: 'Энерго-комплекс',
        imageUrl: '/inventory/nutrition-gold.webp',
        resourceUnit: 'energy_ms',
        resourceAvailable: 20,
        effectPuckSpeedPoints: 0,
        effectShooterFrequencyDelta: 0,
        effectGoalieFrequencyDelta: 0,
        effectGoalFrequencyDelta: 0,
      },
    ];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response(
        JSON.stringify({ ...classicIdleState, inventory_available: inventoryAvailable }),
        {
          status: 200,
          headers: { 'content-type': 'application/json' },
        },
      ),
    );

    renderWith(['/?view=classic&tournament=classic-1']);

    const cases = [
      {
        slot: /Коньки: Обычные коньки/,
        dialog: 'Коньки',
        title: 'Обычные коньки',
        copy: 'Возможны спотыкания',
        artwork: '/locker-room/v1/skates.webp',
        purchasedTitle: 'Коньки Профи',
      },
      {
        slot: /Энергия: Без питания/,
        dialog: 'Питание',
        title: 'Без питания',
        copy: 'Игрок будет уставать',
        artwork: '/locker-room/v1/nutrition-empty.webp',
        purchasedTitle: 'Энерго-комплекс',
      },
      {
        slot: /Клюшка: Обычная клюшка/,
        dialog: 'Клюшка',
        title: 'Обычная клюшка',
        copy: 'Шайба будет лететь медленно',
        artwork: '/locker-room/v1/stick.webp',
        purchasedTitle: 'Клюшка Профи',
      },
    ];

    for (const item of cases) {
      fireEvent.click(await screen.findByLabelText(item.slot));
      const dialog = screen.getByRole('dialog', { name: item.dialog });
      const option = within(dialog).getByRole('button', { name: new RegExp(item.title) });
      expect(within(option).getByText(item.title).tagName).toBe('STRONG');
      expect(within(option).getByText(item.copy)).toBeInTheDocument();
      expect(option.querySelector('img')).toHaveAttribute(
        'src',
        expect.stringContaining(item.artwork),
      );
      const purchasedOption = within(dialog).getByRole('button', {
        name: new RegExp(item.purchasedTitle),
      });
      expect(option.querySelector('[data-tier]')).toBeNull();
      expect(purchasedOption.querySelector('[data-tier=gold]')).toBeInTheDocument();
      const baseImage = option.querySelector('img');
      const purchasedImage = purchasedOption.querySelector('img');
      const purchasedTitle = within(purchasedOption).getByText(item.purchasedTitle);
      const purchasedCopy = purchasedTitle.nextElementSibling;
      expect(baseImage).toHaveStyle({ filter: 'none', opacity: '1' });
      expect(baseImage?.parentElement).toHaveStyle({ width: '56px', height: '56px' });
      expect(purchasedImage?.parentElement).toHaveStyle({ width: '56px', height: '56px' });
      expect(purchasedTitle).toHaveStyle({ fontSize: '15px', fontWeight: '950' });
      expect(purchasedCopy).toHaveStyle({ fontSize: '12px', fontWeight: '760' });
      expect(option).toHaveStyle({ boxShadow: 'none' });
      expect(
        option.querySelector('.duel-equipment-option__check--selected svg'),
      ).toBeInTheDocument();
      expect(
        purchasedOption.querySelector(
          '.duel-equipment-option__check:not(.duel-equipment-option__check--selected)',
        ),
      ).toBeInTheDocument();
      fireEvent.click(within(dialog).getByRole('button', { name: 'Закрыть' }));
    }
  });

  it('applies the independent Classic career snapshot after reconnect', async () => {
    const athlete={levels:[0,0,0],forms:[80,80,80],fatigue:0};
    const career={...classicTeam(athlete,athlete,{skates:3,stick:3}),gearVersion:151,sceneMs:2000,skaterMs:1300};
    const seen=vi.spyOn(PlayViewModule,'PlayView').mockImplementation(()=><div data-testid="classic-shot"/>);
    vi.mocked(fetch).mockImplementation(async()=>new Response(JSON.stringify({
      ...classicIdleState,career,aim:67.5,state:'period_active',current_period:1,
      period_started_at:new Date().toISOString(),period_ends_at:new Date(Date.now()+60000).toISOString(),
      loadout_editable:false,
    }),{status:200,headers:{'content-type':'application/json'}}));
    renderWith(['/?view=classic&tournament=classic-1']);
    await screen.findByTestId('classic-shot');
    expect(seen.mock.lastCall?.[0].iceFatigue).toEqual({ skater: career });
    expect(seen.mock.lastCall?.[0]).toMatchObject({initialSceneElapsedMs:2000,initialShooterElapsedMs:1300,
      freezeShooterInFlight:true,stickEffects:{aim:67.5,career:{edge:1,postCut:0.25}}});
  });

  it('locks classic inventory circles while a period is active', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response(
        JSON.stringify({
          ...classicIdleState,
          state: 'period_active',
          current_period: 1,
          period_started_at: new Date().toISOString(),
          period_ends_at: new Date(Date.now() + 60_000).toISOString(),
          loadout_editable: false,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );

    renderWith(['/?view=classic&tournament=classic-1']);

    expect(await screen.findByLabelText(/Клюшка: Обычная клюшка/)).toBeDisabled();
    expect(screen.getByLabelText(/Коньки: Обычные коньки/)).toBeDisabled();
    expect(screen.getByLabelText(/Энергия: Без питания/)).toBeDisabled();
  });

  it('allows changing classic inventory during the break', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response(
        JSON.stringify({
          ...classicIdleState,
          state: 'break_active',
          current_period: 1,
          break_ends_at: new Date(Date.now() + 60_000).toISOString(),
          loadout_editable: true,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );

    renderWith(['/?view=classic&tournament=classic-1']);

    const stickButton = await screen.findByLabelText(/Клюшка: Обычная клюшка/);
    expect(stickButton).toBeEnabled();
    fireEvent.click(stickButton);
    expect(screen.getByRole('dialog', { name: 'Клюшка' })).toBeInTheDocument();
  });

  it('shows the remaining classic inventory resource during an active period', async () => {
    const stick = {
      id: '00000000-0000-4000-8000-000000000901',
      itemId: '00000000-0000-4000-8000-000000000901',
      instanceId: null,
      kind: 'stick' as const,
      title: 'Тестовая клюшка',
      imageUrl: null,
      resourceUnit: 'shot' as const,
      resourceAvailable: 20,
      effectPuckSpeedPoints: 10,
      effectShooterFrequencyDelta: 0,
      effectGoalieFrequencyDelta: 0,
      effectGoalFrequencyDelta: 0,
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response(
        JSON.stringify({
          ...classicIdleState,
          state: 'period_active',
          current_period: 1,
          current_period_shots: 3,
          period_started_at: new Date().toISOString(),
          period_ends_at: new Date(Date.now() + 60_000).toISOString(),
          loadout: { items: [stick] },
          loadout_editable: false,
          current_period_inventory_consumption: [
            { id: stick.id, itemId: stick.itemId, kind: 'stick', title: stick.title, charges: 3 },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );

    renderWith(['/?view=classic&tournament=classic-1']);

    expect(await screen.findByLabelText(/Клюшка: Тестовая клюшка\. 17 бросков/)).toBeDisabled();
    expect(screen.getByText('17')).toBeInTheDocument();
  });

  it('applies the classic stick puck-speed bonus exactly once and removes it when exhausted', () => {
    const stick = {
      id: '00000000-0000-4000-8000-000000000901',
      itemId: '00000000-0000-4000-8000-000000000901',
      instanceId: null,
      kind: 'stick' as const,
      title: 'Тестовая клюшка',
      imageUrl: null,
      resourceUnit: 'shot' as const,
      resourceAvailable: 1,
      effectPuckSpeedPoints: 10,
      effectShooterFrequencyDelta: 0,
      effectGoalieFrequencyDelta: 0,
      effectGoalFrequencyDelta: 0,
    };
    const activeState: ClassicTournamentState = {
      ...classicIdleState,
      state: 'period_active',
      current_period: 1,
      loadout: { items: [stick] },
      loadout_editable: false,
    };
    const speeds = { goalFreq: 0.45, goalieFreq: 0.5, shooterFreq: 0.65, puckSpeed: 1.3 };
    const reusable = createClassicTournamentCondition(activeState)(0, speeds)!;

    expect(createClassicTournamentCondition(activeState)(0, speeds)?.puckSpeedDelta).toBe(0.1);
    expect(createClassicTournamentCondition(activeState)(0, speeds, reusable)).toBe(reusable);
    expect(
      createClassicTournamentCondition({
        ...activeState,
        current_period_inventory_consumption: [
          { id: stick.id, itemId: stick.itemId, kind: 'stick', title: stick.title, charges: 1 },
        ],
      })(0, speeds)?.puckSpeedDelta,
    ).toBe(0);
  });

  it('uses global stumble timing after classic skates run out', () => {
    const skates = {
      id: '00000000-0000-4000-8000-000000000902',
      itemId: '00000000-0000-4000-8000-000000000902',
      instanceId: null,
      kind: 'skates' as const,
      title: 'Тестовые коньки',
      imageUrl: null,
      resourceUnit: 'distance' as const,
      resourceAvailable: 0,
      effectPuckSpeedPoints: 0,
      effectShooterFrequencyDelta: 0,
      effectGoalieFrequencyDelta: 0,
      effectGoalFrequencyDelta: 0,
      timing: {
        ...DEFAULT_DUEL_INVENTORY_TIMING,
        stumbleIntervalMinRolls: 1_000,
        stumbleIntervalMaxRolls: 1_000,
      },
    };
    const state: ClassicTournamentState = {
      ...classicIdleState,
      state: 'period_active',
      current_period: 1,
      loadout: { items: [skates] },
      loadout_editable: false,
    };
    const speeds = { goalFreq: 0.45, goalieFreq: 0.5, shooterFreq: 0.75, puckSpeed: 1.3 };
    const globalRandomness = createDuelStumbleRandomness(
      { seed: state.daily_seed, userId: state.player_id, periodNumber: 1 },
      DEFAULT_DUEL_INVENTORY_TIMING,
    );
    const firstGlobalStumbleMs = (globalRandomness.interval / (speeds.shooterFreq * 2)) * 1_000;

    const condition = createClassicTournamentCondition(state)(firstGlobalStumbleMs, speeds);

    expect(condition?.stumbleActive).toBe(true);
    expect(condition?.canShoot).toBe(false);
  });

  it('shows classic period results before the resurfacing break', async () => {
    const breakState: ClassicTournamentState = {
      ...classicIdleState,
      state: 'break_active',
      current_period: 1,
      daily_total_shots: 30,
      daily_total_goals: 28,
      break_ends_at: new Date(Date.now() + 3 * 60 * 1000).toISOString(),
      recent_periods: [
        {
          period_number: 1,
          shots_taken: 30,
          goals: 28,
          closed_reason: 'quota',
          duration_ms: 180_000,
          ended_at: '2026-09-02T18:03:00.000Z',
        },
      ],
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response(JSON.stringify(breakState), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    renderWith(['/?view=classic&tournament=classic-1']);

    expect(await screen.findByRole('dialog', { name: '1-й период завершён' })).toBeInTheDocument();
    expect(screen.getByLabelText('Итого: 28 голов из 30 бросков')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Понятно' }));
    expect(screen.queryByRole('dialog', { name: '1-й период завершён' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'ЛЁД ГОТОВИТСЯ' })).toBeDisabled();
  });

  it('refreshes classic state when the break timer reaches zero', async () => {
    const expiredBreak: ClassicTournamentState = {
      ...classicIdleState,
      state: 'break_active',
      current_period: 1,
      daily_total_shots: 30,
      daily_total_goals: 28,
      break_ends_at: new Date(Date.now() - 1_000).toISOString(),
      recent_periods: [],
    };
    const nextPeriod: ClassicTournamentState = {
      ...classicIdleState,
      state: 'idle',
      current_period: 1,
      daily_total_shots: 30,
      daily_total_goals: 28,
    };
    let stateRequests = 0;
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      stateRequests += 1;
      return new Response(JSON.stringify(stateRequests === 1 ? expiredBreak : nextPeriod), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=classic&tournament=classic-1']);

    expect(await screen.findByRole('button', { name: 'ПРОДОЛЖИТЬ' })).toBeEnabled();
    expect(fetchMock.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('shows the complete classic game result after the third period', async () => {
    const periods = [
      { period_number: 1, goals: 28, ended_at: '2026-09-02T18:03:00.000Z' },
      { period_number: 2, goals: 25, ended_at: '2026-09-02T18:09:00.000Z' },
      { period_number: 3, goals: 25, ended_at: '2026-09-02T18:15:00.000Z' },
    ].map((period) => ({
      ...period,
      shots_taken: 30,
      closed_reason: 'quota' as const,
      duration_ms: 180_000,
    }));
    const closedState: ClassicTournamentState = {
      ...classicIdleState,
      state: 'closed',
      current_period: 3,
      daily_total_shots: 90,
      daily_total_goals: 78,
      recent_periods: periods,
      inventory_consumption: [
        {
          id: '00000000-0000-4000-8000-000000000901',
          itemId: '00000000-0000-4000-8000-000000000901',
          kind: 'stick',
          title: 'Тестовая клюшка',
          charges: 20,
        },
      ],
      result: {
        goals: 78,
        shots: 90,
        accuracy: 78 / 90,
        counted: true,
        game_completed: true,
      },
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response(JSON.stringify(closedState), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    renderWith(['/?view=classic&tournament=classic-1']);

    expect(await screen.findByRole('dialog', { name: 'Игра завершена' })).toBeInTheDocument();
    expect(screen.getByLabelText('Итого: 78 голов из 90 бросков')).toBeInTheDocument();
    expect(screen.getByText('87%')).toBeInTheDocument();
    expect(screen.getByLabelText('Общий расход инвентаря')).toHaveTextContent('Тестовая клюшка');
    fireEvent.click(screen.getByRole('button', { name: 'Понятно' }));
    expect(screen.queryByRole('dialog', { name: 'Игра завершена' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'ИГРА ЗАВЕРШЕНА' })).toBeDisabled();
  });

  it('shows a credited incomplete tournament result', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      const body = url.includes('/tournaments/classic-incomplete/game-context')
        ? {
            action: 'waiting_playoff',
            tournamentDay: 1,
            result: { goals: 1, shots: 2, accuracy: 0.5, completed: false },
            message: 'Регулярный сезон завершён. Ожидаем начала плей-офф.',
          }
        : baseState;
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=classic&section=tournaments&tournament=classic-incomplete&tab=schedule']);

    expect(
      await screen.findByText('Незавершённая игра зачтена по правилам турнира.'),
    ).toBeInTheDocument();
    expect(screen.getByText('1 шайба · 2 броска · точность 50,00%')).toBeInTheDocument();
  });

  it('shows every active classic tournament on the arena and opens its own game', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      const body = url.includes('/tournaments/classic/active')
        ? {
            games: [
              {
                tournament_id: 'classic-1',
                tournament_title: 'Турнир с новой ежедневной игрой',
                tournament_day: 1,
                starts_at: '2030-09-01T00:00:00.000Z',
                closes_at: '2030-09-01T21:00:00.000Z',
                state: 'available',
                current_period: 0,
                total_shots: 0,
                total_goals: 0,
              },
            ],
          }
        : url.includes('/tournaments/classic-1/classic/state')
          ? classicIdleState
          : url.includes('/duel/training/state')
            ? trainingIdleState
            : baseState;
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=arena']);
    const title = await screen.findByText('Турнир с новой ежедневной игрой');
    expect(title).toHaveClass('arena-cube-title--long');
    expect(title).toHaveStyle({ WebkitLineClamp: '3' });
    const classicDescription = screen.getByLabelText('Отдельная игра по правилам турнира');
    expect(classicDescription.querySelectorAll('br')).toHaveLength(1);
    expect(
      screen.getByLabelText(/Турнир с новой ежедневной игрой\. 1-й тур\. До конца дня/),
    ).toHaveStyle({
      'grid-template-columns': 'repeat(2, minmax(0, 1fr))',
      gap: 'clamp(28px, 5vw, 40px)',
      'max-width': '360px',
    });
    expect(screen.getByText('До конца дня')).toBeInTheDocument();
    expect(screen.queryByText('До закрытия')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Начать' }));

    expect(await screen.findByText('Кубок классики · 1-й тур')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'НАЧАТЬ' })).toBeInTheDocument();
  });

  it('opens recovery from a locked classic tournament cube without entering the rink', async () => {
    const endsAt = new Date(Date.now() + 45 * 60 * 1000).toISOString();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      const body = url.includes('/tournaments/classic/active')
        ? {
            games: [
              {
                kind: 'classic',
                tournament_id: 'classic-recovery',
                tournament_title: 'Кубок восстановления',
                tournament_day: 1,
                starts_at: '2030-09-01T00:00:00.000Z',
                closes_at: '2030-09-01T21:00:00.000Z',
                break_ends_at: null,
                state: 'available',
                current_period: 0,
                total_shots: 0,
                total_goals: 0,
                gameplay_lock: {
                  blocked: true,
                  reason: 'recent_gameplay',
                  ends_at: endsAt,
                  tournament_starts_at: null,
                },
              },
            ],
          }
        : url.includes('/duel/training/state')
          ? trainingIdleState
          : baseState;
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=arena']);

    expect(await screen.findByText('Кубок восстановления')).toBeInTheDocument();
    expect(screen.getByText('Восстановление после игры')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Сократить восстановление' }));

    expect(
      await screen.findByRole('dialog', { name: 'Сократить восстановление' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Кубок классики · 1-й тур')).not.toBeInTheDocument();
  });

  it('shows the classic break countdown on the arena instead of the game deadline', async () => {
    const breakEndsAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      const body = url.includes('/tournaments/classic/active')
        ? {
            games: [
              {
                tournament_id: 'classic-break',
                tournament_title: 'Кубок перерыва',
                tournament_day: 2,
                starts_at: '2030-09-01T00:00:00.000Z',
                closes_at: '2030-09-01T21:00:00.000Z',
                break_ends_at: breakEndsAt,
                state: 'break_active',
                current_period: 1,
                total_shots: 30,
                total_goals: 12,
              },
            ],
          }
        : url.includes('/duel/training/state')
          ? trainingIdleState
          : baseState;
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=arena']);

    expect(
      await screen.findByLabelText(/Кубок перерыва\. 2-й тур\. Перерыв\. До конца/),
    ).toBeInTheDocument();
    expect(screen.getByText('Перерыв')).toBeInTheDocument();
    expect(screen.queryByText('До закрытия')).not.toBeInTheDocument();
  });

  it('keeps a playoff tournament visible during its inter-game break and opens its schedule', async () => {
    const breakEndsAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      const body = url.includes('/tournaments/classic/active')
        ? {
            games: [
              {
                tournament_id: 'playoff-break',
                tournament_title: 'Кубок серии',
                tournament_day: 1,
                kind: 'playoff',
                round_stage: 'playoff',
                round_number: 2,
                final_round_number: 3,
                total_periods: 2,
                starts_at: '2030-09-01T10:00:00.000Z',
                closes_at: '2030-09-01T11:00:00.000Z',
                break_ends_at: breakEndsAt,
                state: 'inter_game_break',
                current_period: 0,
                total_shots: 0,
                total_goals: 0,
              },
            ],
          }
        : url.includes('/duel/training/state')
          ? trainingIdleState
          : baseState;
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });
    function LocationProbe() {
      return <output aria-label="Текущий адрес">{useLocation().search}</output>;
    }
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/?view=arena']}>
          <DailyScreen />
          <LocationProbe />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('Перерыв между играми серии')).toBeInTheDocument();
    expect(screen.getByText('Турнир · Полуфинал')).toBeInTheDocument();
    const scoreboard = screen.getByLabelText(/Кубок серии\. Перерыв между играми серии/);
    expect(within(scoreboard).getByText('2')).toBeInTheDocument();
    expect(within(scoreboard).queryByText('3')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'К расписанию' }));

    expect(screen.getByLabelText('Текущий адрес')).toHaveTextContent(
      'view=amateur&section=tournaments&tournament=playoff-break&tab=schedule',
    );
  });

  it.each([
    ['ready_check', false, false, 'Игра серии ожидает подтверждения.'],
    ['ready_check', true, false, 'Ждём соперника'],
    ['active', true, true, 'Ждём соперника'],
  ])('opens a playoff fixture with personal status %s ready=%s completed=%s', async (state, myReady, myCompleted, subtitle) => {
    const readinessEndsAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      const body = url.includes('/tournaments/classic/active')
        ? {
            games: [
              {
                tournament_id: 'playoff-ready',
                tournament_title: 'Кубок готовности',
                tournament_day: 1,
                kind: 'playoff',
                fixture_id: 'fixture-ready',
                duel_match_id: 'match-ready',
                round_stage: 'playoff',
                round_number: 2,
                final_round_number: 3,
                starts_at: new Date(Date.now() - 60_000).toISOString(),
                readiness_ends_at: readinessEndsAt,
                closes_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
                break_ends_at: null,
                state,
                my_ready: myReady,
                my_completed: myCompleted,
                current_period: 0,
                total_shots: 0,
                total_goals: 0,
              },
            ],
          }
        : url.includes('/duel/training/state')
          ? trainingIdleState
          : baseState;
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });
    function LocationProbe() {
      return <output aria-label="Текущий адрес">{useLocation().search}</output>;
    }
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/?view=arena']}>
          <DailyScreen />
          <LocationProbe />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText(subtitle)).toBeInTheDocument();
    if (myCompleted) {
      expect(screen.queryByText('До конца')).toBeNull();
    } else {
      expect(screen.getByText('До подтверждения')).toBeInTheDocument();
    }
    fireEvent.click(screen.getByRole('button', { name: 'На лёд' }));

    await waitFor(() =>
      expect(screen.getByLabelText('Текущий адрес')).toHaveTextContent(
        'view=amateur&section=tournaments&tournament=playoff-ready&tab=schedule&fixture=fixture-ready&match=match-ready&play=1',
      ),
    );
  });

  it.each((['period_active', 'accepted'] as const).flatMap(state => (['challenge','tournament'] as const).map(source => ({state,source}))))('passes the opposite keeper arena on unchanged home ice in $source / $state', async ({state,source}) => {
    let props: PlayViewModule.PlayViewProps<AmateurDuelMatchState> | undefined;
    vi.spyOn(PlayViewModule, 'PlayView').mockImplementation(value => {
      props=value as PlayViewModule.PlayViewProps<AmateurDuelMatchState>;
      return <div data-testid="opponent-duel-appearance"/>;
    });
    const now=Date.now();
    const opponentSprites={'goalie-ready':'/shop/cosmetics/uniforms/red-machine/goalie-ready.webp','goalie-save':'/shop/cosmetics/uniforms/red-machine/goalie-save.webp'};
    const snapshot: AmateurDuelMatchState={...settledDuelMatch,source,status:'active',outcome:null,settled_at:null,
      starts_at:new Date(now-1000).toISOString(),ends_at:new Date(now+3600000).toISOString(),server_now:new Date(now).toISOString(),
      period_started_at:state==='period_active'?new Date(now).toISOString():null,
      period_ends_at:state==='period_active'?new Date(now+1200000).toISOString():null,
      arena:{...settledDuelMatch.arena,artwork_url:'/bonus-games/nhl-cities/arenas/toronto.webp'},
      me:{...settledDuelMatch.me,state,current_period:state==='period_active'?1:0,uniform_sprites:{'goalie-ready':'/own/keeper.webp'}},
      opponent:{...settledDuelMatch.opponent,uniform_sprites:opponentSprites,home_arena_artwork_url:'/bonus-games/world-tour/arenas/helsinki.webp'}};
    vi.spyOn(globalThis,'fetch').mockImplementation(async input=>new Response(JSON.stringify(
      String(input).includes('/matches/')?{match:snapshot}:{sticks:[],skates:[],nutrition:[],inventory:[],items:[]}),
      {status:200,headers:{'content-type':'application/json'}}));
    const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
    render(<QueryClientProvider client={client}><MemoryRouter><AmateurDuelPlayView matchId={snapshot.id} tournamentId={null} tournamentFixtureId={null} directPlayOnly onBack={()=>{}}/></MemoryRouter></QueryClientProvider>);
    await screen.findByTestId('opponent-duel-appearance');
    expect(props?.opponentUniformSprites).toEqual(opponentSprites);
    expect(props?.opponentArenaBackground).toBe('/bonus-games/world-tour/arenas/helsinki.webp');
    expect(props?.longCourtBackground).toBe('/bonus-games/nhl-cities/arenas/toronto.webp');
  });

  it.each([[1,1,'01/30'],[2,31,'31/60'],[3,61,'61/90']] as const)('shows cumulative classic duel shots in period %s', async (period,total,label) => {
    let props:PlayViewModule.PlayViewProps<AmateurDuelMatchState>|undefined;
    vi.spyOn(PlayViewModule,'PlayView').mockImplementation(value=>{props=value as PlayViewModule.PlayViewProps<AmateurDuelMatchState>;return <div data-testid="classic-duel-score"/>;});
    const now=Date.now();
    const snapshot:AmateurDuelMatchState={...settledDuelMatch,status:'active',outcome:null,settled_at:null,
      rules:{...settledDuelMatch.rules,duelKind:'classic',totalPeriods:3,shotsPerPeriod:30,
        periodRules:[1,2,3].map(periodNumber=>({periodNumber,mode:'quota',shotsLimit:30,durationMs:1200000}))},
      starts_at:new Date(now-1000).toISOString(),ends_at:new Date(now+3600000).toISOString(),
      server_now:new Date(now).toISOString(),period_started_at:new Date(now).toISOString(),
      period_ends_at:new Date(now+1200000).toISOString(),current_period_shots:1,current_period_goals:1,
      me:{...settledDuelMatch.me,state:'period_active',current_period:period,current_period_shots:1,shots_taken:total},
      opponent:{...settledDuelMatch.opponent,state:'period_active',current_period:period,current_period_shots:1,shots_taken:total}};
    vi.spyOn(globalThis,'fetch').mockImplementation(async input=>new Response(JSON.stringify(
      String(input).includes('/matches/')?{match:snapshot}:{sticks:[],skates:[],nutrition:[],inventory:[],items:[]}),
      {status:200,headers:{'content-type':'application/json'}}));
    const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
    render(<QueryClientProvider client={client}><MemoryRouter><AmateurDuelPlayView matchId={snapshot.id} tournamentId={null} tournamentFixtureId={null} onBack={()=>{}}/></MemoryRouter></QueryClientProvider>);
    await screen.findByTestId('classic-duel-score');
    expect(props!.scoreboardShots).toBe(total);
    expect(props!.scoreboardShotsTotal).toBe(period*30);
    expect(duelScoreboardOpponent(snapshot).shotsLabel).toBe(label);
  });

  it.each([
    ['daily', 'period_active', 1, 0, 0, '00/30'],
    ['daily', 'period_active', 2, 0, 30, '30/60'],
    ['daily', 'break_active', 2, 30, 60, '60/90'],
    ['daily', 'idle', 2, 0, 60, '60/90'],
    ['daily', 'period_active', 3, 1, 61, '61/90'],
    ['classic', 'period_active', 2, 0, 30, '30/60'],
    ['classic', 'break_active', 2, 30, 60, '60/60'],
    ['classic', 'period_active', 3, 1, 61, '61/90'],
    ['classic', 'idle', 2, 0, 60, '60/90'],
  ])('shows cumulative shots for %s %s period %s', async (mode, state, period, periodShots, totalShots, label) => {
    const data = {
      ...(mode === 'classic' ? classicIdleState : baseState),
      state, current_period: period, current_period_shots: periodShots,
      daily_total_shots: totalShots, shots_per_period: 30, total_periods: 3,
      period_started_at: new Date().toISOString(),
      period_ends_at: new Date(Date.now() + 1_200_000).toISOString(),
      break_ends_at: new Date(Date.now() + 300_000).toISOString(),
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>new Response(JSON.stringify(data), {
      status: 200, headers: { 'content-type': 'application/json' },
    }));
    renderWith([mode === 'classic' ? '/?view=classic&tournament=classic-1' : '/?view=daily']);
    const scoreboard = await screen.findByLabelText('Игровое табло');
    expect(scoreboard).toHaveTextContent(`БРОСКИ${label}`);
  });

  it('lets a beginner browse an already-created playoff match from the arena', async () => {
    useAuthStore.getState().updateUser({ competitionLevel: 'beginner' });
    const readinessEndsAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      const body = url.includes('/tournaments/classic/active')
        ? {
            games: [
              {
                tournament_id: 'beginner-preview-playoff',
                tournament_title: 'Кубок для просмотра',
                tournament_day: 1,
                kind: 'playoff',
                fixture_id: 'fixture-preview',
                duel_match_id: 'match-preview',
                round_stage: 'playoff',
                round_number: 2,
                final_round_number: 3,
                starts_at: new Date(Date.now() - 60_000).toISOString(),
                readiness_ends_at: readinessEndsAt,
                closes_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
                break_ends_at: null,
                state: 'ready_check',
                current_period: 0,
                total_shots: 0,
                total_goals: 0,
              },
            ],
          }
        : url.includes('/duel/training/state')
          ? trainingIdleState
          : {
              ...baseState,
              lifetime_total_goals: 116,
              amateur_unlock_goals_required: 300,
            };
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=arena']);
    fireEvent.click(await screen.findByRole('button', { name: 'На лёд' }));

    await waitFor(() =>
      expect(screen.getByLabelText('location')).toHaveTextContent(
        '/?view=amateur&section=tournaments&tournament=beginner-preview-playoff&tab=schedule&fixture=fixture-preview&match=match-preview&play=1',
      ),
    );
    expect(useAmateurAccessToastStore.getState().toast).toBeNull();
    expect(
      fetchMock.mock.calls.some(
        ([input, init]) =>
          String(input).includes('/fixtures/fixture-preview/segments/open') &&
          init?.method === 'POST',
      ),
    ).toBe(false);
  });

  it('guards playoff gameplay creation for a beginner when no match exists yet', async () => {
    useAuthStore.getState().updateUser({ competitionLevel: 'beginner' });
    const readinessEndsAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      const body = url.includes('/tournaments/classic/active')
        ? {
            games: [
              {
                tournament_id: 'beginner-preview-playoff',
                tournament_title: 'Кубок для просмотра',
                tournament_day: 1,
                kind: 'playoff',
                fixture_id: 'fixture-preview',
                duel_match_id: null,
                round_stage: 'playoff',
                round_number: 2,
                final_round_number: 3,
                starts_at: new Date(Date.now() - 60_000).toISOString(),
                readiness_ends_at: readinessEndsAt,
                closes_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
                break_ends_at: null,
                state: 'ready_check',
                current_period: 0,
                total_shots: 0,
                total_goals: 0,
              },
            ],
          }
        : url.includes('/duel/training/state')
          ? trainingIdleState
          : {
              ...baseState,
              lifetime_total_goals: 116,
              amateur_unlock_goals_required: 300,
            };
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=arena']);
    fireEvent.click(await screen.findByRole('button', { name: 'На лёд' }));

    expect(useAmateurAccessToastStore.getState().toast).toMatchObject({
      goalsRemaining: 184,
      unlockGoalsRequired: 300,
    });
    expect(screen.getByLabelText('location')).toHaveTextContent('/?view=arena');
    expect(
      fetchMock.mock.calls.some(
        ([input, init]) =>
          String(input).includes('/fixtures/fixture-preview/segments/open') &&
          init?.method === 'POST',
      ),
    ).toBe(false);
  });

  it('shows a tournament duel only once when both arena feeds return the same match', async () => {
    const tournamentMatch: AmateurDuelMatchState = {
      ...settledDuelMatch,
      id: 'match-ready',
      source: 'tournament',
      status: 'ready_check',
      outcome: null,
      winner_user_id: null,
      settled_at: null,
      settled_reason: null,
      starts_at: new Date(Date.now() - 60_000).toISOString(),
      ends_at: new Date(Date.now() + 60 * 60_000).toISOString(),
      me: { ...settledDuelMatch.me, state: 'ready', current_period: 0 },
      opponent: { ...settledDuelMatch.opponent, state: 'ready', current_period: 0 },
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      const body = url.includes('/tournaments/classic/active')
        ? {
            games: [
              {
                tournament_id: 'playoff-ready',
                tournament_title: 'Чемпионат мира',
                tournament_day: 1,
                kind: 'playoff',
                fixture_id: 'fixture-ready',
                duel_match_id: 'match-ready',
                round_stage: 'playoff',
                round_number: 3,
                final_round_number: 3,
                starts_at: tournamentMatch.starts_at,
                readiness_ends_at: tournamentMatch.ends_at,
                closes_at: tournamentMatch.ends_at,
                break_ends_at: null,
                state: 'ready_check',
                current_period: 0,
                total_periods: 2,
                total_shots: 0,
                total_goals: 0,
              },
            ],
          }
        : url.includes('/duel/amateur/events')
          ? { events: [tournamentMatch] }
          : url.includes('/duel/training/state')
            ? trainingIdleState
            : { ...baseState, lifetime_total_goals: 1000 };
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=arena']);

    expect(await screen.findByText('Турнир · Финал')).toBeInTheDocument();
    expect(screen.queryByText('Активная дуэль (Ваш ход)')).not.toBeInTheDocument();
    expect(screen.getAllByText('Чемпионат мира')).toHaveLength(1);
  });

  it('returns from a classic tournament game to its schedule', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      const body = url.includes('/tournaments/classic/active')
        ? {
            games: [
              {
                tournament_id: 'classic-1',
                tournament_title: 'Кубок классики',
                tournament_day: 1,
                starts_at: '2030-09-01T00:00:00.000Z',
                closes_at: '2030-09-01T21:00:00.000Z',
                break_ends_at: null,
                state: 'available',
                current_period: 0,
                total_shots: 0,
                total_goals: 0,
              },
            ],
          }
        : url.includes('/tournaments/classic-1/classic/state')
          ? classicIdleState
          : url.includes('/duel/training/state')
            ? trainingIdleState
            : baseState;
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });
    function LocationProbe() {
      return <output aria-label="Текущий адрес">{useLocation().search}</output>;
    }
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/?view=arena']}>
          <DailyScreen />
          <LocationProbe />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Начать' }));
    const tournamentBackButton = await screen.findByRole('button', { name: 'К турниру' });
    expect(document.querySelector('img[src="/sprites/amateur-central-full-6b9cc1c314c7.webp"]')).toBeTruthy();
    fireEvent.click(tournamentBackButton);

    expect(screen.getByLabelText('Текущий адрес')).toHaveTextContent(
      'view=amateur&section=tournaments&tournament=classic-1&tab=schedule',
    );
  });

  it('puts an already started classic game before a new one', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      const body = url.includes('/tournaments/classic/active')
        ? {
            games: [
              {
                tournament_id: 'new-classic',
                tournament_title: 'Новая классика',
                tournament_day: 1,
                starts_at: '2030-09-01T00:00:00.000Z',
                closes_at: '2030-09-01T21:00:00.000Z',
                state: 'available',
                current_period: 0,
                total_shots: 0,
                total_goals: 0,
              },
              {
                tournament_id: 'started-classic',
                tournament_title: 'Начатая классика',
                tournament_day: 2,
                starts_at: '2030-09-01T00:00:00.000Z',
                closes_at: '2030-09-01T21:00:00.000Z',
                state: 'period_active',
                current_period: 1,
                total_shots: 4,
                total_goals: 2,
              },
            ],
          }
        : url.includes('/duel/training/state')
          ? trainingIdleState
          : baseState;
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=arena']);

    const selectors = await screen.findAllByRole('button', { name: /^Выбрать Турнир/ });
    expect(selectors.map((button) => button.getAttribute('aria-label'))).toEqual([
      'Выбрать Турнир · 2-й тур',
      'Выбрать Турнир · 1-й тур',
    ]);
  });

  it('shows a completed classic result without an action button', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(new Date('2030-09-01T20:00:00.000Z').getTime());
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      const body = url.includes('/tournaments/classic/active')
        ? {
            games: [
              {
                tournament_id: 'completed-classic',
                tournament_title: 'Финишная классика',
                tournament_day: 3,
                starts_at: '2030-09-01T00:00:00.000Z',
                closes_at: '2030-09-01T21:00:00.000Z',
                state: 'closed',
                current_period: 3,
                total_shots: 90,
                total_goals: 36,
              },
            ],
          }
        : url.includes('/duel/training/state')
          ? trainingIdleState
          : baseState;
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=arena']);

    expect(
      await screen.findByRole('article', { name: 'Турнир · 3-й тур: Финишная классика' }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Завершена. До обновления 01:00:00')).toBeInTheDocument();
    expect(screen.queryByLabelText('Результат: 36 шайб, точность 40%')).not.toBeInTheDocument();
    expect(screen.queryByText('36 шайб · точность 40%')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Начать|Продолжить/ })).toBeNull();
  });

  it('keeps tournament duel navigation tied to the tournament section', () => {
    expect(duelBackLabel('tournament', true)).toBe('К турниру');
    expect(duelBackLabel('challenge', true)).toBe('К арене');
    expect(duelBackLabel('matchmaking', false)).toBe('К дуэлям');
    expect(tournamentDuelBackPath(false)).toBe('/?view=amateur&section=tournaments');
    expect(tournamentDuelBackPath(true)).toBe('/?view=amateur&section=tournaments&from=sections');
    expect(tournamentDuelBackPath(false, 't1')).toBe(
      '/?view=amateur&section=tournaments&tournament=t1&tab=schedule',
    );
    expect(tournamentDuelBackPath(true, 'tournament with spaces')).toBe(
      '/?view=amateur&section=tournaments&tournament=tournament+with+spaces&tab=schedule&from=sections',
    );
  });

  it('formats duel inventory badges without showing exhausted zero', () => {
    expect(duelInventoryBadgeLabel('stick', 0, 'shot')).toBeNull();
    expect(duelInventoryBadgeLabel('stick', 1300, 'shot')?.replace(/\s/g, ' ')).toBe('1 300');
    expect(duelInventoryBadgeLabel('skates', 8500, 'distance')?.replace(/\s/g, ' ')).toBe('8 500');
    expect(duelInventoryBadgeLabel('nutrition', 300_000, 'energy_ms')).toBe('5 мин');
    expect(duelInventoryBadgeLabel('nutrition', 45_000, 'energy_ms')).toBe('45 сек');
  });

  it('detects low duel inventory for every equipment kind', () => {
    expect(isDuelInventoryLow('stick', 10, 10)).toBe(true);
    expect(isDuelInventoryLow('stick', 11, 10)).toBe(false);
    expect(isDuelInventoryLow('skates', 50, 50)).toBe(true);
    expect(isDuelInventoryLow('skates', 51, 50)).toBe(false);
    expect(isDuelInventoryLow('nutrition', 60_000, 60_000)).toBe(true);
    expect(isDuelInventoryLow('nutrition', 60_001, 60_000)).toBe(false);
    expect(isDuelInventoryLow('nutrition', 0, 60_000)).toBe(false);
  });

  it('locks inventory while an ordinary duel period is active', () => {
    expect(isDuelLoadoutEditable('challenge', 'period_active')).toBe(false);
  });

  it('locks inventory while a tournament duel period is active', () => {
    expect(isDuelLoadoutEditable('tournament', 'period_active')).toBe(false);
  });

  it('allows inventory before and between duel periods', () => {
    expect(isDuelLoadoutEditable('challenge', 'accepted')).toBe(true);
    expect(isDuelLoadoutEditable('tournament', 'break_active')).toBe(true);
  });

  it('subtracts live duel skates and energy usage from HUD inventory numbers', () => {
    const activeMatch: AmateurDuelMatchState = {
      ...settledDuelMatch,
      status: 'active',
      period_started_at: '2026-05-16T10:00:00.000Z',
      period_ends_at: '2026-05-16T10:03:00.000Z',
      me: {
        ...settledDuelMatch.me,
        state: 'period_active',
        current_period: 1,
        loadout: {
          ...settledDuelMatch.me.loadout,
          items: [
            {
              id: 'skates-1',
              kind: 'skates',
              title: 'Коньки',
              rarity: 'common',
              powerScore: 0,
              duelPeriodCost: 0,
              chargesReserved: 0,
              resourceUnit: 'distance',
              resourceAvailable: 50,
              lowStockThreshold: 50,
            },
            {
              id: 'energy-1',
              kind: 'nutrition',
              title: 'Энергия',
              rarity: 'common',
              powerScore: 0,
              duelPeriodCost: 0,
              chargesReserved: 0,
              resourceUnit: 'energy_ms',
              resourceAvailable: 60_000,
              lowStockThreshold: 60_000,
            },
          ],
        },
      },
    };
    const liveCondition = {
      puckSpeedDelta: 0,
      shooterSpeedMultiplier: 1,
      canShoot: true,
      status: 'normal',
      fatigueLevel: 'none',
      stumbleActive: false,
      shooterXOffsetPx: 0,
      fatigueMs: 0,
      nutritionConsumed: 15_000,
      skatesConsumed: 11,
    } as const;

    expect(
      duelInventoryItemRemaining(activeMatch, activeMatch.me.loadout.items[0]!, liveCondition),
    ).toBe(39);
    expect(
      duelInventoryItemRemaining(activeMatch, activeMatch.me.loadout.items[1]!, liveCondition),
    ).toBe(45_000);

    const athlete = { levels: [0, 0, 0], forms: [80, 80, 80], fatigue: 0 };
    const classic = classicTeam(athlete, athlete, { skates: 1 });
    const resumed = {
      ...activeMatch,
      me: { ...activeMatch.me, classic, shooter_elapsed_ms: 2000, inventory_report: [] },
    };
    const second: AmateurDuelMatchState = {
      ...resumed, source: 'tournament',
      me: { ...resumed.me, current_period: 2, tournament_loadout_period: 2,
        inventory_report: [{ periodNumber: 1, consumed: [
          { id: 'skates-1', kind: 'skates', title: 'Коньки', charges: 9, remainingReserved: 50 },
          { id: 'stick-1', kind: 'stick', title: 'Клюшка', charges: 1, remainingReserved: 1 },
        ] }],
      },
    };
    expect(duelInventoryItemRemaining(second, second.me.loadout.items[0]!, liveCondition)).toBe(39);
    expect(duelInventoryItemRemaining(second, {
      ...second.me.loadout.items[0]!, id: 'stick-1', kind: 'stick', resourceUnit: 'shot', resourceAvailable: 1,
    })).toBe(1);
    // Two seconds of skating, even if the period clock includes flights and result pauses.
    const hud = render(<DuelInventoryMiniHud match={resumed} liveCondition={liveCondition} />);
    const badge = () => within(hud.container).getByRole('button', { name: /^Коньки/ });
    expect(badge()).toHaveTextContent(String(Math.floor(50 - 4 * classic.shooterHz)));
    expect(within(hud.container).getByText('45 сек')).toBeInTheDocument();
    hud.rerender(<DuelInventoryMiniHud match={resumed} liveCondition={liveCondition} shooterElapsedMs={4000} />);
    expect(badge()).toHaveTextContent(String(Math.floor(50 - 8 * classic.shooterHz)));
    hud.rerender(<DuelInventoryMiniHud match={second} liveCondition={liveCondition} />);
    expect(within(hud.container).getByText('45 сек')).toBeInTheDocument();
    hud.rerender(<DuelInventoryMiniHud match={activeMatch} liveCondition={liveCondition} />);
    expect(badge()).toHaveTextContent('39');
  });

  it('names blocked duel shot button states by condition', () => {
    const baseCondition = {
      puckSpeedDelta: 0,
      shooterSpeedMultiplier: 1,
      canShoot: true,
      status: 'normal',
      fatigueLevel: 'none',
      stumbleActive: false,
      shooterXOffsetPx: 0,
      fatigueMs: 0,
      nutritionConsumed: 0,
      skatesConsumed: 0,
    } as const;

    expect(duelPrimaryButtonLabel('БРОСОК', null)).toBe('БРОСОК');
    expect(
      duelPrimaryButtonLabel('БРОСОК', { ...baseCondition, canShoot: true, status: 'tired' }),
    ).toBe('БРОСОК');
    expect(
      duelPrimaryButtonLabel('БРОСОК', {
        ...baseCondition,
        canShoot: false,
        status: 'exhausted_stop',
      }),
    ).toBe('ОТДЫХ');
    expect(
      duelPrimaryButtonLabel('БРОСОК', { ...baseCondition, canShoot: false, status: 'stumble' }),
    ).toBe('БРОСОК');
  });

  it('shows one visible fatigue state while the shot button stays available', () => {
    const baseCondition = {
      puckSpeedDelta: 0,
      shooterSpeedMultiplier: 1,
      canShoot: true,
      status: 'normal',
      fatigueLevel: 'none',
      stumbleActive: false,
      shooterXOffsetPx: 0,
      fatigueMs: 0,
      nutritionConsumed: 0,
      skatesConsumed: 0,
    } as const;

    expect(duelFatigueNoticeLabel(null)).toBeNull();
    expect(duelFatigueNoticeLabel(null, 1, true)).toBeNull();
    expect(duelFatigueNoticeLabel(baseCondition)).toBeNull();
    expect(duelFatigueNoticeLabel(null, 0.7 / 0.75, true)).toBe('Усталость · замедление 7%');
    expect(duelFatigueNoticeLabel(baseCondition, 0.65 / 0.75, true)).toBe('Усталость · замедление 13%');
    expect(
      duelFatigueNoticeLabel({
        ...baseCondition,
        status: 'tired',
        fatigueLevel: 'medium',
        shooterSpeedMultiplier: 0.85,
      }, 0.7 / 0.75),
    ).toBe('Усталость · замедление 21%');
    expect(
      duelFatigueNoticeLabel({
        ...baseCondition,
        status: 'nutrition_slowdown',
        fatigueLevel: 'heavy',
        shooterSpeedMultiplier: 0.65,
      }, 0.7 / 0.75),
    ).toBe('Сильная усталость · замедление 39%');
    expect(duelFatigueNoticeLabel(baseCondition, Number.NaN, true)).toBeNull();
    expect(duelFatigueNoticeLabel({
      ...baseCondition,
      status: 'tired',
      fatigueLevel: 'medium',
      shooterSpeedMultiplier: Number.POSITIVE_INFINITY,
    })).toBeNull();
    expect(
      duelFatigueNoticeLabel({
        ...baseCondition,
        canShoot: false,
        status: 'exhausted_stop',
        fatigueLevel: 'resting',
        shooterSpeedMultiplier: 0,
      }),
    ).toBe('Передышка · бросок недоступен');
  });

  it('shows a rest notice while the exhausted shot button is blocked', () => {
    const restCondition = {
      puckSpeedDelta: 0,
      shooterSpeedMultiplier: 0,
      canShoot: false,
      status: 'exhausted_stop',
      fatigueLevel: 'resting',
      stumbleActive: false,
      shooterXOffsetPx: 0,
      fatigueMs: 90_000,
      nutritionConsumed: 60_000,
      skatesConsumed: 0,
    } as const;

    render(
      <PlayView
        suppressedByModal={false}
        showIceCar={false}
        onBack={() => undefined}
        active
        seed="seed"
        goalieId="rookie"
        periodNumber={1}
        goals={0}
        shots={0}
        shotsTotal={30}
        sessionStartedAt="2026-04-25T12:00:00.000Z"
        serverNow="2026-04-25T12:00:00.000Z"
        receivedAtPerformanceMs={0}
        periodEndsAt={Date.now() + 10_000}
        optimisticAddShot={() => undefined}
        submitShot={async () => null}
        applyState={() => undefined}
        rinkLayer={<div data-testid="test-rink-layer" />}
        duelCondition={() => restCondition}
      />,
    );

    expect(screen.getByRole('button', { name: 'ОТДЫХ' })).toBeDisabled();
    expect(screen.getByText('Передышка · бросок недоступен')).toHaveClass(
      'duel-rest-notice',
    );
  });

  it('shows fatigue notice while keeping the duel shot button available', () => {
    const tiredCondition = {
      puckSpeedDelta: 0,
      shooterSpeedMultiplier: 0.85,
      canShoot: true,
      status: 'tired',
      fatigueLevel: 'medium',
      stumbleActive: false,
      shooterXOffsetPx: 0,
      fatigueMs: 45_000,
      nutritionConsumed: 60_000,
      skatesConsumed: 0,
    } as const;

    render(
      <PlayView
        suppressedByModal={false}
        showIceCar={false}
        onBack={() => undefined}
        active
        seed="seed"
        goalieId="rookie"
        periodNumber={1}
        goals={0}
        shots={0}
        shotsTotal={30}
        sessionStartedAt="2026-04-25T12:00:00.000Z"
        serverNow="2026-04-25T12:00:00.000Z"
        receivedAtPerformanceMs={0}
        periodEndsAt={Date.now() + 10_000}
        optimisticAddShot={() => undefined}
        submitShot={async () => null}
        applyState={() => undefined}
        rinkLayer={<div data-testid="test-rink-layer" />}
        duelCondition={() => tiredCondition}
      />,
    );

    expect(screen.getByRole('button', { name: 'БРОСОК' })).toBeEnabled();
    expect(screen.getByText('Усталость · замедление 15%')).toHaveClass('duel-fatigue-notice');
  });

  it('shows period fatigue in an active daily game without an inventory condition', () => {
    render(
      <PlayView
        suppressedByModal={false}
        showIceCar={false}
        onBack={() => undefined}
        active
        seed="seed"
        goalieId="rookie"
        periodNumber={2}
        showPeriodFatigueNotice
        goals={0}
        shots={0}
        optimisticAddShot={() => undefined}
        submitShot={async () => null}
        applyState={() => undefined}
      />,
    );

    const notice = screen.getByText('Усталость · замедление 7%').closest('[role="status"]');
    expect(notice).toHaveClass('duel-fatigue-notice');
    expect(notice?.parentElement).toHaveClass('game-scoreboard-stack');
  });

  it('combines the later period with missing energy in a tournament game', () => {
    const heavyCondition = {
      puckSpeedDelta: 0,
      shooterSpeedMultiplier: 0.65,
      canShoot: true,
      status: 'nutrition_slowdown',
      fatigueLevel: 'heavy',
      stumbleActive: false,
      shooterXOffsetPx: 0,
      fatigueMs: 90_000,
      nutritionConsumed: 0,
      skatesConsumed: 0,
    } as const;

    render(
      <PlayView
        suppressedByModal={false}
        showIceCar={false}
        onBack={() => undefined}
        active
        seed="seed"
        goalieId="rookie"
        periodNumber={2}
        goals={0}
        shots={0}
        optimisticAddShot={() => undefined}
        submitShot={async () => null}
        applyState={() => undefined}
        rinkLayer={<div data-testid="test-rink-layer" />}
        duelCondition={() => heavyCondition}
      />,
    );

    expect(screen.getByText('Сильная усталость · замедление 39%')).toHaveClass(
      'duel-heavy-fatigue-notice',
    );
  });

  it('shows a short stumble notice near the player instead of renaming the shot button', () => {
    vi.useFakeTimers();
    const stumbleCondition = {
      puckSpeedDelta: 0,
      shooterSpeedMultiplier: 1,
      canShoot: false,
      status: 'stumble',
      fatigueLevel: 'none',
      stumbleActive: true,
      shooterXOffsetPx: 0,
      fatigueMs: 0,
      nutritionConsumed: 0,
      skatesConsumed: 0,
    } as const;

    render(
      <PlayView
        suppressedByModal={false}
        showIceCar={false}
        onBack={() => undefined}
        active
        seed="seed"
        goalieId="rookie"
        periodNumber={1}
        goals={0}
        shots={0}
        shotsTotal={30}
        sessionStartedAt="2026-04-25T12:00:00.000Z"
        serverNow="2026-04-25T12:00:00.000Z"
        receivedAtPerformanceMs={0}
        periodEndsAt={Date.now() + 10_000}
        optimisticAddShot={() => undefined}
        submitShot={async () => null}
        applyState={() => undefined}
        duelCondition={() => stumbleCondition}
      />,
    );

    expect(screen.getByRole('button', { name: 'БРОСОК' })).toBeDisabled();
    expect(screen.getByText('Споткнулся · бросок недоступен').closest('[role="status"]')).toHaveClass(
      'duel-stumble-notice',
    );
    expect(screen.getByText('Споткнулся · бросок недоступен').closest('[role="status"]')?.parentElement).toHaveClass(
      'game-scoreboard-stack',
    );

    act(() => {
      vi.advanceTimersByTime(700);
    });

    expect(screen.queryByText('Споткнулся · бросок недоступен')).not.toBeInTheDocument();
  });

  it('uses understandable duel equipment effect labels for skates and energy', () => {
    expect(duelEquipmentEffectLabel('skates', 20, 50, 'distance')).toBe('Защищают от спотыканий');
    expect(duelEquipmentEffectLabel('skates', 0)).toBe('Возможны спотыкания');
    expect(duelEquipmentEffectLabel('nutrition', 12, 60_000, 'energy_ms')).toBe(
      'Запас энергии: 1 мин',
    );
    expect(duelEquipmentEffectLabel('nutrition', 0)).toBe('Без дополнительной энергии');
  });

  it('shows loader while fetching state', () => {
    renderWith();
    expect(screen.getByRole('status')).toHaveTextContent('Идёт загрузка…');
    expect(screen.getByRole('status')).toHaveClass('section-loading');
    expect(screen.queryByLabelText('Загрузка приложения')).toBeNull();
  });

  it('renders a high-contrast arena error state when the daily request fails', async () => {
    vi.restoreAllMocks();
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Network unavailable'));

    renderWith();

    const title = await screen.findByText('Не удалось загрузить');
    expect(title.parentElement).toHaveClass('arena-error-state');
    expect(title).toHaveClass('arena-error-state__title');
    expect(screen.getByText('Network unavailable')).toHaveClass('arena-error-state__copy');
    expect(screen.getByText(/Если ошибка повторяется/)).toHaveClass('arena-error-state__hint');
  });

  it('renders idle view with start button after fetch', async () => {
    renderWith();
    expect(await findArenaCta('Ежедневная игра: 1-й период доступен')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Игровая арена' })).toBeInTheDocument();
    expect(
      screen.getByRole('article', { name: 'Ежедневная игра: 1-й период доступен' }),
    ).toBeInTheDocument();
    const previousTableauButton = screen.getByRole('button', {
      name: 'Предыдущий экран табло',
    });
    expect(previousTableauButton.parentElement).toHaveStyle({ left: '4%', right: '4%' });
    expect(
      screen.getByRole('article', { name: 'Ежедневная игра: 1-й период доступен' }),
    ).toHaveStyle({ padding: '0 clamp(38px, 11vw, 46px)' });
    expect(document.querySelector('.arena-video-cube__background')).toHaveAttribute(
      'src',
      '/sprites/app-arena-ice.webp',
    );
    expect(document.querySelector('.arena-video-cube__cube')).toHaveAttribute(
      'src',
      '/sprites/app-arena-cube.webp',
    );
    expect(document.querySelector('img[src="/sprites/arena-ice-tableau-v2.webp"]')).toBeNull();
    expect(screen.queryByRole('img', { name: 'Игровая площадка в перспективе' })).toBeNull();
    const tableau = screen.getByLabelText('Разделы на табло');
    expect(tableau).toHaveClass('arena-video-cube__screen');
    expect(tableau.parentElement).toHaveClass('arena-video-cube__plate');
    expect(screen.getByText('Ежедневная игра')).toBeInTheDocument();
    expect(screen.getByText('1-й период доступен')).toBeInTheDocument();
    expect(screen.getByText('Время')).toBeInTheDocument();
    expect(screen.getByText('20:00')).toBeInTheDocument();
    expect(screen.getByText('Период')).toBeInTheDocument();
    expect(
      screen.getByLabelText('1-й период доступен. Время периода 20:00. Период 1'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Выбрать Тренировка' }));
    expect(screen.getByRole('article', { name: 'Тренировка: Тренировка' })).toBeInTheDocument();
    expect(screen.getByText('0/500 бросков сегодня')).toBeInTheDocument();
    expect(screen.queryByText('Любители')).not.toBeInTheDocument();
    expect(screen.queryByText('Профессионалы')).not.toBeInTheDocument();
  });

  it('refreshes a stale tournament training lock when the arena mounts', async () => {
    useDailyStore.setState({ data: baseState });
    useTrainingSessionStore.setState({
      data: {
        ...trainingIdleState,
        tournament_day_locked: true,
        tournament_day_starts_at: '2026-04-25T10:00:00.000Z',
      },
    });

    renderWith();

    fireEvent.click(await screen.findByRole('button', { name: 'Выбрать Тренировка' }));
    expect(await screen.findByText('0/500 бросков сегодня')).toBeInTheDocument();
    expect(screen.queryByText('Закрыта на время игр турнира')).not.toBeInTheDocument();
  });

  it.each([
    ['recent_gameplay', null, /Восстановление после игры/],
    ['active_classic', null, /Завершите текущую игру в турнире/],
    ['scheduled_tournament', '2099-04-25T14:00:00.000Z', /Недоступно до окончания игры в турнире/],
    ['scheduled_tournament', '2020-04-25T14:00:00.000Z', /Недоступно до окончания игры в турнире/],
  ] as const)('renders authoritative training lock %s (%s)', async (reason, startsAt, copy) => {
    const locked = {
      ...trainingIdleState,
      gameplay_lock: {
        blocked: true,
        reason,
        ends_at: reason === 'recent_gameplay' ? '2099-04-25T15:00:00.000Z' : null,
        tournament_starts_at: startsAt,
      },
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      return new Response(JSON.stringify(url.includes('/duel/training/') ? locked : baseState), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });
    renderWith();
    fireEvent.click(await screen.findByRole('button', { name: 'Выбрать Тренировка' }));
    expect(await screen.findByText(copy)).toBeInTheDocument();
  });

  it('ignores stale legacy training flags when gameplay_lock is null', async () => {
    const unlocked = {
      ...trainingIdleState,
      gameplay_lock: null,
      tournament_day_locked: true,
      tournament_day_starts_at: '2020-04-25T14:00:00.000Z',
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      return new Response(JSON.stringify(url.includes('/duel/training/') ? unlocked : baseState), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });
    renderWith();
    fireEvent.click(await screen.findByRole('button', { name: 'Выбрать Тренировка' }));
    expect(await screen.findByText('0/500 бросков сегодня')).toBeInTheDocument();
  });

  it.each([
    ['active_classic', 'Завершите текущую игру в турнире'],
    ['scheduled_tournament', 'Недоступно до окончания игры в турнире'],
  ] as const)(
    'announces the actual %s daily lock without a recovery countdown',
    async (reason, copy) => {
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const url = input instanceof Request ? input.url : String(input);
        return new Response(
          JSON.stringify(
            url.includes('/duel/training/')
              ? trainingIdleState
              : {
                  ...baseState,
                  gameplay_lock: {
                    blocked: true,
                    reason,
                    ends_at: null,
                    tournament_starts_at: null,
                  },
                },
          ),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      });
      renderWith();
      const scoreboard = await screen.findByLabelText(copy);
      expect(scoreboard).toHaveTextContent('ИГРА');
      expect(scoreboard.getAttribute('aria-label')).not.toMatch(/Восстановление|00:00:00/);
    },
  );

  it('rechecks a tournament training lock every 30 seconds while the arena stays open', async () => {
    vi.useFakeTimers();
    const lockedTrainingState: TrainingStateResponse = {
      ...trainingIdleState,
      gameplay_lock: {
        blocked: true,
        reason: 'scheduled_tournament',
        ends_at: null,
        tournament_starts_at: '2026-04-25T10:00:00.000Z',
      },
      tournament_day_locked: true,
      tournament_day_starts_at: '2026-04-25T10:00:00.000Z',
    };
    let trainingRequests = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/duel/training/state')) {
        trainingRequests += 1;
        return new Response(
          JSON.stringify(trainingRequests === 1 ? lockedTrainingState : trainingIdleState),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify(baseState), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });
    useDailyStore.setState({ data: baseState });
    useTrainingSessionStore.setState({ data: lockedTrainingState });

    renderWith();
    await act(async () => Promise.resolve());
    fireEvent.click(screen.getByRole('button', { name: 'Выбрать Тренировка' }));
    expect(screen.getByText('Недоступно до окончания игры в турнире')).toBeInTheDocument();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(screen.getByText('0/500 бросков сегодня')).toBeInTheDocument();
  });

  it('switches arena tableau cards with circular swipe gestures', async () => {
    renderWith(['/?view=arena']);

    expect(
      await screen.findByRole('article', { name: 'Ежедневная игра: 1-й период доступен' }),
    ).toBeInTheDocument();

    const tableau = screen.getByLabelText('Разделы на табло');
    fireEvent.pointerDown(tableau, { pointerId: 1, clientX: 320, clientY: 220 });
    fireEvent.pointerUp(tableau, { pointerId: 1, clientX: 210, clientY: 224 });

    expect(screen.getByRole('article', { name: 'Тренировка: Тренировка' })).toBeInTheDocument();

    fireEvent.pointerDown(tableau, { pointerId: 2, clientX: 210, clientY: 224 });
    fireEvent.pointerUp(tableau, { pointerId: 2, clientX: 320, clientY: 220 });

    expect(
      screen.getByRole('article', { name: 'Ежедневная игра: 1-й период доступен' }),
    ).toBeInTheDocument();

    fireEvent.pointerDown(tableau, { pointerId: 3, clientX: 210, clientY: 224 });
    fireEvent.pointerUp(tableau, { pointerId: 3, clientX: 320, clientY: 220 });

    expect(screen.getByRole('article', { name: 'Тренировка: Тренировка' })).toBeInTheDocument();
  });

  it('names the next available daily period on the hub', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response(JSON.stringify({ ...baseState, current_period: 2 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    renderWith();

    expect(await screen.findByText('3-й период доступен')).toBeInTheDocument();
    expect(
      screen.getByLabelText('3-й период доступен. Время периода 20:00. Период 3'),
    ).toBeInTheDocument();
  });

  it('keeps amateur and pro sections out of the arena after 1000 lifetime goals', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response(JSON.stringify({ ...baseState, lifetime_total_goals: 1000 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    renderWith();

    expect(await screen.findByRole('region', { name: 'Игровая арена' })).toBeInTheDocument();
    expect(screen.queryByText('Любители')).not.toBeInTheDocument();
    expect(screen.queryByText('Профессионалы')).not.toBeInTheDocument();
    expect(screen.queryByText('Открыт')).not.toBeInTheDocument();
    expect(screen.queryByText('1000 шайб')).not.toBeInTheDocument();
    expect(screen.queryByText('Скоро')).not.toBeInTheDocument();
  });

  it('prioritizes active duels before saved daily and training cards on the arena', async () => {
    localStorage.setItem('hockey.arenaSelectedEntryId', 'training');
    const activeMatch: AmateurDuelMatchState = {
      ...settledDuelMatch,
      rules: { ...settledDuelMatch.rules, duelKind: 'express_plus' },
      status: 'active',
      outcome: null,
      winner_user_id: null,
      settled_at: null,
      settled_reason: null,
      starts_at: new Date(Date.now() - 60_000).toISOString(),
      ends_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
      server_now: new Date().toISOString(),
      me: {
        ...settledDuelMatch.me,
        state: 'accepted',
        current_period: 0,
        shots_taken: 0,
        goals: 0,
      },
      opponent: {
        ...settledDuelMatch.opponent,
        state: 'accepted',
        current_period: 0,
        shots_taken: 0,
        goals: 0,
      },
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingIdleState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/events')) {
        return new Response(JSON.stringify({ events: [activeMatch] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ ...baseState, lifetime_total_goals: 1000 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=arena']);

    await screen.findByRole('article', { name: 'Активная дуэль: Duel Opponent' });
    expect(screen.getByText('Активная дуэль (Ваш ход)')).toBeInTheDocument();
    expect(screen.queryByText('Ваш ход')).not.toBeInTheDocument();
    expect(screen.getByText('Duel Opponent')).toHaveClass('arena-duel-opponent-name');
    const formatHeading = screen.getByText('Микс');
    expect(formatHeading).toHaveClass('arena-duel-format-heading');
    expect(formatHeading).toHaveStyle({
      color: 'rgba(247, 254, 255, 0.92)',
      marginTop: '3px',
      textAlign: 'center',
    });
    expect(screen.getByLabelText('Площадка: Нейтральное поле')).toHaveClass(
      'arena-duel-venue-label',
    );
    expect(screen.getByLabelText('Площадка: Нейтральное поле')).not.toHaveClass('venue-badge');
    const duelIdentity = screen
      .getByRole('article', { name: 'Активная дуэль: Duel Opponent' })
      .querySelector('.arena-duel-identity');
    expect(duelIdentity).toHaveStyle({ gap: 'clamp(5px, 1vh, 8px)' });
    expect(duelIdentity).not.toContainElement(formatHeading);
    expect(screen.getByLabelText('Выбрать Активная дуэль')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByLabelText('Выбрать Ежедневная игра'));
    expect(
      await screen.findByRole('article', { name: 'Ежедневная игра: 1-й период доступен' }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Выбрать Тренировка'));
    expect(
      await screen.findByRole('article', { name: 'Тренировка: Тренировка' }),
    ).toBeInTheDocument();
  });

  it('shows the Marathon window on the active arena card', async () => {
    localStorage.setItem('hockey.arenaSelectedEntryId', 'training');
    const activeMatch: AmateurDuelMatchState = {
      ...settledDuelMatch,
      rules: { ...settledDuelMatch.rules, duelKind: 'marathon', marathonWindowMs: 4000 },
      status: 'active',
      outcome: null,
      winner_user_id: null,
      settled_at: null,
      settled_reason: null,
      starts_at: new Date(Date.now() - 60_000).toISOString(),
      ends_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
      server_now: new Date().toISOString(),
      me: {
        ...settledDuelMatch.me,
        state: 'accepted',
        current_period: 0,
        shots_taken: 0,
        goals: 0,
      },
      opponent: {
        ...settledDuelMatch.opponent,
        state: 'accepted',
        current_period: 0,
        shots_taken: 0,
        goals: 0,
      },
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingIdleState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/events')) {
        return new Response(JSON.stringify({ events: [activeMatch] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ ...baseState, lifetime_total_goals: 1000 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=arena']);

    await screen.findByRole('article', { name: 'Активная дуэль: Duel Opponent' });
    expect(screen.getByText('Марафон · 4 сек')).toBeInTheDocument();
  });

  it('explains a safe-start lock on the arena card before T-60', async () => {
    const activeMatch = {
      ...settledDuelMatch,
      status: 'active',
      outcome: null,
      settled_at: null,
      starts_at: new Date(Date.now() - 60_000).toISOString(),
      ends_at: new Date(Date.now() + 3_600_000).toISOString(),
      server_now: new Date().toISOString(),
      me: { ...settledDuelMatch.me, state: 'accepted', current_period: 0 },
      duel_lock: {
        blocked: true,
        reason: 'scheduled_tournament',
        ends_at: null,
        tournament_starts_at: new Date(Date.now() + 65 * 60_000).toISOString(),
      },
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      const data = url.includes('/duel/amateur/events')
        ? { events: [activeMatch] }
        : url.includes('/duel/training/state')
          ? trainingIdleState
          : { ...baseState, lifetime_total_goals: 1000 };
      return new Response(JSON.stringify(data), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });
    renderWith(['/?view=arena']);
    const card = await screen.findByRole('article', { name: 'Активная дуэль: Duel Opponent' });
    expect(
      within(card).getByText(/Обычные дуэли недоступны перед турнирной игрой/),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'На лёд' })).not.toBeInTheDocument();
  });

  it('shows outgoing and incoming duel invites from the current player perspective', async () => {
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    const outgoingInvite: AmateurDuelMatchState = {
      ...settledDuelMatch,
      status: 'invited',
      outcome: null,
      winner_user_id: null,
      settled_at: null,
      settled_reason: null,
      ready_expires_at: expiresAt,
      server_now: new Date().toISOString(),
      me: { ...settledDuelMatch.me, side: 'challenger', state: 'loadout_pending' },
      opponent: { ...settledDuelMatch.opponent, side: 'opponent', state: 'invited' },
    };
    const incomingInvite: AmateurDuelMatchState = {
      ...outgoingInvite,
      id: 'match-2',
      me: { ...settledDuelMatch.me, side: 'opponent', state: 'invited' },
      opponent: { ...settledDuelMatch.opponent, side: 'challenger', state: 'loadout_pending' },
    };
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingIdleState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/events')) {
        return new Response(JSON.stringify({ events: [outgoingInvite, incomingInvite] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ ...baseState, lifetime_total_goals: 1000 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=arena']);

    // Incoming invitations require the player's action and are prioritized first.
    expect(await screen.findByText('Активная дуэль (Вас вызвали)')).toBeInTheDocument();
    expect(screen.queryByText('Вас вызвали')).not.toBeInTheDocument();
    expect(screen.getByText('До ответа')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Отклонить' })).toHaveClass('arena-duel-invite-action--decline');
    expect(screen.getByRole('button', { name: 'Принять' })).toHaveClass('arena-duel-invite-action--accept');

    const duelDots = await screen.findAllByLabelText('Выбрать Активная дуэль');
    fireEvent.click(duelDots[1] as HTMLElement);
    expect(await screen.findByText('Активная дуэль (Ждём ответ соперника)')).toBeInTheDocument();
    expect(screen.queryByText('Ждём ответ соперника')).not.toBeInTheDocument();
    expect(screen.getByText('До автоотмены')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ждём ответ' })).toBeInTheDocument();
  });

  it('accepts an arena duel invitation after qualifying with a stale beginner session', async () => {
    useAuthStore.getState().updateUser({ competitionLevel: 'beginner' });
    const incomingInvite: AmateurDuelMatchState = {
      ...settledDuelMatch,
      status: 'invited',
      outcome: null,
      winner_user_id: null,
      settled_at: null,
      settled_reason: null,
      ready_expires_at: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
      me: { ...settledDuelMatch.me, side: 'opponent', state: 'invited' },
      opponent: { ...settledDuelMatch.opponent, side: 'challenger', state: 'loadout_pending' },
    };
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/accept')) {
        return new Response(JSON.stringify({ match: incomingInvite }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/events')) {
        return new Response(JSON.stringify({ events: [incomingInvite] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingIdleState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({
          ...baseState,
          lifetime_total_goals: 1000,
          amateur_unlock_goals_required: 300,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });

    renderWith(['/?view=arena']);
    fireEvent.click(await screen.findByRole('button', { name: 'Принять' }));

    expect(useAmateurAccessToastStore.getState().toast).toBeNull();
    await waitFor(() => expect(
      fetchMock.mock.calls.some(([input, init]) => {
        const url = input instanceof Request ? input.url : String(input);
        return url.includes('/accept') && init?.method === 'POST';
      }),
    ).toBe(true));
  });

  it('restores the last selected arena card after returning home', async () => {
    localStorage.setItem('hockey.arenaSelectedEntryId', 'training');

    renderWith(['/?view=arena']);

    expect(
      await screen.findByRole('article', { name: 'Тренировка: Тренировка' }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Выбрать Тренировка')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText('Выбрать Ежедневная игра')).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });

  it('falls back to daily when the saved duel card is no longer available', async () => {
    localStorage.setItem('hockey.arenaSelectedEntryId', 'duel-match-1');

    renderWith(['/?view=arena']);

    expect(
      await screen.findByRole('article', { name: 'Ежедневная игра: 1-й период доступен' }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Выбрать Ежедневная игра')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await waitFor(() => {
      expect(localStorage.getItem('hockey.arenaSelectedEntryId')).toBeNull();
    });
  });

  it('renders a regular amateur duel on the amateur daily rink', async () => {
    const waitingMatch: AmateurDuelMatchState = {
      ...settledDuelMatch,
      arena: { ...settledDuelMatch.arena, artwork_url: '/sprites/arena-ice-court-v2.webp' },
      status: 'active',
      outcome: null,
      winner_user_id: null,
      settled_at: null,
      settled_reason: null,
      ends_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
      server_now: new Date().toISOString(),
      me: { ...settledDuelMatch.me, state: 'completed' },
      opponent: {
        ...settledDuelMatch.opponent,
        state: 'accepted',
        current_period: 0,
        shots_taken: 0,
        goals: 0,
      },
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingIdleState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/matches/match-1')) {
        return new Response(JSON.stringify({ match: waitingMatch }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/events')) {
        return new Response(JSON.stringify({ events: [waitingMatch] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/matches')) {
        return new Response(JSON.stringify({ matches: [waitingMatch] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ ...baseState, lifetime_total_goals: 1000 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=arena']);

    await screen.findByRole('article', { name: 'Активная дуэль: Duel Opponent' });
    expect(screen.getByLabelText(/Ждём завершения игры соперника .*Счёт/)).toHaveStyle({
      'grid-template-columns': 'repeat(2, minmax(0, 1fr))',
    });
    fireEvent.click(screen.getByRole('button', { name: 'Вы сыграли' }));

    expect(await screen.findByRole('button', { name: 'К арене' })).toBeInTheDocument();
    const waitingLabel = screen.getByText('Ждём завершения игры соперника');
    expect(waitingLabel).toHaveStyle({
      whiteSpace: 'nowrap',
      textAlign: 'center',
    });
    expect(waitingLabel.closest('.game-scoreboard__metric')).toHaveClass(
      'game-scoreboard__metric--small',
    );
    expect(screen.queryByRole('heading', { name: 'Дуэль' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Эта дуэль сейчас не на площадке/)).not.toBeInTheDocument();
    expect(document.querySelector('img[src="/sprites/amateur-central-half-c950229b0ea9.webp"]')).toBeTruthy();
    expect(document.querySelector('img[src="/sprites/training-court.webp"]')).toBeFalsy();
    expect(document.querySelector('img[src="/bonus-games/arenas/beach.webp"]')).toBeFalsy();
  });

  it('opens an idle daily rink without starting the period from the arena', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (/\/me(?:\?|$)/.test(url)) {
        return new Response(JSON.stringify({ competitionLevel: 'beginner' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingIdleState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/daily/period/start')) {
        return new Response(
          JSON.stringify({
            ...baseState,
            state: 'period_active',
            current_period: 1,
            daily_seed: 'seed-abc',
            period_ends_at: new Date(Date.now() + 20 * 60 * 1000).toISOString(),
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify(baseState), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=arena']);

    const rinkButton = await findArenaCta('Ежедневная игра: 1-й период доступен');
    fireEvent.click(rinkButton);

    expect(await screen.findByRole('button', { name: 'К режимам' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'НАЧАТЬ' })).toBeInTheDocument();
    expect(screen.getByLabelText('Игровое табло')).toBeInTheDocument();
    expect(document.querySelector('img[src="/sprites/daily-tableau.webp"]')).toBeFalsy();
    expect(document.querySelector('img[src="/sprites/wide-tableau-led-dark-v2.webp"]')).toBeFalsy();
    expect(document.querySelector('img[src="/sprites/street-tableau.webp"]')).toBeFalsy();
    expect(document.querySelector('img[src="/sprites/training-court.webp"]')).toBeTruthy();
    expect(document.querySelector('img[src="/sprites/amateur-central-empty-2ef71ce6f102.webp"]')).toBeFalsy();
    const calls = fetchMock.mock.calls.map((c) => String(c[0]));
    expect(calls.some((u) => u.includes('/duel/daily/period/start'))).toBe(false);
    expect(screen.queryByTestId('arena-rink-backdrop')).not.toBeInTheDocument();
  });

  it('keeps the simple stadium for an amateur daily game', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (/\/me(?:\?|$)/.test(url)) {
        return new Response(JSON.stringify({ competitionLevel: 'amateur' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingIdleState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({
          ...baseState,
          lifetime_total_goals: 0,
          amateur_unlock_goals_required: 300,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });

    renderWith(['/?view=daily']);

    expect(await screen.findByRole('button', { name: 'НАЧАТЬ' })).toBeInTheDocument();
    await waitFor(() => {
      expect(document.querySelector('img[src="/sprites/amateur-central-empty-2ef71ce6f102.webp"]')).toBeTruthy();
    });
    expect(document.querySelector('img[src="/sprites/training-court.webp"]')).toBeFalsy();
  });

  it('keeps an active daily period on the modes hub until the user opens it', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response(
        JSON.stringify({
          ...baseState,
          state: 'period_active',
          current_period: 1,
          current_period_shots: 4,
          current_period_goals: 2,
          daily_seed: 'seed-abc',
          period_ends_at: new Date(Date.now() + 20 * 60 * 1000).toISOString(),
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );
    renderWith();

    const resume = await findArenaCta('Ежедневная игра: 1-й период');
    expect(screen.queryByRole('button', { name: 'БРОСОК' })).not.toBeInTheDocument();
    expect(screen.getByText('1-й период')).toBeInTheDocument();
    expect(screen.getByText('До конца')).toBeInTheDocument();
    expect(screen.getByText('Период')).toBeInTheDocument();
    expect(screen.queryByText('Броски')).not.toBeInTheDocument();

    fireEvent.click(resume);
    expect(await screen.findByRole('button', { name: 'БРОСОК' })).toBeInTheDocument();
  });

  it('blocks another daily shot while an ambiguous result is being reconciled', async () => {
    const activeState: DailyStateResponse = {
      ...baseState,
      state: 'period_active',
      current_period: 1,
      current_period_shots: 29,
      current_period_goals: 12,
      daily_total_shots: 29,
      daily_total_goals: 12,
      daily_seed: 'seed-abc',
      period_ends_at: new Date(Date.now() + 20 * 60 * 1000).toISOString(),
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response(JSON.stringify(activeState), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    renderWith(['/?view=daily']);
    expect(await screen.findByRole('button', { name: 'БРОСОК' })).toBeEnabled();

    vi.mocked(globalThis.fetch).mockImplementation(() => new Promise(() => undefined));
    act(() => {
      useDailyStore.setState({ needsReconcile: true });
    });

    expect(screen.getByRole('button', { name: 'ПРОВЕРЯЕМ...' })).toBeDisabled();
    expect(screen.getByText('Проверяем результат')).toBeInTheDocument();
  });

  it.each([
    ['active_classic', null, true, 'Завершите текущую игру в турнире'],
    ['active_classic', '2099-04-25T14:00:00.000Z', true, 'Завершите текущую игру в турнире'],
    ['scheduled_tournament', '2099-04-25T14:00:00.000Z', false, null],
    ['scheduled_tournament', '2020-04-25T14:00:00.000Z', true, 'Недоступно до окончания игры в турнире'],
  ] as const)(
    'obeys the active daily period lock %s at %s (blocked=%s)',
    async (reason, startsAt, blocked, copy) => {
      const active: DailyStateResponse = {
        ...baseState,
        state: 'period_active',
        current_period: 1,
        daily_seed: 'seed-abc',
        server_now: new Date().toISOString(),
        period_ends_at: new Date(Date.now() + 20 * 60_000).toISOString(),
        gameplay_lock: { blocked: true, reason, ends_at: null, tournament_starts_at: startsAt },
      };
      vi.spyOn(globalThis, 'fetch').mockImplementation(
        async () =>
          new Response(JSON.stringify(active), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          }),
      );
      renderWith(['/?view=daily']);

      const button = await screen.findByRole('button', {
        name: blocked ? 'ЛЁД ГОТОВИТСЯ' : 'БРОСОК',
      });
      if (blocked) {
        expect(button).toBeDisabled();
        expect(screen.getByText(copy!)).toBeInTheDocument();
      } else {
        expect(button).toBeEnabled();
      }
    },
  );

  it('refreshes a stale daily shot 409 and disables retries while Classic remains active', async () => {
    const active: DailyStateResponse = {
      ...baseState,
      state: 'period_active',
      current_period: 1,
      daily_seed: 'seed-abc',
      server_now: new Date().toISOString(),
      period_ends_at: new Date(Date.now() + 20 * 60_000).toISOString(),
      gameplay_lock: null,
    };
    let rejected = false;
    let shots = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/duel/daily/shot')) {
        shots += 1;
        rejected = true;
        return new Response(
          JSON.stringify({ error: { code: 'conflict', message: 'gameplay is locked' } }),
          {
            status: 409,
            headers: { 'content-type': 'application/json' },
          },
        );
      }
      return new Response(
        JSON.stringify({
          ...active,
          gameplay_lock: rejected
            ? {
                blocked: true,
                reason: 'active_classic',
                ends_at: null,
                tournament_starts_at: null,
              }
            : null,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });
    renderWith(['/?view=daily']);
    expect(await screen.findByRole('button', { name: 'БРОСОК' })).toBeEnabled();
    await act(async () => {
      await useDailyStore
        .getState()
        .submitShot({ shotIndex: 1, input: { tapTime: 0 }, claimedResult: 'miss' });
    });
    const blockedButton = await screen.findByRole('button', { name: 'ЛЁД ГОТОВИТСЯ' });
    expect(blockedButton).toBeDisabled();
    expect(screen.getByText('Завершите текущую игру в турнире')).toBeInTheDocument();
    fireEvent.click(blockedButton);
    expect(shots).toBe(1);
  });

  it('returns from an active daily period to the map', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response(
        JSON.stringify({
          ...baseState,
          state: 'period_active',
          current_period: 1,
          current_period_shots: 4,
          current_period_goals: 2,
          daily_seed: 'seed-abc',
          period_ends_at: new Date(Date.now() + 20 * 60 * 1000).toISOString(),
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );
    renderWith(['/?view=daily']);

    const back = await screen.findByRole('button', { name: 'К режимам' });
    act(() => {
      useDailyStore.setState((state) => ({
        data: state.data ? { ...state.data, lifetime_total_goals: 1000 } : state.data,
      }));
    });
    expect(screen.getByRole('button', { name: 'БРОСОК' })).toBeInTheDocument();
    expect(refreshAfterGameExit).not.toHaveBeenCalled();
    fireEvent.click(back);
    fireEvent.click(back);

    expect(await findArenaCta('Ежедневная игра: 1-й период')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'БРОСОК' })).not.toBeInTheDocument();
    expect(refreshAfterGameExit).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText('location')).toHaveTextContent('/sections?home=1');
  });

  it.each([
    ['daily', '/?view=daily', 'К режимам'],
    ['active daily', '/?view=daily', 'К режимам'],
    ['training', '/?view=training&play=1', 'К тренировке'],
    ['closed training', '/?view=training&play=1', 'К тренировке'],
  ])('returns from %s straight to the map without mounting the old cube', async (mode, path, backLabel) => {
    const daily = mode === 'active daily' ? {...baseState, state: 'period_active', period_ends_at: new Date(Date.now() + 600_000).toISOString()} : baseState;
    const training = mode === 'closed training' ? {...trainingActiveState, state: 'closed', shots_taken: trainingActiveState.shots_limit} : trainingActiveState;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => new Response(
      JSON.stringify(String(input).includes('/duel/training/state') ? training : daily),
      {headers: {'content-type': 'application/json'}},
    ));
    const client = new QueryClient({defaultOptions: {queries: {retry: false}, mutations: {retry: false}}});
    render(<QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]} future={{v7_startTransition: true, v7_relativeSplatPath: true}}>
        <Routes>
          <Route path="/" element={<GameEntryRoute><DailyScreen/></GameEntryRoute>}/>
          <Route path="/sections" element={<><div>Карта района</div><LocationProbe/></>}/>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>);
    const back = await screen.findByRole('button', {name: backLabel});
    const cubes: Node[] = [];
    const observer = new MutationObserver(records => {
      for (const record of records) for (const node of record.addedNodes) {
        if (node instanceof Element && (node.matches('[aria-label="Игровая арена"]') || node.querySelector('[aria-label="Игровая арена"]'))) cubes.push(node);
      }
    });
    observer.observe(document.body, {childList: true, subtree: true});
    try {
      fireEvent.click(back);
      await screen.findByText('Карта района');
      expect(screen.getByLabelText('location')).toHaveTextContent('/sections?home=1');
      expect(cubes).toHaveLength(0);
      expect(refreshAfterGameExit).toHaveBeenCalledTimes(1);
    } finally {observer.disconnect();}
  });

  it.each(['active', 'closed'] as const)('keeps the %s training rink visible while the destination map is still loading', async trainingState => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async input => new Response(
      JSON.stringify(String(input).includes('/duel/training/state') ? { ...trainingActiveState, state: trainingState, shots_taken: trainingState === 'closed' ? trainingActiveState.shots_limit : 4 } : baseState),
      { headers: { 'content-type': 'application/json' } },
    ));
    let mapReady = false;
    let mapRequests = 0;
    let resolveMap!: () => void;
    const loadingMap = new Promise<void>(resolve => { resolveMap = resolve; });
    function DelayedMap() {
      mapRequests++;
      if (!mapReady) throw loadingMap;
      return <div>Карта района</div>;
    }
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/?view=training&play=1']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <Suspense fallback={<div>Загрузка карты</div>}>
          <Routes>
            <Route path="/" element={<DailyScreen />} />
            <Route path="/sections" element={<DelayedMap />} />
          </Routes>
        </Suspense>
      </MemoryRouter>
    </QueryClientProvider>);
    fireEvent.click(await screen.findByRole('button', { name: 'К тренировке' }));
    try {
      await waitFor(() => expect(mapRequests).toBeGreaterThan(0));
      expect(document.querySelector('.mode-shell')).toBeNull();
      expect(screen.getByRole('button', { name: 'К тренировке' })).toBeInTheDocument();
      expect(screen.queryByText('Загрузка карты')).not.toBeInTheDocument();
    } finally {
      await act(async () => { mapReady = true; resolveMap(); });
    }
    expect(await screen.findByText('Карта района')).toBeInTheDocument();
    expect(refreshAfterGameExit).toHaveBeenCalledTimes(1);
  });

  it('refreshes onboarding once after leaving active training, never while still playing', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      return new Response(
        JSON.stringify(url.includes('/duel/training/state') ? trainingActiveState : baseState),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });
    renderWith(['/?view=training&play=1']);

    const back = await screen.findByRole('button', { name: 'К тренировке' });
    expect(refreshAfterGameExit).not.toHaveBeenCalled();
    fireEvent.click(back);

    await screen.findByRole('article', { name: 'Ежедневная игра: 1-й период доступен' });
    expect(refreshAfterGameExit).toHaveBeenCalledTimes(1);
  });

  it('refreshes onboarding once after leaving a closed training rink', async () => {
    const closedTraining: TrainingStateResponse = {
      ...trainingActiveState,
      state: 'closed',
      shots_taken: trainingActiveState.shots_limit,
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      return new Response(
        JSON.stringify(url.includes('/duel/training/state') ? closedTraining : baseState),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });
    renderWith(['/?view=training&play=1']);

    fireEvent.click(await screen.findByRole('button', { name: 'К тренировке' }));

    expect(await screen.findByLabelText('location')).toHaveTextContent('/sections?home=1');
    expect(refreshAfterGameExit).toHaveBeenCalledTimes(1);
  });

  it('refreshes onboarding once after leaving an active direct duel', async () => {
    const now = Date.now();
    const activeMatch: AmateurDuelMatchState = {
      ...settledDuelMatch,
      status: 'active',
      outcome: null,
      winner_user_id: null,
      settled_at: null,
      settled_reason: null,
      starts_at: new Date(now - 60_000).toISOString(),
      ends_at: new Date(now + 60 * 60_000).toISOString(),
      server_now: new Date(now).toISOString(),
      period_started_at: new Date(now - 15_000).toISOString(),
      period_ends_at: new Date(now + 165_000).toISOString(),
      me: {
        ...settledDuelMatch.me,
        state: 'period_active',
        current_period: 1,
        period_started_at: new Date(now - 15_000).toISOString(),
        period_ends_at: new Date(now + 165_000).toISOString(),
      },
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingIdleState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/matches/match-1')) {
        return new Response(JSON.stringify({ match: activeMatch }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ ...baseState, lifetime_total_goals: 1000 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });
    renderWith(['/?view=amateur&match=match-1&play=1']);

    const back = await screen.findByRole('button', { name: 'К дуэлям' });
    expect(refreshAfterGameExit).not.toHaveBeenCalled();
    fireEvent.click(back);

    expect(screen.getByLabelText('location')).toHaveTextContent('/sections?home=1');
    expect(refreshAfterGameExit).toHaveBeenCalledTimes(1);
  });

  it('keeps the third period playable instead of showing the closed-day modal', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response(
        JSON.stringify({
          ...baseState,
          state: 'period_active',
          current_period: 3,
          current_period_shots: 0,
          current_period_goals: 0,
          daily_total_shots: 60,
          daily_total_goals: 24,
          daily_seed: 'seed-abc',
          period_ends_at: new Date(Date.now() + 20 * 60 * 1000).toISOString(),
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );
    renderWith(['/?view=daily']);

    const shotButton = await screen.findByRole('button', { name: 'БРОСОК' });
    expect(shotButton).toBeEnabled();
    const scoreboardText = screen.getByLabelText('Игровое табло').textContent ?? '';
    expect(scoreboardText.indexOf('ГОЛЫ')).toBeGreaterThan(scoreboardText.indexOf('ПЕРИОД'));
    expect(scoreboardText.indexOf('БРОСКИ')).toBeGreaterThan(scoreboardText.indexOf('ГОЛЫ'));
    expect(scoreboardText.indexOf('ВРЕМЯ')).toBeGreaterThan(scoreboardText.indexOf('БРОСКИ'));
    fireEvent.click(screen.getByRole('button', { name: 'Выключить звук' }));
    fireEvent.click(screen.getByRole('button', { name: 'Включить звук' }));
    expect(screen.getByRole('button', { name: 'Выключить звук' })).toBeEnabled();
    expect(screen.getByText('60/90')).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'День завершён' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'ИГРА ЗАВЕРШЕНА' })).not.toBeInTheDocument();
  });

  it('renders break view with countdown', async () => {
    const future = new Date(Date.now() + 5 * 60 * 1000).toISOString();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response(
        JSON.stringify({
          ...baseState,
          state: 'break_active',
          current_period: 1,
          break_ends_at: future,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );
    renderWith();
    await waitFor(() => {
      expect(screen.getByText(/Перерыв/)).toBeInTheDocument();
    });
    expect(screen.getByText('Период')).toBeInTheDocument();
    expect(screen.queryByText(/Следующий/)).not.toBeInTheDocument();
    const breakButton = await findArenaCta('Ежедневная игра: Перерыв');
    expect(breakButton).toBeEnabled();
  });

  it('opens the rink during a break so the timer surface remains visible', async () => {
    const future = new Date(Date.now() + 5 * 60 * 1000).toISOString();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response(
        JSON.stringify({
          ...baseState,
          state: 'break_active',
          current_period: 1,
          daily_total_shots: 10,
          daily_total_goals: 4,
          break_ends_at: future,
          daily_seed: 'seed-abc',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );
    renderWith();

    const breakButton = await findArenaCta('Ежедневная игра: Перерыв');
    fireEvent.click(breakButton);

    await waitFor(() => {
      expect(screen.getAllByText('ПЕРЕРЫВ').length).toBeGreaterThan(0);
    });
    expect(screen.getByText('10/60')).toBeInTheDocument();
    const breakControl = screen.getByRole('button', { name: 'ЛЁД ГОТОВИТСЯ' });
    expect(breakControl).toBeDisabled();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'К режимам' })).toBeEnabled();
    });
    expect(screen.getByTestId('pixi-stage-stub')).toBeInTheDocument();
  });

  it('shows the shared game stats modal on the rink for an unseen finished period', async () => {
    const future = new Date(Date.now() + 5 * 60 * 1000).toISOString();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response(
        JSON.stringify({
          ...baseState,
          state: 'break_active',
          current_period: 1,
          daily_total_shots: 30,
          daily_total_goals: 12,
          break_ends_at: future,
          daily_seed: 'seed-abc',
          recent_periods: [
            {
              period_number: 1,
              shots_taken: 30,
              goals: 12,
              closed_reason: 'quota' as const,
              duration_ms: 1_200_000,
              ended_at: '2026-04-25T12:20:00.000Z',
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );

    renderWith(['/?view=daily']);

    expect(
      await screen.findByRole('dialog', { name: 'Итоги ежедневной игры' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: '1-й период завершён' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Итого: 12 голов из 30 бросков')).toBeInTheDocument();
    expect(
      screen.getByLabelText('1-й период: 12 голов из 30 бросков за 20:00'),
    ).toBeInTheDocument();
    expect(screen.getByTestId('pixi-stage-stub')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));

    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', { name: 'Итоги ежедневной игры' }),
      ).not.toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: 'ЛЁД ГОТОВИТСЯ' })).toBeDisabled();
  });

  it('stays on the rink after fresh period stats without reopening them', async () => {
    let periodCompleted = false;
    const future = new Date(Date.now() + 5 * 60 * 1000).toISOString();
    const activeState: DailyStateResponse = {
      ...baseState,
      state: 'period_active',
      current_period: 1,
      current_period_shots: 30,
      current_period_goals: 14,
      daily_total_shots: 30,
      daily_total_goals: 14,
      daily_seed: 'seed-abc',
      period_ends_at: future,
    };
    const breakState: DailyStateResponse = {
      ...baseState,
      state: 'break_active',
      amateur_qualifying_goals: 42,
      amateur_unlock_goals_required: 100,
      current_period: 1,
      current_period_shots: 0,
      current_period_goals: 0,
      daily_total_shots: 30,
      daily_total_goals: 14,
      daily_seed: 'seed-abc',
      period_ends_at: null,
      break_ends_at: future,
      recent_periods: [
        {
          period_number: 1,
          shots_taken: 30,
          goals: 14,
          closed_reason: 'quota' as const,
          duration_ms: 1_200_000,
          ended_at: '2026-04-25T12:20:00.000Z',
        },
      ],
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      return new Response(
        JSON.stringify(
          url.includes('/duel/training/state')
            ? trainingIdleState
            : periodCompleted
              ? breakState
              : activeState,
        ),
        {
          status: 200,
          headers: { 'content-type': 'application/json' },
        },
      );
    });

    renderWith(['/?view=daily']);

    expect(await screen.findByRole('button', { name: 'БРОСОК' })).toBeInTheDocument();

    act(() => {
      periodCompleted = true;
      useDailyStore.getState().setDeferredState(breakState);
    });

    expect(
      await screen.findByRole('dialog', { name: 'Итоги ежедневной игры' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Путь в Любители')).toBeInTheDocument();
    expect(await screen.findByText('осталось шайб: 58')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));

    expect(await screen.findByRole('button', { name: 'ЛЁД ГОТОВИТСЯ' })).toBeDisabled();
    expect(screen.getByLabelText('location')).toHaveTextContent('/?view=daily');
    expect(refreshAfterGameExit).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog', { name: 'Итоги ежедневной игры' })).not.toBeInTheDocument();
    act(() => useDailyStore.getState().applyState({ ...breakState }));
    expect(screen.queryByRole('dialog', { name: 'Итоги ежедневной игры' })).not.toBeInTheDocument();
    expect(screen.getByTestId('pixi-stage-stub')).toBeInTheDocument();
  });

  it('stays on the rink after finished-game stats and defers onboarding until voluntary exit', async () => {
    const activeState: DailyStateResponse = {
      ...baseState,
      state: 'period_active',
      current_period: 3,
      current_period_shots: 29,
      current_period_goals: 14,
      daily_total_shots: 89,
      daily_total_goals: 41,
      daily_seed: 'seed-abc',
      period_ends_at: new Date(Date.now() + 60_000).toISOString(),
    };
    const finalPeriod: PeriodLogEntry = {
      period_number: 3,
      shots_taken: 30,
      goals: 15,
      closed_reason: 'quota',
      duration_ms: 1_200_000,
      ended_at: '2026-04-25T13:30:00.000Z',
    };
    const closedState: DailyStateResponse = {
      ...activeState,
      state: 'closed',
      current_period_shots: 0,
      current_period_goals: 0,
      daily_total_shots: 90,
      daily_total_goals: 42,
      period_ends_at: null,
      recent_periods: [finalPeriod],
      previous_game: {
        day_date: '2026-04-25',
        total_shots: 90,
        total_goals: 42,
        total_duration_ms: 3_600_000,
        periods: [finalPeriod],
      },
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      return new Response(
        JSON.stringify(url.includes('/duel/training/state') ? trainingIdleState : activeState),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });
    renderWith(['/?view=daily']);
    await screen.findByRole('button', { name: 'БРОСОК' });

    act(() => useDailyStore.getState().setDeferredState(closedState));
    const dialog = await screen.findByRole('dialog', { name: 'Игра завершена' });
    expect(refreshAfterGameExit).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ок, вернусь завтра' }));

    expect(await screen.findByLabelText('location')).toHaveTextContent('/?view=daily');
    expect(refreshAfterGameExit).not.toHaveBeenCalled();
  });

  it.each([false, true])('shows and preserves final results, including with archived periods only: %s', async (archivedOnly) => {
    const previousGame = {
      day_date: '2026-04-25',
      total_shots: 90,
      total_goals: 42,
      total_duration_ms: 3_600_000,
      periods: [
        {
          period_number: 1,
          shots_taken: 30,
          goals: 14,
          closed_reason: 'quota' as const,
          duration_ms: 1_200_000,
          ended_at: '2026-04-25T12:20:00.000Z',
        },
        {
          period_number: 2,
          shots_taken: 30,
          goals: 13,
          closed_reason: 'quota' as const,
          duration_ms: 1_200_000,
          ended_at: '2026-04-25T12:55:00.000Z',
        },
        {
          period_number: 3,
          shots_taken: 30,
          goals: 15,
          closed_reason: 'quota' as const,
          duration_ms: 1_200_000,
          ended_at: '2026-04-25T13:30:00.000Z',
        },
      ],
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response(
        JSON.stringify({
          ...baseState,
          state: 'closed',
          current_period: 3,
          daily_total_shots: 90,
          daily_total_goals: 42,
          daily_seed: 'seed-abc',
          recent_periods: archivedOnly ? [] : previousGame.periods,
          previous_game: previousGame,
          completion_reward: { stars: 2, experience: 2 },
          completion_comparison: {
            kind: 'daily', currentDate: '2026-04-25',
            current: { shots: 90, goals: 42, limit: 90 },
            previous: { day: '2026-04-24', shots: 90, goals: 36, limit: 90, comparable: true },
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );

    setLastSeenAt('u1', previousGame.periods[2]!.ended_at);
    const view = renderWith(['/?view=daily']);

    expect(await screen.findByRole('dialog', { name: 'Игра завершена' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: '3-й период завершён' })).not.toBeInTheDocument();
    expect(screen.getByText('Дата: 25.04.2026')).toBeInTheDocument();
    expect(screen.getByText('Прошлая игра · вчера')).toBeInTheDocument();
    expect(screen.getByText('+7%')).toBeInTheDocument();
    expect(screen.getByLabelText('Звёзды: 2')).toBeInTheDocument();
    expect(screen.getByLabelText('Итого: 42 голов из 90 бросков')).toBeInTheDocument();
    expect(
      screen.getByLabelText('3-й период: 15 голов из 30 бросков за 20:00'),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('dialog', { name: 'Игра завершена' }));
    expect(screen.getByRole('dialog', { name: 'Игра завершена' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Отлично, завтра продолжу' }));

    expect(await screen.findByRole('button', { name: 'ИГРА ЗАВЕРШЕНА' })).toBeEnabled();
    expect(screen.queryByRole('dialog', { name: 'Игра завершена' })).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'День завершён' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'ИГРА ЗАВЕРШЕНА' }));
    expect(await screen.findByRole('dialog', { name: 'Игра завершена' })).toBeInTheDocument();
    expect(screen.getByLabelText('Звёзды: 2')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Отлично, завтра продолжу' }));
    expect(screen.queryByRole('dialog', { name: 'Игра завершена' })).not.toBeInTheDocument();
    act(() => useDailyStore.getState().applyState({ ...useDailyStore.getState().data! }));
    expect(screen.queryByRole('dialog', { name: 'Игра завершена' })).not.toBeInTheDocument();

    view.unmount();
    renderWith(['/?view=daily']);
    expect(await screen.findByRole('dialog', { name: 'Игра завершена' })).toBeInTheDocument();
  });

  it('can leave an idle daily rink without starting a period', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingIdleState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/daily/period/start')) {
        return new Response(
          JSON.stringify({
            ...baseState,
            state: 'period_active',
            current_period: 1,
            daily_seed: 'seed-abc',
            period_ends_at: new Date(Date.now() + 20 * 60 * 1000).toISOString(),
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify(baseState), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });
    renderWith();

    const rinkButton = await findArenaCta('Ежедневная игра: 1-й период доступен');
    fireEvent.click(rinkButton);

    const homeButton = await screen.findByRole('button', { name: 'К режимам' });
    await waitFor(() => expect(homeButton).toBeEnabled());
    fireEvent.click(homeButton);

    await waitFor(() => {
      expect(screen.getByRole('region', { name: 'Игровая арена' })).toBeInTheDocument();
    });
    const calls = fetchMock.mock.calls.map((c) => String(c[0]));
    expect(calls.some((u) => u.includes('/duel/daily/period/start'))).toBe(false);
  });

  it('renders closed view', async () => {
    const previousGame = {
      day_date: '2026-04-25',
      total_shots: 48,
      total_goals: 19,
      total_duration_ms: 1_980_000,
      periods: [
        {
          period_number: 1,
          shots_taken: 30,
          goals: 14,
          closed_reason: 'quota' as const,
          duration_ms: 1_200_000,
          ended_at: '2026-04-25T12:20:00.000Z',
        },
        {
          period_number: 2,
          shots_taken: 18,
          goals: 5,
          closed_reason: 'day_end' as const,
          duration_ms: 780_000,
          ended_at: '2026-04-25T21:00:00.000Z',
        },
      ],
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response(
        JSON.stringify({
          ...baseState,
          state: 'closed',
          current_period: 3,
          daily_total_shots: 90,
          daily_total_goals: 42,
          previous_game: previousGame,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );
    renderWith();
    await waitFor(() => {
      expect(screen.getByText('Завершена')).toBeInTheDocument();
    });
    const closedScoreboard = screen.getByLabelText(/^Завершена\. До обновления/);
    expect(closedScoreboard).toHaveClass('daily-hub-scoreboard--timer-only');
    expect(within(closedScoreboard).getByText('До обновления')).toBeInTheDocument();
    expect(within(closedScoreboard).queryByText('Период')).not.toBeInTheDocument();
    expect(screen.queryByText(/Ждём следующий день/)).not.toBeInTheDocument();
    expect(screen.getAllByText(/\d{2}:\d{2}:\d{2}/).length).toBeGreaterThan(0);
    expect(await findArenaCta('Ежедневная игра: Завершена')).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Статистика' })).not.toBeInTheDocument();
  });

  it('shows empty previous-game stats state before the first completed game', async () => {
    renderWith();

    expect(
      await screen.findByRole('article', { name: 'Ежедневная игра: 1-й период доступен' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Статистика' })).not.toBeInTheDocument();
  });

  it('opens the rink for a closed day without starting a new period', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingIdleState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({
          ...baseState,
          state: 'closed',
          current_period: 3,
          daily_total_shots: 90,
          daily_total_goals: 42,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });
    renderWith();

    const rinkButton = await findArenaCta('Ежедневная игра: Завершена');
    expect(rinkButton).toBeEnabled();
    fireEvent.click(rinkButton);

    expect(screen.queryByRole('dialog', { name: 'День завершён' })).not.toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'ИГРА ЗАВЕРШЕНА' })).toBeDisabled();
    const calls = fetchMock.mock.calls.map((c) => String(c[0]));
    expect(calls.some((u) => u.includes('/duel/daily/period/start'))).toBe(false);
  });

  it('switches from daily game to the training placeholder', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingIdleState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify(baseState), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });
    renderWith(['/?view=training']);

    const trainingHeading = await screen.findByRole('heading', { name: 'Тренировка' });
    expect(trainingHeading.closest('main')).toHaveClass('mode-shell', 'mode-shell--section-hub');
    expect(screen.getByRole('button', { name: 'Назад' })).toHaveClass(
      'icon-btn',
      'catalog-header-back',
    );
    expect(await screen.findByRole('button', { name: 'На лёд' })).toBeInTheDocument();
    expect(screen.getByText('0/500')).toBeInTheDocument();
    expect(screen.getByText('ДО ОБНОВЛЕНИЯ')).toBeInTheDocument();
    expect(screen.getByText('Скорости 1-го периода')).toHaveClass('section-label');
    expect(screen.getByText('Настройки')).toHaveClass('section-label', 'training-settings__title');
    expect(screen.getByText('0,50/с')).toBeInTheDocument();

    const trainingInfo = screen.getByRole('region', { name: 'Информация о тренировке' });
    expect(trainingInfo).toHaveClass('mode-info-card', 'training-info-card');
    expect(within(trainingInfo).getByRole('img', { name: 'Тренировка' })).toHaveAttribute(
      'src',
      '/modes/beginner.webp',
    );
    expect(within(trainingInfo).getByText('0/500')).toBeInTheDocument();
    expect(within(trainingInfo).getByText(/Выбери модель периода/)).toBeInTheDocument();

    const trainingSetup = screen.getByRole('region', { name: 'Настройка тренировки' });
    expect(trainingSetup).toHaveClass('mode-setup-card', 'training-config-card');
    expect(trainingSetup.querySelector('.training-period-speeds__grid')).toHaveStyle({
      gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
    });
    expect(within(trainingSetup).getByRole('tab', { name: '1 период' })).toBeInTheDocument();
    expect(within(trainingSetup).getByRole('button', { name: 'На лёд' })).toBeInTheDocument();
    expect(screen.getByRole('tab',{name:'Сегодня'})).toHaveAttribute('aria-selected','true');
    expect(screen.queryByText('За всё время')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab',{name:'История'}));
    expect(screen.queryByRole('region',{name:'Настройка тренировки'})).not.toBeInTheDocument();
    expect(screen.queryByRole('region',{name:'Информация о тренировке'})).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab',{name:'Сегодня'}));
    expect(screen.getByRole('region',{name:'Настройка тренировки'})).toBeInTheDocument();

  });

  it('opens the training rink with an ice car while the daily game is in progress', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/duel/training/state')) {
        return new Response(
          JSON.stringify({
            ...trainingIdleState,
            gameplay_lock: {
              blocked: true,
              reason: 'recent_gameplay',
              ends_at: new Date(Date.now() + 3_600_000).toISOString(),
              tournament_starts_at: null,
            },
          }),
          {
            status: 200,
            headers: { 'content-type': 'application/json' },
          },
        );
      }
      return new Response(
        JSON.stringify({
          ...baseState,
          state: 'period_active',
          current_period: 2,
          current_period_shots: 3,
          daily_seed: 'seed-abc',
          period_ends_at: new Date(Date.now() + 20 * 60 * 1000).toISOString(),
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });
    renderWith();

    fireEvent.click(await screen.findByRole('button', { name: 'Выбрать Тренировка' }));
    const trainingCard = await findArenaCta('Тренировка: Тренировка');
    expect(screen.getByText('Восстановление после игры')).toBeInTheDocument();
    fireEvent.click(trainingCard);

    expect(await screen.findByRole('button', { name: 'ЛЁД ГОТОВИТСЯ' })).toBeDisabled();
    expect(screen.getByText('Восстановление после игры')).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Тренировка закрыта' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Тренировка', level: 1 })).not.toBeInTheDocument();
  });

  it('blocks active training shots when the daily game has started', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/duel/training/state')) {
        return new Response(
          JSON.stringify({
            ...trainingActiveState,
            gameplay_lock: {
              blocked: true,
              reason: 'recent_gameplay',
              ends_at: new Date(Date.now() + 3_600_000).toISOString(),
              tournament_starts_at: null,
            },
          }),
          {
            status: 200,
            headers: { 'content-type': 'application/json' },
          },
        );
      }
      return new Response(
        JSON.stringify({
          ...baseState,
          state: 'period_active',
          current_period: 1,
          current_period_shots: 1,
          daily_seed: 'seed-abc',
          period_ends_at: new Date(Date.now() + 20 * 60 * 1000).toISOString(),
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });
    renderWith(['/?view=training&play=1']);

    expect(await screen.findByRole('button', { name: 'ЛЁД ГОТОВИТСЯ' })).toBeDisabled();
    expect(screen.getByText('Восстановление после игры')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'БРОСОК' })).not.toBeInTheDocument();
  });

  it('blocks active training shots during the tournament game day block', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/duel/training/state')) {
        return new Response(
          JSON.stringify({
            ...trainingActiveState,
            tournament_day_locked: true,
            gameplay_lock: {
              blocked: true,
              reason: 'scheduled_tournament',
              ends_at: null,
              tournament_starts_at: new Date(Date.now() - 5 * 60_000).toISOString(),
            },
            tournament_day_starts_at: new Date(Date.now() - 5 * 60_000).toISOString(),
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify(baseState), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=training&play=1']);

    expect(await screen.findByRole('button', { name: 'ЛЁД ГОТОВИТСЯ' })).toBeDisabled();
    expect(screen.getByText('Недоступно до окончания игры в турнире')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'БРОСОК' })).not.toBeInTheDocument();
  });

  it('shows training as one period regardless of the selected speed model', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingActiveState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify(baseState), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=training&play=1']);

    const scoreboard = await screen.findByLabelText('Игровое табло');
    expect(screen.getByTestId('scoreboard-row-summary')).toHaveStyle({
      'grid-template-columns': 'minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1fr)',
    });
    expect(within(scoreboard).getByText('ПЕРИОД')).toBeInTheDocument();
    expect(within(scoreboard).getByText('1/1')).toBeInTheDocument();
    expect(within(scoreboard).getByText('БРОСКИ')).toBeInTheDocument();
    expect(within(scoreboard).getByText('12/500')).toBeInTheDocument();
  });

  it('keeps the courtyard for amateur training', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingActiveState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({
          ...baseState,
          lifetime_total_goals: 300,
          amateur_unlock_goals_required: 300,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });

    renderWith(['/?view=training&play=1']);

    expect(await screen.findByRole('button', { name: 'БРОСОК' })).toBeInTheDocument();
    expect(document.querySelector('img[src="/sprites/training-court.webp"]')).toBeTruthy();
    expect(document.querySelector('img[src="/sprites/amateur-central-empty-2ef71ce6f102.webp"]')).toBeFalsy();
  });

  it('groups period, score, shots and time in one row on a one-period duel scoreboard', async () => {
    const now = Date.now();
    const expressMatch: AmateurDuelMatchState = {
      ...settledDuelMatch,
      status: 'active',
      outcome: null,
      winner_user_id: null,
      settled_at: null,
      settled_reason: null,
      starts_at: new Date(now - 60_000).toISOString(),
      ends_at: new Date(now + 60 * 60_000).toISOString(),
      server_now: new Date(now).toISOString(),
      period_started_at: new Date(now - 15_000).toISOString(),
      period_ends_at: new Date(now + 165_000).toISOString(),
      me: {
        ...settledDuelMatch.me,
        state: 'period_active',
        current_period: 1,
        shots_taken: 7,
        goals: 4,
        current_period_shots: 7,
        current_period_goals: 4,
        period_started_at: new Date(now - 15_000).toISOString(),
        period_ends_at: new Date(now + 165_000).toISOString(),
      },
      opponent: {
        ...settledDuelMatch.opponent,
        state: 'accepted',
        current_period: 0,
        shots_taken: 0,
        goals: 0,
        current_period_shots: 0,
        current_period_goals: 0,
      },
      current_period_shots: 7,
      current_period_goals: 4,
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingIdleState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/matches/match-1')) {
        return new Response(JSON.stringify({ match: expressMatch }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ ...baseState, lifetime_total_goals: 1000 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=amateur&match=match-1&play=1']);

    const scoreboard = await screen.findByLabelText('Игровое табло');
    expect(screen.getByTestId('scoreboard-row-summary')).toHaveStyle({
      'grid-template-columns': 'minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1fr)',
    });
    expect(within(scoreboard).getByText('ПЕРИОД')).toBeInTheDocument();
    expect(within(scoreboard).getByText('1/1')).toBeInTheDocument();
    expect(within(scoreboard).getByText('СЧЁТ')).toBeInTheDocument();
    expect(within(scoreboard).getByText('4:0')).toBeInTheDocument();
  });

  it('opens recovery from the daily cube without entering the rink', async () => {
    const cooldownEndsAt = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify({ ...trainingIdleState, shots_taken: 1 }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({
          ...baseState,
          training_cooldown_ends_at: cooldownEndsAt,
          gameplay_lock: {
            blocked: true,
            reason: 'recent_gameplay',
            ends_at: cooldownEndsAt,
            tournament_starts_at: null,
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });
    renderWith();

    await screen.findByRole('article', { name: 'Ежедневная игра: Восстановление' });
    const dailyButton = screen.getByRole('button', { name: 'Сократить восстановление' });
    expect(screen.getByText('Восстановление')).toHaveClass('arena-cube-title--compact');
    expect(screen.getByText('Восстановление после тренировки')).toHaveClass(
      'arena-cube-subtitle--compact',
    );
    const cooldownScoreboard = screen.getByLabelText(/^Восстановление после тренировки\. До игры/);
    expect(cooldownScoreboard).toHaveClass('daily-hub-scoreboard--timer-only');
    expect(within(cooldownScoreboard).getByText('До игры')).toBeInTheDocument();
    expect(within(cooldownScoreboard).queryByText('Период')).not.toBeInTheDocument();
    fireEvent.click(dailyButton);

    expect(
      await screen.findByRole('dialog', { name: 'Сократить восстановление' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'СОКРАТИТЬ ВОССТАНОВЛЕНИЕ' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'БРОСОК' })).not.toBeInTheDocument();
  });

  it('does not offer recovery from a directly opened daily rink', async () => {
    const cooldownEndsAt = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify({ ...trainingIdleState, shots_taken: 1 }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({
          ...baseState,
          gameplay_lock: {
            blocked: true,
            reason: 'recent_gameplay',
            ends_at: cooldownEndsAt,
            tournament_starts_at: null,
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });

    renderWith(['/?view=daily']);

    expect(await screen.findByRole('button', { name: 'ЛЁД ГОТОВИТСЯ' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'СОКРАТИТЬ ВОССТАНОВЛЕНИЕ' })).not.toBeInTheDocument();
  });

  it('does not mount initial exercises from a production direct play URL', async () => {
    vi.stubEnv('DEV',false); vi.stubEnv('VITE_TRAINING_EXERCISES_ENABLED','false');
    try {
      vi.spyOn(globalThis,'fetch').mockImplementation(async(input)=>new Response(JSON.stringify(String(input).includes('/duel/training/course')?initialTrainingCatalog:String(input).includes('/duel/training/state')?trainingIdleState:baseState),{headers:{'content-type':'application/json'}}));
      renderWith(['/?view=training&section=course&exercise=first-shot&play=1']);
      expect(await screen.findByText('В разработке')).toBeVisible();
      expect(screen.queryByRole('heading',{name:'Начальное обучение'})).toBeNull();
      expect(vi.mocked(globalThis.fetch).mock.calls.filter(([,init])=>init?.method === 'POST')).toHaveLength(0);
    } finally {vi.unstubAllEnvs();}
  });

  it('returns from a yard catalog directly to the map under panorama navigation',async()=>{
    vi.spyOn(globalThis,'fetch').mockImplementation(async(input)=>new Response(JSON.stringify(String(input).includes('/duel/training/course')?initialTrainingCatalog:String(input).includes('/duel/training/state')?trainingIdleState:baseState),{headers:{'content-type':'application/json'}}));
    renderWith(['/?view=training&section=course'],undefined,undefined,true);
    await screen.findByRole('heading',{name:'Начальное обучение'});
    fireEvent.click(screen.getByRole('button',{name:'Назад'}));
    expect(screen.getByLabelText('location')).toHaveTextContent(/^\/sections$/);
  });
  it('shows the initial-course hub and opens its seven-card catalog when enabled', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      const body = url.includes('/duel/training/course')
        ? initialTrainingCatalog
        : url.includes('/duel/training/state')
          ? trainingIdleState
          : baseState;
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=training']);

    fireEvent.click(await screen.findByRole('button', { name: /Начальный уровень/ }));
    expect(screen.getByLabelText('location')).toHaveTextContent('/?view=training&section=course');
    expect(await screen.findAllByRole('article')).toHaveLength(7);
    expect(screen.getByRole('button', { name: 'Начать: Первый бросок' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Недоступно: Три позиции' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Начать: Первый бросок' }));
    expect(screen.getByLabelText('location')).toHaveTextContent(
      '/?view=training&section=course&exercise=first-shot&play=1',
    );
  });

  it('opens beginner exercises during a break while open training remains locked', async () => {
    const course = {
      ...initialTrainingCatalog,
      initial_course_gameplay_lock: null,
      gameplay_lock: { blocked: true, reason: 'active_daily', ends_at: null, tournament_starts_at: null },
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      const body = url.endsWith('/duel/training/course') ? course
        : url.includes('/duel/training/state') ? trainingIdleState : baseState;
      return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
    });
    renderWith(['/?view=training&section=course']);
    fireEvent.click(await screen.findByRole('button', { name: 'Начать: Первый бросок' }));
    expect(screen.queryByRole('dialog', { name: 'Тренировка недоступна' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('location')).toHaveTextContent('exercise=first-shot&play=1');
  });

  it('explains an active daily-game lock before starting a beginner exercise', async () => {
    const lockedCatalog: InitialTrainingCatalogResponse = {
      ...initialTrainingCatalog,
      gameplay_lock: {
        blocked: true,
        reason: 'active_daily',
        ends_at: null,
        tournament_starts_at: null,
      },
    };
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      const body = url.includes('/duel/training/course')
        ? lockedCatalog
        : url.includes('/duel/training/state')
          ? trainingIdleState
          : baseState;
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=training&section=course']);

    fireEvent.click(await screen.findByRole('button', { name: 'Начать: Первый бросок' }));
    expect(screen.getByRole('dialog', { name: 'Тренировка недоступна' })).toBeInTheDocument();
    expect(screen.getByText('Дождитесь окончания текущего периода.')).toBeInTheDocument();
    expect(screen.getByLabelText('location')).toHaveTextContent('/?view=training&section=course');
    expect(
      fetchSpy.mock.calls.some(([url]) => String(url).includes('/first-shot/start')),
    ).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'К ежедневной игре' }));
    expect(screen.getByLabelText('location')).toHaveTextContent('/?view=daily');
  });

  it.each(['', '&exercise=notice_frame&play=1', '&exercise=near_goalie&play=1'])(
    'redirects a hidden advanced training link %s without launching a run', async suffix => {
      vi.mocked(fetch).mockImplementation(async input=>new Response(JSON.stringify(
        String(input).includes('training/course') ? initialTrainingCatalog : trainingIdleState
      ),{status:200,headers:{'content-type':'application/json'}}));
      renderWith(['/?view=training&section=advanced'+suffix]);
      await waitFor(()=>expect(screen.getByLabelText('location')).toHaveTextContent('/?view=training&section=course'));
      expect(screen.queryByTestId('open-window-observation-play')).toBeNull();
      expect(vi.mocked(fetch).mock.calls.some(([url])=>String(url).endsWith('/start'))).toBe(false);
    },
  );

  it('uses the same gameplay-lock modal before starting an advanced exercise', async () => {
    vi.spyOn(venueScenes, 'advancedTrainingVisible').mockReturnValue(true);
    const lockedCatalog: InitialTrainingCatalogResponse = {
      ...initialTrainingCatalog,
      beginner_training_completed: true,
      gameplay_lock: {
        blocked: true,
        reason: 'active_daily',
        ends_at: null,
        tournament_starts_at: null,
      },
      advanced_training: {
        enabled: true,
        access: {
          amateur_completed: true,
          beginner_training_completed: true,
          unlocked: true,
        },
        completed_count: 0,
        total_count: 1,
        exercises: [
          {
            key: 'board-side',
            position: 1,
            title: 'У борта',
            description: 'Дождитесь нужной позиции игрока.',
            skill: 'Позиция',
            goal: 'Завершить ситуацию',
            rewardStars: 1,
            rewardExperience: 1,
            state: 'available',
          },
        ],
      },
    };
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      const body = url.includes('/duel/training/course')
        ? lockedCatalog
        : url.includes('/duel/training/state')
          ? trainingIdleState
          : baseState;
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=training&section=advanced']);

    fireEvent.click(await screen.findByRole('button', { name: 'Начать: У борта' }));
    fireEvent.click(screen.getByRole('button', { name: 'Начать' }));
    expect(screen.getByRole('dialog', { name: 'Тренировка недоступна' })).toBeInTheDocument();
    expect(screen.getByText('Сначала завершите ежедневную игру.')).toBeInTheDocument();
    expect(screen.getByLabelText('location')).toHaveTextContent('/?view=training&section=advanced');
    expect(
      fetchSpy.mock.calls.some(([url]) => String(url).includes('/advanced/board-side/start')),
    ).toBe(false);
  });

  it('opens the new open-window course while keeping beginner training unchanged', async () => {
    vi.spyOn(venueScenes, 'advancedTrainingVisible').mockReturnValue(true);
    const course: InitialTrainingCatalogResponse = {
      ...initialTrainingCatalog,
      beginner_training_completed: true,
      advanced_training: {
        enabled: true,
        access: { amateur_completed: true, beginner_training_completed: true, unlocked: true },
        completed_count: 0, total_count: 12,
        exercises: [{ key: 'notice_frame', position: 1, title: 'Увидеть открытый путь',
          description: 'Увидь открытый путь.', skill: 'notice', goal: 'Замечай просвет',
          rewardStars: 0, rewardExperience: 0, state: 'available' }],
      },
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      const body = url.includes('/duel/training/course') ? course
        : url.includes('/duel/training/state') ? trainingIdleState : baseState;
      return new Response(JSON.stringify(body), {
        status: 200, headers: { 'content-type': 'application/json' },
      });
    });
    renderWith(['/?view=training&section=advanced&exercise=notice_frame&play=1']);
    expect(await screen.findByTestId('open-window-observation-play')).toHaveTextContent(
      'Наблюдение: notice_frame');
  });

  it('explains an old advanced exercise link instead of silently showing the new catalog', async () => {
    vi.spyOn(venueScenes, 'advancedTrainingVisible').mockReturnValue(true);
    const course: InitialTrainingCatalogResponse = {
      ...initialTrainingCatalog,
      beginner_training_completed: true,
      advanced_training: {
        enabled: true,
        access: { amateur_completed: true, beginner_training_completed: true, unlocked: true },
        completed_count: 0, total_count: 12,
        exercises: [{ key: 'notice_frame', position: 1, title: 'Увидеть открытый путь',
          description: 'Увидь открытый путь.', skill: 'notice', goal: 'Замечай просвет',
          rewardStars: 0, rewardExperience: 0, state: 'available' }],
      },
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      const body = url.includes('/duel/training/course') ? course
        : url.includes('/duel/training/state') ? trainingIdleState : baseState;
      return new Response(JSON.stringify(body), {
        status: 200, headers: { 'content-type': 'application/json' },
      });
    });
    renderWith(['/?view=training&section=advanced&exercise=near_goalie&play=1']);
    expect(await screen.findByRole('dialog', { name: 'Упражнение обновилось' })).toBeInTheDocument();
    expect(screen.getByText(/Старые результаты сохранены/)).toBeInTheDocument();
  });

  it('keeps loading local until the training catalog is ready', async () => {
    let resolveCourse!: (response: Response) => void;
    const courseResponse = new Promise<Response>((resolve) => {
      resolveCourse = resolve;
    });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/duel/training/course')) return courseResponse;
      return new Response(JSON.stringify(url.includes('/duel/training/state') ? trainingIdleState : baseState), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=training&from=sections']);

    await waitFor(() => expect(screen.getByText('Идёт загрузка…')).toBeVisible());
    expect(screen.getByRole('status')).toHaveTextContent('Идёт загрузка…');
    expect(screen.queryByRole('button', { name: /Начальный уровень/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/Выбери модель периода/)).not.toBeInTheDocument();

    resolveCourse(
      new Response(JSON.stringify(initialTrainingCatalog), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    expect(await screen.findByRole('button', { name: /Начальный уровень/ })).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('keeps the last confirmed exercise progress visible while refreshing after remount', async () => {
    const client = new QueryClient({
      defaultOptions: { mutations: { retry: false }, queries: { retry: false } },
    });
    const completedCatalog: InitialTrainingCatalogResponse = {
      ...initialTrainingCatalog,
      completed_count: 7,
      beginner_training_completed: true,
      open_training_unlocked: true,
      exercises: initialTrainingCatalog.exercises.map((exercise) => ({
        ...exercise,
        state: 'completed',
      })),
    };
    let courseRequestCount = 0;
    const pendingRefresh = new Promise<Response>(() => undefined);
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/duel/training/course')) {
        courseRequestCount += 1;
        if (courseRequestCount > 1) return pendingRefresh;
        return new Response(JSON.stringify(completedCatalog), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify(url.includes('/duel/training/state') ? trainingIdleState : baseState),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });

    const firstRender = renderWith(['/?view=training&from=sections'], undefined, client);
    expect(await screen.findByText('7 из 7 упражнений')).toBeInTheDocument();
    firstRender.unmount();

    renderWith(['/?view=training&from=sections'], undefined, client);

    expect(screen.getByText('7 из 7 упражнений')).toBeInTheDocument();
    expect(screen.queryByText('Загрузка прогресса…')).not.toBeInTheDocument();
    expect(courseRequestCount).toBe(2);
  });
  it('does not replace the training hub with open training when the course catalog fails to load', async () => {
    let courseAttempts = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/duel/training/course')) {
        courseAttempts += 1;
        return new Response(
          JSON.stringify(
            courseAttempts === 1 ? { error: 'temporary_failure' } : initialTrainingCatalog,
          ),
          {
            status: courseAttempts === 1 ? 500 : 200,
            headers: { 'content-type': 'application/json' },
          },
        );
      }
      return new Response(JSON.stringify(url.includes('/duel/training/state') ? trainingIdleState : baseState), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=training&from=sections']);

    expect(await screen.findByText('Не удалось загрузить раздел тренировки.')).toBeInTheDocument();
    expect(screen.queryByText(/Выбери модель периода/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));
    expect(await screen.findByRole('button', { name: /Начальный уровень/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Продвинутый уровень/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Открытая тренировка' })).toBeInTheDocument();
  });

  it('keeps direct locked course routes in the exercise catalog', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      return new Response(
        JSON.stringify(url.includes('/duel/training/course') ? initialTrainingCatalog : trainingIdleState),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });

    renderWith(['/?view=training&section=course&exercise=three-positions&play=1']);

    expect(await screen.findByRole('button', { name: 'Недоступно: Три позиции' })).toBeDisabled();
    expect(
      fetchSpy.mock.calls.some(([url]) => String(url).includes('/three-positions/start')),
    ).toBe(false);
  });

  it('starts an available course exercise on the courtyard with first-period speeds', async () => {
    const firstPreset = DAILY_PERIOD_SPEED_PRESETS[0]!;
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, _init) => {
      const url = input instanceof Request ? input.url : String(input);
      let body: unknown = trainingIdleState;
      if (url.endsWith('/duel/training/course/first-shot/start')) {
        body = {
          run_id: '11111111-1111-4111-8111-111111111111',
          exercise: initialTrainingCatalog.exercises[0],
          seed: 'a'.repeat(64),
          game_core_version: 59,
          shots_taken: 0,
          goals: 0,
          target_goals: 10,
          started_at: '2026-04-25T12:00:00.000Z',
          server_now: '2026-04-25T12:00:00.000Z',
          scene: {
            has_goalie: false,
            goalie_id: 'rookie',
            goalie_config: {
              ...getGoalie('rookie'),
              goalOffsetX: 0,
              goalAmplitude: 0,
              goalFrequency: 0,
              frequency: firstPreset.goalieFrequency,
            },
            speeds: {
              shooter_frequency: firstPreset.shooterFrequency,
              goalie_frequency: firstPreset.goalieFrequency,
              goal_frequency: 0,
              puck_speed_per_ms: firstPreset.puckSpeedPerMs,
            },
          },
        };
      } else if (url.endsWith('/duel/training/course')) {
        body = initialTrainingCatalog;
      }
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=training&section=course&exercise=first-shot&play=1']);

    expect(await screen.findByRole('dialog', { name: 'Первый бросок' })).toBeInTheDocument();
    expect(screen.getByText('УПРАЖНЕНИЕ')).toBeInTheDocument();
    expect(document.querySelector('img[src="/sprites/training-court.webp"]')).toBeTruthy();
    const startCall = fetchSpy.mock.calls.find(([url]) =>
      String(url).endsWith('/duel/training/course/first-shot/start'),
    );
    expect(startCall?.[1]).toMatchObject({ method: 'POST' });
  });

  it('keeps the last confirmed course catalog when its refresh fails', () => {
    expect(initialTrainingCatalogAfterRefresh(initialTrainingCatalog, undefined)).toBe(
      initialTrainingCatalog,
    );
    expect(
      initialTrainingCatalogAfterRefresh(
        initialTrainingCatalog,
        { enabled: false } as InitialTrainingCatalogResponse,
      ),
    ).toBe(initialTrainingCatalog);
    expect(
      initialTrainingCatalogAfterRefresh(initialTrainingCatalog, {
        ...initialTrainingCatalog,
        enabled: false,
      }),
    ).toMatchObject({ enabled: false });
  });

  it('optimistically unlocks the next exercise after a verified completion', () => {
    const next = initialTrainingCatalogAfterCompletion(initialTrainingCatalog, 'first-shot');

    expect(next.completed_count).toBe(1);
    expect(next.exercises.slice(0, 2)).toMatchObject([
      { key: 'first-shot', state: 'completed' },
      { key: 'three-positions', state: 'available' },
    ]);
    const finalCatalog = {
      ...initialTrainingCatalog,
      completed_count: 6,
      exercises: initialTrainingCatalog.exercises.map((exercise) => ({
        ...exercise,
        state: exercise.key === 'game-pace' ? 'available' : 'completed',
      })) as InitialTrainingCatalogResponse['exercises'],
    };
    expect(
      initialTrainingCatalogAfterCompletion(finalCatalog, 'game-pace'),
    ).toMatchObject({
      completed_count: 7,
      open_training_unlocked: true,
      open_training_unlock_source: 'course',
    });
  });

  it.each(['', '&exercise=first-shot&play=1'])(
    'blocks a disabled initial course from the catalog and direct link %s',
    async (suffix) => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const url = input instanceof Request ? input.url : String(input);
        const body = url.includes('/duel/training/course')
          ? { ...initialTrainingCatalog, enabled: false }
          : trainingIdleState;
        return Response.json(body);
      });

      renderWith([`/?view=training&section=course${suffix}`]);

      expect(await screen.findByRole('button', { name: /Первый бросок/ })).toBeDisabled();
      expect(screen.getByText('Начальное обучение временно недоступно')).toBeInTheDocument();
      expect(fetchSpy.mock.calls.some(([input]) =>
        String(input instanceof Request ? input.url : input).includes('/first-shot/start'),
      )).toBe(false);
    },
  );

  it('keeps the course cards visible while the course start flag is disabled', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      const body = url.includes('/duel/training/course')
        ? { ...initialTrainingCatalog, enabled: false }
        : url.includes('/duel/training/state')
          ? trainingIdleState
          : baseState;
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=training']);

    expect(await screen.findByRole('button', { name: /Начальный уровень/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Продвинутый уровень/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Открытая тренировка' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'На лёд' })).not.toBeInTheDocument();
  });

  it('opens the open-training details after leaving a playable training route', async () => {
    const unlockedCatalog = {
      ...initialTrainingCatalog,
      open_training_unlocked: true,
      open_training_unlock_source: 'course' as const,
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      const body = url.includes('/duel/training/course')
        ? unlockedCatalog
        : url.includes('/duel/training/state')
          ? trainingActiveState
          : baseState;
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });
    useTrainingSessionStore.setState({ data: trainingActiveState });

    function OpenTrainingRoute(): JSX.Element {
      const navigate = useNavigate();
      return (
        <button
          type="button"
          onClick={() => navigate('/?view=training&section=open&from=sections', { replace: true })}
        >
          Перейти на страницу открытой тренировки
        </button>
      );
    }

    renderWith(['/?view=training&play=1'], <OpenTrainingRoute />);
    expect(await screen.findByRole('button', { name: 'БРОСОК' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Перейти на страницу открытой тренировки' }));

    expect(screen.getByLabelText('location')).toHaveTextContent('/?view=training&section=open&from=sections');
    expect(await screen.findByRole('button', { name: 'Продолжить тренировку' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'БРОСОК' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Продолжить тренировку' }));
    expect(screen.getByLabelText('location')).toHaveTextContent('/?view=training&play=1');
    expect(await screen.findByRole('button', { name: 'БРОСОК' })).toBeInTheDocument();
  });

  it('switches an active training session to the selected period before opening the rink', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    let resolveSwitch!: (response: Response) => void;
    const switchResponse = new Promise<Response>((resolve) => {
      resolveSwitch = resolve;
    });
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingActiveState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/training/start')) {
        return switchResponse;
      }
      return new Response(JSON.stringify(baseState), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });
    renderWith(['/?view=training']);

    expect(
      await screen.findByRole('button', { name: /Продолжить тренировку/ }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'БРОСОК' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: '3 период' }));
    expect(screen.getByRole('tab', { name: '3 период' })).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByRole('button', { name: /Продолжить тренировку/ }));
    const switchRequest = await waitFor(() =>
      fetchMock.mock.calls.find((call) => String(call[0]).includes('/duel/training/start')),
    );
    expect(switchRequest).toBeDefined();
    expect(JSON.parse(String((switchRequest?.[1] as RequestInit | undefined)?.body))).toEqual({
      period_number: 3,
    });
    expect(screen.getByRole('tab', { name: '1 период' })).toBeDisabled();
    fireEvent.click(screen.getByRole('tab', { name: '1 период' }));
    expect(screen.getByRole('tab', { name: '3 период' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByRole('button', { name: 'БРОСОК' })).not.toBeInTheDocument();

    resolveSwitch(
      new Response(
        JSON.stringify({
          ...trainingActiveState,
          selected_period: 3,
          shots_taken: 21,
        }),
        {
          status: 200,
          headers: { 'content-type': 'application/json' },
        },
      ),
    );
    expect(await screen.findByRole('button', { name: 'БРОСОК' })).toBeInTheDocument();
    expect(useTrainingSessionStore.getState().data?.selected_period).toBe(3);
    expect(screen.getByText('21/500')).toBeInTheDocument();
    expect(screen.getByText('ЛИМИТ')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Выключить звук' }));
    fireEvent.click(screen.getByRole('button', { name: 'Включить звук' }));
    expect(screen.getByRole('button', { name: 'Выключить звук' })).toBeEnabled();
    expect(
      screen.queryByRole('group', { name: 'Дизайн тренировочной площадки' }),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId('pixi-stage-stub')).toBeInTheDocument();
  });

  it('opens idle training from the arena and starts it from the rink start button', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingIdleState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/training/start')) {
        return new Response(JSON.stringify(trainingActiveState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify(baseState), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=arena']);
    fireEvent.click(await screen.findByLabelText('Выбрать Тренировка'));
    const rinkButton = await findArenaCta('Тренировка: Тренировка');
    fireEvent.click(rinkButton);

    expect(screen.queryByText('ЧАСТОТА')).not.toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'НАЧАТЬ' })).toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some((call) => String(call[0]).includes('/duel/training/start')),
    ).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'НАЧАТЬ' }));
    expect(await screen.findByRole('button', { name: 'БРОСОК' })).toBeInTheDocument();
    await waitFor(() => {
      const startCall = fetchMock.mock.calls.find((call) =>
        String(call[0]).includes('/duel/training/start'),
      );
      expect(startCall?.[1]?.body).toBe(JSON.stringify({ period_number: 1 }));
    });
  });

  it.each([
    ['scheduled_tournament', 'Недоступно до окончания игры в турнире'],
    ['active_classic', 'Завершите текущую игру в турнире'],
  ] as const)(
    'refreshes a newly appeared %s lock after training start returns 409',
    async (reason, copy) => {
      let startRejected = false;
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const url = input instanceof Request ? input.url : String(input);
        if (url.includes('/duel/training/start')) {
          startRejected = true;
          return new Response(
            JSON.stringify({ error: { code: 'conflict', message: 'gameplay is locked' } }),
            {
              status: 409,
              headers: { 'content-type': 'application/json' },
            },
          );
        }
        return new Response(
          JSON.stringify(
            url.includes('/duel/training/state')
              ? {
                  ...trainingIdleState,
                  gameplay_lock: startRejected
                    ? { blocked: true, reason, ends_at: null, tournament_starts_at: null }
                    : null,
                }
              : baseState,
          ),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      });
      renderWith(['/?view=training&play=1']);
      fireEvent.click(await screen.findByRole('button', { name: 'НАЧАТЬ' }));
      expect(await screen.findByRole('button', { name: 'ЛЁД ГОТОВИТСЯ' })).toBeDisabled();
      expect(screen.getByText(copy)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'НАЧАТЬ' })).not.toBeInTheDocument();
    },
  );

  it('lets admins override daily period speeds from the second training debug control', async () => {
    useAuthStore.getState().setSession({
      accessToken: 'token',
      refreshToken: 'r',
      user: { id: 'u1', displayName: 'Tester', role: 'admin' },
    });
    const configuredTraining = {
      ...trainingActiveState,
      period_speed_presets: trainingActiveState.period_speed_presets.map((preset) =>
        preset.periodNumber === 2 ? { ...preset, shooterFrequency: 1.35 } : preset,
      ),
    };
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/duel/training/state')) {
        return new Response(
          JSON.stringify(configuredTraining),
          {
            status: 200,
            headers: { 'content-type': 'application/json' },
          },
        );
      }
      if (url.includes('/duel/training/start')) {
        return new Response(JSON.stringify(configuredTraining), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify(baseState), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });
    renderWith(['/?view=training']);
    fireEvent.click(await screen.findByRole('button', { name: /Продолжить тренировку/ }));

    expect(
      await screen.findByRole('img', { name: 'Игровая площадка в перспективе' }),
    ).toBeInTheDocument();
    expect(document.querySelector('img[src="/sprites/training-court.webp"]')).toBeTruthy();
    expect(screen.getByLabelText('Игровое табло')).toBeInTheDocument();
    expect(document.querySelector('img[src="/sprites/street-tableau.webp"]')).toBeFalsy();
    const hitboxesToggle = screen.getByRole('checkbox', { name: 'Хитбоксы' });
    expect(hitboxesToggle).not.toBeChecked();
    fireEvent.click(hitboxesToggle);
    expect(hitboxesToggle).toBeChecked();
    expect(localStorage.getItem('hockey.trainingHitboxesVisible')).toBe('true');

    const speedControl = screen.getByRole('button', { name: 'Скорости' });
    expect(speedControl).toHaveStyle({ background: 'var(--liquid-inset-bg)' });
    fireEvent.click(speedControl);
    const dialog = await screen.findByRole('dialog', { name: 'Скорости тренировки' });
    const sliders = within(dialog).getAllByRole('slider');
    expect(sliders).toHaveLength(4);
    expect(sliders[0]).toHaveValue('1.35');

    fireEvent.change(sliders[0]!, { target: { value: '1.1' } });
    expect(sliders[0]).toHaveValue('1.1');
    expect(localStorage.getItem('hockey.trainingSpeedOverrides')).toContain('"shooterFreq":1.1');

    fireEvent.click(within(dialog).getByRole('button', { name: 'Сбросить' }));
    expect(localStorage.getItem('hockey.trainingSpeedOverrides')).toBeNull();
    expect(sliders[0]).toHaveValue('1.35');
  });

  it('shows both training debug controls to ordinary players on dev hosts', async () => {
    useAuthStore.getState().setSession({
      accessToken: 'token',
      refreshToken: 'r',
      user: { id: 'u3', displayName: 'Regular dev player', role: 'player' },
    });
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingActiveState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify(baseState), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=training']);
    fireEvent.click(await screen.findByRole('button', { name: /Продолжить тренировку/ }));

    expect(await screen.findByRole('checkbox', { name: 'Хитбоксы' })).toBeInTheDocument();
    const speedControl = screen.getByRole('button', { name: 'Скорости' });
    fireEvent.click(speedControl);
    const dialog = await screen.findByRole('dialog', { name: 'Скорости тренировки' });
    expect(within(dialog).getAllByRole('slider')).toHaveLength(4);
  });

  it('lets non-admin testers with the experimental flag toggle hitboxes', async () => {
    useAuthStore.getState().setSession({
      accessToken: 'token',
      refreshToken: 'r',
      user: {
        id: 'u2',
        displayName: 'Dmitry Arkaim',
        role: 'player',
        experimentalTrainingCourt: true,
      },
    });
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingActiveState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/training/start')) {
        return new Response(JSON.stringify(trainingActiveState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify(baseState), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });
    renderWith(['/?view=training']);
    fireEvent.click(await screen.findByRole('button', { name: /Продолжить тренировку/ }));

    expect(
      await screen.findByRole('img', { name: 'Игровая площадка в перспективе' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Хитбоксы' })).toBeInTheDocument();
  });

  it('does not render amateur level as a first-tab card', async () => {
    renderWith();

    expect(await screen.findByRole('region', { name: 'Игровая арена' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Любители' })).not.toBeInTheDocument();
  });

  it('does not render pro level as a first-tab card', async () => {
    renderWith();

    expect(await screen.findByRole('region', { name: 'Игровая арена' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Профессионалы' })).not.toBeInTheDocument();
  });

  it('opens an amateur chooser with duels and tournaments', async () => {
    const bonusGame = (id: string, isCompleted: boolean): BonusGameCard => ({
      id,
      slug: id,
      title: `Игра ${id}`,
      skill_code: id === 'speed' ? 'speed' : 'accuracy',
      description: '',
      sort_order: 1,
      access_type: 'free',
      unlock_price_stars: 0,
      target_goals: 20,
      qualification_rules: { type: 'goals_from_shots', targetGoals: 20, shotsLimit: 30 },
      total_periods: 1,
      break_duration_ms: 0,
      use_inventory: false,
      preview_title: `Игра ${id}`,
      preview_story: '',
      preview_artwork_url: '/bonus-games/arenas/test.webp',
      preview_revision: 1,
      period_rules: [],
      reward: { coins: 0, stars: 0, experience: 0 },
      goalkeeper_ready_url: '/bonus-games/goalkeepers/ready.webp',
      goalkeeper_save_url: '/bonus-games/goalkeepers/save.webp',
      arena: {
        id: 'arena-test',
        slug: 'test',
        title: 'Тестовая площадка',
        artwork_url: '/bonus-games/arenas/test.webp',
        thumbnail_url: '/bonus-games/arenas/test.webp',
      },
      prerequisite: null,
      is_unlocked: true,
      is_completed: isCompleted,
      state: isCompleted ? 'completed' : 'available',
      active_attempt: null,
    });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.endsWith('/bonus-games')) {
        return new Response(
          JSON.stringify({
            games: [
              bonusGame('speed', true),
              bonusGame('accuracy', true),
              bonusGame('final', false),
            ],
            active_attempt: null,
          }),
          {
            status: 200,
            headers: { 'content-type': 'application/json' },
          },
        );
      }
      if (url.includes('/tournaments')) {
        return new Response(JSON.stringify({ error: { message: 'feature disabled' } }), {
          status: 404,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/matches')) {
        return new Response(JSON.stringify({ matches: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify(baseState), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=amateur']);

    expect(await screen.findByRole('heading', { name: 'Любители' })).toBeInTheDocument();
    expect(
      screen
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label'))
        .filter(Boolean),
    ).toEqual(['Назад', 'Дуэли', 'Турниры']);
    ['Дуэли', 'Турниры'].forEach((name) => {
      expect(screen.getByRole('button', { name }).querySelector('svg')).toHaveClass('card-chevron');
    });
  });

  it('uses the catalog-width shell and standard header controls for the amateur chooser', async () => {
    renderWith(['/?view=amateur&from=sections']);

    const heading = await screen.findByRole('heading', { name: 'Любители' });
    const shell = heading.closest('main');
    expect(shell).toHaveClass('mode-shell', 'mode-shell--section-hub');
    expect(screen.getByRole('button', { name: 'Назад' })).toHaveClass(
      'icon-btn',
      'icon-btn--page-back',
    );
    screen.getAllByRole('button', { name: /Дуэли|Турниры/ }).forEach((card) => {
      expect(card).toHaveClass('amateur-hub-card');
      expect(card.parentElement).toHaveClass('amateur-hub-grid');
    });
  });

  it('keeps legacy amateur section routes inside the Sections back stack', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingIdleState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/templates')) {
        return new Response(JSON.stringify({ templates: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/matches')) {
        return new Response(JSON.stringify({ matches: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ ...baseState, lifetime_total_goals: 1000 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    function LocationProbe() {
      const current = useLocation();
      return <output aria-label="Текущий адрес">{`${current.pathname}${current.search}`}</output>;
    }

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/?view=amateur&section=duels']}>
          <DailyScreen />
          <LocationProbe />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Назад' }));
    expect(await screen.findByRole('heading', { name: 'Любители' })).toBeInTheDocument();
    expect(screen.getByLabelText('Текущий адрес')).toHaveTextContent(
      '/?view=amateur&from=sections',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Назад' }));
    expect(screen.getByLabelText('Текущий адрес')).toHaveTextContent('/sections');
  });

  it('opens a direct amateur route without flashing the daily arena first', () => {
    // Break caught: route-derived state must be correct on the first render, before effects run.
    expect(initialGameRouteState('?view=amateur&section=duels&from=sections')).toMatchObject({
      selectedLevel: 'amateur',
      amateurView: 'duels',
      beginnerMode: 'daily',
      dailyView: 'arena',
      activeAmateurMatchId: null,
    });
    expect(initialGameRouteState('?view=amateur&from=sections')).toMatchObject({
      selectedLevel: 'amateur',
      amateurView: 'hub',
    });
  });

  it('keeps direct amateur routes focused on their selected section', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/tournaments')) {
        return new Response(JSON.stringify({ tournaments: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/')) {
        return new Response(JSON.stringify({ matches: [], templates: [], ratings: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify(baseState), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    const tournamentRoute = renderWith(['/?view=amateur&section=tournaments']);
    const tournamentHeading = await screen.findByRole('heading', { name: 'Турниры' });
    expect(tournamentHeading.closest('main')).toHaveClass('mode-shell', 'mode-shell--section-hub');
    expect(screen.queryByRole('tablist', { name: 'Разделы любителей' })).not.toBeInTheDocument();
    tournamentRoute.unmount();

    renderWith(['/?view=amateur&section=duels']);
    const duelsHeading = await screen.findByRole('heading', { name: 'Дуэли' });
    expect(duelsHeading.closest('main')).toHaveClass('mode-shell', 'mode-shell--section-hub');
    expect(screen.queryByRole('tablist', { name: 'Разделы любителей' })).not.toBeInTheDocument();
  });

  it('returns from tournament details to the tournament list before leaving the section', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/tournaments') && !url.includes('/classic/active')) {
        return new Response(
          JSON.stringify({
            tournaments: [
              {
                id: 't1',
                slug: 'return-cup',
                title: 'Кубок возврата',
                description: 'Проверка возврата',
                status: 'regular',
                regularSource: 'head_to_head',
                visibility: 'public',
                revision: 1,
                participantCount: 2,
                lifecycle: {
                  action: 'unchanged',
                  dueAt: null,
                  approvedParticipantCount: 2,
                  requiredParticipantCount: 2,
                  reason: null,
                },
                myParticipantState: 'approved',
                registrationOpensAt: null,
                registrationClosesAt: null,
                startsAt: null,
                rules: {
                  config: { participantLimit: 2, entryFeeCoins: 0, playoffSize: 2 },
                },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingIdleState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify(baseState), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=amateur&section=tournaments&from=sections']);

    fireEvent.click(await screen.findByRole('button', { name: 'Открыть Кубок возврата' }));
    expect(await screen.findByText('Проверка возврата')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Назад' }));

    expect(
      await screen.findByRole('button', { name: 'Открыть Кубок возврата' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Турниры' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Любители' })).not.toBeInTheDocument();
  });

  it('shows one readable development message on the professional page', async () => {
    renderWith(['/?view=pro&from=sections']);

    expect(await screen.findByRole('heading', { name: 'Профессионалы' })).toBeInTheDocument();
    expect(screen.getAllByText('Раздел в разработке')).toHaveLength(1);
    expect(screen.queryByText('Профессиональный раздел в разработке.')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'В разработке' })).not.toBeInTheDocument();
  });

  it('opens player profile from amateur duel rating row', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingIdleState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/templates')) {
        return new Response(JSON.stringify({ templates: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/matches')) {
        return new Response(JSON.stringify({ matches: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/rating')) {
        return new Response(
          JSON.stringify({
            season_key: '2026-05',
            rating: [
              {
                user_id: 'u2',
                display_name: 'Duel Opponent',
                avatar_url: '/avatars/opponent.webp',
                points: 7,
                wins: 2,
                draws: 1,
                losses: 0,
                goals_for: 12,
                goals_against: 8,
                matches_played: 3,
                active_duration_seconds: 540,
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.includes('/users/u2')) {
        return new Response(
          JSON.stringify({
            id: 'u2',
            displayName: 'Duel Opponent',
            avatarUrl: null,
            competitionLevel: 'amateur',
            stats: { shots: 30, goals: 12, accuracy: 40, playStreakDays: 2, bestPlayStreakDays: 4 },
            achievements: [],
            createdAt: '2026-05-01T08:00:00.000Z',
            lastSeenAt: null,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.includes('/users/u1')) {
        return new Response(
          JSON.stringify({
            id: 'u1',
            displayName: 'Tester',
            avatarUrl: null,
            competitionLevel: 'amateur',
            stats: { shots: 10, goals: 5, accuracy: 50, playStreakDays: 1, bestPlayStreakDays: 1 },
            achievements: [],
            createdAt: '2026-05-01T08:00:00.000Z',
            lastSeenAt: null,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ ...baseState, lifetime_total_goals: 1000 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=amateur&section=duels']);

    fireEvent.click(await screen.findByRole('tab', { name: 'Рейтинг' }));
    expect(await screen.findByRole('img', { name: 'Duel Opponent' })).toHaveAttribute(
      'src',
      '/avatars/opponent.webp',
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Открыть профиль Duel Opponent' }));

    expect(await screen.findByTestId('profile-sheet-backdrop')).toBeInTheDocument();
    expect(await screen.findByText('Любитель')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Публичный спортивный паспорт' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Предложить сыграть в баре' })).toBeInTheDocument();
  });

  it('shows only played duels in history stats and list', async () => {
    const expiredMatch: AmateurDuelMatchState = {
      ...settledDuelMatch,
      id: 'match-expired',
      status: 'expired',
      starts_at: '2026-05-16T11:00:00.000Z',
      winner_user_id: null,
      outcome: null,
      settled_reason: 'not_accepted',
      settled_at: '2026-05-16T11:15:00.000Z',
      me: {
        ...settledDuelMatch.me,
        state: 'invited',
        shots_taken: 0,
        goals: 0,
        result_points: 0,
      },
      opponent: {
        ...settledDuelMatch.opponent,
        display_name: 'No Show',
        state: 'invited',
        shots_taken: 0,
        goals: 0,
        result_points: 0,
      },
    };
    const cancelledMatch: AmateurDuelMatchState = {
      ...settledDuelMatch,
      id: 'match-cancelled',
      status: 'cancelled',
      starts_at: '2026-05-16T12:00:00.000Z',
      winner_user_id: null,
      outcome: null,
      settled_reason: 'cancelled_by_challenger',
      settled_at: '2026-05-16T12:02:00.000Z',
      me: {
        ...settledDuelMatch.me,
        shots_taken: 0,
        goals: 0,
        result_points: 0,
      },
      opponent: {
        ...settledDuelMatch.opponent,
        display_name: 'Cancelled Player',
        shots_taken: 0,
        goals: 0,
        result_points: 0,
      },
    };
    const previousMonthMatch: AmateurDuelMatchState = {
      ...settledDuelMatch,
      id: 'match-previous-month',
      season_key: '2026-04',
      starts_at: '2026-04-12T12:00:00.000Z',
      winner_user_id: 'u2',
      outcome: 'opponent_win',
      me: {
        ...settledDuelMatch.me,
        result_points: 0,
      },
      opponent: {
        ...settledDuelMatch.opponent,
        display_name: 'April Opponent',
        result_points: 3,
      },
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingIdleState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/templates')) {
        return new Response(JSON.stringify({ templates: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/history/calendar')) {
        const requestedMonth = new URL(url, 'http://localhost').searchParams.get('month_key');
        if (requestedMonth === '2026-04') {
          return new Response(
            JSON.stringify({
              month_key: '2026-04',
              timezone: 'Europe/Moscow',
              available_months: ['2026-05', '2026-04'],
              range: { from: '2026-04', to: '2026-05' },
              stats: { played: 2, wins: 1, draws: 0, losses: 1, win_percentage: 50 },
              days: [
                {
                  day: 12,
                  matches: [
                    {
                      id: previousMonthMatch.id,
                      settled_at: previousMonthMatch.settled_at,
                      opponent: { user_id: 'u2', display_name: 'April Opponent', avatar_url: null },
                      duel_kind: 'classic',
                      my_goals: 1,
                      opponent_goals: 2,
                      result: 'loss',
                    },
                  ],
                },
              ],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        return new Response(
          JSON.stringify({
            month_key: '2026-05',
            timezone: 'Europe/Moscow',
            available_months: ['2026-05', '2026-04'],
            range: { from: '2026-04', to: '2026-05' },
            stats: { played: 2, wins: 1, draws: 0, losses: 1, win_percentage: 50 },
            days: [
              {
                day: 16,
                matches: [
                  {
                    id: 'calendar-loss-1',
                    settled_at: '2026-05-16T08:00:00.000Z',
                    opponent: { user_id: 'u3', display_name: 'First Opponent', avatar_url: null },
                    duel_kind: 'express',
                    my_goals: 1,
                    opponent_goals: 2,
                    result: 'loss',
                  },
                  {
                    id: settledDuelMatch.id,
                    settled_at: settledDuelMatch.settled_at,
                    opponent: { user_id: 'u2', display_name: 'Duel Opponent', avatar_url: null },
                    duel_kind: 'classic',
                    my_goals: 3,
                    opponent_goals: 1,
                    result: 'win',
                    venue_role: 'home',
                    earned_reward: { stars: 3, experience: 3 },
                  },
                  {
                    id: 'calendar-loss-2',
                    settled_at: '2026-05-16T10:00:00.000Z',
                    opponent: { user_id: 'u4', display_name: 'Third Opponent', avatar_url: null },
                    duel_kind: 'express_plus',
                    my_goals: 0,
                    opponent_goals: 1,
                    result: 'loss',
                  },
                  {
                    id: 'calendar-win-2',
                    settled_at: '2026-05-16T11:00:00.000Z',
                    opponent: { user_id: 'u5', display_name: 'Fourth Opponent', avatar_url: null },
                    duel_kind: 'express',
                    my_goals: 2,
                    opponent_goals: 0,
                    result: 'win',
                  },
                  {
                    id: 'calendar-win-3',
                    settled_at: '2026-05-16T12:00:00.000Z',
                    opponent: { user_id: 'u6', display_name: 'Fifth Opponent', avatar_url: null },
                    duel_kind: 'classic',
                    my_goals: 4,
                    opponent_goals: 2,
                    result: 'win',
                  },
                ],
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.includes(`/duel/amateur/matches/${settledDuelMatch.id}`)) {
        return new Response(JSON.stringify({ match: settledDuelMatch }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/matches')) {
        return new Response(
          JSON.stringify({ matches: [settledDuelMatch, expiredMatch, cancelledMatch] }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.includes('/duel/amateur/rating')) {
        return new Response(JSON.stringify({ season_key: '2026-05', rating: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ ...baseState, lifetime_total_goals: 1000 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=amateur&section=duels']);

    fireEvent.click(await screen.findByRole('tab', { name: 'История' }));

    const historyHeading = within(await screen.findByLabelText('История дуэлей')).getByText(
      'История',
    );
    expect(historyHeading).toHaveClass('section-label', 'duel-section-title');
    const lifetimeSummary = screen.getByLabelText('За всё время');
    const calendar = await screen.findByLabelText('Календарь дуэлей: Май 2026');
    const monthSummary = screen.getByLabelText('Статистика за май');
    expect(lifetimeSummary).toHaveClass('glass', 'duel-history-summary');
    expect(monthSummary).toHaveClass('glass', 'duel-history-summary');
    expect(calendar).toHaveClass('daily-calendar');
    expect(lifetimeSummary.nextElementSibling).toBe(monthSummary);
    expect(monthSummary.nextElementSibling).toBe(calendar);
    expect(within(monthSummary).getByText('60% побед')).toBeInTheDocument();
    const playedDay = screen.getByRole('button', { name: '16, сыграно дуэлей: 5' });
    expect(playedDay).toHaveClass('daily-calendar__day--duel');
    expect(within(playedDay).getByLabelText('Количество дуэлей: 5')).toHaveTextContent('5');
    expect(
      Array.from(playedDay.querySelectorAll('.daily-calendar__duel-result')).map((dot) =>
        dot.className.split(' ').at(-1),
      ),
    ).toEqual([
      'daily-calendar__duel-result--loss',
      'daily-calendar__duel-result--win',
      'daily-calendar__duel-result--loss',
      'daily-calendar__duel-result--win',
      'daily-calendar__duel-result--win',
    ]);
    expect(playedDay.querySelectorAll('.daily-calendar__duel-results-row')).toHaveLength(1);
    expect(playedDay.querySelectorAll('.daily-calendar__duel-results-row')[0]?.children).toHaveLength(5);
    expect(designSystemCss).toMatch(
      /\.daily-calendar__duel-results\s*\{[^}]*display:\s*grid;[^}]*overflow:\s*hidden;[^}]*\}/s,
    );
    expect(designSystemCss).toMatch(
      /\.daily-calendar__duel-result\s*\{[^}]*width:\s*var\(--duel-result-size, 4px\);[^}]*height:\s*var\(--duel-result-size, 4px\);[^}]*\}/s,
    );
    expect(screen.getByText('Игровой день')).toBeInTheDocument();
    expect(screen.getByText('Победа')).toBeInTheDocument();
    expect(screen.getByText('Поражение')).toBeInTheDocument();
    expect(screen.getByText('Ничья')).toBeInTheDocument();
    expect(
      screen.queryByRole('combobox', { name: 'Месяц календаря дуэлей' }),
    ).not.toBeInTheDocument();

    fireEvent.click(playedDay);
    const dayDialog = await screen.findByRole('dialog', { name: 'Дуэли за 16 мая' });
    expect(dayDialog).toBeInTheDocument();
    const dayList = dayDialog.querySelector<HTMLElement>('.duel-day-list');
    expect(dayList).not.toBeNull();
    Object.defineProperties(dayList!, {
      clientHeight: { configurable: true, value: 200 },
      scrollHeight: { configurable: true, value: 400 },
      scrollTop: { configurable: true, writable: true, value: 0 },
    });
    fireEvent(window, new Event('resize'));
    await waitFor(() => {
      expect(
        within(dayDialog).getByRole('button', { name: 'Показать ниже' }),
      ).toBeInTheDocument();
    });
    const scrollBy = vi.fn();
    Object.defineProperty(dayList!, 'scrollBy', { configurable: true, value: scrollBy });
    fireEvent.click(within(dayDialog).getByRole('button', { name: 'Показать ниже' }));
    expect(scrollBy).toHaveBeenCalledWith({ top: 150, behavior: 'smooth' });
    dayList!.scrollTop = 200;
    fireEvent.scroll(dayList!);
    await waitFor(() => {
      expect(dayDialog.querySelector('.duel-day-scroll-hint')).not.toBeInTheDocument();
    });
    expect(within(dayDialog).getAllByRole('button', { name: 'Закрыть' })).toHaveLength(2);
    expect(await screen.findByText('Duel Opponent')).toBeInTheDocument();
    expect(screen.getByText('Классика · 3:1 · Дома')).toBeInTheDocument();
    expect(screen.getByText('50% побед')).toBeInTheDocument();
    expect(screen.queryByText('No Show')).not.toBeInTheDocument();
    expect(screen.queryByText('Cancelled Player')).not.toBeInTheDocument();
    expect(screen.queryByText('Ответа не было')).not.toBeInTheDocument();
    expect(screen.queryByText('Вы отменили вызов')).not.toBeInTheDocument();

    const duelRow = within(dayDialog).getByRole('button', {
      name: 'Дуэль с Duel Opponent, Классика, счёт 3:1, Дома, Победа',
    });
    expect(duelRow).toHaveAttribute('aria-expanded', 'false');
    expect(within(duelRow).queryByLabelText('Звёзды: 3')).not.toBeInTheDocument();
    expect(within(duelRow).queryByLabelText('Опыт: 3')).not.toBeInTheDocument();
    expect(duelRow.querySelector('.duel-day-match__chevron')).toHaveClass('lucide-chevron-right');
    fireEvent.click(duelRow);
    expect(duelRow).toHaveAttribute('aria-expanded', 'true');
    const expandedDetails = await within(dayDialog).findByLabelText(
      'Подробности дуэли с Duel Opponent',
    );
    expect(expandedDetails).toBeInTheDocument();
    expect(within(expandedDetails).getByLabelText('Звёзды: 3')).toBeInTheDocument();
    expect(within(expandedDetails).getByLabelText('Опыт: 3')).toBeInTheDocument();
    const historyRewardRow = expandedDetails.querySelector('.duel-result-card__points-rewards');
    expect(historyRewardRow).toContainElement(within(expandedDetails).getByText('Очки'));
    expect(historyRewardRow).toContainElement(within(expandedDetails).getByLabelText('Звёзды: 3'));
    expect(historyRewardRow).toContainElement(within(expandedDetails).getByLabelText('Опыт: 3'));
    expect(historyRewardRow?.nextElementSibling).toHaveTextContent('Начало');
    expect(within(expandedDetails).queryByText('Результат')).not.toBeInTheDocument();
    expect(within(expandedDetails).queryByText('Ничья')).not.toBeInTheDocument();
    const totalResultHeading = within(expandedDetails).getByText('Итоговый результат');
    expect(totalResultHeading).toHaveClass('section-label');
    const totalResultTable = within(expandedDetails).getByRole('table', {
      name: 'Итоговый результат',
    });
    expect(within(totalResultTable).getByRole('row', { name: 'Вы 3 12 25% 03:00' })).toBeVisible();
    expect(
      within(totalResultTable).getByRole('row', { name: 'Duel Opponent 1 10 10% 03:00' }),
    ).toBeVisible();
    expect(within(expandedDetails).queryByLabelText(/^Общие итоги:/)).not.toBeInTheDocument();
    expect(within(expandedDetails).queryByText('Тип')).not.toBeInTheDocument();
    expect(within(expandedDetails).queryByText('Соперник')).not.toBeInTheDocument();
    expect(within(expandedDetails).getByText('Очки')).toBeInTheDocument();
    expect(within(expandedDetails).getByText('Начало')).toBeInTheDocument();
    expect(within(expandedDetails).queryByText('Периоды')).not.toBeInTheDocument();
    expect(
      within(expandedDetails).queryByRole('table', { name: '1-й период' }),
    ).not.toBeInTheDocument();
    expect(expandedDetails.querySelector('.duel-result-card__compact-metric')).toBeNull();
    expect(screen.queryByRole('dialog', { name: 'Результат дуэли' })).not.toBeInTheDocument();
    fireEvent.click(duelRow);
    expect(duelRow).toHaveAttribute('aria-expanded', 'false');
    expect(
      within(dayDialog).queryByLabelText('Подробности дуэли с Duel Opponent'),
    ).not.toBeInTheDocument();
    fireEvent.click(duelRow);
    const otherDuelRow = within(dayDialog).getByRole('button', {
      name: /^Дуэль с First Opponent/,
    });
    fireEvent.click(otherDuelRow);
    expect(duelRow).toHaveAttribute('aria-expanded', 'false');
    expect(otherDuelRow).toHaveAttribute('aria-expanded', 'true');
    expect(
      within(dayDialog).queryByLabelText('Подробности дуэли с Duel Opponent'),
    ).not.toBeInTheDocument();

    fireEvent.click(within(dayDialog).getAllByRole('button', { name: 'Закрыть' }).at(-1)!);
    fireEvent.click(screen.getByRole('button', { name: 'Предыдущий месяц' }));
    expect(await screen.findByRole('heading', { name: 'Апрель 2026' })).toBeInTheDocument();

    fireEvent.click(await screen.findByRole('button', { name: '12, сыграно дуэлей: 1' }));
    expect(await screen.findByText('April Opponent')).toBeInTheDocument();
  });

  it('shows total and per-period inventory usage in duel history result', async () => {
    const inventoryMatch: AmateurDuelMatchState = {
      ...settledDuelMatch,
      id: 'match-inventory',
      duel_kind: 'classic',
      starts_at: '2026-05-17T10:00:00.000Z',
      opponent: {
        ...settledDuelMatch.opponent,
        display_name: 'Inventory Opponent',
      },
      rules: {
        ...settledDuelMatch.rules,
        title: 'Классика',
        duelKind: 'classic',
        totalPeriods: 2,
        periodRules: [
          { periodNumber: 1, mode: 'quota', durationMs: 300000, shotsLimit: 30 },
          { periodNumber: 2, mode: 'quota', durationMs: 300000, shotsLimit: 30 },
        ],
      },
      me: {
        ...settledDuelMatch.me,
        inventory_report: [
          {
            periodNumber: 1,
            consumed: [
              {
                id: 'stick-1',
                kind: 'stick',
                title: 'Клюшка тест',
                charges: 12,
                remainingReserved: 2388,
              },
              {
                id: 'skates-1',
                kind: 'skates',
                title: 'Коньки тест',
                charges: 3.8,
                remainingReserved: 46.2,
              },
              {
                id: 'nutrition-1',
                kind: 'nutrition',
                title: 'Питание тест',
                charges: 45000,
                remainingReserved: 15000,
              },
            ],
          },
          {
            periodNumber: 2,
            consumed: [
              {
                id: 'stick-1',
                kind: 'stick',
                title: 'Клюшка тест',
                charges: 9,
                remainingReserved: 2379,
              },
              {
                id: 'skates-1',
                kind: 'skates',
                title: 'Коньки тест',
                charges: 2.2,
                remainingReserved: 44,
              },
              {
                id: 'nutrition-1',
                kind: 'nutrition',
                title: 'Питание тест',
                charges: 30000,
                remainingReserved: 0,
              },
            ],
          },
        ],
      },
      recent_periods: [
        {
          period_number: 1,
          shots_taken: 30,
          goals: 10,
          duration_ms: 150000,
          closed_reason: 'quota',
          ended_at: '2026-05-17T10:02:30.000Z',
        },
        {
          period_number: 2,
          shots_taken: 30,
          goals: 8,
          duration_ms: 160000,
          closed_reason: 'quota',
          ended_at: '2026-05-17T10:08:10.000Z',
        },
      ],
      opponent_recent_periods: [
        {
          period_number: 1,
          shots_taken: 30,
          goals: 7,
          duration_ms: 160000,
          closed_reason: 'quota',
          ended_at: '2026-05-17T10:02:40.000Z',
        },
        {
          period_number: 2,
          shots_taken: 30,
          goals: 9,
          duration_ms: 170000,
          closed_reason: 'quota',
          ended_at: '2026-05-17T10:08:30.000Z',
        },
      ],
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingIdleState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/templates')) {
        return new Response(JSON.stringify({ templates: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/history/calendar')) {
        return new Response(
          JSON.stringify({
            month_key: '2026-05',
            timezone: 'Europe/Moscow',
            available_months: ['2026-05'],
            range: { from: '2026-05', to: '2026-05' },
            stats: { played: 1, wins: 1, draws: 0, losses: 0, win_percentage: 100 },
            days: [
              {
                day: 17,
                matches: [
                  {
                    id: inventoryMatch.id,
                    settled_at: inventoryMatch.settled_at,
                    opponent: {
                      user_id: 'u2',
                      display_name: 'Inventory Opponent',
                      avatar_url: null,
                    },
                    duel_kind: 'classic',
                    my_goals: 18,
                    opponent_goals: 16,
                    result: 'win',
                  },
                ],
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.includes('/duel/amateur/matches/match-inventory')) {
        return new Response(JSON.stringify({ match: inventoryMatch }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/matches')) {
        return new Response(JSON.stringify({ matches: [inventoryMatch] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/rating')) {
        return new Response(JSON.stringify({ season_key: '2026-05', rating: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ ...baseState, lifetime_total_goals: 1000 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=amateur&section=duels']);

    fireEvent.click(await screen.findByRole('tab', { name: 'История' }));
    fireEvent.click(await screen.findByRole('button', { name: '17, сыграно дуэлей: 1' }));
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Дуэль с Inventory Opponent, Классика, счёт 18:16, Нейтральное поле, Победа',
      }),
    );

    const totalUsage = await screen.findByLabelText('Общий расход инвентаря');
    expect(within(totalUsage).getByText('Расход инвентаря')).toHaveClass('section-label');
    expect(within(totalUsage).getByText('Клюшка тест')).toBeInTheDocument();
    expect(within(totalUsage).getByText('21 бросок')).toBeInTheDocument();
    expect(within(totalUsage).getByText('Коньки тест')).toBeInTheDocument();
    expect(within(totalUsage).getByText('6 прокатов')).toBeInTheDocument();
    expect(within(totalUsage).getByText('Питание тест')).toBeInTheDocument();
    expect(within(totalUsage).getByText('2 минуты энергии')).toBeInTheDocument();

    const expandedDetails = screen.getByLabelText('Подробности дуэли с Inventory Opponent');
    const firstPeriodToggle = within(expandedDetails).getByRole('button', {
      name: /1-й период/,
    });
    const secondPeriodToggle = within(expandedDetails).getByRole('button', {
      name: /2-й период/,
    });
    expect(firstPeriodToggle).toHaveAttribute('aria-expanded', 'false');
    expect(secondPeriodToggle).toHaveAttribute('aria-expanded', 'false');
    expect(
      within(expandedDetails).queryByLabelText('2-й период: расход инвентаря'),
    ).not.toBeInTheDocument();

    fireEvent.click(secondPeriodToggle);

    const secondPeriodUsage = within(expandedDetails).getByLabelText(
      '2-й период: расход инвентаря',
    );
    expect(within(secondPeriodUsage).getByText('Расход за период')).toHaveClass('section-label');
    expect(within(secondPeriodUsage).getByText('9 бросков')).toBeInTheDocument();
    expect(within(secondPeriodUsage).getByText('2 проката')).toBeInTheDocument();
    expect(within(secondPeriodUsage).getByText('30 секунд энергии')).toBeInTheDocument();
  });

  it('opens a current ready duel on the rink without mounting the legacy room', async () => {
    const match: AmateurDuelMatchState = {
      ...settledDuelMatch, status: 'ready_check', outcome: null,
      server_now: new Date().toISOString(),
      starts_at: new Date().toISOString(),
      ends_at: new Date(Date.now() + 3_600_000).toISOString(),
      settled_at: null, settled_reason: null, winner_user_id: null,
      ready_expires_at: new Date(Date.now() + 600_000).toISOString(),
      me: { ...settledDuelMatch.me, state: 'ready', current_period: 0 },
      opponent: { ...settledDuelMatch.opponent, state: 'loadout_pending', current_period: 0 },
    };
    useAmateurDuelStore.setState({ match });
    const client = new QueryClient({defaultOptions: {queries: {retry: false}, mutations: {retry: false}}});
    client.setQueryData(['amateur-duel', 'matches'], {matches: [match]});
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      const data = url.includes('/matches/match-1') ? {match}
        : url.includes('/matches') ? {matches: [match]}
          : url.includes('/templates') ? {templates: []}
            : url.includes('/rating') ? {rating: []}
              : url.includes('/inventory/me') ? {balances: {}, equipped: {}, items: {stick: [], skates: [], nutrition: []}}
                : url.includes('/training/state') ? trainingIdleState
                  : {...baseState, lifetime_total_goals: 1000};
      return new Response(JSON.stringify(data), {headers: {'content-type': 'application/json'}});
    });
    renderWith(['/?view=amateur&section=duels'], undefined, client);
    const current = await screen.findByRole('region', {name: 'Текущие дуэли'});
    const mountedRooms: string[] = [];
    const observer = new MutationObserver(records => {
      for (const record of records) for (const node of record.addedNodes) {
        if (node.textContent?.includes('Комната дуэли')) mountedRooms.push(node.textContent);
      }
    });
    observer.observe(document.body, {childList: true, subtree: true});
    try {
      fireEvent.click(within(current).getByText(match.opponent.display_name));
      await screen.findByLabelText('Игровое табло');
      expect(screen.getByLabelText('location')).toHaveTextContent('match=match-1&play=1');
      expect(mountedRooms).toEqual([]);
      expect(screen.queryByText('Комната дуэли')).not.toBeInTheDocument();
    } finally {
      observer.disconnect();
    }
  });

  it('orders duel game sections and hides empty invitation groups', async () => {
    const currentMatch: AmateurDuelMatchState = {
      ...settledDuelMatch,
      id: 'current-match',
      status: 'active',
      settled_at: null,
      settled_reason: null,
      outcome: null,
      winner_user_id: null,
      me: { ...settledDuelMatch.me, state: 'accepted' },
      opponent: { ...settledDuelMatch.opponent, state: 'accepted' },
    };
    const outgoing: AmateurDuelMatchState = {
      ...currentMatch,
      id: 'outgoing-match',
      status: 'invited',
      me: { ...currentMatch.me, side: 'challenger', state: 'loadout_pending' },
      opponent: { ...currentMatch.opponent, side: 'opponent', state: 'invited' },
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingIdleState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/templates')) {
        return new Response(JSON.stringify({ templates: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/matches')) {
        return new Response(JSON.stringify({ matches: [currentMatch, outgoing] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/rating')) {
        return new Response(
          JSON.stringify({
            season_key: '2026-05',
            rating_visible: true,
            available_seasons: ['2026-05'],
            rating: [],
            me_rank: null,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ ...baseState, lifetime_total_goals: 1000 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=amateur&section=duels']);

    const current = await screen.findByRole('region', { name: 'Текущие дуэли' });
    const outgoingRegion = await screen.findByRole('region', { name: 'Отправленные вызовы' });
    const creation = screen.getByRole('region', { name: 'Новая дуэль' });
    expect(
      current.compareDocumentPosition(outgoingRegion) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      outgoingRegion.compareDocumentPosition(creation) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Входящие приглашения' })).not.toBeInTheDocument();
    expect(within(creation).queryByText('Новая дуэль')).not.toBeInTheDocument();
    expect(screen.getByText('Текущие дуэли (2/2)')).toHaveClass(
      'section-label',
      'duel-section-title',
    );
    expect(screen.getByText('Новая дуэль')).toHaveClass('section-label', 'duel-section-title');
  });

  it('shows shared duel limits and expands each period into format usage', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      const data = url.includes('/duel/amateur/matches')
        ? { matches: [], duel_limits: {
            daily: { used: 2, limit: 8, reset_at: new Date(Date.now() + 3600000).toISOString(), by_format: { express: 1, express_plus: 1, classic: 0 } },
            weekly: { used: 5, limit: 40, reset_at: new Date(Date.now() + 86400000).toISOString(), by_format: { express: 2, express_plus: 2, classic: 1 } },
            monthly: { used: 12, limit: 129, format_limit: 43,
              reset_at: new Date(Date.now() + 172800000).toISOString(),
              by_format: { express: 4, express_plus: 5, classic: 3 } },
          } }
        : url.includes('/duel/amateur/templates') ? { templates: [] }
          : url.includes('/duel/amateur/rating') ? { season_key: '2026-09', rating: [] }
            : url.includes('/duel/training/state') ? trainingIdleState
              : { ...baseState, lifetime_total_goals: 1000 };
      return new Response(JSON.stringify(data), {
        status: 200, headers: { 'content-type': 'application/json' },
      });
    });
    renderWith(['/?view=amateur&section=duels']);
    const limits = await screen.findByRole('region', { name: 'Лимиты дуэлей' });
    await waitFor(() => expect(limits).toHaveTextContent(/Сегодня.*До обновления: (?:1 ч|59 мин) .*сек.*Осталось 6 из 8/));
    const dailyProgress = within(limits).getByRole('progressbar', { name: 'Остаток дневного лимита' });
    expect(dailyProgress).toHaveAttribute('aria-valuemin', '0');
    expect(dailyProgress).toHaveAttribute('aria-valuemax', '8');
    expect(dailyProgress).toHaveAttribute('aria-valuenow', '6');
    expect(dailyProgress).toHaveAttribute('aria-valuetext', 'Осталось 6 из 8');
    expect(dailyProgress.querySelector('.duel-limits-period__progress-fill')).toHaveStyle({
      width: '75%',
    });
    expect(within(limits).getByRole('button', { name: /Неделя/ })).not.toHaveTextContent('сек');
    expect(within(limits).getByRole('button', { name: /Месяц/ })).not.toHaveTextContent('сек');
    fireEvent.click(within(limits).getByRole('button', { name: /Сегодня/ }));
    const dailyExpress = within(limits).getByText('Экспресс');
    expect(dailyExpress).toHaveClass('duel-limits-period__format-name');
    expect(dailyExpress.parentElement).toHaveTextContent('Экспресс: сыграно 1');
    fireEvent.click(within(limits).getByRole('button', { name: /Месяц/ }));
    const monthlyExpress = within(limits).getAllByText('Экспресс')[1];
    expect(monthlyExpress?.parentElement).toHaveTextContent('Экспресс: осталось 39 из 43');
  });

  it('keeps invite comparison keyboard actions inside the card without opening a match', () => {
    const onOpen = vi.fn();
    render(<DuelListCard match={{ ...settledDuelMatch, status: 'invited' }} onOpen={onOpen} />);
    const compare = screen.getByRole('button', { name: 'Сравнить составы' });
    fireEvent.keyDown(compare, { key: 'Enter' });
    fireEvent.keyDown(compare, { key: ' ' });
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('renders plain duel metadata and muted invite actions', async () => {
    const currentMatch: AmateurDuelMatchState = {
      ...settledDuelMatch,
      id: 'current-layout-match',
      status: 'active',
      settled_at: null,
      settled_reason: null,
      outcome: null,
      winner_user_id: null,
      me: { ...settledDuelMatch.me, state: 'accepted' },
      opponent: {
        ...settledDuelMatch.opponent,
        display_name: 'Александр Очень-Длинная-Фамилия',
        state: 'accepted',
      },
    };
    const incomingMatch: AmateurDuelMatchState = {
      ...currentMatch,
      id: 'incoming-layout-match',
      status: 'invited',
      me: { ...currentMatch.me, side: 'opponent', state: 'invited' },
      opponent: {
        ...currentMatch.opponent,
        display_name: 'Мария Север',
        side: 'challenger',
        state: 'loadout_pending',
      },
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingIdleState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/templates')) {
        return new Response(JSON.stringify({ templates: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/matches')) {
        return new Response(JSON.stringify({ matches: [currentMatch, incomingMatch] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/rating')) {
        return new Response(
          JSON.stringify({
            season_key: '2026-05',
            rating_visible: true,
            available_seasons: ['2026-05'],
            rating: [],
            me_rank: null,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ ...baseState, lifetime_total_goals: 1000 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=amateur&section=duels']);

    const currentRegion = await screen.findByRole('region', { name: 'Текущие дуэли' });
    const currentStatus = await within(currentRegion).findByLabelText('Статус: Ваш ход');
    expect(currentStatus).toHaveClass('duel-card-status');
    expect(currentStatus.parentElement).toHaveClass('duel-card-heading');
    expect(currentStatus.querySelector('[aria-hidden="true"]')).not.toBeInTheDocument();

    const incomingRegion = await screen.findByRole('region', { name: 'Входящие приглашения' });
    expect(within(incomingRegion).getByRole('button', { name: 'Сравнить составы' })).toHaveTextContent('Мария Север');
    expect(within(incomingRegion).queryByLabelText('Статус: Вас вызвали')).not.toBeInTheDocument();
    const venue = within(incomingRegion).getByLabelText('Площадка: Нейтральное поле');
    expect(venue).toHaveClass('duel-card-venue');
    expect(venue).not.toHaveClass('venue-badge');
    expect(within(incomingRegion).getByRole('button', { name: 'Отклонить' })).toHaveClass(
      'duel-invite-action--decline',
    );
    expect(within(incomingRegion).getByRole('button', { name: 'Принять' })).toHaveClass(
      'duel-invite-action--accept',
    );
  });

  it('uses compact shared section headings in the locker and challenge form', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/inventory/me')) {
        return new Response(
          JSON.stringify({
            balances: { tokens: 0, stars: 0, experience: 0 },
            equipped: { stickItemId: null, skatesItemId: null, nutritionItemId: null },
            items: {
              stick: [],
              skates: [],
              nutrition: [],
              recovery: [
                {
                  id: 'recovery-15',
                  kind: 'recovery',
                  title: 'Малый набор',
                  imageUrl: '/inventory/recovery-15.webp',
                  chargesAvailable: 2,
                  effectRecoveryMinutes: 15,
                },
                {
                  id: 'recovery-60',
                  kind: 'recovery',
                  title: 'Большой набор',
                  imageUrl: '/inventory/recovery-60.webp',
                  chargesAvailable: 1,
                  effectRecoveryMinutes: 60,
                },
              ],
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingIdleState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/templates')) {
        return new Response(JSON.stringify({ templates: challengeTemplates }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/opponents')) {
        return new Response(JSON.stringify({ users: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/matches')) {
        return new Response(JSON.stringify({ matches: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/rating')) {
        return new Response(
          JSON.stringify({
            season_key: '2026-05',
            rating_visible: true,
            available_seasons: ['2026-05'],
            rating: [],
            me_rank: null,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ ...baseState, lifetime_total_goals: 1000 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=amateur&section=duels']);
    fireEvent.click(await screen.findByRole('tab', { name: 'Раздевалка' }));

    expect(document.querySelector('main.mode-shell')).toHaveClass('mode-shell--locker');
    expect(document.querySelector('main.mode-shell')).toHaveClass('locker-room-bg--professional');
    expect(screen.queryByText('Доступный инвентарь')).not.toBeInTheDocument();
    const infoButton = await screen.findByRole('button', { name: 'Что такое раздевалка' });
    expect(infoButton).toHaveClass('duel-section-info-btn');
    expect(infoButton.querySelector('svg')).toHaveAttribute('stroke', 'rgba(240, 248, 255, 0.92)');
    const lockerSlots = [
      screen.getByRole('button', { name: /^Коньки:/ }),
      screen.getByRole('button', { name: /^Клюшка:/ }),
      screen.getByRole('button', { name: /^Питание:/ }),
    ];
    const lockerKindHeadings = ['Коньки', 'Клюшка', 'Питание'].map((title) =>
      screen.getByText(title, { selector: '.duel-locker-kind-section__title' }),
    );
    expect(lockerKindHeadings).toHaveLength(3);
    lockerKindHeadings.forEach((title, index) => {
      expect(title).toHaveClass('duel-section-title');
      expect(title.parentElement).toHaveClass('duel-locker-kind-section');
      expect(title.parentElement).toContainElement(lockerSlots[index]!);
    });
    expect(lockerKindHeadings[0]).toHaveClass('duel-section-title--with-action');
    expect(lockerKindHeadings[0]).toContainElement(infoButton);
    for (const slot of lockerSlots) {
      expect(slot).toHaveClass('duel-locker-slot');
      expect(slot.querySelector('.card-chevron')).toBeInTheDocument();
      expect(slot.querySelector('.duel-locker-slot__copy')).toHaveClass('amateur-hub-card__copy');
    }
    expect(lockerSlots[0]).toHaveAccessibleName('Коньки: Обычные коньки. Базовый вариант');
    expect(lockerSlots[1]).toHaveAccessibleName('Клюшка: Обычная клюшка. Базовый вариант');
    expect(lockerSlots[2]).toHaveAccessibleName('Питание: Без питания. Базовый вариант');
    expect(lockerSlots[0]?.querySelector('img')).toHaveAttribute(
      'src',
      expect.stringContaining('/locker-room/v1/skates.webp'),
    );
    expect(lockerSlots[1]?.querySelector('img')).toHaveAttribute(
      'src',
      expect.stringContaining('/locker-room/v1/stick.webp'),
    );
    expect(lockerSlots[2]?.querySelector('img')).toHaveAttribute(
      'src',
      expect.stringContaining('/locker-room/v1/nutrition-empty.webp'),
    );
    expect(await screen.findByRole('button', { name: 'Восстановление: 90 минут' })).toHaveTextContent(
      'В запасе: 90 минут',
    );

    fireEvent.click(lockerSlots[1]!);
    const equipmentDialog = screen.getByRole('dialog', { name: 'Клюшка' });
    const baseStick = within(equipmentDialog).getByRole('button', { name: /Обычная клюшка/ });
    expect(baseStick).toHaveAttribute('aria-pressed', 'true');
    expect(baseStick).toHaveClass('duel-equipment-option', 'duel-equipment-option--selected');
    expect(
      baseStick.querySelector('.duel-equipment-option__check--selected svg'),
    ).toBeInTheDocument();
    const emptyMessage = within(equipmentDialog).getByText('Купленных клюшек пока нет');
    expect(emptyMessage).toHaveClass('duel-equipment-empty__message');
    expect(emptyMessage.parentElement).toHaveClass('duel-equipment-empty');
    expect(emptyMessage.parentElement).not.toHaveClass('glass');
    expect(within(equipmentDialog).getByRole('button', { name: 'В магазин' })).toHaveClass(
      'btn--cta',
      'duel-equipment-empty__action',
    );
    fireEvent.click(within(equipmentDialog).getByRole('button', { name: 'Закрыть' }));

    fireEvent.click(lockerSlots[0]!);
    const skatesDialog = screen.getByRole('dialog', { name: 'Коньки' });
    expect(within(skatesDialog).getByText('Выберите предмет для этого слота.')).toBeInTheDocument();
    fireEvent.click(within(skatesDialog).getByRole('button', { name: 'Закрыть' }));

    fireEvent.click(screen.getByRole('tab', { name: 'Игра' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Вызвать' }));

    const quickPickHeading = screen.getByText('Быстрый выбор').parentElement;
    const searchHeading = screen.getByText('Поиск', { selector: 'span' }).parentElement;
    expect(quickPickHeading).toHaveClass('duel-form-section-title');
    expect(searchHeading).toHaveClass('duel-form-section-title');
    expect(quickPickHeading).not.toHaveClass('section-label--page');
    expect(searchHeading).not.toHaveClass('section-label--page');

    expect(screen.getByLabelText('Быстрый выбор соперника').parentElement).toHaveClass(
      'duel-quick-pick',
    );
    expect(screen.getByText('Игроков пока не видно. Можно найти по имени.')).toHaveClass(
      'duel-quick-pick__empty',
    );

    const opponentSearch = screen.getByRole('searchbox', { name: 'Поиск соперника' });
    expect(opponentSearch).toHaveClass('duel-opponent-search__input');
    expect(opponentSearch.parentElement).toHaveClass('duel-opponent-search');

    const challengeSubmit = screen.getByRole('button', { name: 'Выберите соперника' });
    expect(challengeSubmit).toBeDisabled();
    expect(challengeSubmit).toHaveClass('duel-challenge-submit');

    const templateSelect = screen.getByRole('combobox', { name: 'Шаблон дуэли' });
    expect(templateSelect).toHaveClass('duel-template-select');
    expect(templateSelect).toHaveTextContent('Экспресс (1 период · 3 мин · на скорость)');
    expect(screen.queryByLabelText('Параметры дуэли')).not.toBeInTheDocument();
    fireEvent.click(templateSelect);
    expect(
      (await screen.findAllByRole('option')).map((option) => option.textContent?.trim()),
    ).toEqual([
      'Экспресс (1 период · 3 мин · на скорость)',
      'Микс (2 периода · 30 бросков + 3 мин на скорость)',
      'Классика (3 периода · 20 мин · 90 бросков)',
    ]);
  });

  it('hides a disabled rating tab and keeps the game tab selected', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingIdleState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/templates')) {
        return new Response(JSON.stringify({ templates: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/matches')) {
        return new Response(JSON.stringify({ matches: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/rating')) {
        return new Response(
          JSON.stringify({
            season_key: '2026-05',
            rating_visible: false,
            available_seasons: [],
            rating: [],
            me_rank: null,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ ...baseState, lifetime_total_goals: 1000 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=amateur&section=duels']);

    await waitFor(() =>
      expect(screen.queryByRole('tab', { name: 'Рейтинг' })).not.toBeInTheDocument(),
    );
    expect(screen.getByRole('tab', { name: 'Игра' })).toHaveAttribute('aria-selected', 'true');
    const emptyCurrentDuels = screen.getByRole('status');
    expect(emptyCurrentDuels).toHaveTextContent('Активных матчей пока нет');
    expect(emptyCurrentDuels).not.toHaveClass('glass');
    expect(emptyCurrentDuels.querySelector('svg')).toBeNull();
    expect(emptyCurrentDuels).toHaveClass('duel-empty-current');
  });

  it('uses only concrete duel formats for matchmaking filters', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingIdleState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/templates')) {
        return new Response(JSON.stringify({ templates: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/matches')) {
        return new Response(JSON.stringify({ matches: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/rating')) {
        return new Response(JSON.stringify({ season_key: '2026-05', rating: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/matchmaking/join')) {
        return new Response(
          JSON.stringify({
            ticket: {
              user_id: 'u1',
              duel_kinds: ['express', 'classic', 'sniper', 'marathon', 'rhythm'],
        marathon_windows_ms: [4000,7000],
              created_at: '2026-05-16T10:00:00.000Z',
              expires_at: '2026-05-16T10:02:00.000Z',
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ ...baseState, lifetime_total_goals: 1000 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=amateur&section=duels']);

    expect(screen.queryByRole('button', { name: 'Все' })).not.toBeInTheDocument();
    const formatInfoButton = await screen.findByRole('button', {
      name: 'Правила поиска соперника',
    });
    expect(formatInfoButton.closest('.duel-kind-picker')).toHaveClass('glass');
    expect(formatInfoButton.querySelector('svg')).toHaveClass('duel-kind-picker__info-icon');

    const duelSetup = await screen.findByRole('region', { name: 'Новая дуэль' });
    expect(duelSetup).toHaveClass('duel-creation-card');
    expect(duelSetup).not.toHaveClass('mode-setup-card');
    expect(within(duelSetup).getByRole('button', { name: 'Начать поиск' })).toBeInTheDocument();

    const express = await screen.findByRole('button', { name: 'Экспресс' });
    const expressPlus = await screen.findByRole('button', { name: 'Микс' });
    const classic = await screen.findByRole('button', { name: 'Классика' });
    expect(express).toHaveAttribute('aria-pressed', 'true');
    expect(expressPlus).toHaveAttribute('aria-pressed', 'true');
    expect(classic).toHaveAttribute('aria-pressed', 'true');
    for(const label of ['Снайпер','Марафон · 4 сек','Марафон · 7 сек','Ритм']) expect(screen.getByRole('button',{name:label})).toHaveAttribute('aria-pressed','true');
    expect(express.childElementCount).toBe(0);
    expect(express.style.background).toBe('var(--liquid-choice-selected-bg, var(--liquid-selected-bg))');

    fireEvent.click(expressPlus);
    expect(expressPlus).toHaveAttribute('aria-pressed', 'false');
    expect(expressPlus.style.background).toBe('transparent');

    fireEvent.click(screen.getByRole('button', { name: 'Начать поиск' }));

    await waitFor(() => {
      const joinCall = fetchMock.mock.calls.find(([input]) =>
        String(input).includes('/duel/amateur/matchmaking/join'),
      );
      expect(joinCall).toBeTruthy();
      expect(JSON.parse(String(joinCall?.[1]?.body))).toEqual({
        duel_kinds: ['express', 'classic', 'sniper', 'marathon', 'rhythm'],
        marathon_windows_ms: [4000,7000],
      });
    });
  });

  it('disables ordinary duel search during a tournament lock without sending a join', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      const data = url.includes('/duel/amateur/matches')
        ? {
            matches: [],
            duel_lock: {
              blocked: true,
              reason: 'active_classic',
              ends_at: null,
              tournament_starts_at: null,
            },
            matchmaking_enabled: false,
          }
        : url.includes('/duel/amateur/templates')
          ? { templates: challengeTemplates }
          : url.includes('/duel/amateur/rating')
            ? { season_key: '2026-09', rating: [] }
            : url.includes('/duel/training/state')
              ? trainingIdleState
              : { ...baseState, lifetime_total_goals: 1000 };
      return new Response(JSON.stringify(data), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });
    renderWith(['/?view=amateur&section=duels']);
    const search = await screen.findByRole('button', { name: 'Начать поиск' });
    await waitFor(() => expect(search).toBeDisabled());
    expect(
      screen.getByText('Завершите текущую турнирную игру, чтобы играть в обычные дуэли.'),
    ).toBeInTheDocument();
    fireEvent.click(search);
    expect(
      fetchMock.mock.calls.some(([input]) => String(input).includes('/matchmaking/join')),
    ).toBe(false);
  });

  it('disables unsafe duel formats before T-60 while still joining a safe shorter format', async () => {
    const start = new Date(Date.now() + 65 * 60_000).toISOString();
    const lock = {
      blocked: true,
      reason: 'scheduled_tournament',
      ends_at: null,
      tournament_starts_at: start,
    };
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      const data = url.includes('/duel/amateur/matches')
        ? {
            matches: [],
            duel_lock: null,
            format_locks: { classic: lock, express_plus: lock, express: null, sniper:lock, marathon:lock, rhythm:lock },
          }
        : url.includes('/duel/amateur/templates')
          ? { templates: challengeTemplates }
          : url.includes('/duel/amateur/rating')
            ? { season_key: '2026-09', rating: [] }
            : url.includes('/duel/training/state')
              ? trainingIdleState
              : url.includes('/matchmaking/join')
                ? {
                    ticket: {
                      id: 'queued',
                      status: 'queued',
                      expires_at: new Date(Date.now() + 120_000).toISOString(),
                      duel_kinds: ['express'],
                    },
                  }
                : { ...baseState, lifetime_total_goals: 1000 };
      return new Response(JSON.stringify(data), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });
    renderWith(['/?view=amateur&section=duels']);
    const classic = await screen.findByRole('button', { name: 'Классика' });
    await waitFor(() => expect(classic).toBeDisabled());
    expect(screen.getByRole('button', { name: 'Экспресс' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Начать поиск' }));
    await waitFor(() => {
      const call = fetchMock.mock.calls.find(([input]) =>
        String(input).includes('/matchmaking/join'),
      );
      expect(JSON.parse(String(call?.[1]?.body))).toEqual({ duel_kinds: ['express'] });
    });
    fireEvent.click(screen.getByRole('tab', { name: 'Вызвать' }));
    fireEvent.click(screen.getByRole('combobox', { name: 'Шаблон дуэли' }));
    fireEvent.click(await screen.findByRole('option', { name: /Классика \(3 периода/ }));
    expect(screen.getByText(/Обычные дуэли недоступны перед турнирной игрой/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Выберите соперника' })).toBeDisabled();
  });

  it('disables concrete formats after a stale safe-start 409 refetch even when the current lock is null', async () => {
    let unsafe = false;
    const lock = {
      blocked: true,
      reason: 'scheduled_tournament',
      ends_at: null,
      tournament_starts_at: new Date(Date.now() + 65 * 60_000).toISOString(),
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/matchmaking/join')) {
        unsafe = true;
        return new Response(
          JSON.stringify({ error: { code: 'conflict', message: 'gameplay is locked' } }),
          { status: 409, headers: { 'content-type': 'application/json' } },
        );
      }
      const data = url.includes('/duel/amateur/matches')
        ? {
            matches: [],
            duel_lock: null,
            format_locks: unsafe ? { classic: lock, express_plus: lock, express: lock, sniper:lock, marathon:lock, rhythm:lock } : {},
          }
        : url.includes('/duel/amateur/templates')
          ? { templates: challengeTemplates }
          : url.includes('/duel/amateur/rating')
            ? { season_key: '2026-09', rating: [] }
            : url.includes('/duel/training/state')
              ? trainingIdleState
              : { ...baseState, lifetime_total_goals: 1000 };
      return new Response(JSON.stringify(data), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });
    renderWith(['/?view=amateur&section=duels']);
    const button = await screen.findByRole('button', { name: 'Начать поиск' });
    fireEvent.click(button);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Классика' })).toBeDisabled());
    expect(screen.getByRole('button', { name: 'Начать поиск' })).toBeDisabled();
    expect(screen.getByText(/Некоторые форматы недоступны/)).toBeInTheDocument();
  });

  it('excludes a monthly-limit-exhausted format from matchmaking while keeping another playable', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      const data = url.includes('/duel/amateur/matches')
        ? { matches: [], duel_lock: null, format_locks: {}, format_limits: {
            express: { available: false, reason: 'format', retryAt: '2026-10-01T00:00:00Z' },
            express_plus: { available: true, reason: null, retryAt: null },
            classic: { available: true, reason: null, retryAt: null },
          } }
        : url.includes('/duel/amateur/templates')
          ? { templates: challengeTemplates }
          : url.includes('/duel/amateur/rating')
            ? { season_key: '2026-09', rating: [] }
            : url.includes('/duel/training/state')
              ? trainingIdleState
              : url.includes('/matchmaking/join')
                ? { ticket: { id: 'queued', status: 'queued', expires_at: new Date(Date.now() + 120_000).toISOString(), duel_kinds: ['express_plus', 'classic'] } }
                : { ...baseState, lifetime_total_goals: 1000 };
      return new Response(JSON.stringify(data), {
        status: 200, headers: { 'content-type': 'application/json' },
      });
    });
    renderWith(['/?view=amateur&section=duels']);
    const exhausted = await screen.findByRole('button', { name: 'Экспресс' });
    await waitFor(() => expect(exhausted).toHaveAttribute('aria-disabled', 'true'));
    expect(exhausted).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Классика' })).toBeEnabled();
    fireEvent.click(exhausted);
    const toastCopy = await screen.findByText('Месячный лимит формата «Экспресс» исчерпан.');
    expect(toastCopy.closest('[role="status"]')).toHaveClass('duel-challenge-toast');
    fireEvent.click(screen.getByRole('button', { name: 'Начать поиск' }));
    await waitFor(() => {
      const call = fetchMock.mock.calls.find(([input]) => String(input).includes('/matchmaking/join'));
      expect(JSON.parse(String(call?.[1]?.body))).toEqual({ duel_kinds: ['express_plus', 'classic','sniper','marathon','rhythm'], marathon_windows_ms:[4000,7000] });
    });
  });

  it('shows both Marathon variants inside the challenge dropdown', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      const data = url.includes('/templates') ? { templates: [...challengeTemplates, { ...challengeTemplates[0], id: 'marathon', title: 'Марафон', duel_kind: 'marathon', period_duration_ms: 240000, period_rules: [{ periodNumber: 1, mode: 'time_attack', durationMs: 240000, shotsLimit: null }] }] }
        : url.includes('/matches') ? { matches: [] } : url.includes('/training/state') ? trainingIdleState : { ...baseState, lifetime_total_goals: 1000 };
      return new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } });
    });
    renderWith(['/?view=amateur&section=duels']);
    fireEvent.click(await screen.findByRole('tab', { name: 'Вызвать' }));
    const select = await screen.findByRole('combobox', { name: 'Шаблон дуэли' });
    fireEvent.click(select);
    expect(await screen.findByRole('option', { name: /Марафон · 7 сек/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('option', { name: /Марафон · 4 сек/ }));
    expect(select).toHaveTextContent('Марафон · 4 сек');
    expect(screen.queryByRole('group', { name: 'Время на следующий гол' })).not.toBeInTheDocument();
  });

  it.each([{ windows: [4000] }, { windows: [7000] }, { windows: [7000, 4000] }])('searches the Marathon chip variants $windows independently', async ({ windows }) => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      const data = url.includes('/templates') ? { templates: [] } : url.includes('/matches') ? { matches: [] }
        : url.includes('/matchmaking/join') ? { ticket: { user_id: 'u1', duel_kinds: ['marathon'], expires_at: '2100-01-01T00:00:00Z' } }
        : url.includes('/training/state') ? trainingIdleState : { ...baseState, lifetime_total_goals: 1000 };
      return new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } });
    });
    renderWith(['/?view=amateur&section=duels']);
    for (const label of ['Экспресс', 'Микс', 'Классика', 'Снайпер', 'Ритм']) {
      const chip = await screen.findByRole('button', { name: label });
      if (chip.getAttribute('aria-pressed') === 'true') fireEvent.click(chip);
    }
    for (const window of [7000, 4000]) {
      const chip = await screen.findByRole('button', { name: `Марафон · ${window / 1000} сек` });
      if ((chip.getAttribute('aria-pressed') === 'true') !== windows.includes(window)) fireEvent.click(chip);
    }
    expect(screen.getByText('Форматы поиска').style.transform).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'Начать поиск' }));
    await waitFor(() => {
      const call = fetchMock.mock.calls.find(([input]) => String(input).includes('/matchmaking/join'));
      expect(JSON.parse(String(call?.[1]?.body))).toEqual({ duel_kinds: ['marathon'], marathon_windows_ms: [...windows].sort((a, b) => a - b) });
    });
  });

  it('selects the first available duel format when opening the challenge flow', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      const data = url.includes('/duel/amateur/matches')
        ? { matches: [], duel_lock: null, format_locks: {}, format_limits: {
            express: { available: false, reason: 'format', retryAt: '2026-10-01T00:00:00Z' },
            express_plus: { available: true, reason: null, retryAt: null },
            classic: { available: true, reason: null, retryAt: null },
          } }
        : url.includes('/duel/amateur/templates')
          ? { templates: challengeTemplates }
          : url.includes('/duel/amateur/rating')
            ? { season_key: '2026-09', rating: [] }
            : url.includes('/duel/training/state')
              ? trainingIdleState
              : { ...baseState, lifetime_total_goals: 1000 };
      return new Response(JSON.stringify(data), {
        status: 200, headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=amateur&section=duels']);

    fireEvent.click(await screen.findByRole('tab', { name: 'Вызвать' }));

    await waitFor(() => {
      expect(screen.getByRole('combobox', { name: 'Шаблон дуэли' })).toHaveTextContent(
        'Микс (2 периода · 30 бросков + 3 мин на скорость)',
      );
    });
    expect(screen.queryByText(/У вас исчерпан лимит дуэлей/)).not.toBeInTheDocument();
  });

  it('shows an exhausted challenge format warning on a readable status surface', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      const exhausted = { available: false, reason: 'format', retryAt: '2026-10-01T00:00:00Z' };
      const data = url.includes('/duel/amateur/matches')
        ? { matches: [], duel_lock: null, format_locks: {}, format_limits: {
            express: exhausted,
            express_plus: exhausted,
            classic: exhausted,
          } }
        : url.includes('/duel/amateur/templates')
          ? { templates: challengeTemplates }
          : url.includes('/duel/amateur/rating')
            ? { season_key: '2026-09', rating: [] }
            : url.includes('/duel/training/state')
              ? trainingIdleState
              : { ...baseState, lifetime_total_goals: 1000 };
      return new Response(JSON.stringify(data), {
        status: 200, headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=amateur&section=duels']);
    fireEvent.click(await screen.findByRole('tab', { name: 'Вызвать' }));

    const warning = await screen.findByText(/У вас исчерпан лимит дуэлей/);
    expect(warning).toHaveClass('duel-format-warning');
    const select = screen.getByRole('combobox', { name: 'Шаблон дуэли' });
    fireEvent.click(select);
    const exhaustedExpress = await screen.findByRole('option', {
      name: 'Лимит: Экспресс (1 период · 3 мин · на скорость)',
    });
    expect(exhaustedExpress).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(exhaustedExpress);
    expect(select).toHaveTextContent('Лимит: Экспресс (1 период · 3 мин · на скорость)');
    expect(screen.getByRole('listbox', { name: 'Шаблон дуэли' })).toBeInTheDocument();
  });

  it('keeps the selected opponent when an unavailable format option is pressed', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      const data = url.includes('/duel/amateur/opponents')
        ? { users: url.includes('kinds=classic') ? [] : [{ userId: 'rival-1', displayName: 'Соперник',
            avatarUrl: null, lastSeenAt: new Date().toISOString(), format_locks: {},
            format_limits: { express: { available: true, reason: null, retryAt: null },
              classic: { available: false, reason: 'format', retryAt: null } } }] }
        : url.includes('/duel/amateur/templates') ? { templates: challengeTemplates }
          : url.includes('/duel/amateur/matches') ? { matches: [], duel_lock: null }
            : url.includes('/duel/amateur/rating') ? { season_key: '2026-09', rating: [] }
              : url.includes('/duel/training/state') ? trainingIdleState
                : { ...baseState, lifetime_total_goals: 1000 };
      return new Response(JSON.stringify(data), { status: 200,
        headers: { 'content-type': 'application/json' } });
    });
    renderWith(['/?view=amateur&section=duels']);
    fireEvent.click(await screen.findByRole('tab', { name: 'Вызвать' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Выбрать соперника Соперник' }));
    fireEvent.click(screen.getByRole('button', { name: 'Профиль игрока Соперник' }));
    expect(await screen.findByTestId('profile-sheet-backdrop')).toBeInTheDocument();
    fireEvent.click(within(screen.getByTestId('profile-sheet-backdrop')).getByRole('button', { name: 'Закрыть' }));
    expect(screen.getByRole('button', { name: 'Вызвать игрока' })).toBeEnabled();
    const select = screen.getByRole('combobox', { name: 'Шаблон дуэли' });
    fireEvent.click(select);
    const unavailable = await screen.findByRole('option', { name: /Классика/ });
    expect(unavailable).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(unavailable);
    expect(select).toHaveTextContent('Экспресс');
    expect(screen.getByRole('button', { name: 'Вызвать игрока' })).toBeEnabled();
    expect(fetchMock.mock.calls.some(([input]) => String(input).includes('kinds=classic'))).toBe(false);
  });

  it('lets a challenger cancel an unanswered duel invite from the current duels list', async () => {
    const invitedMatch: AmateurDuelMatchState = {
      ...settledDuelMatch,
      status: 'invited',
      outcome: null,
      winner_user_id: null,
      settled_at: null,
      settled_reason: null,
      ready_expires_at: '2026-05-16T10:25:00.000Z',
      me: { ...settledDuelMatch.me, side: 'challenger', state: 'loadout_pending' },
      opponent: { ...settledDuelMatch.opponent, side: 'opponent', state: 'invited' },
    };
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingIdleState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/templates')) {
        return new Response(JSON.stringify({ templates: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/matches/match-1/cancel')) {
        return new Response(
          JSON.stringify({
            match: {
              ...invitedMatch,
              status: 'cancelled',
              settled_reason: 'cancelled_by_challenger',
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.includes('/duel/amateur/matches')) {
        return new Response(JSON.stringify({ matches: [invitedMatch] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/rating')) {
        return new Response(JSON.stringify({ season_key: '2026-05', rating: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ ...baseState, lifetime_total_goals: 1000 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=amateur&section=duels']);

    fireEvent.click(await screen.findByRole('button', { name: 'Отменить вызов Duel Opponent' }));

    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some(([input]) =>
          String(input).includes('/duel/amateur/matches/match-1/cancel'),
        ),
      ).toBe(true);
    });
  });

  it('shows the online opponent dot on an outgoing duel invite card', async () => {
    const invitedMatch: AmateurDuelMatchState = {
      ...settledDuelMatch,
      status: 'invited',
      outcome: null,
      winner_user_id: null,
      settled_at: null,
      settled_reason: null,
      ready_expires_at: new Date(Date.now() + 10 * 60_000).toISOString(),
      me: { ...settledDuelMatch.me, side: 'challenger', state: 'loadout_pending' },
      opponent: {
        ...settledDuelMatch.opponent,
        side: 'opponent',
        state: 'invited',
        last_seen_at: new Date(Date.now() - 30_000).toISOString(),
      },
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      const body = url.includes('/duel/amateur/matches')
        ? { matches: [invitedMatch] }
        : url.includes('/duel/amateur/templates')
          ? { templates: [] }
          : url.includes('/duel/amateur/rating')
            ? { season_key: '2026-05', rating: [] }
            : url.includes('/duel/training/state')
              ? trainingIdleState
              : { ...baseState, lifetime_total_goals: 1000 };
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=amateur&section=duels']);

    expect(await screen.findByLabelText('Duel Opponent в сети')).toBeInTheDocument();
  });

  it('keeps current duel status beside truncated long opponent names', async () => {
    const invitedMatch: AmateurDuelMatchState = {
      ...settledDuelMatch,
      status: 'invited',
      outcome: null,
      winner_user_id: null,
      settled_at: null,
      settled_reason: null,
      ready_expires_at: '2026-05-16T10:25:00.000Z',
      me: { ...settledDuelMatch.me, side: 'challenger', state: 'loadout_pending' },
      opponent: {
        ...settledDuelMatch.opponent,
        side: 'opponent',
        state: 'invited',
        display_name: 'Торквимада Очень Длинное Имя',
      },
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingIdleState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/templates')) {
        return new Response(JSON.stringify({ templates: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/matches')) {
        return new Response(JSON.stringify({ matches: [invitedMatch] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/rating')) {
        return new Response(JSON.stringify({ season_key: '2026-05', rating: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ ...baseState, lifetime_total_goals: 1000 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=amateur&section=duels']);

    const status = await screen.findByLabelText('Статус: Ждём ответ соперника');
    const opponentName = screen.getByText('Торквимада Очень Длинное Имя');
    expect(opponentName).toHaveStyle({
      overflow: 'hidden',
      textOverflow: 'ellipsis',
      whiteSpace: 'nowrap',
    });
    expect(status).toHaveClass('duel-card-status');
    expect(status.parentElement).toHaveClass('duel-card-heading');
    expect(status.parentElement).toContainElement(opponentName);
    const compare = screen.getByRole('button', { name: 'Сравнить составы' });
    expect(compare).toContainElement(opponentName);
    expect(status.previousElementSibling).toBe(compare.parentElement);
    expect(compare.parentElement).toHaveStyle({ minWidth: '0' });
    expect(designSystemCss).toMatch(
      /\.duel-card-details\s*\{[^}]*display:\s*grid;[^}]*justify-items:\s*start;/s,
    );
    expect(designSystemCss).toMatch(
      /\.duel-card-status\s*\{[^}]*max-width:\s*100%;/s,
    );
  });

  it('labels an outgoing duel detail as waiting from my perspective', async () => {
    const startsAt = new Date(Date.now() - 60_000).toISOString();
    const endsAt = new Date(Date.now() + 15 * 60_000).toISOString();
    const invitedMatch: AmateurDuelMatchState = {
      ...settledDuelMatch,
      status: 'invited',
      outcome: null,
      winner_user_id: null,
      settled_at: null,
      settled_reason: null,
      starts_at: startsAt,
      ends_at: endsAt,
      ready_expires_at: endsAt,
      server_now: startsAt,
      me: { ...settledDuelMatch.me, side: 'challenger', state: 'loadout_pending' },
      opponent: { ...settledDuelMatch.opponent, side: 'opponent', state: 'invited' },
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingIdleState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/matches/match-1')) {
        return new Response(JSON.stringify({ match: invitedMatch }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ ...baseState, lifetime_total_goals: 1000 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=amateur&match=match-1']);

    expect(await screen.findByLabelText('Статус соперника: ждём ответа')).toBeInTheDocument();
    expect(screen.queryByLabelText('Статус соперника: ждёт ответ')).not.toBeInTheDocument();
  });

  it('labels an incoming duel detail as the opponent waiting for my answer', async () => {
    const startsAt = new Date(Date.now() - 60_000).toISOString();
    const endsAt = new Date(Date.now() + 15 * 60_000).toISOString();
    const invitedMatch: AmateurDuelMatchState = {
      ...settledDuelMatch,
      status: 'invited',
      outcome: null,
      winner_user_id: null,
      settled_at: null,
      settled_reason: null,
      starts_at: startsAt,
      ends_at: endsAt,
      ready_expires_at: endsAt,
      server_now: startsAt,
      me: { ...settledDuelMatch.me, side: 'opponent', state: 'invited' },
      opponent: { ...settledDuelMatch.opponent, side: 'challenger', state: 'loadout_pending' },
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingIdleState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/matches/match-1')) {
        return new Response(JSON.stringify({ match: invitedMatch }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ ...baseState, lifetime_total_goals: 1000 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=amateur&match=match-1']);

    expect(await screen.findByLabelText('Статус соперника: ждёт ответ')).toBeInTheDocument();
    expect(screen.queryByLabelText('Статус соперника: ждём ответ')).not.toBeInTheDocument();
  });

  it('renders compact duel rating records with calendar-style month navigation', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingIdleState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/templates')) {
        return new Response(JSON.stringify({ templates: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/matches')) {
        return new Response(JSON.stringify({ matches: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/rating')) {
        return new Response(
          JSON.stringify({
            season_key: '2026-05',
            rating_visible: true,
            available_seasons: ['2026-05', '2026-04'],
            rating: [
              {
                user_id: 'u1',
                display_name: 'Tester',
                avatar_url: null,
                points: 3,
                wins: 1,
                draws: 0,
                losses: 0,
                goals_for: 4,
                goals_against: 2,
                matches_played: 1,
                active_duration_seconds: 180,
              },
              {
                user_id: 'u2',
                display_name: 'Duel Opponent',
                avatar_url: null,
                points: 0,
                wins: 0,
                draws: 0,
                losses: 1,
                goals_for: 2,
                goals_against: 4,
                matches_played: 1,
                active_duration_seconds: 180,
              },
            ],
            me_rank: 1,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ ...baseState, lifetime_total_goals: 1000 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=amateur&section=duels']);

    fireEvent.click(await screen.findByRole('tab', { name: 'Рейтинг' }));
    const myRow = await screen.findByRole('button', { name: 'Открыть профиль Tester' });
    expect(screen.getByText('Рейтинг', { selector: 'div' })).toHaveClass(
      'section-label',
      'duel-section-title',
    );
    expect(
      screen.queryByRole('combobox', { name: 'Месяц рейтинга дуэлей' }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Май 2026' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Предыдущий месяц рейтинга' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Следующий месяц рейтинга' })).toBeDisabled();
    const currentRow = myRow.closest('tr') as HTMLElement;
    expect(currentRow).toHaveClass('tournament-standing-table__current-user');
    const currentCells = within(currentRow).getAllByRole('cell');
    expect(currentCells[0]).toHaveTextContent('1');
    expect(currentCells.slice(2).map((cell) => cell.textContent)).toEqual([
      '1',
      '1',
      '0',
      '0',
      '3',
    ]);
    const ratingTableCard = myRow.closest('table')?.parentElement;
    expect(ratingTableCard).toHaveClass('glass', 'tournament-details__content');
    expect(ratingTableCard).not.toHaveClass('duel-rating-table-wrap');
    const ratingTable = myRow.closest('table');
    expect(ratingTable).toHaveClass('tournament-standing-table--duel-rating');
    const ratingCard = ratingTable?.closest('.duel-rating-table-card');
    expect(ratingCard).toContainElement(screen.getByRole('heading', { name: 'Май 2026' }));
    expect(
      within(ratingTable as HTMLElement)
        .getAllByRole('columnheader')
        .map((header) => header.textContent),
    ).toEqual(['М', 'Игрок', 'И', 'В', 'Н', 'П', 'О']);
  });

  it('renders an empty duel rating as plain copy without a nested state card', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingIdleState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/templates')) {
        return new Response(JSON.stringify({ templates: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/matches')) {
        return new Response(JSON.stringify({ matches: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/rating')) {
        return new Response(
          JSON.stringify({
            season_key: '2026-05',
            rating_visible: true,
            available_seasons: ['2026-05'],
            rating: [],
            me_rank: null,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ ...baseState, lifetime_total_goals: 1000 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=amateur&section=duels']);

    fireEvent.click(await screen.findByRole('tab', { name: 'Рейтинг' }));
    const emptyCopy = await screen.findByText('Рейтинг появится после первых завершённых дуэлей.');
    expect(emptyCopy).toHaveClass('duel-rating-empty');
    expect(emptyCopy).not.toHaveClass('duel-state-card', 'glass');
  });

  it('starts a daily period from the rink start button', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingIdleState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/daily/period/start')) {
        return new Response(
          JSON.stringify({
            ...baseState,
            state: 'period_active',
            current_period: 1,
            daily_seed: 'seed-abc',
            period_ends_at: new Date(Date.now() + 20 * 60 * 1000).toISOString(),
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify(baseState), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });
    renderWith();
    const rinkButton = await findArenaCta('Ежедневная игра: 1-й период доступен');
    fireEvent.click(rinkButton);
    expect(await screen.findByRole('button', { name: 'НАЧАТЬ' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'НАЧАТЬ' }));
    expect(await screen.findByRole('button', { name: 'БРОСОК' })).toBeInTheDocument();
    await waitFor(() => {
      const calls = fetchMock.mock.calls.map((c) => String(c[0]));
      expect(calls.some((u) => u.includes('/duel/daily/period/start'))).toBe(true);
    });
  });

  it('keeps classic duel next-period start enabled after previous period shot quota', async () => {
    const startedAt = new Date(Date.now() - 60_000).toISOString();
    const endsAt = new Date(Date.now() + 60 * 60_000).toISOString();
    const classicMatch: AmateurDuelMatchState = {
      ...settledDuelMatch,
      arena: { ...settledDuelMatch.arena, artwork_url: '/sprites/arena-ice-court-v2.webp' },
      status: 'active',
      duel_kind: 'classic',
      outcome: null,
      winner_user_id: null,
      settled_at: null,
      settled_reason: null,
      starts_at: startedAt,
      ends_at: endsAt,
      server_now: new Date().toISOString(),
      period_started_at: null,
      period_ends_at: null,
      break_ends_at: null,
      rules: {
        ...settledDuelMatch.rules,
        title: 'Классика',
        duelKind: 'classic',
        duelVariant: 'classic',
        totalPeriods: 3,
        shotsPerPeriod: 30,
        periodDurationMs: 20 * 60_000,
        breakDurationMs: 0,
        periodRules: [
          { periodNumber: 1, mode: 'quota', durationMs: 20 * 60_000, shotsLimit: 30 },
          { periodNumber: 2, mode: 'quota', durationMs: 20 * 60_000, shotsLimit: 30 },
          { periodNumber: 3, mode: 'quota', durationMs: 20 * 60_000, shotsLimit: 30 },
        ],
      },
      me: {
        ...settledDuelMatch.me,
        state: 'accepted',
        current_period: 1,
        shots_taken: 30,
        goals: 20,
        current_period_shots: 0,
        current_period_goals: 0,
      },
      opponent: {
        ...settledDuelMatch.opponent,
        state: 'accepted',
        current_period: 1,
        shots_taken: 30,
        goals: 18,
        current_period_shots: 0,
        current_period_goals: 0,
      },
      current_period_shots: 0,
      current_period_goals: 0,
    };
    const periodActiveMatch: AmateurDuelMatchState = {
      ...classicMatch,
      period_started_at: new Date().toISOString(),
      period_ends_at: new Date(Date.now() + 20 * 60_000).toISOString(),
      me: {
        ...classicMatch.me,
        state: 'period_active',
        current_period: 2,
        period_started_at: new Date().toISOString(),
      },
    };
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingIdleState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/matches/match-1/period/start')) {
        return new Response(JSON.stringify({ match: periodActiveMatch }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/matches/match-1')) {
        return new Response(JSON.stringify({ match: classicMatch }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ ...baseState, lifetime_total_goals: 1000 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=amateur&match=match-1&play=1']);

    const startButton = await screen.findByRole('button', { name: 'НАЧАТЬ' });
    expect(startButton).toBeEnabled();
    expect(document.querySelector('img[src="/sprites/amateur-central-half-c950229b0ea9.webp"]')).toBeTruthy();
    expect(document.querySelector('img[src="/sprites/training-court.webp"]')).toBeFalsy();
    expect(document.querySelector('img[src="/bonus-games/arenas/beach.webp"]')).toBeFalsy();
    expect(screen.getByLabelText('Игровое табло')).toBeInTheDocument();
    expect(document.querySelector('img[src="/sprites/duel-tableau.webp"]')).toBeFalsy();
    fireEvent.click(startButton);

    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some(([input]) =>
          String(input).includes('/duel/amateur/matches/match-1/period/start'),
        ),
      ).toBe(true);
    });
  });

  it('keeps the two-second duel poll alive while local shots update the match', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-19T12:00:00.000Z'));
    const activeMatch: AmateurDuelMatchState = {
      ...settledDuelMatch,
      status: 'active',
      duel_kind: 'classic',
      outcome: null,
      winner_user_id: null,
      settled_at: null,
      settled_reason: null,
      starts_at: '2026-09-19T11:59:00.000Z',
      ends_at: '2026-09-19T13:00:00.000Z',
      server_now: '2026-09-19T12:00:00.000Z',
      period_started_at: '2026-09-19T11:59:30.000Z',
      period_ends_at: '2026-09-19T12:19:30.000Z',
      break_ends_at: null,
      current_period_shots: 0,
      current_period_goals: 0,
      me: {
        ...settledDuelMatch.me,
        state: 'period_active',
        current_period: 1,
        current_period_shots: 0,
        current_period_goals: 0,
        shots_taken: 0,
        goals: 0,
      },
      opponent: {
        ...settledDuelMatch.opponent,
        state: 'period_active',
        current_period: 1,
        current_period_shots: 0,
        current_period_goals: 0,
        shots_taken: 0,
        goals: 0,
      },
    };
    let matchReads = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/duel/amateur/matches/match-1')) {
        matchReads += 1;
        return new Response(JSON.stringify({ match: activeMatch }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingIdleState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ ...baseState, lifetime_total_goals: 1000 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=amateur&match=match-1&play=1']);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(matchReads).toBe(1);

    for (let second = 0; second < 5; second += 1) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1_000);
        useAmateurDuelStore.getState().optimisticAddShot('miss');
      });
    }

    expect(matchReads).toBe(3);
  });

  it('refreshes an active duel immediately after tab return and reconnect', async () => {
    const now = new Date();
    const activeMatch: AmateurDuelMatchState = {
      ...settledDuelMatch,
      status: 'active',
      outcome: null,
      winner_user_id: null,
      settled_at: null,
      settled_reason: null,
      starts_at: new Date(now.getTime() - 60_000).toISOString(),
      ends_at: new Date(now.getTime() + 60 * 60_000).toISOString(),
      server_now: now.toISOString(),
      period_started_at: new Date(now.getTime() - 30_000).toISOString(),
      period_ends_at: new Date(now.getTime() + 20 * 60_000).toISOString(),
      me: { ...settledDuelMatch.me, state: 'period_active', current_period: 1 },
      opponent: { ...settledDuelMatch.opponent, state: 'period_active', current_period: 1 },
    };
    let matchReads = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/duel/amateur/matches/match-1')) {
        matchReads += 1;
        return new Response(JSON.stringify({ match: activeMatch }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingIdleState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ ...baseState, lifetime_total_goals: 1000 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'visible',
    });

    renderWith(['/?view=amateur&match=match-1&play=1']);
    await waitFor(() => expect(matchReads).toBe(1));

    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await Promise.resolve();
    });
    await waitFor(() => expect(matchReads).toBe(2));
    await act(async () => {
      window.dispatchEvent(new Event('online'));
      await Promise.resolve();
    });
    await waitFor(() => expect(matchReads).toBe(3));
  });

  it('uses the frozen home arena artwork for a tournament duel', async () => {
    const tournamentMatch: AmateurDuelMatchState = {
      ...settledDuelMatch,
      status: 'active',
      source: 'tournament',
      venue_role: 'home',
      outcome: null,
      winner_user_id: null,
      settled_at: null,
      settled_reason: null,
      starts_at: new Date(Date.now() - 60_000).toISOString(),
      ends_at: new Date(Date.now() + 60 * 60_000).toISOString(),
      server_now: new Date().toISOString(),
      me: {
        ...settledDuelMatch.me,
        state: 'accepted',
        current_period: 0,
      },
      opponent: {
        ...settledDuelMatch.opponent,
        state: 'accepted',
        current_period: 0,
      },
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingIdleState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/matches/match-1')) {
        return new Response(JSON.stringify({ match: tournamentMatch }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ ...baseState, lifetime_total_goals: 1000 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=amateur&match=match-1&play=1']);

    expect(await screen.findByRole('button', { name: 'НАЧАТЬ' })).toBeEnabled();
    expect(document.querySelector('img[src="/bonus-games/arenas/beach.webp"]')).toBeTruthy();
  });

  it('uses the playable standard arena background for a tournament duel', async () => {
    const tournamentMatch: AmateurDuelMatchState = {
      ...settledDuelMatch,
      status: 'active',
      source: 'tournament',
      venue_role: 'home',
      outcome: null,
      winner_user_id: null,
      settled_at: null,
      settled_reason: null,
      starts_at: new Date(Date.now() - 60_000).toISOString(),
      ends_at: new Date(Date.now() + 60 * 60_000).toISOString(),
      server_now: new Date().toISOString(),
      arena: {
        ...settledDuelMatch.arena,
        id: 'arena-default',
        slug: 'default',
        title: 'Стандартная арена',
        artwork_url: '/sprites/arena-ice-court-v2.webp',
        thumbnail_url: '/sprites/arena-ice-court-v2.webp',
      },
      me: {
        ...settledDuelMatch.me,
        state: 'accepted',
        current_period: 0,
      },
      opponent: {
        ...settledDuelMatch.opponent,
        state: 'accepted',
        current_period: 0,
      },
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingIdleState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/matches/match-1')) {
        return new Response(JSON.stringify({ match: tournamentMatch }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ ...baseState, lifetime_total_goals: 1000 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=amateur&match=match-1&play=1']);

    expect(await screen.findByRole('button', { name: 'НАЧАТЬ' })).toBeEnabled();
    expect(
      document.querySelector('img[src="/sprites/amateur-central-full-6b9cc1c314c7.webp"]'),
    ).toBeTruthy();
    expect(document.querySelector('img[src="/sprites/arena-ice-court-v2.webp"]')).toBeFalsy();
  });

  it('closes the tournament readiness explanation without confirming readiness', async () => {
    const tournamentMatch: AmateurDuelMatchState = {
      ...settledDuelMatch,
      status: 'ready_check',
      source: 'tournament',
      venue_role: 'home',
      outcome: null,
      winner_user_id: null,
      settled_at: null,
      settled_reason: null,
      starts_at: new Date(Date.now() - 60_000).toISOString(),
      ends_at: new Date(Date.now() + 60 * 60_000).toISOString(),
      ready_expires_at: new Date(Date.now() + 10 * 60_000).toISOString(),
      server_now: new Date().toISOString(),
      me: {
        ...settledDuelMatch.me,
        state: 'loadout_pending',
        current_period: 0,
      },
      opponent: {
        ...settledDuelMatch.opponent,
        state: 'loadout_pending',
        current_period: 0,
      },
    };
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingIdleState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/matches/match-1')) {
        return new Response(JSON.stringify({ match: tournamentMatch }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ ...baseState, lifetime_total_goals: 1000 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=amateur&match=match-1&play=1']);

    expect(await screen.findByRole('dialog', { name: 'Подтвердите участие' })).toBeInTheDocument();
    expect(
      screen.getByText('Нажмите «Готов» на льду, чтобы подтвердить участие в дуэли.'),
    ).toBeInTheDocument();
    expect(screen.getByText(/техническое поражение/i)).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Не показывать снова' })).not.toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Понятно' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Подтвердите участие' })).not.toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: 'ГОТОВ' })).toBeEnabled();
    expect(fetchMock.mock.calls.some(([input]) => String(input).includes('/ready'))).toBe(false);
  });

  it('does not auto-settle an expired duel preview or show an unsolicited toast for a beginner', async () => {
    useAuthStore.getState().updateUser({ competitionLevel: 'beginner' });
    const expiredMatch: AmateurDuelMatchState = {
      ...settledDuelMatch,
      id: 'match-expired',
      status: 'active',
      outcome: null,
      winner_user_id: null,
      settled_at: null,
      settled_reason: null,
      starts_at: new Date(Date.now() - 2 * 60 * 60_000).toISOString(),
      ends_at: new Date(Date.now() - 60_000).toISOString(),
      server_now: new Date().toISOString(),
      me: { ...settledDuelMatch.me, state: 'accepted', current_period: 0 },
      opponent: { ...settledDuelMatch.opponent, state: 'accepted', current_period: 0 },
    };
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/duel/amateur/matches/match-expired')) {
        if (init?.method === 'POST' && url.endsWith('/settle')) {
          return new Response(
            JSON.stringify({
              error: {
                code: 'amateur_level_required',
                message: 'internal access policy',
                details: { goalsRemaining: 184, unlockGoalsRequired: 300 },
              },
            }),
            { status: 403, headers: { 'content-type': 'application/json' } },
          );
        }
        return new Response(JSON.stringify({ match: expiredMatch }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/inventory/me')) {
        return new Response(
          JSON.stringify({
            balances: { tokens: 0, stars: 0, experience: 0 },
            equipped: { stickItemId: null, skatesItemId: null, nutritionItemId: null },
            items: { stick: [], skates: [], nutrition: [], recovery: [] },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingIdleState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({
          ...baseState,
          lifetime_total_goals: 116,
          amateur_unlock_goals_required: 300,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });

    renderWith(['/?view=amateur&match=match-expired&play=1']);

    expect(await screen.findByText('Duel Opponent')).toBeInTheDocument();
    await act(async () => {
      await Promise.resolve();
    });
    expect(
      fetchMock.mock.calls.some(
        ([input, init]) =>
          String(input).endsWith('/matches/match-expired/settle') && init?.method === 'POST',
      ),
    ).toBe(false);
    expect(useAmateurAccessToastStore.getState().toast).toBeNull();
  });

  it('keeps a direct duel visible to a beginner but guards the ready action', async () => {
    useAuthStore.getState().updateUser({ competitionLevel: 'beginner' });
    const readyCheck: AmateurDuelMatchState = {
      ...settledDuelMatch,
      status: 'ready_check',
      outcome: null,
      winner_user_id: null,
      settled_at: null,
      settled_reason: null,
      starts_at: new Date(Date.now() - 60_000).toISOString(),
      ends_at: new Date(Date.now() + 60 * 60_000).toISOString(),
      ready_expires_at: new Date(Date.now() + 10 * 60_000).toISOString(),
      server_now: new Date().toISOString(),
      me: { ...settledDuelMatch.me, state: 'loadout_pending', current_period: 0 },
      opponent: { ...settledDuelMatch.opponent, state: 'loadout_pending', current_period: 0 },
    };
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/duel/amateur/matches/match-1')) {
        return new Response(JSON.stringify({ match: readyCheck }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/inventory/me')) {
        return new Response(
          JSON.stringify({
            balances: { tokens: 0, stars: 0, experience: 0 },
            equipped: { stickItemId: null, skatesItemId: null, nutritionItemId: null },
            items: { stick: [], skates: [], nutrition: [] },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingIdleState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({
          ...baseState,
          lifetime_total_goals: 116,
          amateur_unlock_goals_required: 300,
        }),
        {
          status: init?.method === 'POST' ? 200 : 200,
          headers: { 'content-type': 'application/json' },
        },
      );
    });

    renderWith(['/?view=amateur&match=match-1&play=1']);
    fireEvent.click(await screen.findByRole('button', { name: 'ГОТОВ' }));

    expect(useAmateurAccessToastStore.getState().toast).toMatchObject({
      goalsRemaining: 184,
      unlockGoalsRequired: 300,
    });
    expect(
      fetchMock.mock.calls.some(
        ([input, init]) => String(input).includes('/ready') && init?.method === 'POST',
      ),
    ).toBe(false);
    act(() => cleanup());
  });

  it('keeps the tournament readiness explanation disabled after opting out', async () => {
    const tournamentMatch: AmateurDuelMatchState = {
      ...settledDuelMatch,
      status: 'ready_check',
      source: 'tournament',
      venue_role: 'home',
      outcome: null,
      winner_user_id: null,
      settled_at: null,
      settled_reason: null,
      starts_at: new Date(Date.now() - 60_000).toISOString(),
      ends_at: new Date(Date.now() + 60 * 60_000).toISOString(),
      ready_expires_at: new Date(Date.now() + 10 * 60_000).toISOString(),
      server_now: new Date().toISOString(),
      me: {
        ...settledDuelMatch.me,
        state: 'loadout_pending',
        current_period: 0,
      },
      opponent: {
        ...settledDuelMatch.opponent,
        state: 'loadout_pending',
        current_period: 0,
      },
    };
    let dismissed = false;
    let dismissRequests = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      const method = input instanceof Request ? input.method : (init?.method ?? 'GET');
      if (url.includes('/tournaments/t1/readiness-hint')) {
        if (method === 'POST') {
          dismissed = true;
          dismissRequests += 1;
          return new Response(
            JSON.stringify({ dismissed: true, dismissedAt: '2026-05-16T10:00:00.000Z' }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        return new Response(
          JSON.stringify({
            dismissed,
            dismissedAt: dismissed ? '2026-05-16T10:00:00.000Z' : null,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingIdleState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/matches/match-1')) {
        return new Response(JSON.stringify({ match: tournamentMatch }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ ...baseState, lifetime_total_goals: 1000 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    const route =
      '/?view=amateur&section=tournaments&tournament=t1&fixture=f1&match=match-1&play=1';
    const firstRender = renderWith([route]);

    const optOut = await screen.findByRole('checkbox', { name: 'Не показывать снова' });
    fireEvent.click(optOut);
    fireEvent.click(screen.getByRole('button', { name: 'Понятно' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Подтвердите участие' })).not.toBeInTheDocument();
    });
    expect(dismissRequests).toBe(1);
    expect(localStorage.getItem('hockey.tournamentReadinessExplanationDisabled')).toBeNull();
    firstRender.unmount();

    renderWith([route]);

    expect(await screen.findByRole('button', { name: 'ГОТОВ' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Подтвердите участие' })).not.toBeInTheDocument();
  });

  it('keeps tournament ready, loadout confirmation, and period start as separate reload-safe actions', async () => {
    const profileStick = {
      id: '00000000-0000-4000-8000-000000000101',
      kind: 'stick' as const,
      title: 'Профильная клюшка',
      description: '',
      imageUrl: null,
      currencyPrice: 0,
      chargesPerPurchase: 10,
      rarity: 'common' as const,
      powerScore: 10,
      duelPeriodCost: 0,
      resourceUnit: 'shot' as const,
      chargesAvailable: 10,
      chargesReserved: 0,
    };
    const seriesStick = {
      ...profileStick,
      id: '00000000-0000-4000-8000-000000000102',
      title: 'Турнирная клюшка',
      rarity: 'epic' as const,
      powerScore: 20,
    };
    const available = [profileStick, seriesStick].map((item) => ({
      ...item,
      itemId: item.id,
      instanceId: null,
      lowStockThreshold: 0,
    }));
    const readyCheck: AmateurDuelMatchState = {
      ...settledDuelMatch,
      rules: {
        ...settledDuelMatch.rules,
        tournamentLoadoutLifecycleVersion: 1,
      } as AmateurDuelMatchState['rules'] & { tournamentLoadoutLifecycleVersion: 1 },
      status: 'ready_check',
      source: 'tournament',
      outcome: null,
      winner_user_id: null,
      settled_at: null,
      settled_reason: null,
      starts_at: new Date(Date.now() - 60_000).toISOString(),
      ends_at: new Date(Date.now() + 60 * 60_000).toISOString(),
      ready_expires_at: new Date(Date.now() + 10 * 60_000).toISOString(),
      server_now: new Date().toISOString(),
      me: {
        ...settledDuelMatch.me,
        state: 'loadout_pending',
        current_period: 0,
        loadout: { items: [], powerScore: 0, powerCap: 100 },
        inventory_available: available,
        tournament_loadout_period: null,
        tournament_loadout_version: 0,
      },
      opponent: { ...settledDuelMatch.opponent, state: 'loadout_pending', current_period: 0 },
    };
    let duelState = readyCheck;
    const requestCounts = { ready: 0, loadout: 0, start: 0 };
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      const method = input instanceof Request ? input.method : (init?.method ?? 'GET');
      if (url.includes('/inventory/me')) {
        return new Response(
          JSON.stringify({
            balances: { tokens: 0, stars: 0, experience: 0 },
            equipped: {
              stickItemId: profileStick.id,
              skatesItemId: null,
              nutritionItemId: null,
            },
            items: { stick: [profileStick, seriesStick], skates: [], nutrition: [] },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.endsWith('/ready') && method === 'POST') {
        requestCounts.ready += 1;
        duelState = {
          ...duelState,
          status: 'active',
          match_seed: 'tournament-seed',
          me: {
            ...duelState.me,
            classic: classicTeam(
              { levels: [0, 100, 0], forms: [100, 100, 100], fatigue: 0 },
              { levels: [0, 0, 0], forms: [100, 100, 100], fatigue: 0 }, {},
            ),
            state: 'accepted',
            loadout: {
              items: [
                {
                  ...profileStick,
                  itemId: profileStick.id,
                  instanceId: null,
                  chargesReserved: 0,
                  resourceAvailable: 10,
                  lowStockThreshold: 0,
                },
              ],
              powerScore: 10,
              powerCap: 100,
            },
          },
          opponent: { ...duelState.opponent, state: 'accepted' },
        };
        return new Response(JSON.stringify({ match: duelState }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.endsWith('/tournament-loadout') && method === 'POST') {
        requestCounts.loadout += 1;
        duelState = {
          ...duelState,
          me: {
            ...duelState.me,
            tournament_loadout_period: 1,
            tournament_loadout_version: 1,
            loadout: {
              items: [
                {
                  ...seriesStick,
                  itemId: seriesStick.id,
                  instanceId: null,
                  chargesReserved: 0,
                  resourceAvailable: 10,
                  lowStockThreshold: 0,
                },
              ],
              powerScore: 20,
              powerCap: 100,
            },
          },
        };
        return new Response(JSON.stringify({ match: duelState }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.endsWith('/period/start') && method === 'POST') {
        requestCounts.start += 1;
        duelState = {
          ...duelState,
          period_started_at: new Date().toISOString(),
          me: { ...duelState.me, state: 'period_active', current_period: 1 },
        };
        return new Response(JSON.stringify({ match: duelState }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/matches/match-1')) {
        return new Response(JSON.stringify({ match: duelState }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingIdleState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ ...baseState, lifetime_total_goals: 1000 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    const firstRender = renderWith(['/?view=amateur&match=match-1&play=1']);
    fireEvent.click(await screen.findByRole('button', { name: 'Понятно' }));
    fireEvent.click(screen.getByRole('button', { name: /Клюшка: Профильная клюшка/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Турнирная клюшка/ }));
    expect(screen.getByRole('button', { name: /Клюшка: Турнирная клюшка/ })).toBeEnabled();
    const readyButton = await screen.findByRole('button', { name: 'ГОТОВ' });
    fireEvent.click(readyButton);
    fireEvent.click(readyButton);
    expect(await screen.findByRole('button', { name: 'НАЧАТЬ' })).toBeEnabled();
    await waitFor(() => expect(requestCounts.ready).toBe(1));
    expect(screen.getByRole('button', { name: /Клюшка: Турнирная клюшка/ })).toBeEnabled();
    const startButton = screen.getByRole('button', { name: 'НАЧАТЬ' });
    fireEvent.click(startButton);
    fireEvent.click(startButton);
    await waitFor(() => expect(requestCounts.loadout).toBe(1));
    await waitFor(() => expect(requestCounts.start).toBe(1));
    expect(await screen.findByRole('button', { name: 'БРОСОК' })).toBeInTheDocument();
    const loadoutCall = fetchMock.mock.calls.find(([input]) =>
      String(input).includes('/tournament-loadout'),
    );
    expect(String(loadoutCall?.[1]?.body)).toContain(seriesStick.id);
    duelState = {
      ...duelState,
      period_started_at: null,
      me: {
        ...duelState.me,
        state: 'accepted',
        current_period: 0,
        tournament_loadout_period: 1,
        tournament_loadout_version: 1,
      },
    };
    firstRender.unmount();

    const reloadRender = renderWith(['/?view=amateur&match=match-1&play=1']);
    expect(await screen.findByRole('button', { name: /Клюшка: Турнирная клюшка/ })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'НАЧАТЬ' }));
    await waitFor(() => expect(requestCounts.start).toBe(2));
    expect(await screen.findByRole('button', { name: 'БРОСОК' })).toBeInTheDocument();

    duelState = {
      ...duelState,
      period_started_at: null,
      me: {
        ...duelState.me,
        state: 'accepted',
        current_period: 0,
        tournament_loadout_period: null,
        tournament_loadout_version: 0,
      },
    };
    reloadRender.unmount();

    const previewRender = renderWith(['/?view=amateur&match=match-1&play=1']);
    expect(await screen.findByRole('button', { name: /Клюшка: Турнирная клюшка/ })).toBeEnabled();

    const loadoutRequestsBeforeLegacyStart = requestCounts.loadout;
    const startRequestsBeforeLegacyStart = requestCounts.start;
    duelState = {
      ...duelState,
      rules: settledDuelMatch.rules,
      period_started_at: null,
      me: {
        ...duelState.me,
        state: 'accepted',
        current_period: 0,
        tournament_loadout_period: null,
        tournament_loadout_version: 0,
      },
    };
    previewRender.unmount();

    renderWith(['/?view=amateur&match=match-1&play=1']);
    fireEvent.click(await screen.findByRole('button', { name: 'НАЧАТЬ' }));
    await waitFor(() => expect(requestCounts.start).toBe(startRequestsBeforeLegacyStart + 1));
    expect(requestCounts.loadout).toBe(loadoutRequestsBeforeLegacyStart);
  });

  it('builds live opponent progress for the amateur duel scoreboard', () => {
    const now = new Date();
    const activeMatch: AmateurDuelMatchState = {
      ...settledDuelMatch,
      status: 'active',
      duel_kind: 'classic',
      outcome: null,
      winner_user_id: null,
      settled_at: null,
      settled_reason: null,
      starts_at: new Date(now.getTime() - 10 * 60_000).toISOString(),
      ends_at: new Date(now.getTime() + 60 * 60_000).toISOString(),
      server_now: now.toISOString(),
      period_started_at: new Date(now.getTime() - 2 * 60_000).toISOString(),
      period_ends_at: new Date(now.getTime() + 18 * 60_000).toISOString(),
      rules: {
        ...settledDuelMatch.rules,
        title: 'Классика',
        duelKind: 'classic',
        duelVariant: 'classic',
        totalPeriods: 3,
        shotsPerPeriod: 30,
        periodDurationMs: 20 * 60_000,
        breakDurationMs: 5 * 60_000,
        periodRules: [
          { periodNumber: 1, mode: 'quota', durationMs: 20 * 60_000, shotsLimit: 30 },
          { periodNumber: 2, mode: 'quota', durationMs: 20 * 60_000, shotsLimit: 30 },
          { periodNumber: 3, mode: 'quota', durationMs: 20 * 60_000, shotsLimit: 30 },
        ],
      },
      me: {
        ...settledDuelMatch.me,
        state: 'period_active',
        current_period: 2,
        shots_taken: 42,
        goals: 20,
        current_period_shots: 12,
        current_period_goals: 5,
        period_started_at: new Date(now.getTime() - 2 * 60_000).toISOString(),
        period_ends_at: new Date(now.getTime() + 18 * 60_000).toISOString(),
      },
      opponent: {
        ...settledDuelMatch.opponent,
        state: 'period_active',
        current_period: 2,
        shots_taken: 37,
        goals: 19,
        current_period_shots: 7,
        current_period_goals: 4,
        period_started_at: new Date(now.getTime() - 90_000).toISOString(),
        period_ends_at: new Date(now.getTime() + 18 * 60_000 + 30_000).toISOString(),
      },
      current_period_shots: 12,
      current_period_goals: 5,
    };

    expect(duelScoreboardOpponent(activeMatch)).toMatchObject({
      goals: 19,
      shots: 37,
      shotsLabel: '37/60',
      time: 'играет 2/3',
      timeTone: 'active',
    });
  });

  it('shows the total duel score and opponent progress on the rink cube', async () => {
    const now = new Date();
    const activeMatch: AmateurDuelMatchState = {
      ...settledDuelMatch,
      status: 'active',
      duel_kind: 'classic',
      outcome: null,
      winner_user_id: null,
      settled_at: null,
      settled_reason: null,
      starts_at: new Date(now.getTime() - 10 * 60_000).toISOString(),
      ends_at: new Date(now.getTime() + 60 * 60_000).toISOString(),
      server_now: now.toISOString(),
      period_started_at: new Date(now.getTime() - 2 * 60_000).toISOString(),
      period_ends_at: new Date(now.getTime() + 18 * 60_000).toISOString(),
      rules: {
        ...settledDuelMatch.rules,
        title: 'Классика',
        duelKind: 'classic',
        duelVariant: 'classic',
        totalPeriods: 3,
        shotsPerPeriod: 30,
        periodDurationMs: 20 * 60_000,
        breakDurationMs: 5 * 60_000,
        periodRules: [
          { periodNumber: 1, mode: 'quota', durationMs: 20 * 60_000, shotsLimit: 30 },
          { periodNumber: 2, mode: 'quota', durationMs: 20 * 60_000, shotsLimit: 30 },
          { periodNumber: 3, mode: 'quota', durationMs: 20 * 60_000, shotsLimit: 30 },
        ],
      },
      me: {
        ...settledDuelMatch.me,
        state: 'period_active',
        current_period: 2,
        shots_taken: 42,
        goals: 20,
        current_period_shots: 12,
        current_period_goals: 5,
        period_started_at: new Date(now.getTime() - 2 * 60_000).toISOString(),
        period_ends_at: new Date(now.getTime() + 18 * 60_000).toISOString(),
      },
      opponent: {
        ...settledDuelMatch.opponent,
        state: 'period_active',
        current_period: 2,
        shots_taken: 37,
        goals: 19,
        current_period_shots: 7,
        current_period_goals: 4,
        period_started_at: new Date(now.getTime() - 90_000).toISOString(),
        period_ends_at: new Date(now.getTime() + 18 * 60_000 + 30_000).toISOString(),
      },
      current_period_shots: 12,
      current_period_goals: 5,
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingIdleState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/matches/match-1')) {
        return new Response(JSON.stringify({ match: activeMatch }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ ...baseState, lifetime_total_goals: 1000 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=amateur&match=match-1&play=1']);

    expect(await screen.findByText('СЧЁТ')).toBeInTheDocument();
    expect(screen.getByText('20:19')).toBeInTheDocument();
    expect(screen.getByLabelText('Игровое табло')).toHaveTextContent('БРОСКИ42/60');
    const scoreboardText = screen.getByLabelText('Игровое табло').textContent ?? '';
    expect(scoreboardText.indexOf('СЧЁТ')).toBeGreaterThan(scoreboardText.indexOf('ПЕРИОД'));
    expect(scoreboardText.indexOf('БРОСКИ')).toBeGreaterThan(scoreboardText.indexOf('СЧЁТ'));
    expect(scoreboardText.indexOf('ВРЕМЯ')).toBeGreaterThan(scoreboardText.indexOf('БРОСКИ'));
    const opponentLine = screen.getByLabelText('Соперник: Duel Opponent');
    expect(opponentLine).toHaveClass('game-scoreboard__status-line--active');
    expect(within(opponentLine).getByText('Duel Opponent')).toBeInTheDocument();
    expect(within(opponentLine).getByText('37/60 · ИГРАЕТ 2/3')).toBeInTheDocument();
  });

  it.each(['offered','resolved'] as const)('ignores stale duel fight state %s and keeps hockey playable', async status => {
    const now = Date.now();
    const activeMatch: AmateurDuelMatchState = {
      ...settledDuelMatch, status: 'active', outcome: null, winner_user_id: null, settled_at: null,
      settled_reason: null, earned_reward: null, server_now: new Date(now).toISOString(),
      period_started_at: new Date(now - 31000).toISOString(), period_ends_at: new Date(now + 180000).toISOString(),
      ends_at: new Date(now + 600000).toISOString(), fight_enabled: true, fight_paused_at: null,
      fight_availability: { allowed: false, reason: 'attempt_used', remainingMs: 0 },
      fight: { id: 'fight-1', status, initiator_user_id: settledDuelMatch.opponent.user_id,
        response_deadline_at: new Date(now + 3000).toISOString(), starts_at: null, engine_state: null, resolved_at: null, winner_user_id: null },
      me: { ...settledDuelMatch.me, state: 'period_active', current_period: 1 },
      opponent: { ...settledDuelMatch.opponent, state: 'period_active', current_period: 1 },
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      const payload = url.includes('/duel/amateur/matches/match-1') ? { match: activeMatch }
        : url.includes('/duel/training/state') ? trainingIdleState : { ...baseState, lifetime_total_goals: 1000 };
      return new Response(JSON.stringify(payload), { status: 200, headers: { 'content-type': 'application/json' } });
    });
    renderWith(['/?view=amateur&match=match-1&play=1']);
    await screen.findByRole('button', {name:'БРОСОК'});
    expect(screen.queryByRole('button',{name:'Принять драку'})).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog',{name:'Драка'})).not.toBeInTheDocument();
    expect(screen.getByRole('button',{name:'БРОСОК'})).not.toBeDisabled();
    expect(vi.mocked(fetch).mock.calls.some(([url])=>String(url).includes('/fight/'))).toBe(false);
  });

  it('shows five minutes to a technical forfeit after an intermission period is ready', () => {
    const now = Date.parse('2026-05-16T10:10:00.000Z');
    const activeMatch: AmateurDuelMatchState = {
      ...settledDuelMatch,
      status: 'active',
      outcome: null,
      winner_user_id: null,
      settled_at: null,
      settled_reason: null,
      ends_at: '2026-05-16T10:25:00.000Z',
      server_now: '2026-05-16T10:10:00.000Z',
      me: {
        ...settledDuelMatch.me,
        state: 'accepted',
        current_period: 1,
        ready_at: '2026-05-16T10:10:00.000Z',
      },
      opponent: {
        ...settledDuelMatch.opponent,
        state: 'completed',
        current_period: 2,
      },
    };

    expect(duelEventTiming(activeMatch, now)).toMatchObject({
      label: 'До технического поражения',
      value: '05:00',
    });
  });

  it('prioritizes my active break over the opponent period on the rink', () => {
    const now = Date.parse('2026-05-16T10:10:00.000Z');
    const activeMatch: AmateurDuelMatchState = {
      ...settledDuelMatch,
      status: 'active',
      outcome: null,
      winner_user_id: null,
      settled_at: null,
      settled_reason: null,
      server_now: '2026-05-16T10:10:00.000Z',
      break_ends_at: '2026-05-16T10:15:00.000Z',
      me: {
        ...settledDuelMatch.me,
        state: 'break_active',
        current_period: 1,
        break_ends_at: '2026-05-16T10:15:00.000Z',
      },
      opponent: {
        ...settledDuelMatch.opponent,
        state: 'period_active',
        current_period: 2,
        current_period_shots: 7,
      },
    };

    expect(arenaDuelCtaLabel(activeMatch, now)).toBe('Перерыв');
    expect(duelRinkPrimaryLabel(activeMatch, now)).toBe('Перерыв');
    expect(duelEventTiming(activeMatch, now)).toMatchObject({
      label: 'Перерыв',
      value: '05:00',
    });
  });

  it('shows the overall game deadline before the first period after both players are ready', () => {
    const now = Date.parse('2026-05-16T10:10:00.000Z');
    const activeMatch: AmateurDuelMatchState = {
      ...settledDuelMatch,
      status: 'active',
      outcome: null,
      winner_user_id: null,
      settled_at: null,
      settled_reason: null,
      ends_at: '2026-05-16T10:25:00.000Z',
      server_now: '2026-05-16T10:10:00.000Z',
      me: {
        ...settledDuelMatch.me,
        state: 'accepted',
        current_period: 0,
        ready_at: '2026-05-16T10:10:00.000Z',
      },
      opponent: {
        ...settledDuelMatch.opponent,
        state: 'accepted',
        current_period: 0,
        ready_at: '2026-05-16T10:10:00.000Z',
      },
    };

    expect(duelEventTiming(activeMatch, now)).toMatchObject({
      label: 'До конца игры',
      value: '15:00',
    });
  });

  it('says that the finished player is waiting for the opponent instead of threatening a loss', () => {
    const now = Date.parse('2026-05-16T10:10:00.000Z');
    const activeMatch: AmateurDuelMatchState = {
      ...settledDuelMatch,
      status: 'active',
      outcome: null,
      winner_user_id: null,
      settled_at: null,
      settled_reason: null,
      ends_at: '2026-05-16T10:25:00.000Z',
      server_now: '2026-05-16T10:10:00.000Z',
      me: {
        ...settledDuelMatch.me,
        state: 'completed',
        current_period: 2,
      },
      opponent: {
        ...settledDuelMatch.opponent,
        state: 'accepted',
        current_period: 1,
        ready_at: '2026-05-16T10:10:00.000Z',
      },
    };

    expect(duelEventTiming(activeMatch, now)).toMatchObject({
      label: 'Ждём завершения игры соперника',
      value: '05:00',
    });
  });

  it('shows player time instead of duplicating the score when no duel deadline is active', () => {
    const now = Date.parse('2026-05-16T10:10:00.000Z');
    const activeMatch: AmateurDuelMatchState = {
      ...settledDuelMatch,
      status: 'active',
      outcome: null,
      winner_user_id: null,
      settled_at: null,
      settled_reason: null,
      ends_at: '2026-05-16T10:05:00.000Z',
      server_now: '2026-05-16T10:10:00.000Z',
      me: {
        ...settledDuelMatch.me,
        state: 'completed',
        active_duration_ms: 180_000,
      },
      opponent: {
        ...settledDuelMatch.opponent,
        state: 'accepted',
      },
    };

    expect(duelEventTiming(activeMatch, now)).toMatchObject({
      label: 'Время',
      value: '03:00',
    });
  });

  it('shows a result modal for a settled amateur duel', async () => {
    const expressMatch: AmateurDuelMatchState = {
      ...settledDuelMatch,
      gainedUnits: [200,0,200,300,300,300],
      gainedLevels: [1/3,0,1/3,0.5,0.125,0.5],
      earned_reward: { stars: 5, experience: 5 },
      ...{fight_rewards: [{fight_id:'one',won:true,stars:1,experience:1},{fight_id:'two',won:false,stars:0,experience:1}]},
      me: {
        ...settledDuelMatch.me,
        inventory_report: [
          {
            periodNumber: 1,
            consumed: [
              {
                id: 'stick-1',
                kind: 'stick',
                title: 'Клюшка Профи',
                charges: 3,
                remainingReserved: 7,
              },
            ],
          },
        ],
      },
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingIdleState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/matches/match-1')) {
        return new Response(JSON.stringify({ match: expressMatch }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ ...baseState, lifetime_total_goals: 1000 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=amateur&match=match-1']);

    const dialog = await screen.findByRole('dialog', { name: 'Результат дуэли' });
    expect(dialog).toBeInTheDocument();
    // The rink has its own stacking context below the floating game and chat buttons.
    expect(dialog.parentElement).toBe(document.body);
    expect(within(dialog).getByLabelText('Прогресс вратаря')).toHaveTextContent('Защита+0,125');
    expect(within(dialog).getByLabelText('Прогресс хоккеиста')).toHaveTextContent('Сила+0,333');
    const fightResults = within(dialog).getAllByLabelText('Результат драки');
    expect(fightResults).toHaveLength(2);
    expect(fightResults[1]).toHaveTextContent('Драка: поражение');
    const fightResult = fightResults[0]!;
    expect(fightResult).toHaveTextContent('Драка: победа');
    expect(within(dialog).getByLabelText('Итог игры: Tester — Duel Opponent, 3:1')).toContainElement(fightResult);
    expect(within(fightResult).getByLabelText('Звёзды: 1')).toBeInTheDocument();
    expect(within(fightResult).getByLabelText('Опыт: 1')).toBeInTheDocument();
    expect(within(dialog).getByText('Победа')).toBeInTheDocument();
    expect(
      within(dialog).getByLabelText('Итог игры: Tester — Duel Opponent, 3:1'),
    ).toHaveTextContent('3:1');
    expect(within(dialog).getByText('Формат:')).toBeInTheDocument();
    expect(within(dialog).getByText('Экспресс')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Очки за дуэль: +3')).toHaveTextContent('+3');
    expect(within(dialog).getByLabelText('Звёзды: 5')).toHaveTextContent('5');
    expect(within(dialog).getByLabelText('Опыт: 5')).toHaveTextContent('5');
    const modalRewardRow = dialog.querySelector<HTMLElement>('.duel-result-card__points-rewards');
    expect(modalRewardRow).toContainElement(within(dialog).getByLabelText('Очки за дуэль: +3'));
    expect(modalRewardRow).toContainElement(within(dialog).getByLabelText('Звёзды: 5'));
    expect(modalRewardRow).toContainElement(within(dialog).getByLabelText('Опыт: 5'));
    expect(within(dialog).getByLabelText('Итог игры: Tester — Duel Opponent, 3:1'))
      .toContainElement(modalRewardRow);
    expect(modalRewardRow).toHaveTextContent('Формат: ЭкспрессОчки+3');
    expect(modalRewardRow).toHaveClass('duel-result-card__points-rewards--single-line');
    expect(modalRewardRow?.firstElementChild).toHaveTextContent('Формат: Экспресс');
    expect(modalRewardRow?.lastElementChild).toHaveClass('duel-result-card__reward-values');
    expect(within(dialog).queryByText('Звёзды за победу')).not.toBeInTheDocument();
    expect(within(dialog).queryByText('Соперник')).not.toBeInTheDocument();
    expect(within(dialog).queryByText('Начало')).not.toBeInTheDocument();
    expect(within(dialog).getByText('+3')).toBeInTheDocument();
    expect(within(dialog).queryByText('Периоды')).not.toBeInTheDocument();
    expect(within(dialog).queryByText('Общий расход инвентаря')).not.toBeInTheDocument();
    const gameDetails = within(dialog).getByRole('button', {
      name: /Результаты игры.*3:1/,
    });
    expect(gameDetails).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(gameDetails);
    expect(gameDetails).toHaveAttribute('aria-expanded', 'true');
    expect(within(dialog).getByText('25%')).toBeInTheDocument();
    expect(within(dialog).getByText('10%')).toBeInTheDocument();
    expect(within(dialog).getByText('Расход за игру')).toBeInTheDocument();
    const gameInventory = within(dialog).getByLabelText('Результаты игры: расход инвентаря');
    expect(gameInventory).toHaveTextContent('Клюшка Профи');
    expect(gameInventory).toHaveTextContent('3 броска');
    fireEvent.click(dialog);
    expect(screen.getByRole('dialog', { name: 'Результат дуэли' })).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Понятно' }));
    expect(screen.queryByRole('dialog', { name: 'Результат дуэли' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('location')).toHaveTextContent('/?view=amateur&section=duels');
    expect(refreshAfterGameExit).toHaveBeenCalledTimes(1);
  });

  it('shows the completed draw when the tournament already returns its pending replay', async () => {
    const match = {
      ...settledDuelMatch, source: 'tournament', outcome: 'draw', winner_user_id: null,
      opponent: { ...settledDuelMatch.opponent, goals: settledDuelMatch.me.goals },
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async input => {
      const url = String(input);
      const data = url.includes('/matches/') ? { match } :
        url.includes('/fixtures/f1/attempt') ? {
          attempt: { number: 2, kind: 'replay', status: 'pending', duelMatchId: null },
          series: null, tournament: { status: 'regular', winnerUserId: null }, nextGame: null,
        } : { ...baseState, dismissed: true };
      return new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json' } });
    });
    renderWith(['/?view=amateur&section=tournaments&tournament=t1&fixture=f1&match=match-1&play=1']);
    const dialog = await screen.findByRole('dialog', { name: 'Результат дуэли' });
    expect(within(dialog).getByText('Ничья')).toBeInTheDocument();
    expect(within(dialog).getByText('Назначена переигровка')).toBeInTheDocument();
  });

  it('waits for the authoritative tournament result before opening the result modal', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-09-05T14:00:00Z'));
    const tournamentMatch: AmateurDuelMatchState = {
      ...settledDuelMatch,
      source: 'tournament',
    };
    let resolveAttempt!: (response: Response) => void;
    const delayedAttempt = new Promise<Response>((resolve) => {
      resolveAttempt = resolve;
    });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingIdleState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/matches/match-1')) {
        return new Response(JSON.stringify({ match: tournamentMatch }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/tournaments/t1/fixtures/f1/attempt')) return delayedAttempt;
      if (url.includes('/tournaments/t1/readiness-hint')) {
        return new Response(JSON.stringify({ dismissed: true, dismissedAt: null }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ ...baseState, lifetime_total_goals: 1000 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith([
      '/?view=amateur&section=tournaments&tournament=t1&fixture=f1&match=match-1&play=1',
    ]);

    await screen.findByText('СЧЁТ');
    expect(screen.queryByRole('dialog', { name: 'Результат дуэли' })).not.toBeInTheDocument();

    resolveAttempt(
      new Response(
        JSON.stringify({
          attempt: {
            id: 'attempt-1',
            number: 2,
            kind: 'initial',
            status: 'settled',
            scheduledStart: tournamentMatch.starts_at,
            readinessExpiresAt: tournamentMatch.starts_at,
            hardDeadlineAt: tournamentMatch.ends_at,
            myReady: true,
            opponentReady: true,
            duelMatchId: tournamentMatch.id,
            result: null,
            incidentType: null,
          },
          opponentProgress: null,
          series: {
            id: 'series-1',
            kind: 'championship',
            winsRequired: 3,
            myWins: 2,
            opponentWins: 0,
            higherSeedWins: 2,
            lowerSeedWins: 0,
            higherSeedUserId: 'u1',
            lowerSeedUserId: 'u2',
            status: 'active',
            winnerUserId: null,
          },
          tournament: { status: 'playoff', winnerUserId: null },
          nextGame: {
            fixtureId: 'f2',
            breakEndsAt: new Date(Date.now() + 5 * 60_000).toISOString(),
            available: false,
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );

    const dialog = await screen.findByRole('dialog', { name: 'Результат дуэли' });
    expect(within(dialog).getByLabelText('Счёт в серии 2:0')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('До следующей игры')).toHaveClass(
      'tournament-duel-result__countdown-value',
    );
  });

  it('shows a tournament series result without league points and counts down the break', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-09-05T14:00:00Z'));
    const tournamentMatch: AmateurDuelMatchState = {
      ...settledDuelMatch,
      source: 'tournament',
      rules: { ...settledDuelMatch.rules, totalPeriods: 2 },
      winner_user_id: 'u2',
      outcome: 'opponent_win',
      me: { ...settledDuelMatch.me, goals: 1, result_points: 0 },
      opponent: { ...settledDuelMatch.opponent, goals: 2, result_points: 0 },
    };
    const breakEndsAt = new Date(Date.now() + 4 * 60_000).toISOString();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingIdleState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/matches/match-1')) {
        return new Response(JSON.stringify({ match: tournamentMatch }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/tournaments/t1/fixtures/f1/attempt')) {
        return new Response(
          JSON.stringify({
            attempt: {
              id: 'attempt-1',
              number: 1,
              kind: 'initial',
              status: 'settled',
              scheduledStart: tournamentMatch.starts_at,
              readinessExpiresAt: tournamentMatch.starts_at,
              hardDeadlineAt: tournamentMatch.ends_at,
              myReady: true,
              opponentReady: true,
              duelMatchId: tournamentMatch.id,
              result: {
                outcome: 'opponent_win',
                winnerUserId: 'u2',
                myScore: 1,
                opponentScore: 2,
                myAccuracy: 25,
                opponentAccuracy: 50,
                myActiveTimeMs: 180000,
                opponentActiveTimeMs: 180000,
              },
              incidentType: null,
            },
            opponentProgress: null,
            series: {
              id: 'series-1',
              kind: 'third_place',
              winsRequired: 2,
              myWins: 1,
              opponentWins: 2,
              higherSeedWins: 2,
              lowerSeedWins: 1,
              higherSeedUserId: 'u2',
              lowerSeedUserId: 'u1',
              higherSeed: 7,
              lowerSeed: 4,
              status: 'completed',
              winnerUserId: 'u2',
            },
            tournament: { status: 'playoff', winnerUserId: null },
            nextGame: { fixtureId: 'f2', breakEndsAt, available: false },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ ...baseState, lifetime_total_goals: 1000 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith([
      '/?view=amateur&section=tournaments&tournament=t1&fixture=f1&match=match-1&play=1',
    ]);

    const dialog = await screen.findByRole('dialog', { name: 'Результат дуэли' });
    const resultHeading = within(dialog).getByRole('heading', {
      name: 'Вы проиграли матч за 3-е место',
    });
    expect(resultHeading.getAttribute('style')).toContain('white-space: nowrap');
    expect(resultHeading.getAttribute('style')).toContain('font-size: 19px');
    const gameScore = within(dialog).getByLabelText('Итог игры: Tester — Duel Opponent, 1:2');
    expect(gameScore).toHaveTextContent('Tester');
    expect(gameScore).toHaveTextContent('Duel Opponent');
    expect(gameScore).toHaveTextContent('1:2');
    expect(within(gameScore).getByLabelText('Посев Tester: 4')).toBeInTheDocument();
    expect(within(gameScore).getByLabelText('Посев Duel Opponent: 7')).toBeInTheDocument();
    expect(within(dialog).getByText('Счёт в серии:')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Счёт в серии 1:2')).toHaveTextContent('1:2');
    expect(
      within(dialog).getByRole('img', { name: 'Поражение в матче за третье место' }),
    ).toHaveAttribute('src', '/tournament-results/series-loss.webp');
    expect(within(dialog).getByText('Формат:')).toBeInTheDocument();
    expect(within(dialog).getByText('Экспресс')).toBeInTheDocument();
    expect(gameScore).toContainElement(within(dialog).getByText('Формат:'));
    expect(gameScore).toContainElement(within(dialog).getByLabelText('Счёт в серии 1:2'));
    expect(within(dialog).queryByText('Соперник')).not.toBeInTheDocument();
    expect(within(dialog).queryByText('Начало')).not.toBeInTheDocument();
    expect(within(dialog).queryByText('Очки')).not.toBeInTheDocument();
    expect(within(dialog).getByText('Следующая игра через:')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('До следующей игры')).toHaveTextContent(/0[34]:\d{2}/);
    const scrollRegion = dialog.querySelector('.duel-result-card__scroll');
    const footer = dialog.querySelector('.duel-result-card__footer');
    const periods = dialog.querySelector('.duel-result-card__periods');
    expect(scrollRegion).toHaveStyle({ overflowY: 'auto' });
    expect(periods).toHaveStyle({ overflow: 'visible' });
    expect(periods).not.toHaveStyle({ maxHeight: 'min(38dvh, 330px)' });
    expect(footer).toContainElement(within(dialog).getByRole('button', { name: 'Понятно' }));
    expect(scrollRegion).not.toContainElement(
      within(dialog).getByRole('button', { name: 'Понятно' }),
    );
  });

  it('opens the next tournament game when its readiness window becomes available', async () => {
    const tournamentResult: AmateurDuelMatchState = {
      ...settledDuelMatch,
      source: 'tournament',
    };
    const nextReady: AmateurDuelMatchState = {
      ...settledDuelMatch,
      id: 'match-2',
      source: 'tournament',
      status: 'ready_check',
      outcome: null,
      winner_user_id: null,
      settled_at: null,
      settled_reason: null,
      starts_at: new Date(Date.now() - 60_000).toISOString(),
      ends_at: new Date(Date.now() + 60 * 60_000).toISOString(),
      ready_expires_at: new Date(Date.now() + 10 * 60_000).toISOString(),
      me: { ...settledDuelMatch.me, state: 'loadout_pending', current_period: 0 },
      opponent: { ...settledDuelMatch.opponent, state: 'loadout_pending', current_period: 0 },
    };
    let openedNext = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      const method = input instanceof Request ? input.method : (init?.method ?? 'GET');
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingIdleState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/matches/match-2')) {
        return new Response(JSON.stringify({ match: nextReady }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/matches/match-1')) {
        return new Response(JSON.stringify({ match: tournamentResult }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/tournaments/t1/fixtures/f1/attempt')) {
        return new Response(
          JSON.stringify({
            attempt: {
              id: 'attempt-1',
              number: 1,
              kind: 'initial',
              status: 'settled',
              scheduledStart: tournamentResult.starts_at,
              readinessExpiresAt: tournamentResult.starts_at,
              hardDeadlineAt: tournamentResult.ends_at,
              myReady: true,
              opponentReady: true,
              duelMatchId: tournamentResult.id,
              result: null,
              incidentType: null,
            },
            opponentProgress: null,
            series: {
              id: 'series-1',
              kind: 'championship',
              winsRequired: 2,
              myWins: 1,
              opponentWins: 1,
              higherSeedWins: 1,
              lowerSeedWins: 1,
              higherSeedUserId: 'u1',
              lowerSeedUserId: 'u2',
              status: 'active',
              winnerUserId: null,
            },
            tournament: { status: 'playoff', winnerUserId: null },
            nextGame: {
              fixtureId: 'f2',
              breakEndsAt: new Date(Date.now() - 1_000).toISOString(),
              available: true,
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.includes('/tournaments/t1/fixtures/f2/segments/open') && method === 'POST') {
        openedNext += 1;
        return new Response(
          JSON.stringify({
            fixtureId: 'f2',
            segmentId: 'segment-2',
            duelMatchId: 'match-2',
            kind: 'initial',
            sequenceNumber: 1,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.includes('/tournaments/t1/readiness-hint')) {
        return new Response(
          JSON.stringify({ dismissed: true, dismissedAt: '2026-05-16T10:00:00.000Z' }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ ...baseState, lifetime_total_goals: 1000 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith([
      '/?view=amateur&section=tournaments&tournament=t1&fixture=f1&match=match-1&play=1',
    ]);

    const dialog = await screen.findByRole('dialog', { name: 'Результат дуэли' });
    expect(within(dialog).getByLabelText('Счёт в серии 1:1')).toHaveTextContent('1:1');
    fireEvent.click(within(dialog).getByRole('button', { name: 'К следующей игре' }));

    await waitFor(() => expect(openedNext).toBe(1));
    expect(await screen.findByRole('button', { name: 'ГОТОВ' })).toBeEnabled();
    await waitFor(() => {
      expect(screen.getByLabelText('location')).toHaveTextContent('fixture=f2');
      expect(screen.getByLabelText('location')).toHaveTextContent('match=match-2');
    });
  });

  it('refreshes onboarding once when leaving a settled direct duel result', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingIdleState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/matches/match-1')) {
        return new Response(JSON.stringify({ match: settledDuelMatch }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ ...baseState, lifetime_total_goals: 1000 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });
    renderWith(['/?view=amateur&match=match-1&play=1']);

    const dialog = await screen.findByRole('dialog', { name: 'Результат дуэли' });
    const exit = within(dialog).getByRole('button', { name: 'Понятно' });
    fireEvent.click(exit);
    fireEvent.click(exit);

    expect(screen.getByLabelText('location')).toHaveTextContent('/sections?home=1');
    expect(refreshAfterGameExit).toHaveBeenCalledTimes(1);
  });

  it('explains a tied-goals duel result with the time tiebreaker', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const timeWinMatch: AmateurDuelMatchState = {
      ...settledDuelMatch,
      duel_kind: 'classic',
      rules: {
        ...settledDuelMatch.rules,
        title: 'Классика',
        duelKind: 'classic',
        duelVariant: 'classic',
        periodRules: [
          { periodNumber: 1, mode: 'quota', durationMs: 1200000, shotsLimit: 30 },
          { periodNumber: 2, mode: 'quota', durationMs: 1200000, shotsLimit: 90 },
        ],
      },
      me: {
        ...settledDuelMatch.me,
        goals: 91,
        active_duration_ms: 274000,
        result_points: 3,
      },
      opponent: {
        ...settledDuelMatch.opponent,
        goals: 91,
        active_duration_ms: 296000,
        result_points: 0,
      },
      recent_periods: [
        {
          period_number: 1,
          shots_taken: 30,
          goals: 25,
          duration_ms: 94000,
          closed_reason: 'quota',
          ended_at: '2026-05-16T10:01:34.000Z',
        },
        {
          period_number: 2,
          shots_taken: 76,
          goals: 66,
          duration_ms: 180000,
          closed_reason: 'quota',
          ended_at: '2026-05-16T10:04:34.000Z',
        },
      ],
      opponent_recent_periods: [
        {
          period_number: 1,
          shots_taken: 30,
          goals: 28,
          duration_ms: 116000,
          closed_reason: 'quota',
          ended_at: '2026-05-16T10:01:56.000Z',
        },
        {
          period_number: 2,
          shots_taken: 86,
          goals: 63,
          duration_ms: 180000,
          closed_reason: 'quota',
          ended_at: '2026-05-16T10:04:56.000Z',
        },
      ],
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingIdleState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/matches/match-1')) {
        return new Response(JSON.stringify({ match: timeWinMatch }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ ...baseState, lifetime_total_goals: 1000 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=amateur&match=match-1']);

    const dialog = await screen.findByRole('dialog', { name: 'Результат дуэли' });
    expect(within(dialog).getByText('Победа')).toBeInTheDocument();
    expect(within(dialog).getByText('91:91')).toBeInTheDocument();
    expect(within(dialog).getByText('Решило время')).toBeInTheDocument();
    expect(within(dialog).getByText('04:34 / 04:56')).toBeInTheDocument();
    expect(within(dialog).getByText('Вы быстрее на 22 сек')).toBeInTheDocument();
    expect(
      consoleError.mock.calls.some(([message]) =>
        String(message).includes('Encountered two children with the same key'),
      ),
    ).toBe(false);
  });

  it('explains an express tied-goals result with the accuracy tiebreaker', async () => {
    const accuracyLossMatch: AmateurDuelMatchState = {
      ...settledDuelMatch,
      winner_user_id: 'u2',
      outcome: 'opponent_win',
      me: {
        ...settledDuelMatch.me,
        shots_taken: 80,
        goals: 40,
        accuracy: 50,
        active_duration_ms: 180000,
        result_points: 0,
      },
      opponent: {
        ...settledDuelMatch.opponent,
        shots_taken: 50,
        goals: 40,
        accuracy: 80,
        active_duration_ms: 180000,
        result_points: 3,
      },
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingIdleState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/matches/match-1')) {
        return new Response(JSON.stringify({ match: accuracyLossMatch }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ ...baseState, lifetime_total_goals: 1000 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=amateur&match=match-1']);

    const dialog = await screen.findByRole('dialog', { name: 'Результат дуэли' });
    expect(within(dialog).getByText('Поражение')).toBeInTheDocument();
    expect(within(dialog).getByText('40:40')).toBeInTheDocument();
    expect(within(dialog).getByText('Решил процент')).toBeInTheDocument();
    expect(within(dialog).getByText('50% / 80%')).toBeInTheDocument();
    expect(within(dialog).getByText('Поражение из-за процента соперника')).toBeInTheDocument();
  });

  it('polls an unfinished amateur duel and shows result when it settles', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    fetchMock.mockReset();
    let matchFetches = 0;
    fetchMock.mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes('/duel/training/state')) {
        return new Response(JSON.stringify(trainingIdleState), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/duel/amateur/matches/match-1')) {
        matchFetches += 1;
        const waitingMatch: AmateurDuelMatchState = {
          ...settledDuelMatch,
          status: 'active',
          outcome: null,
          winner_user_id: null,
          settled_at: null,
          settled_reason: null,
          me: { ...settledDuelMatch.me, state: 'completed' },
          opponent: { ...settledDuelMatch.opponent, state: 'accepted', goals: 0, shots_taken: 0 },
        };
        return new Response(
          JSON.stringify({ match: matchFetches >= 2 ? settledDuelMatch : waitingMatch }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ ...baseState, lifetime_total_goals: 1000 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWith(['/?view=amateur&match=match-1']);

    try {
      expect((await screen.findAllByText('Ждём завершения игры соперника')).length).toBeGreaterThan(0);
      await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
      await waitFor(() => {
        expect(matchFetches).toBeGreaterThanOrEqual(2);
      });
      expect(await screen.findByRole('dialog', { name: 'Результат дуэли' })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('duel ready rink presence', () => {
  it('does not apply live backdrop blur over the animated duel rink', () => {
    expect(DUEL_INVENTORY_ICON_GLASS_STYLE).not.toHaveProperty('backdropFilter');
    expect(DUEL_INVENTORY_ICON_GLASS_STYLE).not.toHaveProperty('WebkitBackdropFilter');
  });

  it('keeps the opponent goalie present after the opponent has started a period', () => {
    expect(isDuelReadyPresenceState('ready')).toBe(true);
    expect(isDuelReadyPresenceState('accepted')).toBe(true);
    expect(isDuelReadyPresenceState('period_active')).toBe(true);
  });

  it('shows the opponent goalie on active duel start screens regardless of opponent state', () => {
    const activeStartMatch: AmateurDuelMatchState = {
      ...settledDuelMatch,
      status: 'active',
      outcome: null,
      winner_user_id: null,
      settled_at: null,
      settled_reason: null,
      me: { ...settledDuelMatch.me, state: 'accepted' },
      opponent: { ...settledDuelMatch.opponent, state: 'forfeit' },
    };

    expect(duelRinkReadyPresenceForMatch(activeStartMatch)).toEqual({
      playerReady: true,
      goalieReady: true,
    });
  });

  it('still uses opponent readiness before the duel starts', () => {
    const preStartMatch: AmateurDuelMatchState = {
      ...settledDuelMatch,
      status: 'ready_check',
      outcome: null,
      winner_user_id: null,
      settled_at: null,
      settled_reason: null,
      me: { ...settledDuelMatch.me, state: 'ready' },
      opponent: { ...settledDuelMatch.opponent, state: 'loadout_pending' },
    };

    expect(duelRinkReadyPresenceForMatch(preStartMatch)).toEqual({
      playerReady: true,
      goalieReady: false,
    });
  });
});


describe('duel pending period expiry presentation', () => {
  it.each(['classic','express_plus'] as const)('keeps %s intermediate expiry on a break', (duelKind) => {
    const now=Date.parse('2026-05-16T10:10:00.000Z');
    const match:AmateurDuelMatchState={...settledDuelMatch,status:'active',server_now:new Date(now).toISOString(),
      rules:{...settledDuelMatch.rules,duelKind,totalPeriods:duelKind==='classic'?3:2,breakDurationMs:300000},
      me:{...settledDuelMatch.me,state:'period_active',current_period:1},
      opponent:{...settledDuelMatch.opponent,state:'period_active',current_period:1}};
    const pending=duelExpiredPeriodPresentation(match,now);
    expect(duelRinkPrimaryLabel(pending,now)).toBe('Перерыв');
    expect(duelEventTiming(pending,now)).toMatchObject({label:'Перерыв',value:'05:00'});
    expect(pending.me.goals).toBe(match.me.goals);
    expect(pending.opponent).toBe(match.opponent);
    expect(match.me.state).toBe('period_active');
  });
  it.each(['express','express_plus','classic'] as const)('keeps %s final expiry waiting for its opponent', (duelKind) => {
    const now=Date.parse('2026-05-16T10:10:00.000Z');
    const totalPeriods=duelKind==='classic'?3:duelKind==='express_plus'?2:1;
    const match:AmateurDuelMatchState={...settledDuelMatch,status:'active',server_now:new Date(now).toISOString(),
      rules:{...settledDuelMatch.rules,duelKind,totalPeriods},
      me:{...settledDuelMatch.me,state:'period_active',current_period:totalPeriods},
      opponent:{...settledDuelMatch.opponent,state:'period_active',current_period:totalPeriods}};
    expect(duelRinkPrimaryLabel(duelExpiredPeriodPresentation(match,now),now)).toBe('Ждём соперника');
  });
});


describe('city game hub presentation',()=>{
 it('uses the real daily scoreboard and actions without rendering the arena artwork',async()=>{
  useDailyStore.setState({data:{...baseState,state:'closed'}});
  const open=vi.fn();
  render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><MemoryRouter><GameHub presentation="city" onOpenDailyPlay={open} onOpenTraining={()=>{}} onOpenTrainingPlay={()=>{}} onOpenAmateurMatch={()=>{}}/></MemoryRouter></QueryClientProvider>);
  expect(screen.getByRole('region',{name:'Мои игры'})).toHaveTextContent('Завершена');
  expect(document.querySelector('.arena-video-cube__cube')).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Развернуть игры'}));
  expect(screen.getByLabelText(/Завершена. До обновления/)).toBeVisible();
  fireEvent.click(screen.getByRole('button',{name:'На лёд'}));await waitFor(()=>expect(open).toHaveBeenCalledOnce());
 });
});


describe('floating game hub presentation',()=>{
 it('includes a saved bar party in the floating monitor and returns to it',async()=>{
  useDailyStore.setState({data:baseState,inFlight:true});
  useTrainingSessionStore.setState({data:trainingIdleState,inFlight:true});
  const enter=vi.fn();
  render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><MemoryRouter initialEntries={['/bar']}><div className="app-shell"><GameHub presentation="floating" extraEntries={[{id:'bar-party',kind:'bar',dockState:'active',inProgress:true,attention:true,eyebrow:'Игры бара',title:'Бильярд',subtitle:'Партия продолжается',meta:'',ctaLabel:'Вернуться',onEnter:enter}]} onOpenDailyPlay={()=>{}} onOpenTraining={()=>{}} onOpenTrainingPlay={()=>{}} onOpenAmateurMatch={()=>{}}/></div></MemoryRouter></QueryClientProvider>);
  expect(document.querySelector('.floating-shortcut__badge--pulse')).not.toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Открыть игры'}));
  expect(screen.getByRole('article',{name:'Игры бара: Бильярд'})).toBeVisible();
  fireEvent.click(screen.getByRole('button',{name:'Вернуться'}));expect(enter).toHaveBeenCalledOnce();
 });

 it('keeps active gameplay snapshots intact while its menu remains available',async()=>{
  useDailyStore.setState({data:{...baseState,state:'period_active',period_ends_at:new Date(Date.now()-1000).toISOString()},inFlight:true});
  useTrainingSessionStore.setState({data:trainingIdleState,inFlight:true});
  const refresh=vi.spyOn(useDailyStore.getState(),'refresh');
  const trainingRefresh=vi.spyOn(useTrainingSessionStore.getState(),'refresh');
  render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><MemoryRouter initialEntries={['/?view=daily&play=1']}><div className="app-shell"><GameHub presentation="floating" onOpenDailyPlay={()=>{}} onOpenTraining={()=>{}} onOpenTrainingPlay={()=>{}} onOpenAmateurMatch={()=>{}}/></div></MemoryRouter></QueryClientProvider>);
  expect(screen.getByRole('button',{name:'Открыть игры'})).toHaveClass('floating-shortcut--playing');
  fireEvent.click(screen.getByRole('button',{name:'Открыть игры'}));
  await waitFor(()=>expect(screen.getByRole('dialog',{name:'Игры'})).toBeVisible());
  expect(refresh).not.toHaveBeenCalled();
  expect(trainingRefresh).not.toHaveBeenCalled();
 });
});

describe('training availability after daily completion',()=>{
 it('revalidates a cached training snapshot when entering the training rink',async()=>{
  useDailyStore.setState({data:{...baseState,state:'closed'}});
  useTrainingSessionStore.setState({data:{...trainingIdleState,gameplay_lock:{blocked:true,reason:'active_daily',ends_at:null,tournament_starts_at:null}}});
  const refresh=vi.spyOn(useTrainingSessionStore.getState(),'refresh').mockImplementation(async()=>{
   useTrainingSessionStore.setState({data:{...trainingIdleState,gameplay_lock:null}});
  });
  renderWith(['/?view=training&play=1']);
  await waitFor(()=>expect(refresh).toHaveBeenCalled());
  expect(useTrainingSessionStore.getState().data?.gameplay_lock).toBeNull();
 });
 it('refreshes a cached daily lock when the daily game closes in the floating hub',async()=>{
  useDailyStore.setState({data:{...baseState,state:'period_active'},inFlight:true});
  useTrainingSessionStore.setState({data:{...trainingIdleState,gameplay_lock:{blocked:true,reason:'active_daily',ends_at:null,tournament_starts_at:null}},inFlight:false});
  const refresh=vi.spyOn(useTrainingSessionStore.getState(),'refresh').mockImplementation(async()=>{
   useTrainingSessionStore.setState({data:{...trainingIdleState,gameplay_lock:null}});
  });
  render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><MemoryRouter initialEntries={['/?view=daily&play=1']}><div className="app-shell"><GameHub presentation="floating" onOpenDailyPlay={()=>{}} onOpenTraining={()=>{}} onOpenTrainingPlay={()=>{}} onOpenAmateurMatch={()=>{}}/></div></MemoryRouter></QueryClientProvider>);
  expect(refresh).not.toHaveBeenCalled();
  act(()=>useDailyStore.setState({data:{...baseState,state:'closed'},inFlight:false}));
  await waitFor(()=>expect(refresh).toHaveBeenCalledOnce());
  expect(useTrainingSessionStore.getState().data?.gameplay_lock).toBeNull();
 });
});

function MapActivityHost(){const {setMapHost}=useGameMenu();return <aside ref={setMapHost}/>;}
describe('map activity launch',()=>{
 it.each(['daily','training'] as const)('opens the real %s play view directly from its map icon',async mode=>{
  useDailyStore.setState({data:baseState,inFlight:false});
  useTrainingSessionStore.setState({data:trainingIdleState,inFlight:false});
  const dailyPlay=vi.fn(),trainingPlay=vi.fn(),trainingSection=vi.fn();
  render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><MemoryRouter initialEntries={['/sections']}><GameMenuProvider><MapActivityHost/><GameHub presentation="floating" onOpenDailyPlay={dailyPlay} onOpenTraining={trainingSection} onOpenTrainingPlay={trainingPlay} onOpenAmateurMatch={()=>{}}/></GameMenuProvider></MemoryRouter></QueryClientProvider>);
  fireEvent.click(await screen.findByRole('button',{name:mode==='daily'?'Ежедневная':'Тренировка'}));
  await waitFor(()=>expect(mode==='daily'?dailyPlay:trainingPlay).toHaveBeenCalledOnce());
  expect(trainingSection).not.toHaveBeenCalled();
  expect(mode==='daily'?trainingPlay:dailyPlay).not.toHaveBeenCalled();
  expect(screen.queryByRole('dialog',{name:'Игры'})).toBeNull();
 });
});

describe('training access after daily completion', () => {
  it.each(['beginner', 'amateur'] as const)('refreshes a cached daily lock on direct training entry for %s', async (level) => {
    useAuthStore.setState({ user: { id: 'u1', displayName: 'Tester', competitionLevel: level } });
    useDailyStore.setState({ data: { ...baseState, state: 'closed',
      lifetime_total_goals: level === 'amateur' ? 1000 : 0 } });
    useTrainingSessionStore.setState({ data: { ...trainingIdleState, gameplay_lock: {
      blocked: true, reason: 'active_daily', ends_at: null, tournament_starts_at: null,
    } } });
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async input => {
      const url = input instanceof Request ? input.url : String(input);
      return new Response(JSON.stringify(url.includes('/duel/training/state')
        ? { ...trainingIdleState, gameplay_lock: null }
        : url.includes('/duel/training/course') ? initialTrainingCatalog : { ...baseState, state: 'closed' }),
        { status: 200, headers: { 'content-type': 'application/json' } });
    });
    renderWith(['/?view=training&section=open&play=1']);
    expect(await screen.findByRole('button', { name: 'НАЧАТЬ' })).toBeEnabled();
    expect(screen.queryByText('Завершите ежедневную игру')).not.toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([input]) => String(input).includes('/duel/training/state'))).toBe(true);
    expect(useTrainingSessionStore.getState().data?.gameplay_lock).toBeNull();
  });
});

it('keeps training locked when the refreshed server snapshot still has an unfinished daily game', async () => {
  const locked = { ...trainingIdleState, gameplay_lock: {
    blocked: true, reason: 'active_daily' as const, ends_at: null, tournament_starts_at: null,
  } };
  useDailyStore.setState({ data: baseState });
  useTrainingSessionStore.setState({ data: locked });
  const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async input => new Response(
    JSON.stringify(String(input).includes('/duel/training/state') ? locked : baseState),
    { status: 200, headers: { 'content-type': 'application/json' } },
  ));
  renderWith(['/?view=training&section=open&play=1']);
  await waitFor(() => expect(fetchMock.mock.calls.some(([input]) =>
    String(input).includes('/duel/training/state'))).toBe(true));
  expect(screen.getByText('Завершите ежедневную игру')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'НАЧАТЬ' })).not.toBeInTheDocument();
});
