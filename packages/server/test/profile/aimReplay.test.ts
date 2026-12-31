import type { Pool } from 'pg';
import { expect, it, vi } from 'vitest';
import { resolveMarksmanshipShotContext } from '@hockey/game-core';
import { readAim } from '../../src/profile/aim.js';

vi.mock('@hockey/game-core', async (importOriginal) => {
  const core = await importOriginal<typeof import('@hockey/game-core')>();
  return { ...core, resolveMarksmanshipShotContext: vi.fn(core.resolveMarksmanshipShotContext) };
});

it('reuses verified legacy replays while reading fresh scores and counting every eligible shot', async () => {
  const replay = {
    session: 'old', seed: 'seed', goalie: 'rookie', multiplier: null, personal: false,
    idx: 1, input: { tapTime: 1500, puckSpeedPerMs: 1.2 },
  };
  const old = { mode: 'daily', points: null, replay };
  const rows = [old, structuredClone(old)];
  const query = vi.fn(async () => ({ rows: structuredClone(rows) }));
  const db = { query } as unknown as Pool;
  expect(await readAim(db, 'player')).toEqual({ aim: 0.2, aimShots: 2 });
  expect(vi.mocked(resolveMarksmanshipShotContext)).toHaveBeenCalledTimes(1);
  rows.pop();
  expect(await readAim(db, 'player')).toEqual({ aim: 0.1, aimShots: 1 });
  expect(query).toHaveBeenCalledTimes(2);
  expect(vi.mocked(resolveMarksmanshipShotContext)).toHaveBeenCalledTimes(1);
  replay.personal = true;
  expect(await readAim(db, 'player')).toEqual({ aim: 0, aimShots: 0 });
  replay.personal = false;
  replay.input.tapTime++;
  await readAim(db, 'player');
  replay.session = 'changed';
  await readAim(db, 'player');
  expect(vi.mocked(resolveMarksmanshipShotContext)).toHaveBeenCalledTimes(3);
});
