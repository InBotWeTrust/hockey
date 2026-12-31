import { zoneFor, type KeeperStyle } from './keeperStyle.js';
import { aimCrossing, aimRules, throughPads } from './aim.js';
import { countRhythmBoardContacts } from './rhythm.js';
import { amateurDuelSpeed, effectiveAmateurSkill } from './amateurProgression.js';
import { amateurGoalieWidthFactor } from './amateurFatigue.js';
import { getGoalie } from './balance/goalies.js';
import {
  getPerspectiveCourtGoalieHitbox,
  getPerspectiveCourtGoalOpening,
} from './court/perspective.js';
import { classifyMarksmanshipV6Score, type MarksmanshipV6Score } from './marksmanshipV6.js';
import { GOALIE_Y } from './goalie/types.js';
import { GOAL_OPENING, PUCK_START } from './rink.js';
import type { SessionPhaseOffsets } from './session.js';
import { simulateShooter } from './shooter/simulate.js';
import { STICK_NEUTRAL, type ShotResult, type StickEffects } from './shot/types.js';
import type { DuelPlayerCondition } from './duelInventory.js';

export interface DuelTotals {
  played: number;
  wins: number;
  draws: number;
  goals: number;
  shots: number;
  saves: number;
  activeMs: number;
  recent: ('win' | 'draw' | 'loss')[];
}

export interface ClassicAthlete {
  style?: KeeperStyle;
  levels: number[];
  forms: number[];
  fatigue: number;
}
type Slot = 'stick' | 'skates' | 'goalie_skates' | 'goalie_protection';
export type CareerBonuses = Record<Slot | 'nutrition', readonly number[]>;
type Kit = Partial<Record<Slot, number>> & { bonuses?:CareerBonuses };
const bonus = (kit:Kit,slot:Slot) => kit.bonuses?.[slot][(kit[slot]??0)-1];
const ramp = (skill: number) => Math.max(0, (skill - 60) / 40);
const grade = (tier = 0) => Math.max(0, (tier - 1) / 2);
const round = (n: number) => Number(n.toFixed(5));
function delay(end: number, fatigue: number) {
  const scale = [1, 0.95, 0.9, 0.82, 0.75, 0.67, 0.6];
  const x = Math.max(0, Math.min(60, fatigue - 40)) / 10;
  const i = Math.min(5, Math.floor(x));
  return Math.round(
    (7000 + ((46000 / 1.75 - 7000) * (end - 20)) / 80) *
      (scale[i]! + (scale[i + 1]! - scale[i]!) * (x - i)),
  );
}
function skill(a: ClassicAthlete, i: number) {
  return effectiveAmateurSkill(a.levels[i]!, a.forms[i]!);
}
export function classicStick(player: ClassicAthlete, tier = 0, bonuses?:CareerBonuses) {
  const percent=bonuses?.stick[tier-1];
  return {
    puck: round((0.7 + 0.004 * skill(player, 0)) * (1 + (percent===undefined?[0, 0.16, 0.24, 0.28][tier]!:percent/100))),
    postCut: 0.25 * grade(tier),
  };
}
export function classicSkater(player: ClassicAthlete, kit: Kit) {
  const speed = amateurDuelSpeed(player.levels[1]!, player.forms[1]!);
  const endurance = Math.round(20 + 0.8 * skill(player, 2));
  return {
    player,
    ...classicStick(player, kit.stick, kit.bonuses),
    resultMs: speed.resultMs,
    shooterHz: kit.skates ? speed.equippedHz : speed.clubHz,
    edge: bonus(kit,'skates') ?? grade(kit.skates),
    first: delay(endurance, player.fatigue),
    stop: Math.round(3000 - 20 * endurance + 40 * Math.max(0, player.fatigue - 40)),
  };
}
export type ClassicSkater = ReturnType<typeof classicSkater>;

export function bonusShotEffects(version: number, skater?: ClassicSkater): StickEffects {
  if (version < 150 || !skater) return STICK_NEUTRAL;
  return { ...STICK_NEUTRAL, career: { edge: skater.edge, postCut: skater.postCut } };
}

export function soloShotEffects(version?: number, skater?: ClassicSkater): StickEffects {
  return version && version >= 151 ? bonusShotEffects(version, skater) : STICK_NEUTRAL;
}

export function keeperProtectionBonus(kit: Kit) {
  return kit.goalie_protection
    ? (bonus(kit, 'goalie_protection') ?? 4 * grade(kit.goalie_protection)) / 4
    : undefined;
}

// The three standard protection bonuses (0, 0.5, 1) reduce the gap by 3, 6 and 9 percent.
export function keeperGapReduction(protectionBonus?: number) {
  return protectionBonus === undefined ? 0 : 3 + 6 * Math.max(0, Math.min(1, protectionBonus));
}

function gapScale(protectionBonus?: number) {
  return 1 - keeperGapReduction(protectionBonus) / 100;
}

export function keeperDimensions(defense: number, fatigue: number, protectionBonus?: number) {
  const protection = protectionBonus === undefined
    ? 0
    : 6 + 21 * ramp(defense) + (4 - Math.max(0, (defense - 75) / 25)) * protectionBonus;
  return {
    width: round((64 + 0.26 * defense + protection) * amateurGoalieWidthFactor(fatigue)),
    maxGap: aimRules(100, 0, defense).gap * gapScale(protectionBonus),
  };
}

export function classicTeam(player: ClassicAthlete, goalie: ClassicAthlete, kit: Kit, legacy = false) {
  const protection = keeperProtectionBonus(kit);
  if (!legacy && goalie.style) {
    const symmetric = { ...goalie }; delete symmetric.style;
    goalie = symmetric;
  }
  const g = skill(goalie, 0),
    w = skill(goalie, 1);
  const goalieEndurance = Math.round(20 + 0.8 * skill(goalie, 2));
  return {
    ...classicSkater(player, kit),
    goalie,
    // Absent on pre-164 snapshots. Null means no kit in a new game.
    ...(legacy ? {} : { protection: protection ?? null }),
    keeperHz: round(0.52 + 0.0012 * g + (kit.goalie_skates ? 0.021 + 0.089 * ramp(g) : 0)),
    width: keeperDimensions(w, goalie.fatigue, protection).width,
    slowLoss: bonus(kit,'goalie_skates') ?? (1 - grade(kit.goalie_skates)),
    goalieFirst: delay(goalieEndurance, goalie.fatigue),
  };
}
export type ClassicTeam = ReturnType<typeof classicTeam> & { enduranceRampMs?: number };

export function openShotEffects(
  version: number | undefined,
  skater: ClassicSkater | undefined,
  aim: number | undefined,
  team?: ClassicTeam | null,
): StickEffects {
  const effects = soloShotEffects(version, skater);
  if (!version || version < 157 || !skater || aim === undefined) return effects;
  const defense = team ? skill(team.goalie, 1) : 50;
  return { ...effects, practiceGap: zoneFor(0, aimRules(aim, 0, defense).gap, team?.goalie.style).maxGap * (version >= 164 ? gapScale(team?.protection ?? undefined) : 1) };
}

export function keeperSummary(team: ClassicTeam) {
  return { width: team.width, maxGap: zoneFor(team.width, aimRules(100, 0, skill(team.goalie, 1)).gap, team.goalie.style).maxGap * gapScale(team.protection ?? undefined) };
}

/** Bonus shots travel to the goal line. Only the elapsed part of the last pause is frozen. */
export function bonusSkaterClocks(skater: ClassicSkater, elapsedMs: number, shots: number, lastTapMs: number | null) {
  const elapsed = Math.max(0, elapsedMs);
  if (!shots || lastTapMs === null) return { sceneMs: elapsed, shooterMs: elapsed, pauseMs: null };
  const flight = (PUCK_START.y - GOAL_OPENING.y) / skater.puck;
  const previous = shots - 1;
  const pauseMs = lastTapMs + previous * skater.resultMs + flight;
  const held = Math.min(skater.resultMs, Math.max(0, elapsed - pauseMs));
  const sceneMs = Math.max(0, elapsed - previous * skater.resultMs - held);
  const shooterMs = Math.max(0, sceneMs - previous * flight - Math.min(flight, Math.max(0, sceneMs - lastTapMs)));
  return { sceneMs, shooterMs, pauseMs };
}

const SLOW_STAGE_MS = 5000;
const SLOW_TOTAL_MS = 2 * SLOW_STAGE_MS;

/** Fraction of the current speed stage left, or recovery completed during rest. */
export function classicStageRemaining(team: ClassicSkater, shooterMs: number) {
  const t = Math.max(0, shooterMs) % (team.first + SLOW_TOTAL_MS + team.stop);
  if (t < team.first) return 1 - t / team.first;
  const tired = t - team.first;
  if (tired < SLOW_TOTAL_MS) return 1 - (tired % SLOW_STAGE_MS) / SLOW_STAGE_MS;
  return (tired - SLOW_TOTAL_MS) / team.stop;
}

// Integrate each speed segment so changing speed never jumps to a new phase.
export function classicMotion(team: ClassicSkater, ms: number) {
  const cycle = team.first + SLOW_TOTAL_MS + team.stop;
  const t = ms % cycle;
  const motion =
    Math.floor(ms / cycle) * (team.first + 7500) +
    Math.min(t, team.first) +
    0.85 * Math.min(SLOW_STAGE_MS, Math.max(0, t - team.first)) +
    0.65 * Math.min(SLOW_STAGE_MS, Math.max(0, t - team.first - SLOW_STAGE_MS));
  const speed =
    t < team.first ? 1 : t < team.first + SLOW_STAGE_MS ? 0.85 : t < team.first + SLOW_TOTAL_MS ? 0.65 : 0;
  return { motion, speed, canShoot: speed > 0 };
}
/** The shooter clock already excludes flights and result pauses. */
export function classicRhythmPosition(team: ClassicSkater, shooterMs: number, phaseOffsetMs: number) {
  const motion = classicMotion(team, shooterMs).motion;
  return {
    travel: (motion * team.shooterHz * 2) / 1000,
    boardContacts: countRhythmBoardContacts(motion, team.shooterHz, phaseOffsetMs),
  };
}

export function classicCondition(team: ClassicSkater, ms: number): DuelPlayerCondition {
  const { speed, canShoot, motion } = classicMotion(team, ms);
  return {
    canShoot,
    shooterSpeedMultiplier: speed,
    puckSpeedDelta: 0,
    status: !canShoot ? 'exhausted_stop' : speed < 1 ? 'tired' : 'normal',
    fatigueLevel: !canShoot
      ? 'resting'
      : speed === 1
        ? 'none'
        : speed === 0.85
          ? 'medium'
          : 'heavy',
    stumbleActive: false,
    shooterXOffsetPx: 0,
    fatigueMs: ms,
    nutritionConsumed: ms * Math.max(1, team.shooterHz / 0.75),
    skatesConsumed: (2 * motion * team.shooterHz) / 1000,
  };
}
const KEEPER_SLOWDOWN = 0.15;
export function classicKeeperSlowdown(team: ClassicTeam, sceneMs: number) {
  if (team.enduranceRampMs)
    return KEEPER_SLOWDOWN * Math.min(1, Math.max(0, sceneMs - team.goalieFirst) / team.enduranceRampMs);
  return sceneMs >= team.goalieFirst ? KEEPER_SLOWDOWN : 0;
}
/** There is no second slowdown or rest phase for the keeper. */
export function classicKeeperRemaining(team: ClassicTeam, sceneMs: number) {
  return sceneMs < team.goalieFirst
    ? 1 - Math.max(0, sceneMs) / team.goalieFirst
    : 1 - classicKeeperSlowdown(team, sceneMs);
}
export function classicKeeperTime(team: ClassicTeam, ms: number) {
  const over = Math.max(0, ms - team.goalieFirst);
  // Integrate the linear drop in skating speed so the sprite never jumps.
  const ramp = team.enduranceRampMs;
  const lost = !ramp ? over : over < ramp ? over * over / (2 * ramp) : over - ramp / 2;
  return ms - KEEPER_SLOWDOWN * lost;
}
export function classicShot({
  attack,
  defense,
  sceneMs,
  shooterMs,
  seed,
  index,
  offsets,
  sniper = false,
  aim,
  adaptiveGap = false,
  practiceGap,
}: {
  practiceGap?: number | undefined;
  adaptiveGap?: boolean | undefined;
  aim?: number | undefined;
  sniper?: boolean;
  attack: ClassicTeam;
  defense: ClassicTeam;
  sceneMs: number;
  shooterMs: number;
  seed: string;
  index: number;
  offsets: SessionPhaseOffsets;
}): { result: ShotResult; post: boolean; flightMs: number; saveBox?: { centerX: number; xMin: number; xMax: number }; v6Score?: MarksmanshipV6Score } {
  const cfg = getGoalie('rookie');
  const input = {
    tapTime: sceneMs,
    puckSpeedPerMs: attack.puck,
    shooterFrequency: attack.shooterHz,
    goalFrequency: 0.5,
    goalieFrequency: defense.keeperHz,
  };
  const shooterTime = classicMotion(attack, shooterMs).motion + offsets.shooter;
  const x = simulateShooter(shooterTime, attack.shooterHz).x;
  const saveMs = (PUCK_START.y - GOALIE_Y) / attack.puck;
  const crossing = sceneMs + saveMs;
  const box = getPerspectiveCourtGoalieHitbox(
    input,
    cfg,
    seed,
    index,
    STICK_NEUTRAL,
    offsets,
    classicKeeperTime(defense, crossing),
  );
  const slowLoss = defense.enduranceRampMs
    ? defense.slowLoss * (classicKeeperSlowdown(defense, crossing) / KEEPER_SLOWDOWN)
    : crossing >= defense.goalieFirst ? defense.slowLoss : 0;
  const width = defense.width - slowLoss - 2 * attack.edge;
  const zone = zoneFor(width, 1, defense.goalie.style);
  const goalieMin = box.centerX - zone.left;
  const goalieMax = box.centerX + zone.right;
  const goal = getPerspectiveCourtGoalOpening(input, cfg, offsets);
  const center = (goal.xMin + goal.xMax) / 2;
  const measured = aim === undefined ? undefined : aimCrossing(
    x, { xMin: goalieMin, xMax: goalieMax, centerX: box.centerX }, center, aim, attack.postCut, adaptiveGap ? skill(defense.goalie, 1) : 50, zone.maxGap * gapScale(defense.protection ?? undefined),
  );
  const legacySave = sniper || defense.goalie.style ? x >= goalieMin && x <= goalieMax : Math.abs(x - box.centerX) <= width / 2;
  if (measured === undefined ? legacySave && !throughPads(x, box.centerX, practiceGap) : measured === 'save')
    return {
      result: { type: 'save', goalieContact: { x, y: GOALIE_Y } },
      post: false,
      flightMs: saveMs,
      saveBox: { centerX: box.centerX, xMin: goalieMin, xMax: goalieMax },
    };
  const flightMs = (PUCK_START.y - GOAL_OPENING.y) / attack.puck;
  const outside = Math.max(goal.xMin - x, x - goal.xMax);
  if (measured === 'post' || measured === 'miss')
    return { result: { type: 'miss', reason: 'wide' }, post: measured === 'post', flightMs };
  if (measured === undefined && outside > attack.postCut)
    return { result: { type: 'miss', reason: 'wide' }, post: outside <= 6, flightMs };
  const result: ShotResult = { type: 'goal', hitPoint: { x, y: GOAL_OPENING.y } };
  if (!sniper) return { result, post: false, flightMs };

  // Measure only confirmed goals. The keeper crosses the puck before the goal line does.
  const direction = (before: number, after: number) =>
    Math.abs(after - before) < 1e-7 ? 0 : after < before ? -1 : 1;
  const keeperX = (t: number) => getPerspectiveCourtGoalieHitbox(
    input, cfg, seed, index, STICK_NEUTRAL, offsets, classicKeeperTime(defense, t),
  ).centerX;
  const goalX = (t: number) => getPerspectiveCourtGoalOpening(input, cfg, offsets, t).xMin;
  const half = aim === undefined ? undefined : 44 - aimRules(aim, attack.postCut).post;
  const v6Score = classifyMarksmanshipV6Score({
    puckX: x, goalieMin, goalieMax,
    ...(measured === 'gap' ? { throughPads: true } : {}),
    goalMin: half === undefined ? goal.xMin : center - half,
    goalMax: half === undefined ? goal.xMax : center + half,
    shooterDirection: direction(simulateShooter(shooterTime - 5, attack.shooterHz).x, x),
    goalieDirection: direction(keeperX(crossing - 5), keeperX(crossing + 5)),
    goalDirection: direction(goalX(sceneMs + flightMs - 5), goalX(sceneMs + flightMs + 5)),
  });
  return { result, post: false, flightMs, v6Score };
}
