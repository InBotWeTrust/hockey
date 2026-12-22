import type { PoolClient } from 'pg';
import type { CareerBonuses } from '@hockey/game-core';
import { z } from 'zod';
import { defaultFunds, scopes, type Funds } from '../duel/amateur/funds.js';
import { prices } from './prices.js';

const positive = z.number().int().min(1).max(1000000);
const amount = z.number().int().min(0).max(1000000);
const reward = z
  .object({ coins: amount.multipleOf(100), stars: amount, tokens: amount, experience: amount })
  .strict();
const scale = (n: number) =>
  z.object({ enabled: z.boolean(), target: positive, awards: z.array(reward).length(n) }).strict();
const funds = z
  .object({
    overall: scale(50),
    express: scale(3),
    express_plus: scale(3),
    classic: scale(3),
    marathon: scale(3),
    sniper: scale(3),
    rhythm: scale(3),
  })
  .strict();
const stock = (max: number, resource = positive) =>
  z
    .array(
      z
        .object({
          resource,
          stars: positive,
          coins: positive,
          bonus: z.number().min(0).max(max).multipleOf(0.01),
          available: z.boolean(),
          replacement: z.boolean(),
        })
        .strict(),
    )
    .length(3);
const gear = z
  .object({
    stick: stock(28),
    skates: stock(1),
    nutrition: stock(9, positive.max(Math.floor(2147483647 / 60000))),
    goalie_skates: stock(1),
    goalie_protection: stock(4),
  })
  .strict();
const tour = z
  .object({
    title: z.string().trim().min(1).max(90),
    fee: amount,
    participantLimit: positive.min(2).max(10000).optional(),
    headToHead: z.boolean().default(false),
    days: positive.max(365),
    rounds: positive.max(12),
    wins: positive.max(10),
    shots: positive.max(1000),
    playShots: positive.max(1000),
    daily: z.boolean(),
    bronze: z.boolean(),
    fullPath: z.boolean().default(false),
    cover: z.array(amount.max(500)).length(3),
    regular: z.array(amount).length(8),
    playoff: z.array(amount).length(4),
  })
  .strict()
  .transform((t) => ({ ...t, participantLimit: t.participantLimit ?? Math.max(16, 2 ** t.rounds) }))
  .superRefine((t, ctx) => {
    if (t.participantLimit < 2 ** t.rounds || (t.headToHead && t.participantLimit > 64))
      ctx.addIssue({
        code: 'custom',
        path: ['participantLimit'],
        message: 'Проверь лимит участников и размер сетки.',
      });
    if (t.headToHead && t.daily)
      ctx.addIssue({
        code: 'custom',
        path: ['daily'],
        message: 'Зачёт ежедневки недоступен для встреч между игроками.',
      });
  });
export const economySchema = z
  .object({ gear, funds, tour })
  .strict()
  .superRefine((config, ctx) => {
    for (const scope of scopes) {
      const awards = config.funds[scope].awards;
      for (const [i, a] of awards.entries()) {
        if (
          (a.coins && (scope !== 'overall' || i > 2)) ||
          (scope !== 'overall' && (a.tokens || (i > 0 && a.experience))) ||
          (i > 0 && (Object.keys(a) as (keyof typeof a)[]).some((k) => a[k] > awards[i - 1]![k]))
        )
          ctx.addIssue({
            code: 'custom',
            message: 'Проверь порядок и состав призов.',
            path: ['funds', scope, 'awards', i],
          });
      }
    }
    for (const slot of slots) {
      const items = config.gear[slot];
      if (
        items.some(
          (item, i) =>
            i > 0 &&
            (slot === 'goalie_skates'
              ? item.bonus > items[i - 1]!.bonus
              : item.bonus < items[i - 1]!.bonus),
        )
      )
        ctx.addIssue({
          code: 'custom',
          message: 'Проверь бонусы по классам.',
          path: ['gear', slot],
        });
    }
  });
export type Economy = z.infer<typeof economySchema>;
export type Gear = Economy['gear'];
export const slots = [
  'stick',
  'skates',
  'nutrition',
  'goalie_skates',
  'goalie_protection',
] as const;
const defaults: CareerBonuses = {
  stick: [16, 24, 28],
  skates: [0, 0.5, 1],
  nutrition: [3, 6, 9],
  goalie_skates: [1, 0.5, 0],
  goalie_protection: [0, 2, 4],
};
export function initialEconomy(): Economy {
  const gear = {} as Gear;
  for (const slot of slots)
    gear[slot] = prices[slot].map(([capacity, stars, coins], i) => ({
      resource: slot === 'nutrition' ? capacity / 60000 : capacity,
      stars,
      coins,
      bonus: defaults[slot][i]!,
      available: true,
      replacement: true,
    }));
  return {
    gear,
    funds: defaultFunds() satisfies Funds,
    tour: {
      title: 'Турнир',
      fee: 0,
      participantLimit: 16,
      headToHead: false,
      days: 13,
      rounds: 3,
      wins: 3,
      shots: 90,
      playShots: 78,
      daily: false,
      bronze: true,
      fullPath: true,
      cover: [100, 55, 30],
      regular: [40, 30, 25, 20, 15, 10, 5, 3],
      playoff: [50, 35, 25, 15],
    },
  };
}

export async function activeGear(db: Pick<PoolClient, 'query'>) {
  return (
    await db.query<{
      version: number;
      gear: Gear;
    }>(`select id+1 as version,config->'gear' gear from career_economy_revision
 where published_at is not null and effective_month<=to_char(now() at time zone 'Europe/Moscow','YYYY-MM')
 order by effective_month desc,id desc limit 1`)
  ).rows[0];
}
export async function equipmentSnapshot(db: Pick<PoolClient, 'query'>) {
  const current = await activeGear(db);
  return gearEffects(current);
}

export function gearEffects(current: Awaited<ReturnType<typeof activeGear>>) {
  if (!current) return {};
  const bonuses = {} as CareerBonuses,
    replacements = {} as Record<keyof Gear, boolean[]>;
  for (const slot of slots) {
    bonuses[slot] = current.gear[slot].map((i) => i.bonus);
    replacements[slot] = current.gear[slot].map((i) => i.replacement);
  }
  return { bonuses, replacements };
}
