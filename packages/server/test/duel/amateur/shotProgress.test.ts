import { expect, it, vi } from 'vitest';
import type { Pool } from 'pg';
import type { FastifyInstance } from 'fastify';
import { drainDuelShotProgress, startDuelShotProgressWorker } from '../../../src/duel/amateur/shotProgress.js';
import { grantStatAchievements, observeCareerGoal } from '../../../src/achievements/service.js';
import { openFirstAchievementStages } from '../../../src/achievements/stageProgress.js';
vi.mock('../../../src/achievements/service.js', () => ({
  grantStatAchievements: vi.fn(),
  observeCareerGoal: vi.fn(),
  observeCareerActivityStreak: vi.fn(),
}));
vi.mock('../../../src/achievements/stageProgress.js', () => ({
  openFirstAchievementStages: vi.fn(),
}));
vi.mock('../../../src/referrals/service.js', () => ({ reconcileReferralQualification: vi.fn() }));

it('coalesces accumulated shots without losing the last goal before a miss', async () => {
  const jobs = [1, 2, 3].map((n) => ({
    event_key: `shot-${n}`,
    user_id: 'player',
    occurred_at: new Date(n * 1000),
    payload: { lifetimeShots: n, lifetimeGoals: Math.min(2, n), level: 2, goal: n < 3 },
  }));
  const query = vi.fn(async (sql: string, _args?: unknown[]) => {
    if (sql.includes('select job.*')) return { rows: [jobs[0]], rowCount: 1 };
    if (sql.includes('from duel_shot_progress') && sql.includes('user_id=$1'))
      return { rows: jobs, rowCount: 3 };
    if (sql.includes('pg_try_advisory')) return { rows: [{ locked: true }], rowCount: 1 };
    return { rows: [], rowCount: 0 };
  });
  const client = { query, release: vi.fn() };
  expect(await drainDuelShotProgress({ connect: async () => client } as unknown as Pool)).toBe(
    true,
  );
  expect(grantStatAchievements).toHaveBeenCalledTimes(1);
  expect(grantStatAchievements).toHaveBeenCalledWith(
    client,
    'player',
    expect.objectContaining({ lifetimeShots: 3, lifetimeGoals: 2 }),
  );
  expect(observeCareerGoal).toHaveBeenCalledWith(
    client,
    'player',
    expect.objectContaining({ eventKey: 'shot-2', lifetimeTotal: 2 }),
  );
  expect(openFirstAchievementStages).toHaveBeenCalledWith(client, 'player', jobs[0]!.occurred_at);
  expect(
    query.mock.calls.some(
      ([sql, args]) =>
        sql.startsWith('delete from duel_shot_progress') &&
        JSON.stringify(args) === '[["shot-1","shot-2","shot-3"]]',
    ),
  ).toBe(true);
});

function workerFixture(count: number) {
  const jobs = Array.from({ length: count }, (_, i) => ({
    event_key: 'event-' + i,
    user_id: 'player-' + i,
    occurred_at: new Date(i),
    payload: { lifetimeShots: 1, lifetimeGoals: 0, level: 2, goal: false },
  }));
  const committed: string[] = [];
  let inUse = 0;
  let peak = 0;
  const pg = {
    waitingCount: 0,
    connect: vi.fn(async () => {
      peak = Math.max(peak, ++inUse);
      const job = jobs[0];
      return {
        release: () => { inUse--; },
        query: async (sql: string) => {
          if (sql.includes('select job.*')) return { rows: job ? [job] : [] };
          if (sql.includes('pg_try_advisory')) return { rows: [{ locked: true }] };
          if (sql.includes('limit 256')) return { rows: [job] };
          if (sql === 'commit' && job) {
            committed.push(job.user_id);
            jobs.shift();
          }
          return { rows: [], rowCount: 0 };
        },
      };
    }),
  };
  const error = vi.fn();
  const stop = startDuelShotProgressWorker({ pg, log: { error } } as unknown as FastifyInstance);
  return { pg, committed, error, stop, peak: () => peak, inUse: () => inUse };
}

it('drains a bounded sequence of separate transactions and returns to idle polling', async () => {
  vi.useFakeTimers();
  const worker = workerFixture(10);
  try {
    await vi.advanceTimersByTimeAsync(2000);
    expect(worker.committed).toHaveLength(8);
    await vi.advanceTimersByTimeAsync(50);
    expect(worker.committed).toEqual(Array.from({ length: 10 }, (_, i) => 'player-' + i));
    expect(worker.peak()).toBe(1);
    expect(worker.inUse()).toBe(0);
    expect(worker.error).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(249);
    expect(worker.pg.connect).toHaveBeenCalledTimes(11);
    await vi.advanceTimersByTimeAsync(1);
    expect(worker.pg.connect).toHaveBeenCalledTimes(12);
  } finally {
    await worker.stop();
    vi.useRealTimers();
  }
});

it('yields between batches when foreground queries are waiting', async () => {
  vi.useFakeTimers();
  const worker = workerFixture(4);
  try {
    vi.mocked(grantStatAchievements).mockImplementationOnce(async () => {
      worker.pg.waitingCount = 1;
    });
    await vi.advanceTimersByTimeAsync(2000);
    expect(worker.committed).toEqual(['player-0']);
    expect(worker.inUse()).toBe(0);
    worker.pg.waitingCount = 0;
    await vi.advanceTimersByTimeAsync(50);
    expect(worker.committed).toHaveLength(4);
  } finally {
    await worker.stop();
    vi.useRealTimers();
  }
});

it('waits for the ongoing transaction at shutdown without starting another', async () => {
  vi.useFakeTimers();
  const worker = workerFixture(2);
  let finish!: () => void;
  const pending = new Promise<void>(resolve => { finish = resolve; });
  try {
    vi.mocked(grantStatAchievements).mockImplementationOnce(() => pending);
    await vi.advanceTimersByTimeAsync(2000);
    expect(worker.inUse()).toBe(1);
    const closing = worker.stop();
    finish();
    await closing;
    await vi.advanceTimersByTimeAsync(5000);
    expect(worker.committed).toEqual(['player-0']);
    expect(worker.inUse()).toBe(0);
    expect(worker.pg.connect).toHaveBeenCalledTimes(1);
  } finally {
    finish();
    await worker.stop();
    vi.useRealTimers();
  }
});

it('rechecks once for late finishers after a full burst, then backs off', async () => {
  vi.useFakeTimers();
  const worker = workerFixture(8);
  try {
    await vi.advanceTimersByTimeAsync(2050);
    expect(worker.pg.connect).toHaveBeenCalledTimes(9);
    await vi.advanceTimersByTimeAsync(250);
    expect(worker.pg.connect).toHaveBeenCalledTimes(10);
    await vi.advanceTimersByTimeAsync(1999);
    expect(worker.pg.connect).toHaveBeenCalledTimes(10);
    await vi.advanceTimersByTimeAsync(1);
    expect(worker.pg.connect).toHaveBeenCalledTimes(11);
  } finally {
    await worker.stop();
    vi.useRealTimers();
  }
});

it('stops the burst after a failed transaction and resumes on the idle timer', async () => {
  vi.useFakeTimers();
  const worker = workerFixture(3);
  try {
    vi.mocked(grantStatAchievements).mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('busy'));
    await vi.advanceTimersByTimeAsync(2000);
    expect(worker.error).toHaveBeenCalledTimes(1);
    expect(worker.committed).toEqual(['player-0']);
    expect(worker.inUse()).toBe(0);
    await vi.advanceTimersByTimeAsync(1999);
    expect(worker.pg.connect).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(worker.committed).toEqual(['player-0', 'player-1', 'player-2']);
  } finally {
    await worker.stop();
    vi.useRealTimers();
  }
});
