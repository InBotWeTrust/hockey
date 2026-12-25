import { describe, expect, it, vi } from 'vitest';
import type { Ticker } from 'pixi.js';
import { getAdvancedTrainingEpisode, sampleAdvancedTrainingEpisode, getBonusChallengeShooterMotionTime,
  createRhythmMovementSampler, simulateGoal, simulateGoalie, getSessionPhaseOffsets, type GoalieConfig } from '@hockey/game-core';
import { createGameLoop } from './loop.js';

const stationaryCustomGoalie: GoalieConfig = {
  id: 'bonus:beach:p1',
  name: 'Пляж',
  pattern: 'linear',
  hp: 0,
  baseReward: 0,
  firstClearBonus: 0,
  speed: 0,
  amplitude: 0,
  frequency: 0.5,
  goalAmplitude: 0,
  goalFrequency: 0.45,
};

function makeLoop(overrides: Partial<Parameters<typeof createGameLoop>[0]> = {}) {
  return createGameLoop({
    goalRenderer: { update: vi.fn() } as never,
    goalieRenderer: { update: vi.fn() } as never,
    playerRenderer: { update: vi.fn() } as never,
    puckRenderer: {
      isHeld: () => false,
      isFlying: () => false,
      resetAtStart: vi.fn(),
      update: vi.fn(),
    } as never,
    getScale: () => ({ factor: 1, offsetX: 0, offsetY: 0 }),
    getSeed: () => 'seed',
    getShotIndex: () => 1,
    getGoalieId: () => null,
    ...overrides,
  });
}

type TestTicker = Ticker & {
  add: ReturnType<typeof vi.fn>;
  remove: ReturnType<typeof vi.fn>;
  elapsedMS: number;
};

function makeTicker(): TestTicker {
  return {
    add: vi.fn(),
    remove: vi.fn(),
    elapsedMS: 16,
  } as unknown as TestTicker;
}

describe('createGameLoop', () => {

  it.each(['express','express_plus','classic','sniper','marathon','rhythm'])('preserves flight, frozen result and smooth resume in %s', (kind) => {
    const now=vi.spyOn(performance,'now').mockReturnValue(1000);
    const player=vi.fn(),goal=vi.fn(),goalie=vi.fn(),puck=vi.fn();
    const sample=createRhythmMovementSampler({seed:'sequence',userId:'local',periodNumber:1,elapsedMs:0,movementDistancePx:0,baseLaneWidthPx:600,baselineShooterSpeed:.75,currentShooterSpeed:.75,loadout:{stick:null,skates:null,nutrition:null}});
    const loop=makeLoop({getGoalieId:()=> 'rookie',getSeed:()=> 'sequence',
      getSpeedOverrides:()=>({goalFreq:.5,goalieFreq:.6,shooterFreq:.75,puckSpeed:.85}),
      playerRenderer:{update:player} as never,goalRenderer:{update:goal} as never,goalieRenderer:{update:goalie} as never,
      puckRenderer:{isHeld:()=>true,isFlying:()=>false,resetAtStart:vi.fn(),update:puck} as never,
      ...(kind==='rhythm'?{getShooterMotionTime:(ms:number,pauses:readonly {tapTime:number;flightMs:number}[])=>sample.motionAt(ms,pauses)}:{})});
    const ticker=makeTicker();loop.attach(ticker);const tick=ticker.add.mock.calls[0]![0] as ()=>void;
    now.mockReturnValue(1100);tick();
    const startPlayer=player.mock.calls.at(-1)![1],startGoal=goal.mock.calls.at(-1)![1];
    loop.beginShooterPause(400);
    now.mockReturnValue(1300);tick();
    expect(player.mock.calls.at(-1)![1]).toBeCloseTo(startPlayer,8);
    expect(goal.mock.calls.at(-1)![1]).not.toBe(startGoal);
    now.mockReturnValue(1500);tick();loop.beginScenePause();
    const scene=loop.getSceneT(),frozenPlayer=player.mock.calls.at(-1)![1],frozenGoal=goal.mock.calls.at(-1)![1],frozenGoalie=JSON.stringify(goalie.mock.calls.at(-1)![0]);
    const puckFrames=puck.mock.calls.length;
    for(const time of [1600,1800,2100,2499,2500]){now.mockReturnValue(time);tick();
      expect(loop.getSceneT()).toBe(scene);
      expect(player.mock.calls.at(-1)![1]).toBeCloseTo(frozenPlayer,8);
      expect(goal.mock.calls.at(-1)![1]).toBe(frozenGoal);
      expect(JSON.stringify(goalie.mock.calls.at(-1)![0])).toBe(frozenGoalie);
    }
    expect(puck.mock.calls.length).toBeGreaterThan(puckFrames);
    loop.endScenePause();loop.endShooterPause();now.mockReturnValue(2516);tick();
    expect(loop.getSceneT()).toBe(scene+16);
    expect(Math.abs(player.mock.calls.at(-1)![1]-frozenPlayer)).toBeLessThan(20);
    loop.detach();now.mockRestore();
  });
  it('excludes modal time when reattaching the same scene', () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
    const goal = vi.fn();
    const loop = makeLoop({ getGoalieId: () => 'rookie', goalRenderer: { update: goal } as never });
    const ticker = makeTicker();
    loop.attach(ticker);
    const tick = ticker.add.mock.calls[0]![0] as () => void;
    now.mockReturnValue(1500); tick();
    const before = loop.getShooterT();
    const goalBefore = goal.mock.calls.at(-1)![1];
    loop.detach(true);
    now.mockReturnValue(31500);
    loop.attach(ticker); tick();
    expect(loop.getShooterT()).toBe(before);
    expect(goal.mock.calls.at(-1)![1]).toBe(goalBefore);
    now.mockReturnValue(31516); tick();
    expect(loop.getShooterT()).toBe(before + 16);
    loop.detach(); now.mockRestore();
  });

  it('keeps zero-frequency tutorial goals centered across time', () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
    const goal = vi.fn();
    const loop = makeLoop({ getGoalieId: () => 'rookie',
      goalRenderer: { update: goal } as never,
      getSpeedOverrides: () => ({ goalFreq: 0, goalieFreq: 0.65, shooterFreq: 0.8, puckSpeed: 1 }),
    });
    const ticker = makeTicker(); loop.attach(ticker);
    const tick = ticker.add.mock.calls[0]![0] as () => void;
    tick();
    now.mockReturnValue(7000); tick();
    expect(goal.mock.calls.map((call) => call[1])).toEqual([0, 0]);
    loop.detach(); now.mockRestore();
  });

  it('uses an opt-in skid pose without pausing or changing the shot clock', () => {
    const now=vi.spyOn(performance,'now').mockReturnValue(1000);
    const player=vi.fn();
    const loop=makeLoop({getGoalieId:()=> 'rookie',getSkidVisual:()=>({target:'player',ageMs:10}),
      playerRenderer:{update:player} as never});
    const ticker=makeTicker();loop.attach(ticker);const tick=ticker.add.mock.calls[0]![0] as ()=>void;
    tick();expect(player.mock.calls.at(-1)![3].stumbling).toBe(true);
    now.mockReturnValue(1100);tick();expect(loop.getSceneT()).toBe(100);
    loop.detach();now.mockRestore();
  });
  it('preserves the visible beach position through a fatigue boundary, shot and authoritative rebase', () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
    const player = vi.fn();
    const rules = { fatigue: { slowdownStartMs: 8000, heavyStartMs: 18000,
      stopStartMs: 30000, stopDurationMs: 4000, recoveryDurationMs: 8000,
      slowMultiplier: 0.85, heavyMultiplier: 0.65 } };
    let accepted: { tapTime: number; flightMs: number }[] = [];
    const loop = makeLoop({ getGoalieId: () => 'rookie',
      getInitialClocks: () => ({ sceneElapsedMs: 7999, shooterElapsedMs: 7999 }),
      getSpeedOverrides: () => ({ goalFreq: 1, goalieFreq: 1, shooterFreq: 0.75, puckSpeed: 1 }),
      playerRenderer: { update: player } as never,
      getShooterMotionTime: (ms, local) => getBonusChallengeShooterMotionTime(rules, ms, 0.75,
        [...accepted, ...local]),
    });
    const ticker = makeTicker(); loop.attach(ticker);
    const tick = ticker.add.mock.calls[0]![0] as () => void;
    tick(); const before = player.mock.calls.at(-1)![1];
    now.mockReturnValue(1001); tick();
    expect(Math.abs(player.mock.calls.at(-1)![1] - before)).toBeLessThan(1);
    const tapX = player.mock.calls.at(-1)![1];
    loop.beginShooterPause(400);
    now.mockReturnValue(1201); tick();
    expect(player.mock.calls.at(-1)![1]).toBeCloseTo(tapX, 8);
    now.mockReturnValue(1401); tick(); loop.beginScenePause();
    now.mockReturnValue(2401); tick(); loop.endScenePause(); loop.endShooterPause();
    accepted = [{ tapTime: 8000, flightMs: 400 }];
    loop.rebaseTime({ sceneElapsedMs: 8400, shooterElapsedMs: 8000 }); tick();
    expect(player.mock.calls.at(-1)![1]).toBeCloseTo(tapX, 8);
    expect(loop.getShooterT()).toBe(8000);
    now.mockRestore();
  });
  it('keeps the submitted clock raw while rendering integrated fatigue movement and resting', () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
    const loop = makeLoop({
      getGoalieId: () => 'rookie',
      getSpeedOverrides: () => ({ goalFreq: 1, goalieFreq: 1, shooterFreq: 1, puckSpeed: 1 }),
      getShooterMotionTime: (sceneMs) => sceneMs * 0.765,
      getDuelCondition: () => ({ puckSpeedDelta: 0, shooterSpeedMultiplier: 0,
        canShoot: false, status: 'exhausted_stop', fatigueLevel: 'resting', stumbleActive: false,
        shooterXOffsetPx: 0, fatigueMs: 30000, nutritionConsumed: 0, skatesConsumed: 0 }),
    });
    const ticker = makeTicker();
    loop.attach(ticker);
    const tick = ticker.add.mock.calls[0]![0] as () => void;
    now.mockReturnValue(2000); tick();
    now.mockReturnValue(2200); tick();
    expect(loop.getShooterT()).toBe(1200);
    expect(loop.getShooterMotionT()).toBe(918);
    now.mockRestore();
  });
  it('renders the same episode sample that game-core evaluates', () => {
    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(1000);
    const episode = getAdvancedTrainingEpisode('near_goalie', 'left');
    const sample = sampleAdvancedTrainingEpisode(episode, episode.intervalStartMs);
    const goalUpdate = vi.fn();
    const goalieUpdate = vi.fn();
    const playerUpdate = vi.fn();
    const loop = makeLoop({ getGoalieId: () => 'rookie',
      getInitialClocks: () => ({ sceneElapsedMs: episode.intervalStartMs,
        shooterElapsedMs: episode.intervalStartMs }),
      getEpisodeSample: (ms) => sampleAdvancedTrainingEpisode(episode, ms),
      goalRenderer: { update: goalUpdate } as never,
      goalieRenderer: { update: goalieUpdate } as never,
      playerRenderer: { update: playerUpdate } as never });
    const ticker = makeTicker();
    loop.attach(ticker);
    (ticker.add.mock.calls[0]?.[0] as (ticker: Ticker) => void)(ticker);
    expect(goalUpdate.mock.calls[0]?.[1] * 0.9).toBeCloseTo(sample.goalOffsetX);
    expect(goalieUpdate.mock.calls[0]?.[0].position.x).toBeCloseTo(
      286 + (sample.goalieX - 286) / 0.9);
    expect(playerUpdate.mock.calls[0]?.[1]).toBeCloseTo(sample.playerX);
    nowSpy.mockRestore();
  });
  it('slows time continuously and stops exactly at a demonstration frame', () => {
    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(1000);
    const onClockTick = vi.fn();
    const loop = makeLoop({ getGoalieId: () => 'rookie',
      getInitialClocks: () => ({ sceneElapsedMs: 100, shooterElapsedMs: 100 }),
      getTimeScale: () => 0.5, getMaxSceneTimeMs: () => 200, onClockTick });
    const ticker = makeTicker();
    loop.attach(ticker);
    const tick = ticker.add.mock.calls[0]?.[0] as (ticker: Ticker) => void;
    nowSpy.mockReturnValue(1100);
    tick(ticker);
    expect(onClockTick).toHaveBeenLastCalledWith(150, 150);
    nowSpy.mockReturnValue(1300);
    tick(ticker);
    expect(onClockTick).toHaveBeenLastCalledWith(200, 200);
    nowSpy.mockReturnValue(1500);
    tick(ticker);
    expect(onClockTick).toHaveBeenLastCalledWith(200, 200);
    nowSpy.mockRestore();
  });
  it('reports the actual scene and shooter clocks used by the render tick', () => {
    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(1000);
    const onClockTick = vi.fn();
    const loop = makeLoop({ getGoalieId: () => 'rookie',
      getInitialClocks: () => ({ sceneElapsedMs: 2400, shooterElapsedMs: 2400 }), onClockTick });
    const ticker = makeTicker();
    loop.attach(ticker);
    (ticker.add.mock.calls[0]?.[0] as (ticker: Ticker) => void)(ticker);
    expect(onClockTick).toHaveBeenLastCalledWith(2400, 2400);
    nowSpy.mockRestore();
  });
  it('renders the supplied goalie configuration when no goalie id is available', () => {
    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(1000);
    const scale = { factor: 1, offsetX: 0, offsetY: 0 };
    const goalUpdate = vi.fn();
    const goalieUpdate = vi.fn();
    const loop = makeLoop({
      goalRenderer: { update: goalUpdate } as never,
      goalieRenderer: { update: goalieUpdate } as never,
      getScale: () => scale,
      getGoalieConfig: () => stationaryCustomGoalie,
    });
    const ticker = makeTicker();

    loop.attach(ticker);
    const onTick = ticker.add.mock.calls[0]?.[0] as (ticker: Ticker) => void;
    onTick(ticker);

    expect(goalUpdate).toHaveBeenCalledWith(scale, 0);
    expect(goalieUpdate).toHaveBeenCalledWith(
      { position: { x: 286, y: 78 }, width: 58, height: 28 },
      scale,
    );
    nowSpy.mockRestore();
  });

  it('prefers the supplied goalie configuration over a valid goalie id', () => {
    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(1000);
    const scale = { factor: 1, offsetX: 0, offsetY: 0 };
    const goalUpdate = vi.fn();
    const goalieUpdate = vi.fn();
    const loop = makeLoop({
      goalRenderer: { update: goalUpdate } as never,
      goalieRenderer: { update: goalieUpdate } as never,
      getScale: () => scale,
      getGoalieId: () => 'rookie',
      getGoalieConfig: () => stationaryCustomGoalie,
    });
    const ticker = makeTicker();

    loop.attach(ticker);
    const onTick = ticker.add.mock.calls[0]?.[0] as (ticker: Ticker) => void;
    onTick(ticker);

    expect(goalUpdate).toHaveBeenCalledWith(scale, 0);
    expect(goalieUpdate).toHaveBeenCalledWith(
      { position: { x: 286, y: 78 }, width: 58, height: 28 },
      scale,
    );
    nowSpy.mockRestore();
  });

  it('does not add the same ticker callback twice', () => {
    const loop = makeLoop();
    const ticker = makeTicker();

    loop.attach(ticker);
    loop.attach(ticker);

    expect(ticker.add).toHaveBeenCalledTimes(1);
  });

  it('reuses one condition result object across animation frames', () => {
    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(1_000);
    const reusableResults: unknown[] = [];
    const loop = makeLoop({
      getGoalieConfig: () => stationaryCustomGoalie,
      getSpeedOverrides: () => ({ goalFreq: 0.5, goalieFreq: 0.5, shooterFreq: 0.5, puckSpeed: 1 }),
      getDuelCondition: (_elapsedMs, _speeds, reusable) => {
        reusableResults.push(reusable);
        return reusable ?? null;
      },
    });
    const ticker = makeTicker();
    loop.attach(ticker);
    const onTick = ticker.add.mock.calls[0]?.[0] as (ticker: Ticker) => void;

    onTick(ticker);
    nowSpy.mockReturnValue(1_016);
    onTick(ticker);

    expect(reusableResults[0]).toBeDefined();
    expect(reusableResults[1]).toBe(reusableResults[0]);
    nowSpy.mockRestore();
  });

  it('keeps detach idempotent when Pixi has already removed the callback', () => {
    const loop = makeLoop();
    const ticker = makeTicker();
    ticker.remove.mockImplementation(() => {
      throw new TypeError("Cannot read properties of null (reading 'next')");
    });

    loop.attach(ticker);

    expect(() => loop.detach()).not.toThrow();
    expect(() => loop.detach()).not.toThrow();
  });

  it('starts from the provided session elapsed time', () => {
    const nowSpy = vi.spyOn(performance, 'now');
    nowSpy.mockReturnValue(1000);
    const loop = makeLoop({ getInitialElapsedMs: () => 5000, getGoalieId: () => 'rookie' });
    const ticker = makeTicker();

    expect(loop.getSceneT()).toBe(5000);

    nowSpy.mockReturnValue(1250);
    ticker.elapsedMS = 16;
    loop.attach(ticker);
    const onTick = ticker.add.mock.calls[0]?.[0] as ((ticker: Ticker) => void) | undefined;
    onTick?.(ticker);

    expect(loop.getSceneT()).toBe(5250);
    expect(loop.getRenderNow()).toBe(1250);

    nowSpy.mockRestore();
  });

  it('starts scene and shooter from separate authoritative clocks', () => {
    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(1_000);
    const loop = makeLoop({
      getInitialClocks: () => ({ sceneElapsedMs: 5_000, shooterElapsedMs: 3_500 }),
    });

    expect(loop.getSceneT()).toBe(5_000);
    expect(loop.getShooterT()).toBe(3_500);
    nowSpy.mockRestore();
  });

  it('accounts for the intended flight pause instead of accumulated timer delay', () => {
    const nowSpy = vi.spyOn(performance, 'now');
    nowSpy.mockReturnValue(1_000);
    const loop = makeLoop({ getGoalieConfig: () => stationaryCustomGoalie });
    const ticker = makeTicker();
    loop.attach(ticker);
    const onTick = ticker.add.mock.calls[0]?.[0] as ((ticker: Ticker) => void) | undefined;

    nowSpy.mockReturnValue(1_100);
    onTick?.(ticker);
    loop.beginShooterPause();

    // The browser delivered a nominal 433 ms flight timer late. Bonus-game
    // anti-cheat validates the nominal flight pause, not event-loop jitter.
    nowSpy.mockReturnValue(1_700);
    onTick?.(ticker);
    (loop.endShooterPause as (expectedDurationMs?: number) => void)(433);

    expect(loop.getSceneT()).toBe(700);
    expect(loop.getShooterT()).toBe(267);
    nowSpy.mockRestore();
  });

  it('rebases scene and shooter clocks independently after reconciliation', () => {
    const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(1_000);
    const loop = makeLoop({ getInitialElapsedMs: () => 500 });

    (
      loop as unknown as {
        rebaseTime?: (clocks: { sceneElapsedMs: number; shooterElapsedMs: number }) => void;
      }
    ).rebaseTime?.({ sceneElapsedMs: 8_000, shooterElapsedMs: 6_500 });

    expect(loop.getSceneT()).toBe(8_000);
    expect(loop.getShooterT()).toBe(6_500);
    nowSpy.mockRestore();
  });

  it('keeps moving sprites aligned with real time after a dropped frame', () => {
    const nowSpy = vi.spyOn(performance, 'now');
    nowSpy.mockReturnValue(1000);
    const goalUpdate = vi.fn();
    const goalieUpdate = vi.fn();
    const playerUpdate = vi.fn();
    const loop = makeLoop({
      goalRenderer: { update: goalUpdate } as never,
      goalieRenderer: { update: goalieUpdate } as never,
      playerRenderer: { update: playerUpdate } as never,
      getGoalieId: () => 'rookie',
    });
    const ticker = makeTicker();

    loop.attach(ticker);
    const onTick = ticker.add.mock.calls[0]?.[0] as ((ticker: Ticker) => void) | undefined;
    expect(onTick).toBeDefined();

    ticker.elapsedMS = 120;
    nowSpy.mockReturnValue(1120);
    onTick?.(ticker);

    expect(loop.getSceneT()).toBe(120);

    nowSpy.mockRestore();
  });

  it('keeps simulation time aligned with real elapsed time on slow frames', () => {
    const nowSpy = vi.spyOn(performance, 'now');
    nowSpy.mockReturnValue(1000);
    const loop = makeLoop({ getGoalieId: () => 'rookie' });
    const ticker = makeTicker();

    loop.attach(ticker);
    const onTick = ticker.add.mock.calls[0]?.[0] as ((ticker: Ticker) => void) | undefined;
    expect(onTick).toBeDefined();

    nowSpy.mockReturnValue(1120);
    ticker.elapsedMS = 120;
    onTick?.(ticker);

    expect(loop.getSceneT()).toBe(120);
    expect(loop.getRenderNow()).toBe(1120);

    nowSpy.mockRestore();
  });

  it('freezes shooter movement during a duel stumble without jumping on recovery', () => {
    const nowSpy = vi.spyOn(performance, 'now');
    nowSpy.mockReturnValue(1000);
    const playerUpdate = vi.fn();
    const loop = makeLoop({
      playerRenderer: { update: playerUpdate } as never,
      getGoalieId: () => 'rookie',
      getSpeedOverrides: () => ({
        goalFreq: 1,
        goalieFreq: 1,
        shooterFreq: 1,
        puckSpeed: 1,
      }),
      getDuelCondition: (elapsedMs) =>
        elapsedMs >= 5000 && elapsedMs < 5800
          ? {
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
            }
          : null,
    });
    const ticker = makeTicker();

    loop.attach(ticker);
    const onTick = ticker.add.mock.calls[0]?.[0] as ((ticker: Ticker) => void) | undefined;
    expect(onTick).toBeDefined();

    nowSpy.mockReturnValue(6000);
    onTick?.(ticker);
    const stumbleStartX = playerUpdate.mock.calls.at(-1)?.[1] as number;
    expect(playerUpdate.mock.calls.at(-1)?.[3]).toEqual({
      resting: false,
      stumbling: true,
    });

    nowSpy.mockReturnValue(6200);
    onTick?.(ticker);
    expect(playerUpdate.mock.calls.at(-1)?.[1]).toBe(stumbleStartX);
    expect(playerUpdate.mock.calls.at(-1)?.[3]).toEqual({
      resting: false,
      stumbling: true,
    });

    nowSpy.mockReturnValue(6600);
    onTick?.(ticker);
    expect(playerUpdate.mock.calls.at(-1)?.[1]).toBe(stumbleStartX);

    nowSpy.mockReturnValue(6800);
    onTick?.(ticker);
    expect(playerUpdate.mock.calls.at(-1)?.[1]).toBe(stumbleStartX);

    nowSpy.mockReturnValue(7000);
    onTick?.(ticker);
    expect(playerUpdate.mock.calls.at(-1)?.[1]).toBe(stumbleStartX);

    nowSpy.mockReturnValue(7450);
    onTick?.(ticker);
    expect(playerUpdate.mock.calls.at(-1)?.[1]).toBe(stumbleStartX);

    nowSpy.mockReturnValue(7600);
    onTick?.(ticker);
    expect(playerUpdate.mock.calls.at(-1)?.[1]).not.toBe(stumbleStartX);
    expect(playerUpdate.mock.calls.at(-1)?.[3]).toEqual({
      resting: false,
      stumbling: false,
    });

    nowSpy.mockRestore();
  });

  it('freezes shooter movement during exhausted rest', () => {
    const nowSpy = vi.spyOn(performance, 'now');
    nowSpy.mockReturnValue(1000);
    const playerUpdate = vi.fn();
    const loop = makeLoop({
      playerRenderer: { update: playerUpdate } as never,
      getGoalieId: () => 'rookie',
      getSpeedOverrides: () => ({
        goalFreq: 1,
        goalieFreq: 1,
        shooterFreq: 1,
        puckSpeed: 1,
      }),
      getDuelCondition: (elapsedMs) =>
        elapsedMs >= 5000 && elapsedMs < 5800
          ? {
              puckSpeedDelta: 0,
              shooterSpeedMultiplier: 0,
              canShoot: false,
              status: 'exhausted_stop',
              fatigueLevel: 'resting',
              stumbleActive: false,
              shooterXOffsetPx: 0,
              fatigueMs: elapsedMs,
              nutritionConsumed: 0,
              skatesConsumed: 0,
            }
          : null,
    });
    const ticker = makeTicker();

    loop.attach(ticker);
    const onTick = ticker.add.mock.calls[0]?.[0] as ((ticker: Ticker) => void) | undefined;
    expect(onTick).toBeDefined();

    nowSpy.mockReturnValue(6000);
    onTick?.(ticker);
    const restStartX = playerUpdate.mock.calls.at(-1)?.[1] as number;
    expect(playerUpdate.mock.calls.at(-1)?.[3]).toEqual({
      resting: true,
      stumbling: false,
    });

    nowSpy.mockReturnValue(6200);
    onTick?.(ticker);
    expect(playerUpdate.mock.calls.at(-1)?.[1]).toBe(restStartX);
    expect(playerUpdate.mock.calls.at(-1)?.[3]).toEqual({
      resting: true,
      stumbling: false,
    });

    nowSpy.mockReturnValue(6600);
    onTick?.(ticker);
    expect(playerUpdate.mock.calls.at(-1)?.[1]).toBe(restStartX);

    nowSpy.mockReturnValue(6800);
    onTick?.(ticker);
    expect(playerUpdate.mock.calls.at(-1)?.[1]).toBe(restStartX);

    nowSpy.mockReturnValue(7000);
    onTick?.(ticker);
    expect(playerUpdate.mock.calls.at(-1)?.[1]).not.toBe(restStartX);
    expect(playerUpdate.mock.calls.at(-1)?.[3]).toEqual({
      resting: false,
      stumbling: false,
    });

    nowSpy.mockRestore();
  });

  it('freezes shooter movement even when the first rendered duel frame is paused', () => {
    const nowSpy = vi.spyOn(performance, 'now');
    nowSpy.mockReturnValue(1000);
    const playerUpdate = vi.fn();
    const loop = makeLoop({
      playerRenderer: { update: playerUpdate } as never,
      getGoalieId: () => 'rookie',
      getSpeedOverrides: () => ({
        goalFreq: 1,
        goalieFreq: 1,
        shooterFreq: 1,
        puckSpeed: 1,
      }),
      getDuelCondition: () => ({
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
      }),
    });
    const ticker = makeTicker();

    loop.attach(ticker);
    const onTick = ticker.add.mock.calls[0]?.[0] as ((ticker: Ticker) => void) | undefined;
    expect(onTick).toBeDefined();

    nowSpy.mockReturnValue(2000);
    onTick?.(ticker);
    const firstPausedX = playerUpdate.mock.calls.at(-1)?.[1] as number;

    nowSpy.mockReturnValue(2123);
    onTick?.(ticker);
    expect(playerUpdate.mock.calls.at(-1)?.[1]).toBe(firstPausedX);

    nowSpy.mockReturnValue(2456);
    onTick?.(ticker);
    expect(playerUpdate.mock.calls.at(-1)?.[1]).toBe(firstPausedX);

    nowSpy.mockRestore();
  });

  it('keeps the resting player still while goal and goalie move, then resumes smoothly', () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
    const player = vi.fn(), goal = vi.fn(), goalie = vi.fn();
    let resting = true;
    const loop = makeLoop({
      getGoalieId: () => 'rookie',
      getSpeedOverrides: () => ({ goalFreq: 1, goalieFreq: 1, shooterFreq: 1, puckSpeed: 1 }),
      playerRenderer: { update: player } as never,
      goalRenderer: { update: goal } as never,
      goalieRenderer: { update: goalie } as never,
      getDuelCondition: () => resting ? ({ puckSpeedDelta: 0, shooterSpeedMultiplier: 1,
        canShoot: false, status: 'exhausted_stop', fatigueLevel: 'resting', stumbleActive: false,
        shooterXOffsetPx: 0, fatigueMs: 0, nutritionConsumed: 0, skatesConsumed: 0 }) : null,
    });
    const ticker = makeTicker(); loop.attach(ticker);
    const tick = ticker.add.mock.calls[0]![0] as () => void;
    now.mockReturnValue(2000); tick();
    const stoppedX = player.mock.calls.at(-1)![1];
    const firstGoalX = goal.mock.calls.at(-1)![1];
    const firstGoalieX = goalie.mock.calls.at(-1)![0].position.x;
    now.mockReturnValue(6500); tick();
    expect(player.mock.calls.at(-1)![1]).toBe(stoppedX);
    expect(player.mock.calls.at(-1)![3].resting).toBe(true);
    expect(goal.mock.calls.at(-1)![1]).not.toBe(firstGoalX);
    expect(goalie.mock.calls.at(-1)![0].position.x).not.toBe(firstGoalieX);
    resting = false; now.mockReturnValue(7000); tick();
    expect(player.mock.calls.at(-1)![3].resting).toBe(false);
    expect(player.mock.calls.at(-1)![1]).toBeCloseTo(stoppedX);
    now.mockReturnValue(7200); tick();
    expect(player.mock.calls.at(-1)![1]).not.toBe(stoppedX);
    loop.detach(); now.mockRestore();
  });

  it('keeps reporting the latest paused duel condition while frozen', () => {
    const nowSpy = vi.spyOn(performance, 'now');
    nowSpy.mockReturnValue(1000);
    const onDuelConditionChange = vi.fn();
    const loop = makeLoop({
      getGoalieId: () => 'rookie',
      getSpeedOverrides: () => ({
        goalFreq: 1,
        goalieFreq: 1,
        shooterFreq: 1,
        puckSpeed: 1,
      }),
      getDuelCondition: () => ({
        puckSpeedDelta: 0,
        shooterSpeedMultiplier: 0,
        canShoot: false,
        status: 'exhausted_stop',
        fatigueLevel: 'resting',
        stumbleActive: false,
        shooterXOffsetPx: 0,
        fatigueMs: 90_000,
        nutritionConsumed: 0,
        skatesConsumed: 0,
      }),
      onDuelConditionChange,
    });
    const ticker = makeTicker();

    loop.attach(ticker);
    const onTick = ticker.add.mock.calls[0]?.[0] as ((ticker: Ticker) => void) | undefined;
    expect(onTick).toBeDefined();

    nowSpy.mockReturnValue(2000);
    onTick?.(ticker);
    nowSpy.mockReturnValue(2400);
    onTick?.(ticker);

    expect(onDuelConditionChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: 'exhausted_stop', canShoot: false }),
    );

    nowSpy.mockRestore();
  });

  it('keeps stumble active for the visible notice window after the core window ends', () => {
    const nowSpy = vi.spyOn(performance, 'now');
    nowSpy.mockReturnValue(1000);
    const playerUpdate = vi.fn();
    const onDuelConditionChange = vi.fn();
    const loop = makeLoop({
      playerRenderer: { update: playerUpdate } as never,
      getGoalieId: () => 'rookie',
      getSpeedOverrides: () => ({
        goalFreq: 1,
        goalieFreq: 1,
        shooterFreq: 1,
        puckSpeed: 1,
      }),
      getDuelCondition: (elapsedMs) =>
        elapsedMs < 510
          ? {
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
            }
          : {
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
            },
      onDuelConditionChange,
    });
    const ticker = makeTicker();

    loop.attach(ticker);
    const onTick = ticker.add.mock.calls[0]?.[0] as ((ticker: Ticker) => void) | undefined;
    expect(onTick).toBeDefined();

    nowSpy.mockReturnValue(1500);
    onTick?.(ticker);
    const stumbleX = playerUpdate.mock.calls.at(-1)?.[1] as number;

    nowSpy.mockReturnValue(1700);
    onTick?.(ticker);

    expect(playerUpdate.mock.calls.at(-1)?.[1]).toBe(stumbleX);
    expect(onDuelConditionChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: 'stumble', canShoot: false }),
    );

    nowSpy.mockRestore();
  });

  it('does not jump when exhausted rest starts after slowed fatigue', () => {
    const nowSpy = vi.spyOn(performance, 'now');
    nowSpy.mockReturnValue(1000);
    const playerUpdate = vi.fn();
    const loop = makeLoop({
      playerRenderer: { update: playerUpdate } as never,
      getGoalieId: () => 'rookie',
      getSpeedOverrides: () => ({
        goalFreq: 1,
        goalieFreq: 1,
        shooterFreq: 1,
        puckSpeed: 1,
      }),
      getDuelCondition: (elapsedMs) => {
        if (elapsedMs >= 6001 && elapsedMs < 6800) {
          return {
            puckSpeedDelta: 0,
            shooterSpeedMultiplier: 0,
            canShoot: false,
            status: 'exhausted_stop',
            fatigueLevel: 'resting',
            stumbleActive: false,
            shooterXOffsetPx: 0,
            fatigueMs: elapsedMs,
            nutritionConsumed: 0,
            skatesConsumed: 0,
          };
        }
        if (elapsedMs >= 5000) {
          return {
            puckSpeedDelta: 0,
            shooterSpeedMultiplier: 0.9,
            canShoot: true,
            status: 'tired',
            fatigueLevel: 'medium',
            stumbleActive: false,
            shooterXOffsetPx: 0,
            fatigueMs: elapsedMs,
            nutritionConsumed: 0,
            skatesConsumed: 0,
          };
        }
        return null;
      },
    });
    const ticker = makeTicker();

    loop.attach(ticker);
    const onTick = ticker.add.mock.calls[0]?.[0] as ((ticker: Ticker) => void) | undefined;
    expect(onTick).toBeDefined();

    nowSpy.mockReturnValue(6000);
    onTick?.(ticker);
    const tiredX = playerUpdate.mock.calls.at(-1)?.[1] as number;

    nowSpy.mockReturnValue(6001);
    onTick?.(ticker);
    const restStartX = playerUpdate.mock.calls.at(-1)?.[1] as number;

    expect(Math.abs(restStartX - tiredX)).toBeLessThan(1);

    nowSpy.mockRestore();
  });

  it('reports duel condition from the same tick that drives the player', () => {
    const nowSpy = vi.spyOn(performance, 'now');
    nowSpy.mockReturnValue(1000);
    const onDuelConditionChange = vi.fn();
    const loop = makeLoop({
      getGoalieId: () => 'rookie',
      getSpeedOverrides: () => ({
        goalFreq: 1,
        goalieFreq: 1,
        shooterFreq: 1,
        puckSpeed: 1,
      }),
      getDuelCondition: (elapsedMs) =>
        elapsedMs >= 5000
          ? {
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
            }
          : null,
      onDuelConditionChange,
    });
    const ticker = makeTicker();

    loop.attach(ticker);
    const onTick = ticker.add.mock.calls[0]?.[0] as ((ticker: Ticker) => void) | undefined;
    expect(onTick).toBeDefined();

    nowSpy.mockReturnValue(5999);
    onTick?.(ticker);
    nowSpy.mockReturnValue(6000);
    onTick?.(ticker);

    expect(onDuelConditionChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: 'stumble', stumbleActive: true }),
    );

    nowSpy.mockRestore();
  });
});

it('samples goal and goalie independently with court motion clocks', () => {
  const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
  const goal = vi.fn(); const goalie = vi.fn();
  const config = { ...stationaryCustomGoalie, amplitude: 160, goalAmplitude: 180 };
  const clocks = vi.fn((target: 'goal' | 'goalie', _time: number) => target === 'goal' ? 500 : 1000);
  const loop = makeLoop({ getGoalieConfig: () => config,
    getInitialClocks: () => ({ sceneElapsedMs: 2000, shooterElapsedMs: 2000 }),
    getCourtMotionTime: clocks, goalRenderer: {update: goal} as never, goalieRenderer: {update: goalie} as never });
  const ticker = makeTicker(); loop.attach(ticker);
  (ticker.add.mock.calls[0]![0] as () => void)();
  const offsets = getSessionPhaseOffsets('seed');
  expect(goal.mock.calls.at(-1)![1]).toBeCloseTo(simulateGoal(config, 500, offsets.goal).offsetX);
  expect(goalie.mock.calls.at(-1)![0]).toEqual(simulateGoalie(config, 'seed', 1, 1000, offsets.goalie));
  loop.detach(); now.mockRestore();
});

it('rocks slipping goals visibly by about eight degrees and clears rotation at the edge',()=>{
  const now=vi.spyOn(performance,'now').mockReturnValue(1000);
  const rotation=vi.fn();let slipping=true;
  const loop=makeLoop({getGoalieConfig:()=>stationaryCustomGoalie,
    goalRenderer:{update:vi.fn(),setSlipRotation:rotation} as never,
    getSkidVisual:()=>slipping?{target:'goal',ageMs:Math.PI*38/2}:null});
  const ticker=makeTicker();loop.attach(ticker);
  const tick=ticker.add.mock.calls[0]![0] as ()=>void;tick();
  expect(rotation.mock.calls.at(-1)![0]).toBeGreaterThan(.13);
  expect(rotation.mock.calls.at(-1)![0]).toBeLessThan(.15);
  slipping=false;tick();expect(rotation).toHaveBeenLastCalledWith(0);
  loop.detach();now.mockRestore();
});

it('uses the Android frame timestamp despite uneven callback delays and never reverses after a rebase', () => {
  vi.stubGlobal('__HOCKEY_NATIVE__', { platform: 'android' });
  const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
  try {
    const loop = makeLoop({ getGoalieId: () => 'rookie' });
    const ticker = makeTicker();
    loop.attach(ticker);
    const tick = ticker.add.mock.calls[0]![0];
    now.mockReturnValue(1023);
    tick({lastTime: 1000, elapsedMS: 16});
    expect(loop.getSceneT()).toBe(16);
    now.mockReturnValue(1033);
    tick({lastTime: 1016, elapsedMS: 16});
    expect(loop.getSceneT()).toBe(32);
    loop.resetTime(100);
    tick({lastTime: 1016, elapsedMS: 16});
    expect(loop.getSceneT()).toBe(100);
    now.mockReturnValue(1090);
    tick({lastTime: 1032, elapsedMS: 48});
    expect(loop.getSceneT()).toBe(147);
  } finally {
    now.mockRestore();
    vi.unstubAllGlobals();
  }
});
