import {
  GAME_CORE_VERSION,
  amateurActivity,
  amateurSkillLevel,
  restAmateur,
  amateurWear,
  classicSkater,
  spendAmateurNutrition,
  type AmateurItem,
  type AmateurWearEvent,
  applyAmateurLoad,
  effectiveAmateurSkill,
  initialAmateurFatigue,
  type AmateurLoad,
  type ClassicTeam,
} from '@hockey/game-core';
import type { InventoryState, EquipmentPatch } from '../api/inventory';
import { startingUnits, drillEffort } from './rewards';
import type { Plan } from './drills';
import { feedbackMs, shotTiming } from './motion';
import { course, start, slalomSpeed } from './slalom';

type Athlete = ClassicTeam['goalie'];

// Use the same stock, recipient and replacement rules as settlement without consuming anything.
function forecastNutrition(
  event: AmateurWearEvent,
  inventory: InventoryState | undefined,
  gear: EquipmentPatch,
  player?: Athlete,
) {
  if (!inventory?.preferences) return;
  const { preferences, equipped, items } = inventory;
  const id = gear.nutritionItemId === undefined ? equipped.nutritionItemId : gear.nutritionItemId;
  if (!id) return;
  const food = items.nutrition
    .filter((item) => item.chargesAvailable > 0)
    .map((item): AmateurItem => ({
      id: item.id,
      remaining: item.chargesAvailable,
      tier: item.rarity === 'common' ? 1 : item.rarity === 'rare' ? 2 : 3,
    }));
  const current = food.find((item) => item.id === id);
  if (!current) return;
  const reserve = food.filter(
    (item) => item !== current && inventory.replacementAllowed?.nutrition?.[item.tier - 1] !== false,
  );
  const skatesId = gear.skatesItemId === undefined ? equipped.skatesItemId : gear.skatesItemId;
  const skates = skatesId && items.skates.some((item) => item.id === skatesId && item.chargesAvailable > 0);
  const playerHz = player ? classicSkater(player, { skates: skates ? 1 : 0 }).shooterHz : 0;
  const demand = amateurWear(
    event,
    { playerDistance: 0, goalieDistance: 0, playerHz },
    gear.nutritionFor ?? preferences.nutritionFor,
  );
  return spendAmateurNutrition(
    demand, current, reserve,
    gear.replacementRules?.nutrition ?? preferences.replacementRules.nutrition,
    inventory.nutritionBonuses,
  );
}

export function afterLoad(athlete: Athlete, load: AmateurLoad, reduction = 0) {
  const skill = effectiveAmateurSkill(athlete.levels[2]!, athlete.forms[2]!);
  const total = athlete.fatigue;
  return applyAmateurLoad(
    { ...initialAmateurFatigue(), total, initial: total },
    load,
    Math.round(20 + 0.8 * skill),
    reduction,
  ).total;
}

function row(name: string, athlete: Athlete, load: AmateurLoad, reduction = 0) {
  return { name, before: athlete.fatigue, after: afterLoad(athlete, load, reduction) };
}

export function openForecast(
  remaining: number,
  taken: number,
  elapsed: number,
  player: Athlete,
  goalie?: Athlete,
  inventory?: InventoryState,
  gear: EquipmentPatch = {},
) {
  // Start at one shot every three seconds, then use today's observed pace.
  const pace = taken && elapsed > 0 ? elapsed / taken : 3000;
  const activeMs = Math.round(remaining * pace);
  const event = { kind: 'open', trainingVersion: GAME_CORE_VERSION, ownGoalie: !!goalie, shots: remaining, activeMs } as const;
  const food = forecastNutrition(event, inventory, gear, player);
  // One mandatory result pause between taps. Follow the same order as career.apply:
  // rest, load, then credit endurance. Future save outcomes are unknown.
  function series(name: string, athlete: Athlete, skater: boolean, reduction = 0) {
    const before = athlete.fatigue;
    let state = { ...initialAmateurFatigue(), total: before, initial: before };
    let units = startingUnits(athlete.levels[2]!);
    for (let i = 0; i < remaining; i++) {
      const level = effectiveAmateurSkill(amateurSkillLevel(units), athlete.forms[2]!);
      const endurance = Math.round(20 + 0.8 * level);
      if (i) state = restAmateur(state, endurance, 1000);
      const shot = amateurActivity({
        ...event, shots: 1, priorShots: taken + i, priorEntryShots: i,
        activeMs: Math.max(1, Math.round((i + 1) * pace) - Math.round(i * pace)),
      });
      state = applyAmateurLoad(state, skater ? shot.player : shot.goalie, endurance, reduction);
      if (skater) units = Math.min(624000, units + shot.skills[2]!.units);
    }
    return { name, before, after: state.total };
  }
  const rows = [series('Хоккеист', player, true, food?.playerReduction)];
  if (goalie) rows.push(series('Вратарь', goalie, false, food?.goalieReduction));
  const singular = remaining % 10 === 1 && remaining % 100 !== 11;
  return {
    title: 'Усталость после ' + remaining + (singular ? ' броска' : ' бросков'),
    activeMs,
    approximate: true,
    rows,
  };
}

function drillDuration(plan: Plan, seed: string) {
  if (plan.chase) return plan.duration;
  if (plan.skill === 'endurance') return plan.duration * plan.series;
  if (plan.skill === 'defense') {
    // Passes fit between shots. Estimate with zero delay jitter.
    let ms = 0;
    for (let i = 0; i < (plan.limit?.capacity ?? plan.count); i++) {
      const { delay, flight } = shotTiming(plan, i);
      ms += delay + flight + feedbackMs;
    }
    return Math.round(ms);
  }
  // Estimate the route through the actual gate centres at half speed to allow for turns.
  const gates = course(plan, seed);
  let point = start(plan);
  let distance = 0;
  const gatesToFinish = plan.limit?.slalomPace === undefined ? plan.limit?.capacity ?? plan.target : plan.target;
  for (let i = 0; i < gatesToFinish; i++) {
    const gate = gates[i % gates.length]!;
    distance += Math.hypot(gate.x - point.x, gate.y - point.y);
    point = gate;
  }
  return Math.min(plan.limit?.slalomMs ?? 600000, Math.round((distance * 1000) / (slalomSpeed(plan) * 0.5)));
}

export function drillLoad(plan: Plan, activeMs: number, shots: number) {
  return amateurActivity({
    kind: 'goalie',
    trainingVersion: GAME_CORE_VERSION,
    ...drillEffort(plan),
    skill: plan.skill,
    activeMs: Math.round(activeMs),
    quality: 1,
    shots,
  }).goalie;
}

export function drillForecast(
  plan: Plan, seed: string, fatigue: number, inventory?: InventoryState, gear: EquipmentPatch = {},
) {
  const activeMs = drillDuration(plan, seed);
  const shots = plan.skill === 'defense' ? (plan.limit?.capacity ?? plan.count) : 0;
  const load = drillLoad(plan, activeMs, shots);
  const food = forecastNutrition({ kind: 'goalie', skill: plan.skill, activeMs, shots, quality: 1 }, inventory, gear);
  return {
    title: 'Усталость после упражнения',
    activeMs,
    approximate: !plan.chase && plan.skill !== 'endurance',
    rows: [row('Вратарь', { ...plan.team.goalie, fatigue }, load, food?.goalieReduction)],
  };
}

export function fatiguePercent(value: number) {
  return value.toLocaleString('ru-RU', { maximumFractionDigits: 2 }) + '%';
}
