import { randomUUID } from 'node:crypto';
import { expect, vi } from 'vitest';
import { careerSession, type DaySetup } from './gameDay.js';

type Offer = {
  kind: string;
  rarity: string;
  id: string;
  starPrice: number;
  chargesPerPurchase: number;
  catalogVersion: number;
};

export async function playCareerWeek(setup: DaySetup) {
  const { pool, user, id } = setup;
  const {
    send,
    snapshot,
    playDaily,
    playBonus,
    playOpen,
    playGoalie,
    playDuel,
    playGym,
    purchase,
  } = careerSession(setup);
  const start = Date.now();
  // PostgreSQL uses its own clock for the discipline window. The seventh day is today.
  await pool.query('update amateur_onboarding_starter_grant set granted_at=$2 where user_id=$1', [
    user,
    new Date(start),
  ]);
  const initial = await snapshot('begin');
  const inventory = () => send('/inventory/me');
  const catalog: Offer[] = (await inventory()).careerCatalog;
  const offer = (kind: string) =>
    catalog.find(
      (item) => item.kind === kind && (kind === 'recovery' || item.rarity === 'common'),
    )!;
  let stars = initial.xp;
  let goals = initial.daily_goals_total;
  let matches = 0;
  let wins = 0;
  let stick = '';
  let food = '';
  async function buy(kind: string, price: number) {
    const item = offer(kind);
    expect(item.starPrice).toBe(price);
    const before = await inventory();
    await purchase(item);
    stars -= price;
    const after = await inventory();
    expect(after.equipped).toEqual(before.equipped);
    if (kind === 'recovery') return item.id;
    const spares = after.items[kind].filter(
      (i: { id: string; instanceId: string | null }) => i.instanceId && i.id !== id(kind),
    );
    expect(spares).toHaveLength(1);
    expect(spares[0].chargesAvailable).toBe(item.chargesPerPurchase);
    return spares[0].id as string;
  }
  let previous = initial;
  let foodChange = 0;
  // Four full days, one half training and two rest days. Check cumulative credit
  // against the same seven-day SQL window throughout the replay.
  for (const [offset, count] of [4, 4, 0, 4, 0, 5, 0].entries()) {
    const day = offset + 1;
    vi.setSystemTime(start + offset * 86400000);
    const entry = await snapshot('entry' + day);
    expect(entry.fatigue).toEqual([0, 0]);
    expect(entry.stock).toEqual(previous.stock);
    expect(entry.skills).toEqual(previous.skills);
    expect(entry.xp).toBe(stars);
    if (day === 2) expect(entry.forms).not.toEqual(initial.forms);
    if (day === 4) expect(entry.forms).toEqual(previous.forms);
    if (count) {
      if (day === 2) await playOpen();
      goals += await playDaily();
      stars += 2;
      if (day === 1) {
        await playBonus();
        stars++;
      }
      if (day !== 2) await playOpen();
      stars++;
      if (day === 1) await playGoalie();
      if (day === 4) {
        stick = await buy('stick', 8);
        food = await buy('nutrition', 9);
      }
      for (let game = 0; game < count; game++) {
        const { equipped } = await inventory();
        const { result, changes } = await playDuel(
          ++matches,
          {
            stick: equipped.stickItemId,
            skates: equipped.skatesItemId,
            nutrition: equipped.nutritionItemId,
          },
          // Sustain enough ice time to exhaust shared nutrition without editing stock.
          2950,
        );
        stars += result.earned_reward.stars;
        if (result.me.goals > result.opponent.goals) wins++;
        const after = await inventory();
        if (after.equipped.nutritionItemId !== equipped.nutritionItemId) {
          expect(after.equipped.nutritionItemId).toBe(food);
          expect(foodChange).toBe(0);
          foodChange = matches;
          console.log('WEEKTEST food', matches);
        }
        if (changes.length)
          console.log(
            'WEEKTEST stick',
            matches,
            changes[0]?.shot,
            changes[0]?.remaining,
            changes[0]?.next,
          );
        expect(changes).toEqual(
          matches === 16 ? [{ shot: 44, stick, remaining: 1800, next: 1799 }] : [],
        );
      }
      if (day === 1) await playGym();
      if (day === 6) {
        const before = await snapshot('beforeRecovery');
        const itemId = await buy('recovery', 40);
        const use = { itemId, action: 'recover', role: 'goalie', idempotencyKey: randomUUID() };
        for (let i = 0; i < 2; i++)
          expect(await send('/inventory/recovery/use', use)).toMatchObject({
            role: 'goalie',
            appliedPoints: 20,
          });
        const used = await snapshot('afterRecovery');
        expect(used.fatigue).toEqual([before.fatigue[0], before.fatigue[1] - 20]);
        expect(used.stock.recovery).toBe(0);
      }
    } else if (day === 5) await playOpen(50);
    const end = await snapshot('day' + day);
    if (!count && day !== 5) expect(end.stock).toEqual(entry.stock);
    if (day === 5) {
      expect(end.stock.stick).toBeCloseTo(entry.stock.stick - 5, 3);
      expect(end.stock.goalie_protection).toBeCloseTo(entry.stock.goalie_protection - 5, 3);
      expect(end.skills).not.toEqual(entry.skills);
    }
    console.log('WEEKTEST', day, JSON.stringify(end));
    expect(end.xp).toBe(stars);
    expect(end.daily_goals_total).toBe(goals);
    const points = [3, 6, 6, 9, 9.5, 12.5, 12.5][offset]!;
    expect(end.discipline).toMatchObject({
      days: 7,
      activeDays: [1, 2, 2, 3, 4, 5, 5][offset],
      points,
      target: 12,
      today: 0,
    });
    expect(end.discipline.value).toBeCloseTo(Math.min(100, (points * 100) / 12), 2);
    previous = end;
  }
  expect(matches).toBe(17);
  expect(stars).toBe(initial.xp + 4 * 3 + 1 + wins * 2 - 57);
  expect(foodChange).toBeGreaterThan(0);
  expect(previous.stock.nutrition).toBeLessThan(initial.stock.nutrition);
  const finalInventory = await inventory();
  for (const kind of ['stick', 'nutrition']) {
    const active = finalInventory.items[kind].filter(
      (item: { chargesAvailable: number }) => item.chargesAvailable > 0,
    );
    expect(active).toHaveLength(1);
    expect(active[0].id).toBe(kind === 'stick' ? stick : food);
    expect(active[0].chargesAvailable).toBeCloseTo(previous.stock[kind], 3);
  }
  expect(finalInventory.equipped).toMatchObject({ stickItemId: stick, nutritionItemId: food });
  expect(previous.stock.stick).toBe(1664);
  expect(previous.stock.goalie_protection).toBe(823.5);
  const ledger = await pool.query(
    `select sum((metadata->>'stars')::int)::int stars, sum((metadata->>'experience')::int)::int experience,
    count(*) filter(where reason='inventory_purchase')::int purchases,
    count(*) filter(where reason='duel_reward')::int duels,
    count(*) filter(where reason='training_completion_reward')::int trainings,
    count(*) filter(where reason='daily_completion_reward')::int dailies,
    count(*) filter(where reason='recovery_kit_use')::int uses from currency_ledger where user_id=$1`,
    [user],
  );
  expect(ledger.rows[0]).toEqual({
    stars: stars - initial.xp,
    experience: previous.experience - initial.experience,
    purchases: 3,
    duels: matches,
    trainings: 4,
    dailies: 4,
    uses: 1,
  });
  let cost = 0;
  for (const [kind, amount] of Object.entries<number>(initial.stock)) {
    const consumed =
      amount * (kind === 'stick' || kind === 'nutrition' ? 2 : 1) - previous.stock[kind];
    expect(consumed).toBeGreaterThan(0);
    expect(previous.stock[kind]).toBeGreaterThan(0);
    cost += (consumed / amount) * offer(kind).starPrice;
  }
  console.log('WEEKTEST summary', { wins, stars, goals, cost });
}
