import type { Redis } from 'ioredis';
import type { Pool } from 'pg';
import { applyBarRest } from './career.js';

// Each visible tab starts a new visit. Only consecutive server observations
// qualify. A retry or late packet must not move the visit clock forward.
const pulse = `
local prior = redis.call('HMGET', KEYS[1], 'step', 'seen')
if prior[1] and tonumber(prior[1]) >= tonumber(ARGV[1]) then return nil end
redis.call('HSET', KEYS[1], 'step', ARGV[1], 'seen', ARGV[2])
redis.call('PEXPIRE', KEYS[1], ARGV[3])
if not prior[1] or tonumber(ARGV[1]) ~= tonumber(prior[1]) + 1 then return nil end
return prior[2]
`;

const maxGapMs = 45000;

export async function observeBarVisit(
  pool: Pool,
  redis: Redis,
  userId: string,
  visit: { visitId: string; step: number },
  allowed: boolean,
) {
  const key = `career:bar:${userId}:${visit.visitId}`;
  if (!allowed) {
    await redis.del(key);
    return;
  }
  const now = Date.now();
  const prior = await redis.eval(pulse, 1, key, visit.step, now, maxGapMs);
  if (!prior) return;
  const from = Number(prior);
  if (!Number.isSafeInteger(from) || from >= now || now - from > maxGapMs) return;

  const client = await pool.connect();
  try {
    await client.query('begin');
    await applyBarRest(client, userId, from, now);
    await client.query('commit');
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
  }
}
