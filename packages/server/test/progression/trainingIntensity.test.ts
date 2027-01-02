import { expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { PoolClient } from 'pg';
import type { FastifyInstance } from 'fastify';
import { gymSession, practiceDrills, amateurActivity, type AmateurActivity } from '@hockey/game-core';
import { keeperPractice } from '../../src/progression/keeperPractice.js';
import { gymRoutes } from '../../src/routes/gym.js';

const record = vi.hoisted(() => vi.fn());
vi.mock('../../src/progression/career.js', () => ({
  recordCareerActivity: record,
  gymAttemptLifetimeMs: 180000,
}));
vi.mock('../../src/progression/goalieDrill.js', () => ({
  drillGear: z.object({}),
  drillCareer: async () => ({ goalie: { skills: [0, 0, 0].map((units) => ({ units })) } }),
}));
vi.mock('../../src/duel/gameplayLocks.js', () => ({ assertGameplayActionAllowed: async () => {} }));
vi.mock('../../src/progression/classic.js', () => ({ projectKit: async () => {} }));
vi.mock('../../src/progression/wear.js', () => ({ movementFor: vi.fn() }));

const id = 'a0117322-efc9-4ad3-b899-3a3672a60550';
const day = '2026-12-30';
const lastEvent = () => record.mock.lastCall![3] as AmateurActivity;

it.each([166, 167, 168, 169, 170, 171, 172])(
  'uses the frozen keeper settings at settlement for version %i',
  async (version) => {
    const plan = practiceDrills.build('speed', { ...practiceDrills.defaults, cones: 49 });
    const session = { id, version, plan, seed: 'test', day_date: day, started_at: 0 };
    const db = {
      query: async (sql: string) => ({
        rows: sql.startsWith('select * from keeper_practice') ? [session] : [],
      }),
    } as unknown as PoolClient;
    await keeperPractice(db, 'test', day, new Date(30000), {
      action: 'finish',
      id,
      ms: 30000,
      moves: [[0, 2, 0]],
    });
    expect(lastEvent()).toMatchObject({ kind: 'goalie', quality: 0, activeMs: 30000 });
    expect(amateurActivity(lastEvent()).goalie.total).toBeCloseTo(version === 166 ? 0.2 : version >= 172 ? 0.5 : 0.25);
  },
);

it.each([166, 167, 168, 169, 170, 171, 172])(
  'uses the saved gym load after partial replay for version %i',
  async (version) => {
    const attempt = {
      version,
      seed: 3,
      config: { exercise: 'barbell' as const, weight: 40, goal: 12 },
      athlete: { strength: 0, endurance: 0, local: 0, attempts: 0, fatigue: 0 },
    };
    const db = {
      release: vi.fn(),
      query: async (sql: string) => ({
        rowCount: 1,
        rows: sql.startsWith('select started_at')
          ? [{ attempt, started_at: new Date(Date.now() - 65000) }]
          : [],
      }),
    };
    const post = vi.fn();
    await gymRoutes(
      { pg: { connect: async () => db }, get: vi.fn(), post } as unknown as FastifyInstance,
      {},
    );
    const finish = post.mock.calls.find(([path]) => path === '/gym/finish')![2];
    const session = gymSession(attempt);
    const touches = [];
    for (let at = 0; at < 60000 && !session.advance(at); at += 100) {
      if (!['ready', 'lift'].includes(session.press!.phase)) continue;
      const touch = { at, x: 0, y: 0 };
      touches.push(touch);
      session.touch(touch);
    }
    await finish({ user: { id: 'test' }, body: { id, touches } });
    expect(record.mock.lastCall![4].workout).toMatchObject({ completed: false, volume: 5 });
    expect(amateurActivity(lastEvent()).player.total).toBeCloseTo(version === 166 ? 6 : 6.5);
  },
);
