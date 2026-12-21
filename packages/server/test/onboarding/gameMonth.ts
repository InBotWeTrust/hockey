import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { expect, vi } from 'vitest';
import {
  amateurWear,
  classicKeeperTime,
  classicMotion,
  classicTeam,
  GOAL_OPENING,
  PUCK_START,
  amateurSkillLevel,
  type AmateurActivity,
} from '@hockey/game-core';
import { careerCatalog } from '../../src/progression/catalog.js';
import { readCareer, recordCareerActivity } from '../../src/progression/career.js';
import { publicAthlete } from '../../src/progression/classic.js';
import { slots } from '../../src/progression/economy.js';
import { movementFor } from '../../src/progression/wear.js';
import { getGameSettings } from '../../src/duel/gameSettings.js';
import { ordinaryDuelReward } from '../../src/duel/amateur/ordinaryReward.js';
import { checkLeague, formats, type Match } from './monthLeague.js';

type Slot = (typeof slots)[number];
type Product = { id: string; starPrice: number; currencyPrice: number; catalogVersion: number };
type Setup = {
  user: string;
  buy: (offer: Product, currency: 'stars' | 'coins') => Promise<void>;
  equip: (fields: object) => Promise<void>;
};
const profiles = [
  { rarity: 'common', days: 20, matches: 30, wins: 12, units: 0, xp: 55 },
  { rarity: 'rare', days: 30, matches: 90, wins: 45, units: 187200, xp: 1000 },
  { rarity: 'legendary', days: 30, matches: 130, wins: 91, units: 624000, xp: 2200 },
] as const;
const allocation = (i: number, n: number, total: number) =>
  Math.floor(((i + 1) * n) / total) - Math.floor((i * n) / total);
const budget = 10000;
const fields = [
  'stickItemId',
  'skatesItemId',
  'nutritionItemId',
  'goalieSkatesItemId',
  'goalieProtectionItemId',
];

export async function playCareerMonth(pool: Pool, count: number, setup: () => Promise<Setup>) {
  const season = count === 250 ? '2026-06' : '2026-09';
  const monthStart = Date.parse(season + '-01T18:00:00+03:00');
  const results: { cost: number; regular: number; orders: Product[]; buy: Setup['buy'] }[] = [];
  const rivals = Array.from({ length: 20 }, () => randomUUID());
  await pool.query(
    `insert into users(id,display_name,timezone,experience)
  select id,'Rival '||n,'Europe/Moscow',n*100 from unnest($1::uuid[]) with ordinality r(id,n)`,
    [rivals],
  );
  const games: Match[] = [];
  const players: string[] = [];
  const settings = (await getGameSettings(pool)).amateur;
  const catalog = await careerCatalog(pool);
  for (const [tier, p] of profiles.entries()) {
    vi.setSystemTime(monthStart);
    const { user, buy, equip } = await setup();
    players.push(user);
    // A spending float keeps higher tiers purchasable. It is never counted as income.
    await pool.query('update users set xp=$2, experience=$3, display_name=$4 where id=$1', [
      user,
      budget,
      p.xp,
      p.rarity,
    ]);
    const initial = (await readCareer(pool, user))!;
    for (const athlete of [initial.player, initial.goalie!]) {
      for (const skill of athlete.skills) {
        skill.units = p.units;
        skill.form = { ...skill.form, percent: tier === 0 ? 80 : 100 };
      }
    }
    await pool.query('update amateur_career set player=$2,goalie=$3 where user_id=$1', [
      user,
      initial.player,
      initial.goalie,
    ]);
    const offer = (slot: Slot) =>
      catalog.find((item) => item.rarity === p.rarity && item.kind === slot)!;
    const nextOrders: Product[] = [];
    const purchases = [0, 0, 0, 0, 0];
    const left = slots.map((s) => offer(s).chargesPerPurchase);
    const gear: Record<string, string> = {};
    const spent = [0, 0, 0, 0, 0];
    const purchase = async (i: number) => {
      const item = offer(slots[i]!);
      await buy(item, 'stars');
      purchases[i] = purchases[i]! + 1;
    };
    for (const [i, slot] of slots.entries()) {
      if (tier) await purchase(i);
      const row = (
        await pool.query(
          'select id from user_inventory_instance where user_id=$1 and inventory_item_id=$2',
          [user, offer(slot).id],
        )
      ).rows[0];
      gear[fields[i]!] = row.id;
    }
    await equip({
      ...gear,
      nutritionFor: 'both',
      replacementRules: Object.fromEntries(slots.map((s) => [s, 'same'])),
    });
    const kit = Object.fromEntries(slots.map((s) => [s, tier + 1]));
    let replacements = 0,
      duelIncome = 0,
      played = 0,
      won = 0,
      peak = 0,
      keeperPeak = 0;
    let experience: number = p.xp;
    const categories = { stronger: 0, equal: 0, weaker: 0, loss: 0, draw: 0, noShow: 0 };
    const team = async () => {
      const c = (await readCareer(pool, user))!;
      return classicTeam(publicAthlete(c.player), publicAthlete(c.goalie!), kit);
    };
    // Condense each activity to one trusted result. Stock is debited by the server.
    const settle = async (event: AmateurActivity, id: string = randomUUID()) => {
      const t = await team();
      const duel = event.kind === 'duel';
      const classic = duel && event.format === 'classic';
      const special = duel && !classic;
      const ms = 'activeMs' in event ? event.activeMs : 0;
      const shots = 'shots' in event ? event.shots : 0;
      const periods = classic || event.kind === 'daily' ? 3 : 1;
      const flight = (PUCK_START.y - GOAL_OPENING.y) / t.puck;
      const skating =
        classicMotion(t, Math.max(0, ms / periods - flight * (shots / periods - 1))).motion *
        periods;
      const movement = movementFor(special ? ms : skating, special ? 0.65 : t.shooterHz);
      movement.goalieDistance = movementFor(
        special ? ms : classicKeeperTime(t, ms / periods) * periods,
        0,
        special ? 0.6 : t.keeperHz,
      ).goalieDistance;
      const d = amateurWear(event, movement, 'both');
      const need = [
        d.stick,
        d.skates,
        d.playerNutritionMs + d.goalieNutritionMs,
        d.goalieSkates,
        d.protection,
      ];
      for (const [i, amount] of need.entries()) {
        if (amount > 0 && left[i]! <= amount) {
          await purchase(i);
          left[i] = left[i]! + offer(slots[i]!).chargesPerPurchase;
        }
      }
      vi.setSystemTime(Date.now() + ms + 10000);
      const c = await pool.connect();
      try {
        await c.query('begin');
        const result = await recordCareerActivity(c, user, id, event, { movement });
        const wear = result?.wear;
        for (const [i, slot] of slots.entries()) {
          const used =
            wear?.spent.filter((s) => s.slot === slot).reduce((a, s) => a + s.amount, 0) ?? 0;
          expect(used).toBeCloseTo(need[i]!, 3);
          spent[i] = spent[i]! + used;
          left[i] = left[i]! - used;
        }
        for (const change of wear?.changes ?? []) {
          expect(change.to).toBeTruthy();
          replacements++;
        }
        await c.query('commit');
      } catch (e) {
        await c.query('rollback');
        throw e;
      } finally {
        c.release();
      }
    };
    for (let active = 0; active < p.days; active++) {
      const calendarDay = p.days === 20 ? active + Math.floor(active / 2) : active;
      vi.setSystemTime(monthStart + calendarDay * 86400000 + tier * 3600000);
      const fresh = await team();
      expect([fresh.player.fatigue, fresh.goalie.fatigue]).toEqual([0, 0]);
      await settle({ kind: 'daily', shots: 90, activeMs: 187000 });
      await settle({ kind: 'open', shots: 100, ownGoalie: true, activeMs: 140000 });
      await settle({
        kind: 'goalie',
        skill: (['speed', 'defense', 'endurance'] as const)[active % 3]!,
        shots: [40, 30, 90][active % 3]!,
        quality: 2 / 3,
        activeMs: 40000,
      });
      experience += 3;
      for (let j = 0; j < allocation(active, p.matches, p.days); j++) {
        const format = formats[played % 6]!;
        const rival = (played * 7 + tier * 3) % 20;
        // A coprime stride spreads wins across formats instead of winning every other format.
        const wonGame = (played * 37 + 9) % p.matches < p.wins;
        const reward = ordinaryDuelReward(
          settings.duelRewards,
          wonGame ? 'win' : 'loss',
          experience,
          (rival + 1) * 100,
          true,
        );
        categories[reward.category]++;
        experience += reward.experience;
        duelIncome += reward.stars;
        if (wonGame) won++;
        // Quota periods use two seconds per shot. Timed formats use the local
        // template duration and a modeled cadence of one shot per 2.5 seconds.
        const [shots, seconds] = {
          classic: [90, 180],
          express: [72, 180],
          express_plus: [102, 240],
          sniper: [60, 150],
          marathon: [96, 240],
          rhythm: [60, 150],
        }[format] as [number, number];
        const id = randomUUID();
        games.push({
          id,
          start: Date.now(),
          player: user,
          rival: rivals[rival]!,
          format,
          won: wonGame,
          shots,
          faced: shots,
          seconds,
        });
        await settle({ kind: 'duel', format, shots, faced: shots, activeMs: seconds * 1000 }, id);
        played++;
      }
      if (tier)
        await settle({ kind: 'gym', exercise: active % 2 ? 'run' : 'barbell', quality: 0.8 });
      const end = await team();
      peak = Math.max(peak, end.player.fatigue);
      keeperPeak = Math.max(keeperPeak, end.goalie.fatigue);
    }
    expect([played, won]).toEqual([p.matches, p.wins]);
    let cost = 0,
      wear = 0;
    for (const [i, slot] of slots.entries()) {
      const item = offer(slot);
      const stock = await pool.query(
        `select count(*)::int qty,sum(charges_available-career_debt)::float8 remaining
      from user_inventory_instance where user_id=$1 and inventory_item_id=$2`,
        [user, item.id],
      );
      expect(stock.rows[0].remaining).toBeCloseTo(left[i]!, 3);
      expect(stock.rows[0].qty).toBe(purchases[i]! + Number(tier === 0));
      const missing = spent[i]! - stock.rows[0].remaining;
      const qty = Math.max(0, Math.ceil(missing / item.chargesPerPurchase - 1e-10));
      for (let j = 0; j < qty; j++) nextOrders.push(item);
      cost += purchases[i]! * item.starPrice;
      wear += (spent[i]! / item.chargesPerPurchase) * item.starPrice;
    }
    expect(replacements).toBe(purchases.reduce((a, b) => a + b, 0) - (tier ? 5 : 0));
    const ledger = await pool.query(
      `select sum((metadata->>'stars')::int)::int delta,count(*)::int qty from currency_ledger where user_id=$1 and reason='inventory_purchase'`,
      [user],
    );
    expect(ledger.rows[0]).toEqual({ delta: -cost, qty: purchases.reduce((a, b) => a + b, 0) });
    expect((await pool.query('select xp from users where id=$1', [user])).rows[0].xp).toBe(
      budget - cost,
    );
    results.push({ cost, regular: duelIncome + 3 * p.days, orders: nextOrders, buy });
    const t = await team();
    console.log(
      'MONTHTEST player',
      JSON.stringify({
        tier,
        purchases,
        cost,
        wear,
        replacements,
        duelIncome,
        regular: duelIncome + 3 * p.days,
        categories,
        peak,
        keeperPeak,
        spent,
        levels: [...t.player.levels, ...t.goalie.levels],
        startLevel: amateurSkillLevel(p.units),
      }),
    );
  }
  vi.setSystemTime(monthStart + 30 * 86400000);
  const awards = await checkLeague(pool, players, rivals, games, season, count);
  for (const [i, { cost, regular, orders, buy }] of results.entries()) {
    const { coins, stars } = awards[i]!.total;
    const net = regular + stars - cost;
    // Carry unused resources into an identical workload. Spend prior prize coins on whole items.
    const options = new Map<number, { saved: number; items: Product[] }>([
      [0, { saved: 0, items: [] }],
    ]);
    for (const order of orders) {
      for (const [used, plan] of [...options]) {
        const price = used + order.currencyPrice;
        const saved = plan.saved + order.starPrice;
        if (price <= coins && saved > (options.get(price)?.saved ?? 0))
          options.set(price, { saved, items: [...plan.items, order] });
      }
    }
    const [used, { saved, items }] = [...options].sort(
      (a, b) => b[1].saved - a[1].saved || a[0] - b[0],
    )[0]!;
    expect([cost, regular]).toEqual(
      [
        [55, 120],
        [955, 237],
        [3612, 272],
      ][i],
    );
    const nextCost = orders.reduce((sum, item) => sum + item.starPrice, 0);
    expect(nextCost).toBe([55, 787, 3277][i]);
    expect(saved).toBe((count === 250 ? [42, 459, 1662] : [0, 699, 2542])[i]);
    const wallet = async () =>
      (
        await pool.query(
          'select balance,xp from user_currency_account c join users u on u.id=c.user_id where user_id=$1',
          [players[i]],
        )
      ).rows[0];
    const before = await wallet();
    for (const item of items) await buy(item, 'coins');
    expect(await wallet()).toMatchObject({ balance: before.balance - used, xp: before.xp });
    const remaining = [...orders];
    for (const item of items) remaining.splice(remaining.indexOf(item), 1);
    for (const item of remaining) await buy(item, 'stars');
    const due = nextCost - saved;
    expect(await wallet()).toMatchObject({ balance: before.balance - used, xp: before.xp - due });
    console.log(
      'MONTHTEST net',
      JSON.stringify({
        count,
        tier: i,
        regular,
        stars,
        coins,
        cost,
        net,
        used,
        saved,
        nextCost,
        due,
        repeat: regular + stars - due,
      }),
    );
  }
}
