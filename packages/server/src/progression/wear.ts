import type { PoolClient } from 'pg';
import {
  amateurWear,
  classicKeeperTime,
  spendAmateurNutrition,
  spendAmateurSlot,
  type CareerBonuses,
  type ClassicTeam,
  type ClassicSkater,
  type AmateurItem,
  type AmateurMovement,
  type AmateurWearEvent,
} from '@hockey/game-core';
import type { Preferences } from './preferences.js';

const slots = ['stick', 'skates', 'nutrition', 'goalie_skates', 'goalie_protection'] as const;
type Slot = (typeof slots)[number];
type Choice = Partial<Record<Slot, string | null>>;
type Change = { slot: Slot; from: string; to: string | null; title: string | null };
export type EquipmentSnapshot = {
  bonuses?: CareerBonuses;
  replacements?: Record<Slot, boolean[]>;
};
export type WearPlan = Preferences & EquipmentSnapshot & {
  selected: Choice;
  classic?: ClassicTeam;
  tournamentGear?: boolean;
  periodFood?: Record<number, string | null>;
  team?: ClassicTeam | null;
  skater?: ClassicSkater;
  amateur?: boolean;
  lastShot?: {tapTime:number;shooterTapTime:number;periodTapTime:number;resultPauseMs:number;flightMs:number};
  defaultRules?: Preferences['replacementRules'];
  changes?: Change[];
};
type Item = AmateurItem & { slot: Slot; itemId: string; title: string };
export type WearOptions = {
  movement?: AmateurMovement;
  plan?: WearPlan;
  stickPaid?: boolean;
  paidShots?: number;
  goalieMs?: number;
  nutritionMs?: number;
  meals?: { id: string | null; playerMs: number; goalieMs: number }[];
};

export function movementFor(ms: number, hz: number, goalieHz = 0) {
  return {
    playerDistance: (2 * ms * hz) / 1000,
    goalieDistance: (2 * ms * goalieHz) / 1000,
    playerHz: hz,
  };
}

// Use the actual, non-reserved instance balances. All callers hold the career lock.
// The legacy integer column is a ceiling. Debt stays below one and survives reconnects.
async function spendStock(
  client: PoolClient,
  userId: string,
  plan: WearPlan,
  demand: ReturnType<typeof amateurWear>,
  onlyStick = false,
) {
  const choice =
    (
      await client.query<Choice>(
        `select equipped_stick_instance_id as stick,
 equipped_skates_instance_id as skates,equipped_nutrition_instance_id as nutrition,
 equipped_goalie_skates_instance_id as goalie_skates,equipped_goalie_protection_instance_id as goalie_protection
 from user_equipment where user_id=$1 for update`,
        [userId],
      )
    ).rows[0] ?? {};
  const amounts = {
    stick: demand.stick,
    skates: demand.skates,
    goalie_protection: demand.protection,
    goalie_skates: demand.goalieSkates,
    nutrition: demand.playerNutritionMs + demand.goalieNutritionMs,
  };
  const selected = { ...choice, ...plan.selected };
  const needed = slots.filter(
    (s) => selected[s] && amounts[s] > 0 && (!onlyStick || s === 'stick'),
  );
  const changes: Change[] = [];
  const spent: Array<{ slot: Slot; id: string; amount: number }> = [];
  const report = { changes, spent, playerReduction: 0, goalieReduction: 0 };
  if (!needed.length) return report;
  const stock = (
    await client.query<Item>(
      `select a.id,a.inventory_item_id as "itemId",i.title,i.item_kind as slot,
 case i.rarity when 'common' then 1 when 'rare' then 2 else 3 end as tier,
 (a.charges_available-a.career_debt)::float8 as remaining
 from user_inventory_instance a join admin_inventory_items i on i.id=a.inventory_item_id
 where a.user_id=$1 and a.charges_available>0 and i.deleted_at is null and i.item_kind=any($2::text[])
 order by a.created_at,a.id for update of a`,
      [userId, needed],
    )
  ).rows;
  const touched = new Set<string>();
  for (const slot of needed) {
    const current = stock.find((item) => item.slot === slot && item.id === selected[slot]);
    if (!current) continue;
    const reserve = stock.filter((item) => item.slot === slot && item.id !== current.id && plan.replacements?.[slot][item.tier-1]!==false);
    const rule = plan.replacementRules[slot] ?? 'off';
    const food =
      slot === 'nutrition' ? spendAmateurNutrition(demand, current, reserve, rule,plan.bonuses?.nutrition) : null;
    const result =
      food ??
      spendAmateurSlot(
        current,
        reserve,
        amounts[slot],
        rule,
        slot === 'stick' || slot === 'goalie_protection' ? demand.shotCost : undefined,
      );
    if (food) {
      report.playerReduction = food.playerReduction;
      report.goalieReduction = food.goalieReduction;
    }
    for (const [index, entry] of result.spent.entries()) {
      const item = stock.find((s) => s.id === entry.id)!;
      const left = Number(
        (result.equipped?.id === entry.id ? result.equipped.remaining : 0).toFixed(8),
      );
      await client.query(
        `update user_inventory_instance set charges_available=$3,career_debt=$4,updated_at=now()
      where user_id=$1 and id=$2`,
        [userId, entry.id, Math.ceil(left), Number((Math.ceil(left) - left).toFixed(8))],
      );
      touched.add(item.itemId);
      spent.push({ slot, id: item.id, amount: entry.amount });
      if (!left) {
        const to = result.spent[index + 1]?.id ?? result.equipped?.id ?? null;
        changes.push({
          slot,
          from: item.id,
          to,
          title: stock.find((s) => s.id === to)?.title ?? null,
        });
      }
    }
    if (result.equipped?.id !== current.id && current.id === choice[slot]) {
      // A one-match override may use a reserve without equipping it permanently.
      const temporary = plan.defaultRules && (plan.defaultRules[slot] ?? 'off') !== rule;
      const next = temporary ? undefined : stock.find((s) => s.id === result.equipped?.id);
      const player = !slot.startsWith('goalie_');
      await client.query(
        `update user_equipment set equipped_${slot}_instance_id=$2
     ${player ? ', equipped_' + slot + '_item_id=$3' : ''} where user_id=$1`,
        [userId, next?.id ?? null, ...(player ? [next?.itemId ?? null] : [])],
      );
    }
  }
  if (touched.size)
    await client.query(
      `insert into user_inventory_item(user_id,inventory_item_id,charges_available,charges_reserved,updated_at)
 select user_id,inventory_item_id,sum(charges_available)::int,sum(charges_reserved)::int,now()
 from user_inventory_instance where user_id=$1 and inventory_item_id=any($2::uuid[]) group by user_id,inventory_item_id
 on conflict(user_id,inventory_item_id) do update set charges_available=excluded.charges_available,
 charges_reserved=excluded.charges_reserved,updated_at=now()`,
      [userId, [...touched]],
    );
  return report;
}

export async function spendCareerWear(
  client: PoolClient,
  userId: string,
  event: AmateurWearEvent,
  prefs: Preferences,
  options: WearOptions,
) {
  if (
    !('activeMs' in event) ||
    event.activeMs === 0 ||
    (event.kind === 'tournament' && event.reusedDaily)
  )
    return;
  const plan = options.plan ?? { ...prefs, selected: {} };
  const movement = options.movement ?? movementFor(0, 0);
  const demand = { ...amateurWear(event, movement, plan.nutritionFor) };
  if (options.stickPaid) demand.stick = 0;
  if (options.paidShots) demand.stick = Math.max(0,demand.stick-options.paidShots);
  if (options.goalieMs !== undefined && demand.goalieNutritionMs)
    demand.goalieNutritionMs = options.goalieMs;
  if (options.nutritionMs !== undefined && demand.playerNutritionMs)
    demand.playerNutritionMs = options.nutritionMs;
  // Both roles share each period's selection. Time without food also counts toward coverage.
  const meals = options.meals;
  const report = await spendStock(client, userId, plan, meals
    ? { ...demand, playerNutritionMs: 0, goalieNutritionMs: 0 } : demand);
  if (meals && plan.nutritionFor !== 'none') {
    const replacements = new Map<string, string | null>();
    for (const meal of meals) {
      if (!meal.id) continue;
      const id = replacements.has(meal.id) ? replacements.get(meal.id) : meal.id;
      if (!id) continue;
      const food = await spendStock(client, userId, { ...plan, selected: { nutrition: id } }, {
        ...demand, stick: 0, protection: 0, skates: 0, goalieSkates: 0,
        playerNutritionMs: demand.playerNutritionMs ? meal.playerMs : 0,
        goalieNutritionMs: demand.goalieNutritionMs ? meal.goalieMs : 0,
      });
      const change = food.changes.at(-1);
      if (change) replacements.set(meal.id, change.to);
      report.spent.push(...food.spent);
      report.changes.push(...food.changes);
      if (demand.playerNutritionMs) report.playerReduction += food.playerReduction * meal.playerMs / demand.playerNutritionMs;
      if (demand.goalieNutritionMs) report.goalieReduction += food.goalieReduction * meal.goalieMs / demand.goalieNutritionMs;
    }
    report.playerReduction = Math.min(0.09, report.playerReduction);
    report.goalieReduction = Math.min(0.09, report.goalieReduction);
  }
  report.changes.unshift(...(plan.changes ?? []));
  const receipt = { ...report, source: event.kind };
  await client.query('update amateur_career set last_wear=$2 where user_id=$1', [userId, receipt]);
  return receipt;
}

// A unique shot_session insert guards this charge. The shot just resolved still
// uses the old stick. Only the following shot sees the replacement.
export async function spendMatchStick(
  client: PoolClient,
  userId: string,
  plan: WearPlan,
  stick: string,
) {
  // Keep the common case constant-time. Only the last shot needs a reserve lookup.
  const charged = await client.query(
    `with debit as (
    update user_inventory_instance a set charges_available=a.charges_available-1,updated_at=now()
    from admin_inventory_items i where a.user_id=$1 and a.id=$2 and a.charges_available>1
    and i.id=a.inventory_item_id and i.item_kind='stick' and i.deleted_at is null
    returning a.inventory_item_id
  ), synced as (
    update user_inventory_item l set charges_available=greatest(0,l.charges_available-1),updated_at=now()
    from debit where l.user_id=$1 and l.inventory_item_id=debit.inventory_item_id
  ) select 1 from debit`,
    [userId, stick],
  );
  if (charged.rowCount) return;
  await client.query('select user_id from amateur_career where user_id=$1 for update', [userId]);
  const demand = amateurWear(
    { kind: 'duel', format: 'classic', shots: 1, faced: 0, activeMs: 1 },
    movementFor(0, 0),
    'none',
  );
  const report = await spendStock(client, userId, { ...plan, selected: { stick } }, demand, true);
  return report.changes.at(-1);
}

// Skater stock is handled separately on shots and period boundaries.
export async function spendTournamentKeeper(
  client: PoolClient,
  userId: string,
  matchId: string,
  plan: WearPlan,
  periods: { shots: number; ms: number; goalie_hz: number }[],
  now: Date,
) {
  const faced = periods.reduce((n, p) => n + p.shots, 0);
  if (!faced) return;
  const activeMs = Math.max(1, periods.reduce((n, p) => n + p.ms, 0));
  const keeper = plan.classic;
  const goalieDistance = periods.reduce(
    (n, p) => n + movementFor(
      keeper ? classicKeeperTime(keeper, p.ms) : p.ms, 0, keeper?.keeperHz ?? p.goalie_hz,
    ).goalieDistance, 0,
  );
  const event = { kind: 'tournament', shots: 0, faced, activeMs, reusedDaily: false } as const;
  const inserted = await client.query(
    `insert into amateur_career_event(user_id,source,attempt_id,version,occurred_at,activity,result)
     values ($1,'tournament_keeper',$2,1,$3,$4,'{}') on conflict do nothing`,
    [userId, matchId, now, event],
  );
  if (!inserted.rowCount) return;
  await client.query('select user_id from amateur_career where user_id=$1 for update', [userId]);
  const wear = await spendCareerWear(client, userId, event, plan, {
    plan, movement: { playerDistance: 0, playerHz: 0, goalieDistance },
  });
  await client.query(
    "update amateur_career_event set result=$3 where user_id=$1 and source='tournament_keeper' and attempt_id=$2",
    [userId, matchId, { wear }],
  );
}

// A unique period log guards these debits. Career points and tournament
// standings have separate settlement rules and must not be awarded per period.
export async function spendCareerPeriod(
  client: PoolClient,
  userId: string,
  input: {
    kind: 'bonus' | 'tournament';
    equipment: EquipmentSnapshot | undefined;
    id: string;
    period: number;
    shots: number;
    ms: number;
    skatingMs?: number;
    paidPlan?: WearPlan;
    nutritionMs?: number;
    hz: number;
    items: Array<{ kind: 'stick' | 'skates' | 'nutrition'; instanceId: string | null }>;
    endedAt: Date;
  },
) {
  const row = (
    await client.query<Preferences>(
      `select replacement_rules as "replacementRules",nutrition_for as "nutritionFor"
   from amateur_career where user_id=$1 for update`,
      [userId],
    )
  ).rows[0];
  if (!row || (!input.shots && !input.ms)) return;
  const selected: Choice = {
    stick: null,
    skates: null,
    nutrition: null,
    goalie_skates: null,
    goalie_protection: null,
  };
  for (const item of input.items) selected[item.kind] = item.instanceId;
  const time = { shots: input.shots, activeMs: Math.max(1, input.ms) };
  const event: AmateurWearEvent =
    input.kind === 'tournament'
      ? { ...time, kind: 'tournament', faced: 0, reusedDaily: false }
      : { ...time, kind: 'bonus' };
  const wear = await spendCareerWear(client, userId, event, row, {
    movement: movementFor(input.skatingMs ?? input.ms, input.hz),
    // Attempts without a snapshot keep the original engine defaults.
    plan: input.paidPlan ?? { ...row, selected, ...input.equipment },
    stickPaid: !!input.paidPlan,
    ...(input.nutritionMs !== undefined ? { nutritionMs: input.nutritionMs } : {}),
    goalieMs: 0,
  });
  await client.query(
    `insert into amateur_career_event(user_id,source,attempt_id,version,occurred_at,activity,result)
   values ($1,$2,$3,1,$4,$5,$6)`,
    [userId, input.kind + '_period', input.id + ':' + input.period, input.endedAt, time, { wear }],
  );
  return wear;
}
