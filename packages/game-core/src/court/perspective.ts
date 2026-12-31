import { aimCrossing, throughPads } from '../aim.js';
import { simulateGoal } from '../goal/simulate.js';
import { simulateGoalie } from '../goalie/simulate.js';
import type { GoalieConfig } from '../goalie/types.js';
import { GOALIE_Y } from '../goalie/types.js';
import { GOAL_OPENING, PUCK_START } from '../rink.js';
import type { SessionPhaseOffsets } from '../session.js';
import { simulateShooter } from '../shooter/simulate.js';
import { GOAL_HITBOX_MARGIN, GOALIE_HITBOX_EXPAND } from '../shot/resolve.js';
import {
  PUCK_SPEED_PER_MS,
  type ShotInput,
  type ShotResult,
  type StickEffects,
} from '../shot/types.js';

export const PERSPECTIVE_COURT_VISUAL_Y_SCALE = 0.72;
export const PERSPECTIVE_COURT_VISUAL_Y_OFFSET = 205;
export const PERSPECTIVE_COURT_GOAL_VISUAL_Y_OFFSET = 88;
export const PERSPECTIVE_COURT_GOALIE_VISUAL_Y_OFFSET = 62;
export const PERSPECTIVE_COURT_GOAL_VISUAL_OFFSET_X_SCALE = 0.9;
export const PERSPECTIVE_COURT_GOALIE_VISUAL_X_SCALE = 0.9;
export const PERSPECTIVE_COURT_VISUAL_X_CENTER = 286;
export const PERSPECTIVE_COURT_PUCK_BLADE_OFFSET_X = 41;
export const PERSPECTIVE_COURT_PUCK_BLADE_OFFSET_Y = 29;
export const PERSPECTIVE_COURT_PUCK_FLIGHT_VISUAL_Y_OFFSET = -127;
export const PERSPECTIVE_COURT_HITBOX_GOAL_WIDTH_SCALE = 1.1;
export const PERSPECTIVE_COURT_HITBOX_GOAL_HEIGHT_SCALE = 1.215;
export const PERSPECTIVE_COURT_HITBOX_GOAL_INSET = 3;
export const PERSPECTIVE_COURT_HITBOX_GOALIE_WIDTH_SCALE = 1.215;
export const PERSPECTIVE_COURT_HITBOX_GOALIE_HEIGHT_SCALE = 1.152;
export const PERSPECTIVE_COURT_HITBOX_GOALIE_INSET = 2;

export function getPerspectiveCourtGoalOpening(
  input: ShotInput,
  cfg: GoalieConfig,
  phaseOffsets?: SessionPhaseOffsets,
  crossingTimeMs?: number,
): { xMin: number; xMax: number } {
  const speed = input.puckSpeedPerMs ?? PUCK_SPEED_PER_MS;
  const effectiveCfg = {
    ...cfg,
    goalFrequency: input.goalFrequency ?? cfg.goalFrequency,
  };
  const tGoalCross = crossingTimeMs ?? input.tapTime + (PUCK_START.y - GOAL_OPENING.y) / speed;
  const goalOffsetAtCross =
    simulateGoal(effectiveCfg, tGoalCross, phaseOffsets?.goal ?? 0).offsetX *
    PERSPECTIVE_COURT_GOAL_VISUAL_OFFSET_X_SCALE;
  const openingCenterX = (GOAL_OPENING.xMin + GOAL_OPENING.xMax) / 2 + goalOffsetAtCross;
  const openingWidth = Math.max(
    0,
    (GOAL_OPENING.xMax - GOAL_HITBOX_MARGIN - (GOAL_OPENING.xMin + GOAL_HITBOX_MARGIN)) *
      PERSPECTIVE_COURT_HITBOX_GOAL_WIDTH_SCALE -
      PERSPECTIVE_COURT_HITBOX_GOAL_INSET * 2,
  );
  return {
    xMin: openingCenterX - openingWidth / 2,
    xMax: openingCenterX + openingWidth / 2,
  };
}

export function perspectiveGoalieWidth(width: number, edge = 0): number {
  return Math.max(
    0,
    (width + GOALIE_HITBOX_EXPAND) * PERSPECTIVE_COURT_HITBOX_GOALIE_WIDTH_SCALE -
      PERSPECTIVE_COURT_HITBOX_GOALIE_INSET * 2 - 2 * edge,
  );
}

export function getPerspectiveCourtGoalieHitbox(
  input: ShotInput,
  cfg: GoalieConfig,
  seed: string,
  shotIndex: number,
  stick: StickEffects,
  phaseOffsets?: SessionPhaseOffsets,
  crossingTimeMs?: number,
): { xMin: number; xMax: number; centerX: number; timeMs: number } {
  const speed = input.puckSpeedPerMs ?? PUCK_SPEED_PER_MS;
  const effectiveCfg = { ...cfg, frequency: input.goalieFrequency ?? cfg.frequency };
  const timeMs = crossingTimeMs ?? input.tapTime + (PUCK_START.y - GOALIE_Y) / speed;
  const goalieState = simulateGoalie(
    effectiveCfg,
    seed,
    shotIndex,
    timeMs,
    phaseOffsets?.goalie ?? 0,
  );
  const centerX = PERSPECTIVE_COURT_VISUAL_X_CENTER +
    (goalieState.position.x - PERSPECTIVE_COURT_VISUAL_X_CENTER) *
      PERSPECTIVE_COURT_GOALIE_VISUAL_X_SCALE;
  const shrink = 1 / Math.max(stick.shotZoneMultiplier, 1);
  const width = perspectiveGoalieWidth(goalieState.width * shrink, stick.career?.edge);
  return { xMin: centerX - width / 2, xMax: centerX + width / 2, centerX, timeMs };
}

export function resolvePerspectiveCourtEmptyGoalShot(
  input: ShotInput,
  cfg: GoalieConfig,
  phaseOffsets?: SessionPhaseOffsets,
): Extract<ShotResult, { type: 'goal' | 'miss' }> {
  const shooterTime = input.shooterMotionTime ?? input.shooterTapTime ?? input.tapTime;
  const shooterX = simulateShooter(
    shooterTime + (phaseOffsets?.shooter ?? 0),
    input.shooterFrequency,
  ).x;
  const opening = getPerspectiveCourtGoalOpening(input, cfg, phaseOffsets);
  if (shooterX < opening.xMin || shooterX > opening.xMax) {
    return { type: 'miss', reason: 'wide' };
  }
  return { type: 'goal', hitPoint: { x: shooterX, y: GOAL_OPENING.y } };
}

export function resolvePerspectiveCourtShot(
  input: ShotInput,
  cfg: GoalieConfig,
  seed: string,
  shotIndex: number,
  stick: StickEffects,
  phaseOffsets?: SessionPhaseOffsets,
  crossings?: { goalieTimeMs: number; goalTimeMs: number },
): ShotResult {
  const shooterTime = input.shooterMotionTime ?? input.shooterTapTime ?? input.tapTime;
  const shooterX = simulateShooter(
    shooterTime + (phaseOffsets?.shooter ?? 0),
    input.shooterFrequency,
  ).x;
  const goalieHitbox = getPerspectiveCourtGoalieHitbox(input, cfg, seed, shotIndex, stick, phaseOffsets, crossings?.goalieTimeMs);
  if (stick.aim !== undefined) {
    const opening = getPerspectiveCourtGoalOpening(input, cfg, phaseOffsets, crossings?.goalTimeMs);
    const outcome = aimCrossing(shooterX, goalieHitbox, (opening.xMin + opening.xMax) / 2, stick.aim, stick.career?.postCut);
    if (outcome === 'save') return { type: 'save', goalieContact: { x: shooterX, y: GOALIE_Y } };
    if (outcome === 'miss' || outcome === 'post') return { type: 'miss', reason: 'wide', post: outcome === 'post' };
    return { type: 'goal', hitPoint: { x: shooterX, y: GOAL_OPENING.y } };
  }
  if (shooterX >= goalieHitbox.xMin && shooterX <= goalieHitbox.xMax &&
      !throughPads(shooterX, goalieHitbox.centerX, stick.practiceGap)) {
    return { type: 'save', goalieContact: { x: shooterX, y: GOALIE_Y } };
  }

  const opening = getPerspectiveCourtGoalOpening(input, cfg, phaseOffsets, crossings?.goalTimeMs);
  const outside = Math.max(opening.xMin - shooterX, shooterX - opening.xMax);
  if (outside > (stick.career?.postCut ?? 0)) {
    return { type: 'miss', reason: 'wide' };
  }

  return { type: 'goal', hitPoint: { x: shooterX, y: GOAL_OPENING.y } };
}
