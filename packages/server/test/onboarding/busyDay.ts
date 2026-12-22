import { exerciseFor, simulateGym } from './gymSimulation.js';
import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { expect, vi } from 'vitest';
import type { AmateurActivity } from '@hockey/game-core';
import {
  readCareer,
  recordCareerActivity,
  settleCareerClassicPeriod,
} from '../../src/progression/career.js';
import { projectTeam } from '../../src/progression/classic.js';
import { careerCatalog } from '../../src/progression/catalog.js';
import { gymInput, settleVerifiedGym } from '../../src/progression/gym.js';
import { movementFor, spendCareerPeriod, type WearPlan } from '../../src/progression/wear.js';
import { prepareProfile, type Setup } from './careerProfile.js';

type Role = 'player' | 'goalie';
export type BusySetup = Setup & {
  fatigue: () => Promise<{ total: number; restMs: number }>;
  recover: (itemId: string, role: Role) => Promise<void>;
};
const minute = 60000;
const hour = 60 * minute;
const mixed = [
  'express',
  'sniper',
  'rhythm',
  'express_plus',
  'marathon',
  'classic',
  'express',
  'classic',
] as const;
const formats = {
  express: [72, 180],
  sniper: [60, 150],
  rhythm: [60, 150],
  express_plus: [102, 240],
  marathon: [96, 240],
  classic: [90, 180],
} as const;
type Mode = 'mixed' | 'split' | 'player' | 'goalie' | 'late' | 'classic' | 'marathon' | 'noBonus';

async function transaction(pool: Pool, run: (c: PoolClient) => Promise<void>) {
  const client = await pool.connect();
  try {
    await client.query('begin');
    await run(client);
    await client.query('commit');
  } catch (e) {
    await client.query('rollback');
    throw e;
  } finally {
    client.release();
  }
}

export async function checkBusyDay(pool: Pool, tier: number, setup: () => Promise<BusySetup>) {
  const catalog = await careerCatalog(pool);
  const kit = catalog.find((i) => i.kind === 'recovery')!;
  expect(kit.starPrice).toBe(40);
  const advance = (ms: number) => vi.setSystemTime(Date.now() + ms);
  async function replay(mode: Mode) {
    vi.setSystemTime(
      new Date('2026-06-02T20:30:00+03:00').getTime() - (mode === 'split' ? 4 * hour : 0),
    );
    const ctx = await setup();
    const { user } = ctx;
    const { gear } = await prepareProfile(pool, tier, ctx, catalog);
    const plan: WearPlan = {
      selected: {
        stick: gear.stickItemId!,
        skates: gear.skatesItemId!,
        nutrition: gear.nutritionItemId!,
        goalie_skates: gear.goalieSkatesItemId!,
        goalie_protection: gear.goalieProtectionItemId!,
      },
      nutritionFor: 'both',
      replacementRules: {},
    };
    const snapshot = async () => {
      const team = (await projectTeam(pool, user, plan))!;
      return {
        p: team.player.fatigue,
        g: team.goalie.fatigue,
        first: team.first,
        stop: team.stop,
        width: team.width,
      };
    };
    const recover = async (role: Role) => {
      const before = await snapshot();
      await ctx.buy(kit, 'stars');
      await ctx.recover(kit.id, role);
      const after = await snapshot();
      expect(after.p).toBeCloseTo(before.p - (role === 'player' ? 20 : 0), 6);
      expect(after.g).toBeCloseTo(before.g - (role === 'goalie' ? 20 : 0), 6);
    };
    const play = async (
      event: Extract<AmateurActivity, { activeMs: number }>,
      elapsed = event.activeMs,
    ) => {
      advance(elapsed);
      const t = (await projectTeam(pool, user, plan))!;
      await transaction(pool, async (c) => {
        const receipt = await recordCareerActivity(c, user, randomUUID(), event, {
          movement: movementFor(event.activeMs, t.shooterHz, t.keeperHz),
        });
        expect(receipt?.wear?.changes).toEqual([]);
      });
    };
    // Use aggregate ice time, excluding result pauses. Calendar time includes breaks.
    await play({ kind: 'daily', shots: 90, activeMs: 187000 }, 30 * minute + 270000);
    await play({ kind: 'open', ownGoalie: true, shots: 100, activeMs: 140000 }, 240000);
    await play({ kind: 'goalie', skill: 'defense', shots: 30, quality: 1, activeMs: 40000 }, 70000);
    const beforeBonus = await snapshot();
    const bonusTypes = [
      'speed',
      'accuracy',
      'marksmanship',
      'endurance',
      'rhythm',
      'challenge',
    ] as const;
    for (const challenge of mode === 'noBonus' ? [] : bonusTypes) {
      for (let round = 0; round < 2; round++) {
        const activeMs = challenge === 'endurance' ? 180000 : 60000;
        const shots = activeMs / 2000;
        const id = randomUUID();
        advance(activeMs + (shots - 1) * 1000);
        await transaction(pool, async (c) => {
          const wear = await spendCareerPeriod(c, user, {
            kind: 'bonus',
            id,
            period: 1,
            shots,
            ms: activeMs,
            hz: 0.65,
            equipment: undefined,
            items: (['stick', 'skates', 'nutrition'] as const).map((kind) => ({
              kind,
              instanceId: plan.selected[kind]!,
            })),
            endedAt: new Date(),
          });
          expect(wear?.playerReduction).toBeCloseTo([0.03, 0.06, 0.09][tier]!, 6);
          // The challenge category is excluded by settleBonusCareer.
          if (challenge !== 'challenge')
            await recordCareerActivity(
              c,
              user,
              id,
              { kind: 'bonus', challenge, outcome: 'repeat', shots, activeMs },
              { settledBonusReduction: wear!.playerReduction },
            );
        });
      }
    }
    const afterBonus = await snapshot();
    const duel = async (i: number) => {
      const format = mode === 'marathon' ? 'marathon' : mode === 'classic' ? 'classic' : mixed[i]!;
      const [shots, seconds] = formats[format];
      await play(
        { kind: 'duel', format, shots, faced: shots, activeMs: seconds * 1000 },
        seconds * 1000 + shots * 1000 + (format === 'classic' ? 2 * minute : 0),
      );
    };
    for (let i = 0; i < 4; i++) await duel(i);
    const fourth = await snapshot();
    if (mode === 'split') advance(4 * hour);
    const beforeCup = await snapshot();
    const stored = async () =>
      (await pool.query('select player,goalie from amateur_career where user_id=$1', [user]))
        .rows[0];
    const career = await stored();
    const cup = randomUUID();
    for (let period = 1; period <= 3; period++) {
      if (period > 1) advance(15 * minute);
      advance(90000);
      await transaction(pool, async (c) => {
        const receipt = await settleCareerClassicPeriod(c, user, {
          equipment: undefined,
          id: cup,
          period,
          shots: 30,
          ms: 90000,
          hz: 0.65,
          endedAt: new Date(),
          items: (['stick', 'skates', 'nutrition'] as const).map((kind) => ({
            kind,
            instanceId: plan.selected[kind]!,
          })),
        });
        expect(receipt?.spent).toContainEqual({ slot: 'stick', id: gear.stickItemId, amount: 30 });
      });
    }
    const after = await stored();
    expect(after.goalie).toEqual(career.goalie);
    expect(after.player.skills).toEqual(career.player.skills);
    expect(after.player.fatigue.restMs).toBe(0);
    const afterCup = await snapshot();
    expect(afterCup.p).toBeGreaterThan(beforeCup.p);
    expect(afterCup.g).toBeLessThanOrEqual(beforeCup.g);
    for (let i = 4; i < 7; i++) await duel(i);
    const seventh = await snapshot();
    if (mode === 'player' || mode === 'goalie') await recover(mode);
    const last = await snapshot();
    await duel(7);
    const ice = await snapshot();
    const iceEnd = Date.now();
    let credited = 0;
    for (const exercise of ['barbell', 'run'] as const) {
      const athlete = {
        ...gymInput((await readCareer(pool, user))!.player),
        local: 0,
        attempts: 0,
      };
      const config = exerciseFor(exercise, athlete);
      const { score } = simulateGym({ config, athlete, seed: 27 });
      advance(score?.activeMs ?? 4000);
      if (!score) continue;
      credited++;
      await transaction(pool, async (c) => {
        await settleVerifiedGym(c, user, { attemptId: randomUUID(), exercise, config, ...score });
      });
    }
    expect(credited).toBeGreaterThanOrEqual(1);
    const end = await snapshot();
    const endTime = Date.now();
    advance(7.5 * hour);
    const night = await snapshot();
    const beforeMorning = await ctx.fatigue();
    expect(beforeMorning.restMs).toBe(7.5 * hour);
    if (mode === 'late') {
      await recover('player');
      const applied = await ctx.fatigue();
      expect(applied.total).toBeCloseTo(night.p - 20, 5);
      expect(applied.restMs).toBe(beforeMorning.restMs);
    }
    advance(0.5 * hour - 1000);
    const beforeEight = await ctx.fatigue();
    expect(beforeEight.restMs).toBe(8 * hour - 1000);
    advance(1000);
    const eight = await snapshot();
    const morning = await ctx.fatigue();
    expect(morning.total).toBeCloseTo(eight.p, 5);
    expect(morning.restMs).toBe(8 * hour);
    advance(hour);
    const nine = await snapshot();
    const credit = mode === 'late' ? 20 : 0;
    expect(eight.p).toBeCloseTo(Math.max(0, (end.p - credit - 70) * 0.2), 5);
    expect([nine.p, nine.g]).toEqual([0, 0]);
    const events = await pool.query(
      `select source,count(*)::int as n from amateur_career_event where user_id=$1 group by source`,
      [user],
    );
    expect(Object.fromEntries(events.rows.map((r) => [r.source, r.n]))).toMatchObject({
      duel: 8,
      ...(mode === 'noBonus' ? {} : { bonus: 10, bonus_period: 12 }),
      tournament_period: 3,
      gym: credited,
      daily: 1,
      open: 1,
      goalie: 1,
    });
    const report = {
      tier,
      mode,
      credited,
      iceEnd,
      endTime: new Date(endTime + 3 * hour).toISOString().slice(11, 19),
      beforeBonus,
      afterBonus,
      fourth,
      beforeCup,
      afterCup,
      seventh,
      last,
      ice,
      end,
      night,
      beforeEight: beforeEight.total,
      eight,
      nine,
    };
    console.log(
      'BUSY',
      JSON.stringify(report, (_k, v) => (typeof v === 'number' ? Number(v.toFixed(3)) : v)),
    );
    return report;
  }
  const mixedDay = await replay('mixed');
  const split = await replay('split');
  const player = await replay('player');
  const goalie = await replay('goalie');
  const late = await replay('late');
  const classic = await replay('classic');
  const marathon = await replay('marathon');
  // The same ice schedule can now end with a different number of lifts.
  expect(split.iceEnd).toBe(mixedDay.iceEnd);
  expect(split.fourth).toEqual(mixedDay.fourth);
  expect(split.last.p).toBeLessThan(mixedDay.last.p);
  expect(split.last.g).toBeLessThan(mixedDay.last.g);
  expect(player.seventh).toEqual(mixedDay.last);
  expect(goalie.seventh).toEqual(mixedDay.last);
  expect(player.last.first).toBeGreaterThan(mixedDay.last.first);
  expect(player.last.stop).toBeLessThan(mixedDay.last.stop);
  if (mixedDay.last.g > 40) expect(goalie.last.width).toBeGreaterThan(mixedDay.last.width);
  else expect(goalie.last.width).toBe(mixedDay.last.width);
  const control = await replay('noBonus');
  expect(mixedDay.last.p).toBeGreaterThan(control.last.p);
  expect(mixedDay.beforeBonus).toEqual(control.beforeBonus);
  expect(mixedDay.afterCup.p).toBeGreaterThan(mixedDay.beforeCup.p);
  expect(late.end).toEqual(mixedDay.end);
  expect(late.night).toEqual(mixedDay.night);
  expect(late.beforeEight).toBeLessThan(mixedDay.beforeEight);
  expect(late.eight.p).toBeLessThanOrEqual(mixedDay.eight.p);
  expect(late.eight.g).toBe(mixedDay.eight.g);
  expect(late.nine.p).toBe(mixedDay.nine.p);
  expect(classic.end.p).toBeGreaterThanOrEqual(mixedDay.end.p);
  expect(marathon.end.p).toBeGreaterThanOrEqual(classic.end.p);
}
