import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type GoalieConfig } from '@hockey/game-core';
import * as gameCore from '@hockey/game-core';
import { useState } from 'react';
import { computeInitialPlayClocks, PlayView, TRAINING_COURSE_GOAL_OPTIONS, TRAINING_STREET_PLAYER_OPTIONS, type PlayShotResolver } from './PlayView.js';
import type * as ReactModule from 'react';
import { useAuthStore } from '../auth/authStore.js';
import { useCosmeticsStore } from '../stores/cosmeticsStore.js';
import { PERSPECTIVE_PLAYER_OPTIONS } from './perspectiveActors.js';

const appearanceProbe = vi.hoisted(() => ({ player: vi.fn(), goalie: vi.fn() }));

const tickerCallbacks = vi.hoisted(() => [] as Array<() => void>);
const resizeCallbacks = vi.hoisted(() => [] as Array<(scale: { factor: number; offsetX: number; offsetY: number }) => void>);
const goalOffsets = vi.hoisted(() => [] as number[]);
const playerPositions = vi.hoisted(() => [] as Array<number | undefined>);
const resizePuck = vi.hoisted(() => ({ flying: false, held: false, resets: 0 }));
const tickerEvents = vi.hoisted(() => [] as Array<'add' | 'remove'>);
const playerContainers = vi.hoisted(() => [] as Array<{ visible: boolean }>);
const goalieContainers = vi.hoisted(() => [] as Array<{ visible: boolean }>);
const puckShotPaths = vi.hoisted(
  () => [] as Array<{ start: { x: number; y: number }; end: { x: number; y: number } }>,
);
const puckOutcomePaths = vi.hoisted(
  () =>
    [] as Array<{
      start: { x: number; y: number };
      end: { x: number; y: number };
      durationMs: number;
      waypoint?: {
        position: { x: number; y: number };
        progress: number;
      };
    }>,
);

vi.mock('pixi.js', () => ({
  Container: class Container {
    position = { set: vi.fn() };
    children: unknown[] = [];
    addChild(...children: unknown[]): void {
      this.children.push(...children);
    }
  },
}));

vi.mock('./renderer/BeachWater.js', () => ({ BeachWater: class { container = { visible: true }; update() {} destroy() {} } }));

vi.mock('./renderer/Goal.js', () => ({
  Goal: class Goal {
    container = { visible: true };
    update(_scale: unknown, offsetX = 0): void { goalOffsets.push(offsetX); }
    destroy(): void {}
  },
}));

const catches = vi.hoisted(() => vi.fn());
const saveCalls = vi.hoisted(() => vi.fn());
vi.mock('./renderer/Goalie.js', () => ({
  Goalie: class Goalie {
    container = { visible: true };
    constructor(options?: unknown) {
      appearanceProbe.goalie(options);
      goalieContainers.push(this.container);
    }
    update(): void {}
    setSavePose = saveCalls;
    setAppearance(options: unknown): void { appearanceProbe.goalie(options); }
    destroy(): void {}
  },
}));

vi.mock('./renderer/Hitboxes.js', () => ({
  Hitboxes: class Hitboxes {
    container = { visible: true };
    setVisible(): void {}
    update(): void {}
    destroy(): void {}
  },
}));

vi.mock('./renderer/IceCar.js', () => ({
  IceCar: class IceCar {
    container = { visible: false, on: vi.fn() };
    update(): void {}
    destroy(): void {}
  },
  iceCarPosAt: () => ({ x: 0, y: 0, rot: 0, variant: 0 }),
}));

vi.mock('./renderer/Player.js', () => ({
  Player: class Player {
    container = { visible: true };
    constructor(_grip?: string, options?: unknown) {
      appearanceProbe.player(options);
      playerContainers.push(this.container);
    }
    update(_scale: unknown, x?: number): void { playerPositions.push(x); }
    playShot(): void {}
    setAppearance(options: unknown): void { appearanceProbe.player(options); }
    destroy(): void {}
  },
}));

vi.mock('./renderer/Puck.js', () => ({
  Puck: class Puck {
    container = { visible: true };
    isFlying(): boolean {
      return resizePuck.flying;
    }
    isHeld(): boolean {
      return resizePuck.held;
    }
    resetAtStart(): void { resizePuck.resets += 1; resizePuck.flying = false; resizePuck.held = false; }
    bladePoint(shooterX: number): { x: number; y: number } {
      return { x: shooterX + 41, y: 580 };
    }
    shotPath(): { start: { x: number; y: number }; end: { x: number; y: number } } {
      return { start: { x: 286, y: 580 }, end: { x: 286, y: 60 } };
    }
    playShot(start: { x: number; y: number }, end: { x: number; y: number }): void {
      puckShotPaths.push({ start, end });
    }
    playOutcomeMotion(
      start: { x: number; y: number },
      end: { x: number; y: number },
      _now: number,
      durationMs: number,
      waypoint?: {
        position: { x: number; y: number };
        progress: number;
      },
    ): void {
      puckOutcomePaths.push({ start, end, durationMs, ...(waypoint ? { waypoint } : {}) });
    }
    holdInGlove = catches;
    holdAt(): void { resizePuck.held = true; }
    release(): void { resizePuck.held = false; }
    update(): void {}
    destroy(): void {}
  },
}));

vi.mock('./PixiStage.js', async () => {
  const React = await vi.importActual<typeof ReactModule>('react');
  return {
    PixiStage({ onReady, onResize }: { onReady: (app: never, scale: never) => void; onResize: (scale: { factor: number; offsetX: number; offsetY: number }) => void }) {
      React.useEffect(() => {
        resizeCallbacks.push(onResize);
        onReady(
          {
            stage: { addChild: vi.fn() },
            ticker: {
              add: vi.fn((callback: () => void) => {
                tickerCallbacks.push(callback);
                tickerEvents.push('add');
              }),
              remove: vi.fn(() => tickerEvents.push('remove')),
            },
          } as never,
          { factor: 1, offsetX: 0, offsetY: 0 } as never,
        );
      }, [onReady]);
      return <div data-testid="pixi-stage-stub" />;
    },
  };
});

const beachGoalie: GoalieConfig = {
  id: 'bonus:beach:p1',
  name: 'Пляж',
  pattern: 'linear',
  hp: 0,
  baseReward: 0,
  firstClearBonus: 0,
  speed: 0,
  amplitude: 1,
  frequency: 0.5,
  goalAmplitude: 220,
  goalFrequency: 0.45,
};

describe('PlayView', () => {
  it('preserves fractional flight time when ISO pause timestamps truncate it', () => {
    const timing = {
      sessionStartedAt: new Date(0).toISOString(),
      serverNow: new Date(1100).toISOString(),
      receivedAtPerformanceMs: 100,
      initialSceneElapsedMs: 1100,
      initialShooterElapsedMs: 1000,
      initialFlightRemainingMs: 520 / 0.7 - 100,
      resultPauseStartsAt: new Date(1742).toISOString(),
      resultPauseEndsAt: new Date(2442).toISOString(),
      freezeShooterInFlight: true,
    };
    vi.spyOn(performance, 'now').mockReturnValue(1600);
    const clocks = computeInitialPlayClocks(timing);
    expect(clocks.sceneElapsedMs - clocks.shooterElapsedMs).toBeCloseTo(520 / 0.7, 8);
  });

  it('does not count the remaining puck flight as skating when a career shot is acknowledged', () => {
    const timing = {
      sessionStartedAt: new Date(0).toISOString(),
      serverNow: new Date(2100).toISOString(),
      receivedAtPerformanceMs: 100,
      initialSceneElapsedMs: 1400,
      initialShooterElapsedMs: 700,
      resultPauseStartsAt: new Date(2600).toISOString(),
      resultPauseEndsAt: new Date(3300).toISOString(),
      freezeShooterInFlight: true,
    };
    const now = vi.spyOn(performance, 'now').mockReturnValue(200);
    expect(computeInitialPlayClocks(timing)).toMatchObject({
      sceneElapsedMs: 1500,
      shooterElapsedMs: 700,
      remainingFlightMs: 400,
    });
    now.mockReturnValue(1450);
    expect(computeInitialPlayClocks(timing)).toMatchObject({
      sceneElapsedMs: 2050,
      shooterElapsedMs: 850,
    });
  });
  it('renders the opposite arena keeper on unchanged host ice and refreshes it with opponent selection', async () => {
    appearanceProbe.goalie.mockClear();
    const common = { suppressedByModal:false,showIceCar:false,onBack:()=>undefined,
      active:true,seed:'opposite-keeper',goalieId:'rookie',periodNumber:1,goals:0,shots:0,
      opponentUniformSprites:null,longCourtBackground:'/bonus-games/nhl-cities/arenas/toronto.webp',
      optimisticAddShot:()=>undefined,submitShot:()=>new Promise<never>(()=>undefined),applyState:()=>undefined };
    const view = render(<PlayView {...common} opponentArenaBackground="/bonus-games/world-tour/arenas/helsinki.webp"/>);
    await waitFor(()=>expect(appearanceProbe.goalie).toHaveBeenLastCalledWith(expect.objectContaining({
      idleSpriteUrl:'/bonus-games/world-tour/goalkeepers/helsinki-ready.webp',
      saveSpriteUrl:'/bonus-games/world-tour/goalkeepers/helsinki-save.webp',
    })));
    expect(view.container.querySelector('.sound-hockey')).toHaveClass('icon-btn--dark');
    view.rerender(<PlayView {...common} opponentArenaBackground={null}/>);
    await waitFor(()=>expect(appearanceProbe.goalie).toHaveBeenLastCalledWith(expect.objectContaining({
      idleSpriteUrl:'/sprites/test-goalie-black.webp',saveSpriteUrl:'/sprites/test-goalie-black-save.webp',
    })));
  });

  it.each([
    { mode: 'player-only', amateur: true }, { mode: 'none', amateur: true },
    { mode: 'training', amateur: true }, { mode: 'training', amateur: false },
  ] as const)('renders $mode appearance with amateur=$amateur and a purchased retro kit and home arena', async ({mode, amateur}) => {
    const previousUser = useAuthStore.getState().user;
    const previousCosmetics = useCosmeticsStore.getState();
    const sprites = {
      'ultimate-player-left': '/bought/left.webp', 'ultimate-player-right': '/bought/right.webp',
      'ultimate-player-left-shoot': '/bought/left-shot.webp', 'ultimate-player-right-shoot': '/bought/right-shot.webp',
      'player-falling': '/bought/fall.webp', 'player-rest': '/bought/rest.webp',
      'goalie-ready': '/bought/goalie-ready.webp', 'goalie-save': '/bought/goalie-save.webp',
    };
    const goalie = { idleSpriteUrl: '/bonus-games/goalkeepers/beach-ready.webp?v=attempt',
      saveSpriteUrl: '/bonus-games/goalkeepers/beach-save.webp?v=attempt', sizeScale: 1.134 };
    useAuthStore.setState({ user: { id: 'bonus-appearance-owner', displayName: 'Test' } });
    useCosmeticsStore.setState({ ownerId: 'bonus-appearance-owner', load: vi.fn(async () => undefined), data: {
      selectedUniformId: 'retro', selectedArenaId: 'owned-home-arena', amateur,
      balances: { coins: 0, stars: 0 }, products: [{ id: 'retro', kind: 'uniform', title: 'Retro',
        description: '', coins: 0, starPrice: 0, cover: '', images: [], sprites,
        owned: true, available: true, lockedReason: null }],
    } });
    appearanceProbe.player.mockClear();
    appearanceProbe.goalie.mockClear();
    const view = render(<PlayView suppressedByModal={false} showIceCar={false} onBack={() => undefined}
      active seed="bonus-appearance" goalieId={null} goalieConfig={beachGoalie} goalieOptions={goalie}
      cosmeticAppearanceMode={mode} longCourtBackground="/bonus-games/arenas/beach.webp?v=attempt"
      playerOptions={mode === 'training' ? TRAINING_STREET_PLAYER_OPTIONS : undefined}
      periodNumber={1} goals={0} shots={0} optimisticAddShot={() => undefined}
      submitShot={() => new Promise(() => undefined)} applyState={() => undefined} />);
    try {
      await waitFor(() => expect(appearanceProbe.goalie).toHaveBeenCalled());
      expect(appearanceProbe.goalie).toHaveBeenLastCalledWith(mode === 'training' && amateur
        ? { ...goalie, idleSpriteUrl: sprites['goalie-ready'], saveSpriteUrl: sprites['goalie-save'] } : goalie);
      expect(appearanceProbe.player).toHaveBeenLastCalledWith(mode === 'training' && !amateur
        ? TRAINING_STREET_PLAYER_OPTIONS : mode === 'none'
          ? PERSPECTIVE_PLAYER_OPTIONS : expect.objectContaining({ spriteUrls: { left: sprites['ultimate-player-left'], right: sprites['ultimate-player-right'] } }));
    } finally {
      view.unmount();
      useAuthStore.setState({ user: previousUser });
      useCosmeticsStore.setState(previousCosmetics);
    }
  });

  it.each([-120000, 120000])('uses server time for both clocks with phone offset %s', (offset) => {
    const serverTime = Date.now() - offset;
    vi.spyOn(performance, 'now').mockReturnValue(5000);
    render(<PlayView active seed="clock-offset" goalieId="rookie" periodNumber={2}
      suppressedByModal={false} showIceCar={false} onBack={vi.fn()}
      optimisticAddShot={vi.fn()} submitShot={async () => ({serverResult: 'miss', state: {}})}
      applyState={vi.fn()} goals={0} shots={0} stopAtPeriodEnd
      serverNow={new Date(serverTime).toISOString()} receivedAtPerformanceMs={5000}
      periodEndsAt={serverTime + 60000} scoreboardEndsAt={serverTime + 60000} />);
    expect(screen.getByRole('button', {name: 'БРОСОК'})).toBeEnabled();
    expect(screen.getByLabelText('Игровое табло')).toHaveTextContent('01:00');
  });

  it('displays cumulative quota counters without disabling a playable period', () => {
    render(
      <PlayView active seed="quota" goalieId="rookie" periodNumber={3}
        suppressedByModal={false} showIceCar={false} onBack={vi.fn()}
        optimisticAddShot={vi.fn()} submitShot={async () => ({ serverResult: 'miss', state: {} })}
        applyState={vi.fn()}
        goals={0} shots={0} shotsTotal={30}
        scoreboardShots={60} scoreboardShotsTotal={90}
      />,
    );
    expect(screen.getByLabelText('Игровое табло')).toHaveTextContent('БРОСКИ60/90');
    expect(screen.getByRole('button', { name: 'БРОСОК' })).toBeEnabled();
  });

  beforeEach(() => {
    tickerCallbacks.length = 0;
    resizeCallbacks.length = 0;
    goalOffsets.length = 0;
    playerPositions.length = 0;
    resizePuck.flying = false;
    resizePuck.held = false;
    resizePuck.resets = 0;
    tickerEvents.length = 0;
    playerContainers.length = 0;
    goalieContainers.length = 0;
    puckShotPaths.length = 0;
    puckOutcomePaths.length = 0;
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('keeps ice fatigue rings on the independent scene and shooter clocks through rest and recovery', async () => {
    let now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const base = { levels: [0, 0, 0], forms: [80, 80, 80], fatigue: 0 };
    const team = gameCore.classicTeam(base, { ...base, fatigue: 42 }, {});
    const props = {
      showIceCar: false, onBack: () => undefined, active: true, seed: 'ice-fatigue',
      goalieId: 'rookie', periodNumber: 1, goals: 0, shots: 0, suppressedByModal: false,
      initialSceneElapsedMs: 7100, initialShooterElapsedMs: 6100,
      speedOverrides: { shooterFreq: 0.45, goalieFreq: 0.52, goalFreq: 0.5, puckSpeed: 0.7 },
      iceFatigue: { skater: team, ownGoalie: team },
      optimisticAddShot: () => undefined, submitShot: async () => null, applyState: () => undefined,
    } as const;
    const view = render(<PlayView {...props}
      shooterMotionTime={(_scene, _pauses, ms) => gameCore.classicMotion(team, ms).motion}
      duelCondition={(scene, _speeds, _reuse, ms) => gameCore.classicCondition(team, ms ?? scene)}
    />);
    await act(async () => Promise.resolve());
    const player = screen.getByRole('button', { name: /Хоккеист.*Общая усталость.*0%.*Замедление 0%/ });
    const keeper = screen.getByRole('button', { name: /Вратарь.*42%.*Замедление 15%/ });
    for (const button of [player, keeper]) expect(button.querySelector('.lucide-heart-pulse')).toBeTruthy();
    expect(player.querySelector('.lucide-shirt')).toBeTruthy();
    expect(keeper.querySelector('.lucide-shield')).toBeTruthy();
    const ring = (button: HTMLElement) => button.querySelector('circle[stroke-dasharray]');
    expect(ring(keeper)).toHaveAttribute('stroke-dasharray', '85 100');
    fireEvent.click(keeper);
    expect(keeper).toHaveTextContent('Усталость на старте 42%');
    expect(keeper).toHaveTextContent('Замедление 15%');
    fireEvent.click(keeper);
    expect(keeper).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(player);
    expect(ring(player)).toHaveAttribute('stroke-dasharray', '13 100');
    for (const [ms, loss, fill, color] of [
      [7000, 15, 100, '#df7b12'], [9500, 15, 50, '#df7b12'],
      [12000, 35, 100, '#d82d35'], [14500, 35, 50, '#d82d35'],
      [17000, 100, 0, '#169557'], [18300, 100, 50, '#169557'],
      [19600, 0, 100, '#169557'], [23100, 0, 50, '#169557'],
    ] as const) {
      now = 1000 + ms - 6100;
      act(() => tickerCallbacks.at(-1)?.());
      expect(ring(player)).toHaveAttribute('stroke-dasharray', fill + ' 100');
      expect(ring(player)).toHaveAttribute('stroke', color);
      expect(player).toHaveTextContent(loss === 100 ? 'Передышка' : 'Замедление ' + loss + '%');
      if (loss === 100) expect(screen.getByText('Передышка · бросок недоступен')).toBeVisible();
      else if (loss) expect(screen.getByText(new RegExp('замедление ' + loss + '%$'))).toBeVisible();
      else expect(screen.queryByText(/замедление/)).toBeNull();
      expect(ring(keeper)).toHaveAttribute('stroke-dasharray', '85 100');
    }
    view.rerender(<PlayView {...props} iceFatigue={{ ownGoalie: team }} />);
    expect(screen.queryByRole('button', { name: /Хоккеист.*Общая усталость/ })).toBeNull();
    expect(screen.getByRole('button', { name: /Вратарь.*42%/ })).toBeVisible();
    view.rerender(<PlayView {...props} active={false} />);
    expect(screen.queryByRole('button', { name: /Общая усталость/ })).toBeNull();
  });

  it('resumes the duel shot from the same scene time after fight and medical aid', async () => {
    let now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const shotResolver: PlayShotResolver = vi.fn(() => ({ type: 'miss', reason: 'wide' }));
    const props = {showIceCar:false,onBack:()=>undefined,active:true,seed:'fight-return',
      goalieId:null,goalieConfig:beachGoalie,periodNumber:1,goals:0,shots:0,
      preserveSceneOnModalReturn:true,playEntranceOnMount:false,
      initialSceneElapsedMs:0,initialShooterElapsedMs:0,shotResolver,
      optimisticAddShot:()=>undefined,submitShot:()=>new Promise<null>(()=>{}),applyState:()=>undefined} as const;
    const view=render(<PlayView {...props} suppressedByModal={false}/>);
    await act(async()=>Promise.resolve());
    now=1500;act(()=>tickerCallbacks.at(-1)?.());
    view.rerender(<PlayView {...props} suppressedByModal/>);
    now=31500;
    view.rerender(<PlayView {...props} suppressedByModal={false}/>);
    act(()=>tickerCallbacks.at(-1)?.());
    fireEvent.click(screen.getByRole('button',{name:'БРОСОК'}));
    expect(shotResolver).toHaveBeenCalledWith(expect.objectContaining({input:expect.objectContaining({tapTime:500,shooterTapTime:500})}));
  });

  it('reenables shooting after a shot confirmation arrives underneath fight and medical aid', async () => {
    let now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const shotResolver: PlayShotResolver = vi.fn(() => ({ type: 'miss', reason: 'wide' }));
    vi.useFakeTimers();
    let confirm: (v:{serverResult:'miss';state:object})=>void=()=>{};const pending=new Promise<{serverResult:'miss';state:object}>(resolve=>{confirm=resolve;});
    const props = {showIceCar:false,onBack:()=>undefined,active:true,seed:'fight-return',
      goalieId:null,goalieConfig:beachGoalie,periodNumber:1,goals:0,shots:0,
      preserveSceneOnModalReturn:true,playEntranceOnMount:false,
      initialSceneElapsedMs:0,initialShooterElapsedMs:0,shotResolver,
      optimisticAddShot:()=>undefined,submitShot:()=>pending,applyState:()=>undefined} as const;
    const view=render(<PlayView {...props} suppressedByModal={false}/>);
    await act(async()=>Promise.resolve());
    now=1500;act(()=>tickerCallbacks.at(-1)?.());
    fireEvent.click(screen.getByRole('button',{name:'БРОСОК'}));
    view.rerender(<PlayView {...props} suppressedByModal/>);
    await act(async()=>{confirm({serverResult:'miss',state:{}});await Promise.resolve();vi.advanceTimersByTime(10000);});
    now=31500;
    view.rerender(<PlayView {...props} suppressedByModal={false}/>);
    act(()=>tickerCallbacks.at(-1)?.());
    expect(screen.getByRole('button',{name:'БРОСОК'})).not.toBeDisabled();
    await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'БРОСОК'}));await Promise.resolve();});
    expect(shotResolver).toHaveBeenCalledTimes(2);
    expect(shotResolver).toHaveBeenLastCalledWith(expect.objectContaining({input:expect.objectContaining({tapTime:500})}));
  });


  it('does not coast past flight contact while its result callback is delayed', async () => {
    vi.useFakeTimers();
    let now=1000;
    vi.spyOn(performance,'now').mockImplementation(()=>now);
    const motion=gameCore.createRhythmMovementSampler({seed:'delayed-contact',userId:'local',periodNumber:1,elapsedMs:0,movementDistancePx:0,baseLaneWidthPx:600,baselineShooterSpeed:.75,currentShooterSpeed:.75,loadout:{stick:null,skates:null,nutrition:null}});
    const clocks:number[]=[];
    render(<PlayView active suppressedByModal={false} showIceCar={false} onBack={()=>{}}
      seed="delayed-contact" goalieId={null} goalieConfig={beachGoalie} periodNumber={1}
      playEntranceOnMount={false} goals={0} shots={0}
      initialSceneElapsedMs={0} initialShooterElapsedMs={0}
      speedOverrides={{goalFreq:.5,goalieFreq:.6,shooterFreq:.75,puckSpeed:1.3}}
      shooterMotionTime={(time,pauses)=>motion.motionAt(time,pauses)}
      onSceneClock={(scene)=>clocks.push(scene)} shotResultPauseMs={1000}
      shotResolver={()=>({type:'miss',reason:'wide'})}
      optimisticAddShot={()=>{}} submitShot={()=>new Promise(()=>{})} applyState={()=>{}}/>);
    await act(async()=>Promise.resolve());
    now=1500;act(()=>tickerCallbacks.at(-1)?.());
    const frozenPlayer=playerPositions.at(-1)!;
    fireEvent.click(screen.getByRole('button',{name:'БРОСОК'}));
    now=1900;act(()=>tickerCallbacks.at(-1)?.());
    const contactGoal=goalOffsets.at(-1)!;
    // A slow frame runs before the timer callback can display the outcome.
    now=2100;act(()=>tickerCallbacks.at(-1)?.());
    expect(playerPositions.at(-1)).toBeCloseTo(frozenPlayer,8);
    expect(goalOffsets.at(-1)).toBeCloseTo(contactGoal,8);
    expect(clocks.at(-1)).toBeCloseTo(900,8);
  });

  it('preserves moving entities and an in-flight puck across rink resize', async () => {
    let now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    render(<PlayView active suppressedByModal={false} showIceCar={false} onBack={vi.fn()}
      seed="resize-motion" goalieId={null} goalieConfig={beachGoalie} periodNumber={1}
      goals={0} shots={0} speedOverrides={{ goalFreq: .45, goalieFreq: .5, shooterFreq: .65, puckSpeed: .85 }}
      optimisticAddShot={vi.fn()} submitShot={() => new Promise(() => undefined)} applyState={vi.fn()} />);
    await act(async () => Promise.resolve());
    now = 1456;
    act(() => tickerCallbacks.at(-1)?.());
    const goalOffset = goalOffsets.at(-1)!;
    const playerX = playerPositions.at(-1)!;
    expect(Math.abs(goalOffset)).toBeGreaterThan(1);
    // A ResizeObserver callback may arrive between frames, including during a shot.
    resizePuck.flying = true;
    const resets = resizePuck.resets;
    now = 1458;
    act(() => resizeCallbacks.at(-1)?.({ factor: .9, offsetX: 2, offsetY: 3 }));
    expect(goalOffsets.at(-1)).toBeCloseTo(goalOffset);
    expect(playerPositions.at(-1)).toBeCloseTo(playerX);
    expect(resizePuck.resets).toBe(resets);
    expect(resizePuck.flying).toBe(true);
  });

  it('preserves entity positions when the shot result notice resizes the rink', async () => {
    vi.useFakeTimers();
    let now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    render(<PlayView active suppressedByModal={false} showIceCar={false} onBack={vi.fn()}
      seed="result-notice-resize" goalieId={null} goalieConfig={beachGoalie} periodNumber={1}
      goals={0} shots={0} speedOverrides={{ goalFreq: .45, goalieFreq: .5, shooterFreq: .65, puckSpeed: 1.2 }}
      shotResolver={() => ({ type: 'goal', hitPoint: { x: 400, y: 190 } })}
      optimisticAddShot={vi.fn()} submitShot={() => new Promise(() => undefined)} applyState={vi.fn()} />);
    await act(async () => Promise.resolve());
    now = 1456;
    act(() => tickerCallbacks.at(-1)?.());
    fireEvent.click(screen.getByRole('button', { name: 'БРОСОК' }));
    now = 1956;
    await act(async () => vi.advanceTimersByTimeAsync(500));
    expect(screen.getByRole('status')).toBeInTheDocument();
    act(() => tickerCallbacks.at(-1)?.());
    const goalOffset = goalOffsets.at(-1)!;
    const playerX = playerPositions.at(-1)!;
    expect(Math.abs(goalOffset)).toBeGreaterThan(1);
    const resets = resizePuck.resets;
    act(() => resizeCallbacks.at(-1)?.({ factor: .88, offsetX: 0, offsetY: 4 }));
    expect(goalOffsets.at(-1)).toBeCloseTo(goalOffset);
    expect(playerPositions.at(-1)).toBeCloseTo(playerX);
    expect(resizePuck.resets).toBe(resets);
  });

  it('keeps the upright transparent goal asset scoped to the initial training course', () => {
    expect(TRAINING_COURSE_GOAL_OPTIONS).toMatchObject({
      spriteUrl: '/sprites/training-course-goal-transparent.png',
      gateAspect: 1533 / 1026,
    });
  });

  it('shows a temporary training hint only below the rink scoreboard', async () => {
    const view = render(
      <PlayView
        suppressedByModal={false}
        showIceCar={false}
        onBack={() => undefined}
        active
        seed="course-hint"
        goalieId={null}
        goalieConfig={beachGoalie}
        periodNumber={1}
        goals={0}
        shots={0}
        scoreboardOpponent={{ name: 'Соперник', avatarUrl: null, goals: 0, shots: 0, time: '20:00' }}
        statusNotice="Возьми чуть правее"
        statusNoticeUnderScoreboard
        optimisticAddShot={() => undefined}
        submitShot={() => new Promise(() => undefined)}
        applyState={() => undefined}
      />,
    );

    const notices = await screen.findAllByText('Возьми чуть правее');
    expect(notices).toHaveLength(1);
    expect(notices[0]).toHaveClass('initial-training-feedback-notice--scoreboard');
    expect(notices[0]?.parentElement).toHaveClass('game-scoreboard-stack');
    expect(screen.getByLabelText('Соперник: Соперник')).toBeInTheDocument();
    expect(notices[0]?.parentElement?.firstElementChild).toHaveAttribute('aria-label', 'Игровое табло');
    expect(screen.getAllByRole('status')).toHaveLength(1);

    view.rerender(
      <PlayView
        suppressedByModal={false}
        showIceCar={false}
        onBack={() => undefined}
        active
        seed="course-hint"
        goalieId={null}
        goalieConfig={beachGoalie}
        periodNumber={1}
        goals={0}
        shots={0}
        statusNotice={null}
        statusNoticeUnderScoreboard
        optimisticAddShot={() => undefined}
        submitShot={() => new Promise(() => undefined)}
        applyState={() => undefined}
      />,
    );
    await waitFor(() => expect(screen.queryByText('Возьми чуть правее')).toBeNull());
  });

  it('replaces the compact environment notice with a fatigue notice', async () => {
    render(
      <PlayView
        suppressedByModal={false}
        showIceCar={false}
        onBack={() => undefined}
        active
        seed="challenge-notice"
        goalieId={null}
        goalieConfig={beachGoalie}
        periodNumber={1}
        goals={0}
        shots={0}
        statusNotice="Лёд тает · игрок −10% · шайба −10%"
        statusNoticeClassName="bonus-challenge-environment-notice"
        statusNoticeUnderScoreboard
        duelCondition={() => ({
          puckSpeedDelta: 0,
          shooterSpeedMultiplier: 0.765,
          canShoot: true,
          status: 'tired',
          fatigueLevel: 'medium',
          stumbleActive: false,
          shooterXOffsetPx: 0,
          fatigueMs: 10_000,
          nutritionConsumed: 0,
          skatesConsumed: 0,
        })}
        optimisticAddShot={() => undefined}
        submitShot={() => new Promise(() => undefined)}
        applyState={() => undefined}
      />,
    );

    expect(await screen.findByText('Усталость · замедление 24%')).toBeInTheDocument();
    expect(screen.queryByText('Лёд тает · игрок −10% · шайба −10%')).not.toBeInTheDocument();
    expect(screen.getAllByRole('status')).toHaveLength(1);
  });

  it('uses the primary button to mark an observation without taking a shot', () => {
    const mark = vi.fn();
    const submitShot = vi.fn(() => new Promise<null>(() => undefined));
    render(<PlayView suppressedByModal={false} showIceCar={false}
      onBack={() => undefined} active seed="observation" goalieId="rookie"
      goalieConfig={beachGoalie} periodNumber={1} goals={0} shots={0}
      shotButtonLabel="ВИЖУ ШАНС" observationAction={mark}
      optimisticAddShot={() => undefined} submitShot={submitShot}
      applyState={() => undefined} />);

    fireEvent.click(screen.getByRole('button', { name: 'ВИЖУ ШАНС' }));
    expect(mark).toHaveBeenCalledOnce();
    expect(mark).toHaveBeenCalledWith(expect.any(Number));
    expect(submitShot).not.toHaveBeenCalled();
  });

  it('hides the shot control during a paused observation lesson', () => {
    render(<PlayView suppressedByModal={false} showIceCar={false}
      onBack={() => undefined} active seed="observation-paused" goalieId="rookie"
      goalieConfig={beachGoalie} periodNumber={1} goals={0} shots={0}
      hidePrimaryAction optimisticAddShot={() => undefined}
      submitShot={() => new Promise(() => undefined)} applyState={() => undefined} />);
    expect(screen.queryByRole('button', { name: 'БРОСОК' })).toBeNull();
  });

  it('passes the exact supplied goalie configuration to local shot resolution', () => {
    const resolvedContexts: Parameters<PlayShotResolver>[0][] = [];
    const shotResolver: PlayShotResolver = (context) => {
      resolvedContexts.push(context);
      return { type: 'miss', reason: 'wide' };
    };

    render(
      <PlayView
        suppressedByModal={false}
        showIceCar={false}
        onBack={() => undefined}
        active
        seed="bonus-seed"
        goalieId="rookie"
        goalieConfig={beachGoalie}
        periodNumber={1}
        speedOverrides={{
          goalFreq: beachGoalie.goalFrequency,
          goalieFreq: beachGoalie.frequency,
          shooterFreq: 0.45,
          puckSpeed: 1.2,
        }}
        goals={0}
        shots={0}
        shotsTotal={30}
        shotResolver={shotResolver}
        optimisticAddShot={() => undefined}
        submitShot={() => new Promise(() => undefined)}
        applyState={() => undefined}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'БРОСОК' }));

    expect(resolvedContexts).toHaveLength(1);
    expect(resolvedContexts[0]?.goalieConfig).toEqual(beachGoalie);
  });

  it('activates authoritative movement after the ready lobby without recreating the scene', async () => {
    const contexts: Parameters<PlayShotResolver>[0][] = [];
    const common = {
      suppressedByModal:false, showIceCar:false, onBack:()=>undefined,
      preserveSceneOnModalReturn:true, seed:'rhythm-lobby', goalieId:'rookie', periodNumber:1, goals:0, shots:0,
      shotResolver:(context:Parameters<PlayShotResolver>[0])=>{contexts.push(context);return {type:'miss' as const,reason:'wide' as const};},
      optimisticAddShot:()=>undefined, submitShot:()=>new Promise<null>(()=>undefined), applyState:()=>undefined,
    };
    const view=render(<PlayView {...common} active={false}/>);
    const sceneCount=playerContainers.length;
    view.rerender(<PlayView {...common} active shooterMotionTime={()=>123.5}/>);
    await waitFor(()=>expect(screen.getByRole('button',{name:'БРОСОК'})).toBeEnabled());
    fireEvent.click(screen.getByRole('button',{name:'БРОСОК'}));
    expect(contexts).toHaveLength(1);
    expect(contexts[0]!.input.shooterMotionTime).toBe(123.5);
    expect(playerContainers).toHaveLength(sceneCount);
  });

  it('starts the server shot index from one in a new period while preserving cumulative shots', () => {
    // Break caught: after 41 cumulative shots in period one, period two sent index 42
    // even though the server-authoritative index for the new period must restart at one.
    const resolvedContexts: Parameters<PlayShotResolver>[0][] = [];
    const shotResolver: PlayShotResolver = (context) => {
      resolvedContexts.push(context);
      return { type: 'miss', reason: 'wide' };
    };
    const submitShot = vi.fn(() => new Promise<null>(() => undefined));

    render(
      <PlayView
        suppressedByModal={false}
        showIceCar={false}
        onBack={() => undefined}
        active
        seed="bonus-seed"
        goalieId="rookie"
        goalieConfig={beachGoalie}
        periodNumber={2}
        goals={35}
        shots={41}
        shotIndexBase={0}
        shotResolver={shotResolver}
        optimisticAddShot={() => undefined}
        submitShot={submitShot}
        applyState={() => undefined}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'БРОСОК' }));

    expect(resolvedContexts).toHaveLength(1);
    expect(resolvedContexts[0]?.shotIndex).toBe(1);
    expect(submitShot).toHaveBeenCalledWith(expect.objectContaining({ shotIndex: 1 }));
  });

  it('uses separate authoritative scene and shooter clocks for the next tap', () => {
    vi.spyOn(performance, 'now').mockReturnValue(1_000);
    const shotResolver: PlayShotResolver = vi.fn(() => ({ type: 'miss', reason: 'wide' }));

    render(
      <PlayView
        suppressedByModal={false}
        showIceCar={false}
        onBack={() => undefined}
        active
        seed="bonus-seed"
        goalieId={null}
        goalieConfig={beachGoalie}
        periodNumber={1}
        speedOverrides={{ goalFreq: 0.45, goalieFreq: 0.5, shooterFreq: 0.65, puckSpeed: 1.2 }}
        goals={0}
        shots={3}
        shotsTotal={30}
        initialSceneElapsedMs={6_000}
        initialShooterElapsedMs={4_700}
        receivedAtPerformanceMs={1_000}
        clockRebaseKey="period-1:response-1"
        shotResolver={shotResolver}
        optimisticAddShot={() => undefined}
        submitShot={() => new Promise(() => undefined)}
        applyState={() => undefined}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'БРОСОК' }));

    expect(shotResolver).toHaveBeenCalledWith(
      expect.objectContaining({
        input: expect.objectContaining({ tapTime: 6_000, shooterTapTime: 4_700 }),
      }),
    );
  });

  it('holds an early practice tap until the visible scene reaches the valid shot', async () => {
    let now = 1_000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const shotResolver: PlayShotResolver = vi.fn(() => ({ type: 'miss', reason: 'wide' }));
    render(<PlayView suppressedByModal={false} showIceCar={false}
      onBack={() => undefined} active seed="practice-assist" goalieId="rookie"
      periodNumber={1} goals={0} shots={0}
      initialSceneElapsedMs={9_880} initialShooterElapsedMs={9_880}
      practiceShotWindow={{ armStartMs: 9_880, targetMs: 10_002, endMs: 10_004 }}
      shotResolver={shotResolver} optimisticAddShot={() => undefined}
      submitShot={() => new Promise(() => undefined)} applyState={() => undefined} />);
    await act(async () => Promise.resolve());
    fireEvent.click(screen.getByRole('button', { name: 'БРОСОК' }));
    expect(shotResolver).not.toHaveBeenCalled();
    now = 1_122;
    act(() => tickerCallbacks.at(-1)?.());
    expect(shotResolver).toHaveBeenCalledWith(expect.objectContaining({
      input: expect.objectContaining({ tapTime: 10_002, shooterTapTime: 10_002 }),
    }));
  });

  it('rebases separate clocks when a reconciled authoritative snapshot arrives', () => {
    vi.spyOn(performance, 'now').mockReturnValue(1_000);
    const shotResolver: PlayShotResolver = vi.fn(() => ({ type: 'miss', reason: 'wide' }));
    const commonProps = {
      suppressedByModal: false,
      showIceCar: false,
      onBack: () => undefined,
      active: true,
      seed: 'bonus-seed',
      goalieId: null,
      goalieConfig: beachGoalie,
      periodNumber: 1,
      speedOverrides: { goalFreq: 0.45, goalieFreq: 0.5, shooterFreq: 0.65, puckSpeed: 1.2 },
      goals: 0,
      shots: 3,
      shotsTotal: 30,
      receivedAtPerformanceMs: 1_000,
      shotResolver,
      optimisticAddShot: () => undefined,
      submitShot: () => new Promise<null>(() => undefined),
      applyState: () => undefined,
    } as const;
    const view = render(
      <PlayView
        {...commonProps}
        initialSceneElapsedMs={500}
        initialShooterElapsedMs={500}
        clockRebaseKey="period-1:response-1"
      />,
    );

    view.rerender(
      <PlayView
        {...commonProps}
        initialSceneElapsedMs={8_000}
        initialShooterElapsedMs={6_500}
        clockRebaseKey="period-1:response-2"
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'БРОСОК' }));

    expect(shotResolver).toHaveBeenCalledWith(
      expect.objectContaining({
        input: expect.objectContaining({ tapTime: 8_000, shooterTapTime: 6_500 }),
      }),
    );
  });

  it('includes time elapsed since a deferred active response in the next slow-puck clock basis', () => {
    // Response receipt was t=1000; the visual boundary applies at t=4321, so both clocks add 3321ms.
    vi.spyOn(performance, 'now').mockReturnValue(4_321);
    const shotResolver: PlayShotResolver = vi.fn(() => ({ type: 'miss', reason: 'wide' }));

    render(
      <PlayView
        suppressedByModal={false}
        showIceCar={false}
        onBack={() => undefined}
        active
        seed="bonus-seed"
        goalieId={null}
        goalieConfig={beachGoalie}
        periodNumber={1}
        speedOverrides={{ goalFreq: 0.45, goalieFreq: 0.5, shooterFreq: 0.65, puckSpeed: 0.25 }}
        goals={2}
        shots={3}
        shotsTotal={30}
        initialSceneElapsedMs={7_000}
        initialShooterElapsedMs={760}
        receivedAtPerformanceMs={1_000}
        clockRebaseKey="period-1:deferred-response"
        shotResolver={shotResolver}
        optimisticAddShot={() => undefined}
        submitShot={() => new Promise(() => undefined)}
        applyState={() => undefined}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'БРОСОК' }));

    expect(shotResolver).toHaveBeenCalledWith(
      expect.objectContaining({
        input: expect.objectContaining({
          tapTime: 10_321,
          shooterTapTime: 4_081,
          puckSpeedPerMs: 0.25,
        }),
      }),
    );
  });

  it('allows one optimistic display increment for two synchronous taps', () => {
    vi.spyOn(performance, 'now').mockReturnValue(1_000);
    const optimisticAddShot = vi.fn();
    const submitShot = vi.fn(() => new Promise<null>(() => undefined));

    render(
      <PlayView
        suppressedByModal={false}
        showIceCar={false}
        onBack={() => undefined}
        active
        seed="bonus-seed"
        goalieId={null}
        goalieConfig={beachGoalie}
        periodNumber={1}
        goals={0}
        shots={0}
        shotsTotal={30}
        shotResolver={() => ({ type: 'miss', reason: 'wide' })}
        optimisticAddShot={optimisticAddShot}
        submitShot={submitShot}
        applyState={() => undefined}
      />,
    );
    const shotButton = screen.getByRole('button', { name: 'БРОСОК' });

    fireEvent.click(shotButton);
    fireEvent.click(shotButton);

    expect(optimisticAddShot).toHaveBeenCalledTimes(1);
    expect(submitShot).toHaveBeenCalledTimes(1);
  });

  it('animates a resolved goal toward its authoritative hit point', () => {
    vi.spyOn(performance, 'now').mockReturnValue(1_000);
    render(
      <PlayView
        suppressedByModal={false}
        showIceCar={false}
        onBack={() => undefined}
        active
        seed="bonus-seed"
        goalieId={null}
        goalieConfig={beachGoalie}
        periodNumber={1}
        goals={0}
        shots={0}
        shotsTotal={30}
        shotResolver={() => ({ type: 'goal', hitPoint: { x: 180, y: 60 } })}
        optimisticAddShot={() => undefined}
        submitShot={() => new Promise(() => undefined)}
        applyState={() => undefined}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'БРОСОК' }));

    expect(puckShotPaths.at(-1)?.end).toEqual({ x: 180, y: 60 });
  });

  it.each([[270,'stick'],[250,'save'],[230,'glove']] as const)(
    'plays the correct deflection and save pose for keeper at %i', async (centerX, pose) => {
    saveCalls.mockClear();
    catches.mockClear();
    vi.useFakeTimers();

    render(
      <PlayView
        suppressedByModal={false}
        showIceCar={false}
        onBack={() => undefined}
        active
        seed="puck-outcome"
        goalieId={null}
        goalieConfig={beachGoalie}
        periodNumber={1}
        goals={0}
        shots={0}
        shotResolver={() => ({ type: 'save', goalieContact: { x: 250, y: 80 },
          saveBox: { centerX, xMin: centerX - 35, xMax: centerX + 35 } })}
        optimisticAddShot={() => undefined}
        submitShot={() => new Promise(() => undefined)}
        applyState={() => undefined}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'БРОСОК' }));
    await act(async () => vi.advanceTimersByTimeAsync(500));

    expect(saveCalls).toHaveBeenCalledWith(true, pose);
    if (pose === 'glove') {
      expect(puckOutcomePaths).toHaveLength(0);
      expect(catches).toHaveBeenCalledTimes(1);
      await act(async () => vi.advanceTimersByTimeAsync(1000));
      expect(puckOutcomePaths).toHaveLength(0);
      return;
    }
    expect(catches).not.toHaveBeenCalled();
    expect(puckOutcomePaths.at(-1)).toEqual({
      start: { x: 250, y: 94 },
      end: { x: 190, y: 194 },
      durationMs: 320,
    });
  });

  it.each([
    { result: { type: 'save' as const, goalieContact: { x: 250, y: 80 } }, pattern: 8 },
    { result: { type: 'miss' as const, reason: 'wide' as const }, pattern: 18 },
    { result: { type: 'goal' as const, hitPoint: { x: 286, y: 60 } }, pattern: null },
  ])('signals a $result.type only when the puck reaches the result', async ({ result, pattern }) => {
    vi.useFakeTimers();
    const vibrate = vi.fn(() => true);
    Object.defineProperty(window.navigator, 'vibrate', { configurable: true, value: vibrate });

    render(
      <PlayView
        suppressedByModal={false}
        showIceCar={false}
        onBack={() => undefined}
        active
        seed="shot-haptics"
        goalieId={null}
        goalieConfig={beachGoalie}
        periodNumber={1}
        goals={0}
        shots={0}
        shotResolver={() => result}
        optimisticAddShot={() => undefined}
        submitShot={() => new Promise(() => undefined)}
        applyState={() => undefined}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'БРОСОК' }));
    expect(vibrate).not.toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTimeAsync(500));
    if (pattern === null) expect(vibrate).not.toHaveBeenCalled();
    else expect(vibrate).toHaveBeenCalledWith(pattern);
    expect(vibrate).toHaveBeenCalledTimes(pattern === null ? 0 : 1);
  });

  it('uses a medium impact for a shot that hits the post', async () => {
    vi.useFakeTimers();
    const vibrate = vi.fn(() => true);
    Object.defineProperty(window.navigator, 'vibrate', { configurable: true, value: vibrate });

    render(
      <PlayView
        suppressedByModal={false}
        showIceCar={false}
        onBack={() => undefined}
        active
        seed="shot-haptics"
        goalieId={null}
        goalieConfig={{ ...beachGoalie, goalAmplitude: 0 }}
        speedOverrides={{ goalFreq: 0.45, goalieFreq: 0.5, shooterFreq: 0.5, puckSpeed: 1.2 }}
        initialShooterElapsedMs={823}
        periodNumber={1}
        goals={0}
        shots={0}
        shotResolver={() => ({ type: 'miss', reason: 'wide' })}
        optimisticAddShot={() => undefined}
        submitShot={() => new Promise(() => undefined)}
        applyState={() => undefined}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'БРОСОК' }));
    await act(async () => vi.advanceTimersByTimeAsync(500));

    expect(screen.getByRole('status')).toHaveTextContent('ШТАНГА');
    expect(vibrate).toHaveBeenCalledOnce();
    expect(vibrate).toHaveBeenCalledWith(35);
  });

  it('continues an ordinary miss from the goal line to the end boards', async () => {
    vi.useFakeTimers();

    render(
      <PlayView
        suppressedByModal={false}
        showIceCar={false}
        onBack={() => undefined}
        active
        seed="puck-outcome-miss"
        goalieId={null}
        goalieConfig={beachGoalie}
        periodNumber={1}
        goals={0}
        shots={0}
        shotResolver={() => ({ type: 'miss', reason: 'wide' })}
        optimisticAddShot={() => undefined}
        submitShot={() => new Promise(() => undefined)}
        applyState={() => undefined}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'БРОСОК' }));
    await act(async () => vi.advanceTimersByTimeAsync(500));

    expect(puckOutcomePaths.at(-1)?.start).toEqual(puckShotPaths.at(-1)?.end);
    expect(puckOutcomePaths.at(-1)?.waypoint?.position.y).toBeGreaterThanOrEqual(18);
    expect(puckOutcomePaths.at(-1)?.end.y).toBeGreaterThan(
      puckOutcomePaths.at(-1)?.waypoint?.position.y ?? Number.POSITIVE_INFINITY,
    );
    expect(puckOutcomePaths.at(-1)?.durationMs).toBe(265);
  });

  it('reveals the optimistic scoreboard result only when the puck reaches the goal', async () => {
    vi.useFakeTimers();

    function Harness(): JSX.Element {
      const [score, setScore] = useState({ goals: 0, shots: 0 });
      return (
        <PlayView
          suppressedByModal={false}
          showIceCar={false}
          onBack={() => undefined}
          active
          seed="bonus-seed"
          goalieId={null}
          goalieConfig={beachGoalie}
          periodNumber={1}
          speedOverrides={{ goalFreq: 0.45, goalieFreq: 0.5, shooterFreq: 0.65, puckSpeed: 1.2 }}
          goals={score.goals}
          shots={score.shots}
          shotsTotal={30}
          shotResolver={() => ({ type: 'goal', hitPoint: { x: 286, y: 60 } })}
          optimisticAddShot={() =>
            setScore((current) => ({ goals: current.goals + 1, shots: current.shots + 1 }))
          }
          submitShot={() => new Promise(() => undefined)}
          applyState={() => undefined}
        />
      );
    }

    render(<Harness />);
    const scoreboard = screen.getByLabelText('Игровое табло');

    fireEvent.click(screen.getByRole('button', { name: 'БРОСОК' }));

    expect(scoreboard.textContent).toContain('ГОЛЫ00');
    expect(scoreboard.textContent).toContain('БРОСКИ00/30');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(434);
    });

    expect(scoreboard.textContent).toContain('ГОЛЫ01');
    expect(scoreboard.textContent).toContain('БРОСКИ01/30');
  });

  it('can display a scoreboard period independently from the simulation period', () => {
    render(
      <PlayView
        suppressedByModal={false}
        showIceCar={false}
        onBack={() => undefined}
        active
        seed="training-seed"
        goalieId={null}
        goalieConfig={beachGoalie}
        periodNumber={3}
        periodLabel="УПРАЖНЕНИЕ"
        scoreboardPeriodNumber={1}
        scoreboardPeriodsTotal={1}
        goals={0}
        shots={0}
        shotsTotal={500}
        optimisticAddShot={() => undefined}
        submitShot={async () => null}
        applyState={() => undefined}
      />,
    );

    expect(screen.getByLabelText('Игровое табло')).toHaveTextContent('УПРАЖНЕНИЕ1/1');
    expect(screen.getByText('УПРАЖНЕНИЕ')).toHaveClass('game-scoreboard__label--small');
  });

  it('blocks the primary action without stopping an active scene', () => {
    render(
      <PlayView
        suppressedByModal={false}
        showIceCar={false}
        onBack={() => undefined}
        active
        primaryActionBlocked
        seed="bonus-seed"
        goalieId={null}
        goalieConfig={beachGoalie}
        periodNumber={1}
        goals={0}
        shots={0}
        shotsTotal={30}
        shotButtonLabel="ПРОВЕРЯЕМ..."
        optimisticAddShot={() => undefined}
        submitShot={async () => null}
        applyState={() => undefined}
      />,
    );

    expect(screen.getByRole('button', { name: 'ПРОВЕРЯЕМ...' })).toBeDisabled();
  });

  it('keeps an inactive rink at goals-only when a blocking preview closes', async () => {
    const commonProps = {
      showIceCar: false,
      onBack: () => undefined,
      active: false,
      seed: 'bonus-seed',
      goalieId: null,
      goalieConfig: beachGoalie,
      periodNumber: 1,
      goals: 0,
      shots: 0,
      shotsTotal: 30,
      shotButtonLabel: 'НАЧАТЬ',
      inactiveAction: async () => null,
      entranceBeforeInactiveAction: true,
      goalsOnlyWhileInactive: true,
      optimisticAddShot: () => undefined,
      submitShot: async () => null,
      applyState: () => undefined,
    } as const;
    const view = render(<PlayView {...commonProps} suppressedByModal />);
    await act(async () => Promise.resolve());

    expect(playerContainers.at(-1)?.visible).toBe(false);
    expect(goalieContainers.at(-1)?.visible).toBe(false);

    view.rerender(<PlayView {...commonProps} suppressedByModal={false} />);

    expect(playerContainers.at(-1)?.visible).toBe(false);
    expect(goalieContainers.at(-1)?.visible).toBe(false);
    expect(screen.getByRole('button', { name: 'НАЧАТЬ' })).toBeEnabled();
  });

  it('does not hide an inactive rink just because its action plays an entrance first', async () => {
    render(
      <PlayView
        suppressedByModal={false}
        showIceCar={false}
        onBack={() => undefined}
        active={false}
        seed="daily-seed"
        goalieId={null}
        goalieConfig={beachGoalie}
        periodNumber={1}
        goals={0}
        shots={0}
        shotsTotal={30}
        shotButtonLabel="НАЧАТЬ"
        inactiveAction={async () => null}
        entranceBeforeInactiveAction
        optimisticAddShot={() => undefined}
        submitShot={async () => null}
        applyState={() => undefined}
      />,
    );
    await act(async () => Promise.resolve());

    expect(playerContainers.at(-1)?.visible).toBe(true);
    expect(goalieContainers.at(-1)?.visible).toBe(true);
  });

  it('announces an inactive action before its entrance animation starts', async () => {
    const onInactiveActionStart = vi.fn();
    const inactiveAction = vi.fn(async () => null);
    render(
      <PlayView
        suppressedByModal={false}
        showIceCar={false}
        onBack={() => undefined}
        active={false}
        seed="daily-seed"
        goalieId={null}
        goalieConfig={beachGoalie}
        periodNumber={1}
        goals={0}
        shots={0}
        shotsTotal={30}
        shotButtonLabel="НАЧАТЬ"
        inactiveAction={inactiveAction}
        onInactiveActionStart={onInactiveActionStart}
        entranceBeforeInactiveAction
        optimisticAddShot={() => undefined}
        submitShot={async () => null}
        applyState={() => undefined}
      />,
    );
    await act(async () => Promise.resolve());

    fireEvent.click(screen.getByRole('button', { name: 'НАЧАТЬ' }));

    expect(onInactiveActionStart).toHaveBeenCalledTimes(1);
    expect(inactiveAction).not.toHaveBeenCalled();
  });

  it('keeps a hidden goalkeeper out of the entrance animation', async () => {
    const commonProps = {
      showIceCar: false,
      onBack: () => undefined,
      seed: 'course-seed',
      goalieId: 'rookie',
      goalieConfig: beachGoalie,
      periodNumber: 1,
      goals: 0,
      shots: 0,
      optimisticAddShot: () => undefined,
      submitShot: async () => null,
      applyState: () => undefined,
      hideGoalie: true,
    } as const;
    const view = render(<PlayView {...commonProps} active={false} suppressedByModal />);
    await act(async () => Promise.resolve());

    view.rerender(<PlayView {...commonProps} active suppressedByModal={false} />);

    expect(goalieContainers.at(-1)?.visible).toBe(false);
  });

  it('keeps authoritative clocks continuous through the shot result pause', async () => {
    vi.useFakeTimers();
    let now = 1_000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const shotResolver: PlayShotResolver = vi.fn(() => ({ type: 'miss', reason: 'wide' }));
    const resolvedSnapshot = {
      initialSceneElapsedMs: 434,
      initialShooterElapsedMs: 0,
      receivedAtPerformanceMs: 1_434,
      clockRebaseKey: 'period-1',
    };
    const submitShot = vi.fn(async () => ({
      serverResult: 'miss' as const,
      state: resolvedSnapshot,
    }));
    const onResultVisibilityChange = vi.fn();
    const commonProps = {
      suppressedByModal: false,
      showIceCar: false,
      onBack: () => undefined,
      active: true,
      seed: 'bonus-seed',
      goalieId: null,
      goalieConfig: beachGoalie,
      periodNumber: 1,
      goals: 0,
      shotsTotal: 30,
      initialSceneElapsedMs: 0,
      initialShooterElapsedMs: 0,
      receivedAtPerformanceMs: 1_000,
      clockRebaseKey: 'period-1',
      speedOverrides: { goalFreq: 0.45, goalieFreq: 0.5, shooterFreq: 0.65, puckSpeed: 1.2 },
      continuousClockDuringResult: true,
      onResultVisibilityChange,
      freezeRenderingDuringResult: true,
      shotResolver,
      optimisticAddShot: () => undefined,
      submitShot,
      applyState: () => undefined,
    } as const;
    function applyResolvedState(snapshot: typeof resolvedSnapshot): void {
      view.rerender(
        <PlayView
          {...commonProps}
          {...snapshot}
          shots={1}
          applyResolvedState={applyResolvedState}
        />,
      );
    }
    const view = render(
      <PlayView {...commonProps} shots={0} applyResolvedState={applyResolvedState} />,
    );
    await act(async () => Promise.resolve());

    fireEvent.click(screen.getByRole('button', { name: 'БРОСОК' }));
    await act(async () => Promise.resolve());

    now = 1_434;
    act(() => tickerCallbacks.at(-1)?.());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(434);
    });
    expect(onResultVisibilityChange).toHaveBeenLastCalledWith(true);
    expect(tickerEvents.at(-1)).toBe('add');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(265);
    });
    expect(tickerEvents.at(-1)).toBe('remove');
    now = 2_434;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(735);
    });
    expect(onResultVisibilityChange).toHaveBeenLastCalledWith(false);
    expect(tickerEvents.at(-1)).toBe('add');
    act(() => tickerCallbacks.at(-1)?.());

    fireEvent.click(screen.getByRole('button', { name: 'БРОСОК' }));
    await act(async () => Promise.resolve());

    expect(shotResolver).toHaveBeenLastCalledWith(
      expect.objectContaining({
        input: expect.objectContaining({
          tapTime: 1_434,
          shooterTapTime: 1_000.666_666_666_666_6,
        }),
      }),
    );
  });

  it('holds the demonstration at impact until the next scene is rebased', async () => {
    vi.useFakeTimers();
    let now = 1_000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const clocks: number[] = [];
    const onResultComplete = vi.fn();
    const common = {
      suppressedByModal: false, showIceCar: false, onBack: () => undefined,
      active: true, seed: 'held-demonstration', goalieId: null,
      goalieConfig: beachGoalie, periodNumber: 1, goals: 0, shots: 0,
      speedOverrides: { goalFreq: 0.45, goalieFreq: 0.5, shooterFreq: 0.65, puckSpeed: 1.2 },
      holdSceneAfterResult: true, initialShooterElapsedMs: 2_000,
      receivedAtPerformanceMs: 1_000,
      onSceneClock: (sceneMs: number) => clocks.push(sceneMs),
      onResultComplete,
      shotResolver: () => ({ type: 'goal' as const, hitPoint: { x: 286, y: 60 } }),
      optimisticAddShot: () => undefined,
      submitShot: async () => ({ serverResult: 'goal' as const, state: {} }),
      applyState: () => undefined,
    };
    const view = render(<PlayView {...common} initialSceneElapsedMs={2_000}
      clockRebaseKey="demo-1" />);
    await act(async () => Promise.resolve());
    fireEvent.click(screen.getByRole('button', { name: 'БРОСОК' }));
    now = 1_434;
    act(() => tickerCallbacks.at(-1)?.());
    await act(async () => vi.advanceTimersByTimeAsync(434));
    now = 2_434;
    await act(async () => vi.advanceTimersByTimeAsync(1_000));
    expect(onResultComplete).toHaveBeenCalledTimes(1);
    act(() => tickerCallbacks.at(-1)?.());
    const heldClock = clocks.at(-1)!;
    now = 3_434;
    act(() => tickerCallbacks.at(-1)?.());
    expect(clocks.at(-1)).toBeCloseTo(heldClock, 3);
    view.rerender(<PlayView {...common} initialSceneElapsedMs={4_000}
      initialShooterElapsedMs={4_000} receivedAtPerformanceMs={3_434}
      clockRebaseKey="demo-2" />);
    act(() => tickerCallbacks.at(-1)?.());
    expect(clocks.at(-1)).toBeCloseTo(4_000, 1);
  });

  it('does not teleport the scene to an auto-shot timestamp', async () => {
    vi.useFakeTimers();
    const shotResolver = vi.fn(() => ({ type: 'miss' as const, reason: 'wide' as const }));
    render(<PlayView suppressedByModal={false} showIceCar={false}
      onBack={() => undefined} active seed="exact-demonstration" goalieId={null}
      goalieConfig={beachGoalie} periodNumber={1} goals={0} shots={0}
      initialSceneElapsedMs={1_660} initialShooterElapsedMs={1_660}
      autoShotDelayMs={100}
      shotResolver={shotResolver} optimisticAddShot={() => undefined}
      submitShot={async () => ({ serverResult: 'miss', state: {} })}
      applyState={() => undefined} />);
    await act(async () => vi.advanceTimersByTimeAsync(100));
    const shot = (shotResolver.mock.calls as unknown as Array<[{ input: { tapTime: number } }]>)[0]?.[0];
    expect(shot?.input.tapTime).toBeLessThan(2_000);
  });

  it('keeps the result visible until a delayed shot response can start the next window', async () => {
    vi.useFakeTimers();
    let resolveSubmit: ((value: { serverResult: 'miss'; state: { shots: number } }) => void) | null =
      null;
    const submitShot = vi.fn(
      () =>
        new Promise<{ serverResult: 'miss'; state: { shots: number } }>((resolve) => {
          resolveSubmit = resolve;
        }),
    );
    const onResultVisibilityChange = vi.fn();

    render(
      <PlayView
        suppressedByModal={false}
        showIceCar={false}
        onBack={() => undefined}
        active
        seed="delayed-endurance-response"
        goalieId={null}
        goalieConfig={beachGoalie}
        periodNumber={1}
        goals={0}
        shots={0}
        speedOverrides={{ goalFreq: 0.45, goalieFreq: 0.5, shooterFreq: 0.65, puckSpeed: 1.2 }}
        continuousClockDuringResult
        freezeRenderingDuringResult
        waitForShotResponseBeforeResultClose
        shotResolver={() => ({ type: 'miss', reason: 'wide' })}
        optimisticAddShot={() => undefined}
        submitShot={submitShot}
        applyState={() => undefined}
        onResultVisibilityChange={onResultVisibilityChange}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'БРОСОК' }));
    await act(async () => vi.advanceTimersByTimeAsync(1_500));

    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(onResultVisibilityChange).toHaveBeenLastCalledWith(true);

    await act(async () => {
      resolveSubmit?.({ serverResult: 'miss', state: { shots: 1 } });
      await Promise.resolve();
    });

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(onResultVisibilityChange).toHaveBeenLastCalledWith(false);
  });

  it('keeps the default result lifecycle independent from a delayed shot response', async () => {
    vi.useFakeTimers();
    const submitShot = vi.fn(() => new Promise<never>(() => undefined));

    render(
      <PlayView
        suppressedByModal={false}
        showIceCar={false}
        onBack={() => undefined}
        active
        seed="delayed-default-response"
        goalieId={null}
        goalieConfig={beachGoalie}
        periodNumber={1}
        goals={0}
        shots={0}
        speedOverrides={{ goalFreq: 0.45, goalieFreq: 0.5, shooterFreq: 0.65, puckSpeed: 1.2 }}
        shotResolver={() => ({ type: 'miss', reason: 'wide' })}
        optimisticAddShot={() => undefined}
        submitShot={submitShot}
        applyState={() => undefined}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'БРОСОК' }));
    await act(async () => vi.advanceTimersByTimeAsync(1_500));

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('reveals optimistic custom scoreboard counters only with the visual result', async () => {
    vi.useFakeTimers();
    const shotResolver: PlayShotResolver = vi.fn(() => ({
      type: 'goal',
      hitPoint: { x: 400, y: 190 },
    }));

    function Harness(): JSX.Element {
      const [goals, setGoals] = useState(0);
      const [shots, setShots] = useState(0);
      return (
        <PlayView
          suppressedByModal={false}
          showIceCar={false}
          onBack={() => undefined}
          active
          seed="bonus-seed"
          goalieId={null}
          goalieConfig={beachGoalie}
          periodNumber={1}
          goals={goals}
          shots={shots}
          speedOverrides={{
            goalFreq: 0.45,
            goalieFreq: 0.5,
            shooterFreq: 0.65,
            puckSpeed: 1.2,
          }}
          shotResolver={shotResolver}
          scoreboardModel={({ goals: visibleGoals, shots: visibleShots }) => ({
            rows: [
              {
                id: 'summary',
                metrics: [
                  {
                    id: 'goals-shots',
                    label: 'ГОЛЫ / БРОСКИ',
                    value: `${visibleGoals}/${visibleShots}`,
                  },
                ],
              },
            ],
          })}
          optimisticAddShot={() => {
            setGoals((value) => value + 1);
            setShots((value) => value + 1);
          }}
          submitShot={async () => null}
          applyState={() => undefined}
        />
      );
    }

    render(<Harness />);
    await act(async () => Promise.resolve());
    expect(screen.getByText('0/0')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'БРОСОК' }));
    expect(screen.getByText('0/0')).toBeInTheDocument();
    expect(screen.queryByText('1/1')).toBeNull();

    await act(async () => vi.advanceTimersByTimeAsync(434));
    expect(screen.getByText('1/1')).toBeInTheDocument();
  });

  it('does not accumulate a rejected shot in the next authoritative clock relation', async () => {
    // A rejected request is not part of the server shot history. Its visual flight must not
    // remain in the shooter/scene clock delta, regardless of how many accepted shots the
    // admin-configured game contains.
    vi.useFakeTimers();
    let now = 1_000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const shotResolver: PlayShotResolver = vi.fn(() => ({ type: 'miss', reason: 'wide' }));

    render(
      <PlayView
        suppressedByModal={false}
        showIceCar={false}
        onBack={() => undefined}
        active
        seed="bonus-seed"
        goalieId={null}
        goalieConfig={beachGoalie}
        periodNumber={1}
        goals={0}
        shots={55}
        shotsTotal={100}
        initialSceneElapsedMs={80_000}
        initialShooterElapsedMs={58_333.333_333_333_33}
        receivedAtPerformanceMs={1_000}
        clockRebaseKey="period-1"
        speedOverrides={{ goalFreq: 0.45, goalieFreq: 0.5, shooterFreq: 0.65, puckSpeed: 1.2 }}
        shotResolver={shotResolver}
        optimisticAddShot={() => undefined}
        submitShot={async () => null}
        applyState={() => undefined}
      />,
    );
    await act(async () => Promise.resolve());

    fireEvent.click(screen.getByRole('button', { name: 'БРОСОК' }));
    await act(async () => Promise.resolve());

    now = 2_434;
    act(() => tickerCallbacks.at(-1)?.());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_434);
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'БРОСОК' }));
      await Promise.resolve();
    });

    expect(shotResolver).toHaveBeenLastCalledWith(
      expect.objectContaining({
        input: expect.objectContaining({
          tapTime: 81_434,
          shooterTapTime: 59_767.333_333_333_33,
        }),
      }),
    );
  });

  it('rebases a rejected final shot from the refreshed server timing before the retry', async () => {
    // Break caught: the rejected request resolved before React committed the refreshed daily
    // snapshot, so an immediate rebase reused stale clocks and made several retries fail.
    vi.useFakeTimers();
    let now = 1_000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const shotResolver: PlayShotResolver = vi.fn(() => ({ type: 'miss', reason: 'wide' }));
    let resolveSubmit: ((value: null) => void) | undefined;
    const submitShot = vi.fn(
      () =>
        new Promise<null>((resolve) => {
          resolveSubmit = resolve;
        }),
    );
    const commonProps = {
      suppressedByModal: false,
      showIceCar: false,
      onBack: () => undefined,
      active: true,
      seed: 'daily-seed',
      goalieId: null,
      goalieConfig: beachGoalie,
      periodNumber: 1,
      speedOverrides: { goalFreq: 0.45, goalieFreq: 0.5, shooterFreq: 0.65, puckSpeed: 1.2 },
      goals: 29,
      shots: 29,
      shotsTotal: 30,
      shotResolver,
      optimisticAddShot: () => undefined,
      submitShot,
      applyState: () => undefined,
    } as const;
    const view = render(
      <PlayView
        {...commonProps}
        initialSceneElapsedMs={1_000}
        initialShooterElapsedMs={1_000}
        receivedAtPerformanceMs={1_000}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'БРОСОК' }));
    now = 2_500;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_500);
      resolveSubmit?.(null);
      await Promise.resolve();
    });

    view.rerender(
      <PlayView
        {...commonProps}
        initialSceneElapsedMs={10_000}
        initialShooterElapsedMs={8_000}
        receivedAtPerformanceMs={2_500}
      />,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20);
    });

    fireEvent.click(screen.getByRole('button', { name: 'БРОСОК' }));

    expect(shotResolver).toHaveBeenLastCalledWith(
      expect.objectContaining({
        input: expect.objectContaining({ tapTime: 10_000, shooterTapTime: 8_000 }),
      }),
    );
  });

  it('applies a fast authoritative result only after the flight and result pause', async () => {
    // This catches a completed, failed, or break DTO replacing the rink during its final animation.
    vi.useFakeTimers();
    vi.spyOn(performance, 'now').mockReturnValue(1_000);
    const applyState = vi.fn();
    const applyResolvedState = vi.fn();
    const submitShot = vi.fn(async () => ({
      serverResult: 'goal' as const,
      state: { status: 'completed' as const, rewardGranted: true },
    }));

    render(
      <PlayView
        suppressedByModal={false}
        showIceCar={false}
        onBack={() => undefined}
        active
        seed="bonus-seed"
        goalieId={null}
        goalieConfig={beachGoalie}
        periodNumber={1}
        speedOverrides={{ goalFreq: 0.45, goalieFreq: 0.5, shooterFreq: 0.65, puckSpeed: 1.2 }}
        goals={2}
        shots={2}
        shotsTotal={3}
        shotResolver={() => ({ type: 'goal', hitPoint: { x: 286, y: 60 } })}
        optimisticAddShot={() => undefined}
        submitShot={submitShot}
        applyState={applyState}
        applyResolvedState={applyResolvedState}
      />,
    );

    const shotButton = screen.getByRole('button', { name: 'БРОСОК' });
    await act(async () => {
      fireEvent.click(shotButton);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(shotButton).toBeDisabled();
    expect(applyResolvedState).not.toHaveBeenCalled();
    expect(applyState).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_430);
    });
    expect(applyResolvedState).not.toHaveBeenCalled();
    expect(shotButton).toBeDisabled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(applyResolvedState).toHaveBeenCalledTimes(1);
    expect(applyResolvedState).toHaveBeenCalledWith({
      status: 'completed',
      rewardGranted: true,
    });
    expect(applyState).not.toHaveBeenCalled();
  });

  it('keeps the default result copy when no override is supplied', async () => {
    vi.useFakeTimers();
    render(
      <PlayView
        suppressedByModal={false}
        showIceCar={false}
        onBack={() => undefined}
        active
        seed="result-copy-seed"
        goalieId={null}
        goalieConfig={beachGoalie}
        periodNumber={1}
        goals={0}
        shots={0}
        shotResolver={() => ({ type: 'save', goalieContact: { x: 286, y: 80 } })}
        optimisticAddShot={() => undefined}
        submitShot={() => new Promise(() => undefined)}
        applyState={() => undefined}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'БРОСОК' }));
    await act(async () => vi.advanceTimersByTimeAsync(500));

    expect(screen.getByRole('status')).toHaveTextContent('СЭЙВ');
  });

  it('uses result copy only when an override is supplied', async () => {
    vi.useFakeTimers();
    render(
      <PlayView
        suppressedByModal={false}
        showIceCar={false}
        onBack={() => undefined}
        active
        seed="result-copy-seed"
        goalieId={null}
        goalieConfig={beachGoalie}
        periodNumber={1}
        goals={0}
        shots={0}
        resultCopy={{ save: 'Ещё раз' }}
        shotResolver={() => ({ type: 'save', goalieContact: { x: 286, y: 80 } })}
        optimisticAddShot={() => undefined}
        submitShot={() => new Promise(() => undefined)}
        applyState={() => undefined}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'БРОСОК' }));
    await act(async () => vi.advanceTimersByTimeAsync(500));

    expect(screen.getByRole('status')).toHaveTextContent('Ещё раз');
    expect(screen.getByRole('status')).not.toHaveTextContent('СЭЙВ');
  });

  it('replaces the endurance timer with an inline shot result and then restores it', async () => {
    vi.useFakeTimers();
    render(
      <PlayView
        suppressedByModal={false}
        showIceCar={false}
        onBack={() => undefined}
        active
        seed="endurance-inline-result"
        goalieId={null}
        goalieConfig={beachGoalie}
        periodNumber={1}
        goals={0}
        shots={0}
        statusNotice="6,2"
        statusNoticeClassName="bonus-game-endurance-notice"
        inlineResultNotice
        resultCopy={{ goal: 'ГОЛ', save: 'СЭЙВ', miss: 'МИМО' }}
        shotResolver={() => ({ type: 'save', goalieContact: { x: 286, y: 80 } })}
        optimisticAddShot={() => undefined}
        submitShot={async () => ({ serverResult: 'save', state: {} })}
        applyState={() => undefined}
      />,
    );

    await act(async () => vi.advanceTimersByTimeAsync(0));
    expect(screen.getByRole('status')).toHaveTextContent('6,2');

    fireEvent.click(screen.getByRole('button', { name: 'БРОСОК' }));
    await act(async () => vi.advanceTimersByTimeAsync(500));

    expect(screen.getByRole('status')).toHaveTextContent('СЭЙВ');
    expect(screen.getByRole('status')).toHaveClass(
      'bonus-game-endurance-notice',
      'game-inline-result-notice',
      'game-inline-result-notice--save',
      'initial-training-feedback-notice--warning',
    );

    await act(async () => vi.advanceTimersByTimeAsync(1_000));
    expect(screen.getByRole('status')).toHaveTextContent('6,2');
  });

  it('reconciles visible result copy with a fast authoritative server result', async () => {
    vi.useFakeTimers();
    render(
      <PlayView
        suppressedByModal={false}
        showIceCar={false}
        onBack={() => undefined}
        active
        seed="authoritative-copy-seed"
        goalieId={null}
        goalieConfig={beachGoalie}
        periodNumber={1}
        goals={0}
        shots={0}
        resultCopy={{ goal: 'Первая шайба!', save: 'Ещё раз' }}
        shotResolver={() => ({ type: 'goal', hitPoint: { x: 286, y: 60 } })}
        optimisticAddShot={() => undefined}
        submitShot={async () => ({ serverResult: 'save', state: {} })}
        applyState={() => undefined}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'БРОСОК' }));
    await act(async () => {
      await Promise.resolve();
      await vi.advanceTimersByTimeAsync(500);
    });

    expect(screen.getByRole('status')).toHaveTextContent('Ещё раз');
    expect(screen.getByRole('status')).not.toHaveTextContent('Первая шайба!');
  });

  it('recovers from a rejected shot submission and reports the retryable error', async () => {
    vi.useFakeTimers();
    const onSubmitError = vi.fn();
    const submitShot = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ serverResult: 'miss', state: {} });
    render(
      <PlayView
        suppressedByModal={false}
        showIceCar={false}
        onBack={() => undefined}
        active
        seed="submit-retry-seed"
        goalieId={null}
        goalieConfig={beachGoalie}
        periodNumber={1}
        goals={0}
        shots={0}
        shotResolver={() => ({ type: 'miss', reason: 'wide' })}
        optimisticAddShot={() => undefined}
        submitShot={submitShot}
        applyState={() => undefined}
        onSubmitError={onSubmitError}
      />,
    );
    const shotButton = screen.getByRole('button', { name: 'БРОСОК' });

    await act(async () => {
      fireEvent.click(shotButton);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(onSubmitError).toHaveBeenCalledTimes(1);
    await act(async () => vi.advanceTimersByTimeAsync(1_500));
    await act(async () => {
      fireEvent.click(shotButton);
      await Promise.resolve();
    });

    expect(submitShot).toHaveBeenCalledTimes(2);
  });

  it('does not report a rejected shot after unmount', async () => {
    let rejectShot!: (error: unknown) => void;
    const pending = new Promise<never>((_resolve, reject) => {
      rejectShot = reject;
    });
    const onSubmitError = vi.fn();
    const view = render(
      <PlayView
        suppressedByModal={false}
        showIceCar={false}
        onBack={() => undefined}
        active
        seed="stale-submit-seed"
        goalieId={null}
        goalieConfig={beachGoalie}
        periodNumber={1}
        goals={0}
        shots={0}
        shotResolver={() => ({ type: 'miss', reason: 'wide' })}
        optimisticAddShot={() => undefined}
        submitShot={() => pending}
        applyState={() => undefined}
        onSubmitError={onSubmitError}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'БРОСОК' }));
    view.unmount();
    rejectShot(new Error('late'));
    await act(async () => Promise.resolve());

    expect(onSubmitError).not.toHaveBeenCalled();
  });

  it('can hide its internal back action and shorten animation for reduced motion', async () => {
    vi.useFakeTimers();
    const applyState = vi.fn();
    render(
      <PlayView
        suppressedByModal={false}
        showIceCar={false}
        onBack={() => undefined}
        hideBackAction
        reduceMotion
        active
        seed="reduced-motion-seed"
        goalieId={null}
        goalieConfig={beachGoalie}
        periodNumber={1}
        goals={0}
        shots={0}
        shotResolver={() => ({ type: 'miss', reason: 'wide' })}
        optimisticAddShot={() => undefined}
        submitShot={async () => ({ serverResult: 'miss', state: {} })}
        applyState={applyState}
      />,
    );

    expect(screen.queryByRole('button', { name: 'К режимам' })).not.toBeInTheDocument();
    const controls = screen.getByRole('button', { name: 'БРОСОК' }).parentElement;
    expect(controls).toHaveClass('play-controls');
    expect(controls?.children).toHaveLength(3);
    expect(controls?.firstElementChild).toHaveClass('play-controls__back-slot');
    expect(screen.getByRole('button', { name: 'БРОСОК' })).toHaveStyle({ gridColumn: '2' });
    fireEvent.click(screen.getByRole('button', { name: 'БРОСОК' }));
    await act(async () => vi.advanceTimersByTimeAsync(5));
    expect(applyState).toHaveBeenCalledWith({});
  });

  it('renders the local shot presentation and replaces it with authoritative details', async () => {
    vi.useFakeTimers();
    let resolveShot:
      | ((value: {
          serverResult: 'goal';
          state: { total: number };
          resultPresentation: { title: string; details: string[] };
        }) => void)
      | undefined;
    render(
      <PlayView<{ total: number }>
        suppressedByModal={false}
        showIceCar={false}
        onBack={() => undefined}
        reduceMotion
        active
        seed="marksmanship-seed"
        goalieId={null}
        goalieConfig={beachGoalie}
        periodNumber={1}
        goals={0}
        shots={0}
        shotResolver={() => ({ type: 'goal', hitPoint: { x: 286, y: 60 } })}
        onShotResolved={() => ({
          title: 'ГОЛ',
          details: ['+170', 'Точный момент · противоход'],
        })}
        optimisticAddShot={() => undefined}
        submitShot={() =>
          new Promise((resolve) => {
            resolveShot = resolve;
          })
        }
        applyState={() => undefined}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'БРОСОК' }));
    await act(async () => vi.advanceTimersByTimeAsync(0));

    expect(screen.getByRole('status')).toHaveTextContent('ГОЛ+170Точный момент · противоход');

    await act(async () => {
      resolveShot?.({
        serverResult: 'goal',
        state: { total: 155 },
        resultPresentation: { title: 'ГОЛ', details: ['+155', 'Узкое окно'] },
      });
      await Promise.resolve();
    });

    expect(screen.getByRole('status')).toHaveTextContent('ГОЛ+155Узкое окно');
  });

  it('applies the centered endurance notice variant to its in-rink timer', async () => {
    render(
      <PlayView
        suppressedByModal={false}
        showIceCar={false}
        onBack={() => undefined}
        active
        seed="endurance-notice-seed"
        goalieId={null}
        goalieConfig={beachGoalie}
        periodNumber={1}
        goals={0}
        shots={0}
        statusNotice="7,0"
        statusNoticeClassName="bonus-game-endurance-notice"
        optimisticAddShot={() => undefined}
        submitShot={() => new Promise(() => undefined)}
        applyState={() => undefined}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('7,0')).toHaveClass(
        'bonus-game-endurance-notice',
      );
    });
  });

  it('renders a scoreboard accessory directly below the in-rink scoreboard', () => {
    render(
      <PlayView
        suppressedByModal={false}
        showIceCar={false}
        onBack={() => undefined}
        active
        seed="scoreboard-accessory-seed"
        goalieId={null}
        goalieConfig={beachGoalie}
        periodNumber={1}
        goals={0}
        shots={0}
        scoreboardAccessory={<div aria-label="До обязательного гола">7,0</div>}
        optimisticAddShot={() => undefined}
        submitShot={() => new Promise(() => undefined)}
        applyState={() => undefined}
      />,
    );

    const accessory = screen.getByLabelText('До обязательного гола');
    expect(accessory.closest('.game-scoreboard-overlay')).toBeInTheDocument();
    expect(accessory.previousElementSibling).toHaveAttribute('aria-label', 'Игровое табло');
  });

  it('does not apply a resolved shot after its game session is no longer current', async () => {
    vi.useFakeTimers();
    vi.spyOn(performance, 'now').mockReturnValue(1_000);
    const applyState = vi.fn();
    let current = true;
    render(
      <PlayView
        suppressedByModal={false}
        showIceCar={false}
        onBack={() => undefined}
        active
        seed="session-a"
        goalieId={null}
        goalieConfig={beachGoalie}
        periodNumber={1}
        speedOverrides={{ goalFreq: 0.45, goalieFreq: 0.5, shooterFreq: 0.65, puckSpeed: 1.2 }}
        goals={2}
        shots={2}
        shotsTotal={3}
        shotResolver={() => ({ type: 'goal', hitPoint: { x: 286, y: 60 } })}
        optimisticAddShot={() => undefined}
        submitShot={async () => ({
          serverResult: 'goal',
          state: { session: 'a', status: 'completed' },
          isCurrent: () => current,
        })}
        applyState={applyState}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'БРОСОК' }));
    await act(async () => Promise.resolve());
    current = false;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_500);
    });
    expect(applyState).not.toHaveBeenCalled();
  });

it('stops a beach shot in deep water without a rebound or a second tap', async () => {
  vi.useFakeTimers();
  const submit = vi.fn(() => new Promise<never>(() => undefined));
  render(<PlayView suppressedByModal={false} showIceCar={false} onBack={() => undefined}
    active seed="beach-water-test" goalieId={null} goalieConfig={beachGoalie} periodNumber={1}
    goals={0} shots={0} beachEnvironment={{ version: 1, meltDurationMs: 150000, finalSpeedMultiplier: .85,
      puddles: [{ id: 'water', x: 286, y: 300, radiusX: 286, radiusY: 50, deepRatio: 1,
        speedMultiplier: .65, warningMs: 0, activeMs: 0, fullMs: 0, initialScale: 1 }] }}
    optimisticAddShot={() => undefined} submitShot={submit} applyState={() => undefined} />);
  fireEvent.click(screen.getByRole('button', { name: 'БРОСОК' }));
  fireEvent.click(screen.getByRole('button', { name: 'БРОСОК' }));
  expect(submit).toHaveBeenCalledTimes(1);
  await act(async () => { await vi.advanceTimersByTimeAsync(700); });
  expect(screen.getByText('Шайба застряла в луже')).toBeInTheDocument();
  expect(puckOutcomePaths).toHaveLength(0);
});

  it.each([
    {kind: 'save', time: 0, pattern: 8},
    {kind: 'glove', time: 0, pattern: 8},
    {kind: 'miss', time: 2000, pattern: 18},
    {kind: 'post', time: 823, pattern: 35},
  ])('renders Beach $kind motion and impact feedback outside water', async ({kind, time, pattern}) => {
    vi.useFakeTimers();
    const vibrate = vi.fn(() => true);
    Object.defineProperty(window.navigator, 'vibrate', {configurable: true, value: vibrate});
    catches.mockClear();
    const resolver = vi.spyOn(gameCore, 'resolveBeachCourtShot').mockImplementation((input,cfg,seed,index,_water,offsets) => {
      const box = gameCore.getPerspectiveCourtGoalieHitbox(input,cfg,seed,index,gameCore.STICK_NEUTRAL,offsets);
      const x = kind === 'glove' ? box.xMax - 1 : kind === 'save' ? box.centerX : 286;
      const flight = gameCore.traceBeachPuckFlight({x, startY:580, endY:60, speedPerMs:1.2, puddles:[]});
      return {
        result: kind === 'save' || kind === 'glove'
          ? {type:'save', goalieContact:{x,y:80}} : {type:'miss',reason:'wide'},
        blockedByWater:false, flight,
      };
    });
    try {
      render(<PlayView suppressedByModal={false} showIceCar={false} onBack={() => undefined}
        active seed={kind === 'miss' ? 'puck-outcome-miss' : 'shot-haptics'} goalieId={null} goalieConfig={{...beachGoalie,goalAmplitude:0}}
        speedOverrides={{goalFreq:.45,goalieFreq:.5,shooterFreq:.5,puckSpeed:1.2}}
        puckOptions={{visualYScale:.9,visualYOffset:8,flightVisualYOffset:6}}
        initialShooterElapsedMs={time} periodNumber={1} goals={0} shots={0}
        beachEnvironment={{version:1,meltDurationMs:150000,finalSpeedMultiplier:.85,puddles:[]}}
        optimisticAddShot={() => undefined} submitShot={() => new Promise(() => undefined)} applyState={() => undefined}/>);
      fireEvent.click(screen.getByRole('button',{name:'БРОСОК'}));
      await act(async () => vi.advanceTimersByTimeAsync(700));
      if (kind === 'glove') {
        expect(catches).toHaveBeenCalledTimes(1);
        expect(puckOutcomePaths).toHaveLength(0);
        expect(vibrate).toHaveBeenCalledWith(pattern);
        return;
      }
      expect(catches).not.toHaveBeenCalled();
      expect(puckOutcomePaths).toHaveLength(1);
      // Default perspective options add a flight offset only during outcome motion.
      const shotEnd = puckShotPaths.at(-1)!.end;
      const reboundStart = puckOutcomePaths.at(-1)!.start;
      expect(reboundStart.x).toBe(shotEnd.x);
      expect(reboundStart.y * .9 + 6).toBeCloseTo(shotEnd.y * .9);
      if (kind === 'miss') expect(puckOutcomePaths.at(-1)!.waypoint).toBeDefined();
      expect(vibrate).toHaveBeenCalledWith(pattern);
    } finally {resolver.mockRestore();}
  });

  it.each(['tired', 'exhausted_stop', 'stumble'] as const)(
    'keeps challenge content-width styling in %s state', async state => {
      render(<PlayView suppressedByModal={false} showIceCar={false} onBack={() => undefined}
        active seed="challenge-notice-width" goalieId={null} goalieConfig={beachGoalie}
        periodNumber={1} goals={0} shots={0} statusNotice="Лёд тает"
        statusNoticeClassName="bonus-challenge-environment-notice" statusNoticeUnderScoreboard
        duelCondition={() => ({puckSpeedDelta:0,shooterSpeedMultiplier:.765,canShoot:state === 'tired',
          status:state === 'exhausted_stop' ? 'exhausted_stop' : 'tired',fatigueLevel:'medium',
          stumbleActive:state === 'stumble',shooterXOffsetPx:0,fatigueMs:31000,
          nutritionConsumed:0,skatesConsumed:0})}
        optimisticAddShot={() => undefined} submitShot={() => new Promise(() => undefined)}
        applyState={() => undefined}/>);
      const notice = screen.getByRole('status');
      expect(notice).toHaveClass('bonus-challenge-environment-notice','fitted-scoreboard-notice');
      expect(screen.getAllByRole('status')).toHaveLength(1);
    });

});

it('keeps shots available with a separate right-side fight challenge', async () => {
  render(<PlayView suppressedByModal={false} showIceCar={false} onBack={() => undefined}
    active seed="fight-offer" goalieId={null} goalieConfig={beachGoalie} periodNumber={1} goals={0} shots={0}
    hudAddon={<span>Inventory</span>} rightHudAddon={<button>Fight</button>}
    optimisticAddShot={() => undefined} submitShot={() => new Promise(() => undefined)} applyState={() => undefined} />);
  await waitFor(() => expect(playerContainers.length).toBeGreaterThan(0));
  expect(playerContainers.at(-1)?.visible).toBe(true);
  expect(goalieContainers.at(-1)?.visible).toBe(true);
  expect(screen.getByRole('button', { name: 'Fight' }).parentElement).toHaveStyle({ right: 'clamp(10px, 4.2%, 22px)' });
  expect(screen.getByRole('button', { name: /БРОСОК/ })).not.toBeDisabled();
});

it('buffers the next duel shot after presentation without overlapping requests or reusing indices', async () => {
  vi.useFakeTimers();
  const confirmations: Array<(value: {serverResult: 'miss'; state: object}) => void> = [];
  const submit = vi.fn(() => new Promise<{serverResult: 'miss'; state: object}>(resolve => confirmations.push(resolve)));
  function PipelineHarness() {
    const [shots, setShots] = useState(0);
    return <PlayView suppressedByModal={false} showIceCar={false} onBack={() => undefined}
      active seed="buffered-duel" goalieId={null} goalieConfig={beachGoalie} periodNumber={1}
      goals={0} shots={shots} maxPendingShots={2}
      shotResolver={() => ({type:'miss',reason:'wide'})}
      optimisticAddShot={() => setShots(count => count + 1)} submitShot={submit} applyState={() => undefined}/>;
  }
  render(<PipelineHarness/>);
  fireEvent.click(screen.getByRole('button', {name:'БРОСОК'}));
  await act(async () => vi.advanceTimersByTimeAsync(1500));
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(screen.getByRole('button', {name:'БРОСОК'})).toBeEnabled();
  fireEvent.click(screen.getByRole('button', {name:'БРОСОК'}));
  expect(submit).toHaveBeenCalledTimes(1);
  await act(async () => vi.advanceTimersByTimeAsync(1500));
  expect(screen.getByRole('button', {name:/СИНХРОНИЗАЦИЯ/})).toBeDisabled();
  await act(async () => { confirmations[0]!({serverResult:'miss',state:{}}); });
  expect(submit).toHaveBeenCalledTimes(2);
  expect((submit.mock.calls as unknown as Array<[{shotIndex:number}]>).map(call => call[0].shotIndex)).toEqual([1,2]);
  expect(screen.getByRole('button', {name:'БРОСОК'})).toBeEnabled();
  await act(async () => { confirmations[1]!({serverResult:'miss',state:{}}); });
});

it('does not replace the current buffered shot presentation with an older acknowledgement', async () => {
  vi.useFakeTimers();
  const replies: Array<(value:{serverResult:'goal'|'miss';state:object})=>void>=[];
  const submit=vi.fn(()=>new Promise<{serverResult:'goal'|'miss';state:object}>(resolve=>replies.push(resolve)));
  function Harness() {
    const [shots,setShots]=useState(0);
    return <PlayView suppressedByModal={false} showIceCar={false} onBack={()=>undefined}
      active seed="buffered-result-owner" goalieId={null} goalieConfig={beachGoalie} periodNumber={1}
      goals={0} shots={shots} maxPendingShots={2} resultCopy={{goal:'OLD_ACK_GOAL',save:'SAVE',miss:'CURRENT_MISS'}}
      shotResolver={()=>({type:'miss',reason:'wide'})} optimisticAddShot={()=>setShots(n=>n+1)}
      submitShot={submit} applyState={()=>undefined}/>;
  }
  render(<Harness/>);
  fireEvent.click(screen.getByRole('button',{name:'БРОСОК'}));
  await act(async()=>vi.advanceTimersByTimeAsync(1500));
  fireEvent.click(screen.getByRole('button',{name:'БРОСОК'}));
  await act(async()=>vi.advanceTimersByTimeAsync(500));
  expect(screen.getByText('CURRENT_MISS')).toBeInTheDocument();
  await act(async()=>{replies[0]!({serverResult:'goal',state:{}});});
  expect(screen.getByText('CURRENT_MISS')).toBeInTheDocument();
  expect(screen.queryByText('OLD_ACK_GOAL')).not.toBeInTheDocument();
  await act(async()=>{replies[1]!({serverResult:'miss',state:{}});});
});
