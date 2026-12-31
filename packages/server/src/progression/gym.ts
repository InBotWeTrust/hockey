import type { PoolClient } from 'pg';
import { z } from 'zod';
import { amateurSkillLevel, effectiveAmateurSkill } from '@hockey/game-core';
import { type readCareer, recordCareerActivity } from './career.js';

type Player = NonNullable<Awaited<ReturnType<typeof readCareer>>>['player'];

export function gymInput(player: Player) {
  const [strength, , endurance] = player.skills;
  const effective = (skill: Player['skills'][number]) =>
    effectiveAmateurSkill(amateurSkillLevel(skill.units), skill.form.percent);
  return {
    strength: effective(strength!),
    endurance: effective(endurance!),
    form: { strength: strength!.form.percent, endurance: endurance!.form.percent },
    fatigue: player.fatigue.total,
  };
}

const result = z
  .object({
    attemptId: z.string().trim().min(1).max(128),
    exercise: z.enum(['barbell', 'run']),
    config: z.record(z.union([z.number(), z.string()])).optional(),
    local: z.number().min(0).max(100).optional(),
    volume: z.number().finite().positive(),
    targetVolume: z.number().finite().positive(),
    intensity: z.number().min(0).max(1).default(0),
    quality: z.number().min(0).max(1),
    completed: z.boolean(),
    activeMs: z.number().int().positive().safe(),
  })
  .strict();

// Only for the gym server's verified result, inside its completion transaction.
// Never expose this as a route accepting client scores.
export async function settleVerifiedGym(client: PoolClient, userId: string, verified: unknown) {
  const { attemptId, exercise, quality, intensity, ...workout } = result.parse(verified);
  return recordCareerActivity(
    client,
    userId,
    attemptId,
    { kind: 'gym', exercise, quality, intensity },
    { workout },
  );
}
