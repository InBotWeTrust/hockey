import {
  amateurWear,
  classicKeeperTime,
  classicMotion,
  GOAL_OPENING,
  PUCK_START,
  type AmateurActivity,
  type ClassicTeam,
} from '@hockey/game-core';
import { movementFor } from '../../src/progression/wear.js';

// Use identical movement assumptions for server replay and the full calendar.
export function activityWear(event: AmateurActivity, t: ClassicTeam) {
  const duel = event.kind === 'duel';
  const classic = duel && event.format === 'classic';
  const special = duel && !classic;
  const ms = 'activeMs' in event ? event.activeMs : 0;
  const shots = 'shots' in event ? event.shots : 0;
  const periods = classic || event.kind === 'daily' ? 3 : 1;
  const flight = (PUCK_START.y - GOAL_OPENING.y) / t.puck;
  const skating =
    classicMotion(t, Math.max(0, ms / periods - flight * (shots / periods - 1))).motion * periods;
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

  return { ms, need, movement, demand: d };
}
