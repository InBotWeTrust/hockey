import {
  classicMotion,
  classicShot,
  type ClassicSkater,
  type ClassicTeam,
} from './amateurClassic.js';
import {
  DEFAULT_MARKSMANSHIP_V6_SCORING_RULES,
  resolveMarksmanshipShotContext,
} from './marksmanship.js';
import { classifyMarksmanshipV6Score } from './marksmanshipV6.js';
import type { GoalieConfig } from './goalie/types.js';
import type { ShotInput, StickEffects } from './shot/types.js';
import type { SessionPhaseOffsets } from './session.js';

import { countRhythmBoardContacts } from './rhythm.js';
import { SHOOTER_FREQUENCY } from './shooter/types.js';
import { GOAL_OPENING, PUCK_START } from './rink.js';

interface OfficialShot {
  input: ShotInput & { puckSpeedPerMs: number; rhythmBoardContacts?: number };
  goalie: GoalieConfig;
  seed: string;
  index: number;
  offsets: SessionPhaseOffsets;
  goal: boolean;
  effects: StickEffects;
  skater?: ClassicSkater | undefined;
  teams?: { attack: ClassicTeam; defense: ClassicTeam };
  motionAt?: (time: number) => number;
  scoredV6?: number;
  flightMs?: number;
}

// Observe only confirmed goals. This score must never feed back into the match.
function measureGoal(shot: OfficialShot) {
  if (!shot.goal) return 0;
  if (shot.scoredV6 !== undefined) return shot.scoredV6;
  const { input, teams, seed, index, offsets, skater } = shot;
  if (teams) {
    return (
      classicShot({
        ...teams,
        sceneMs: input.tapTime,
        shooterMs: input.shooterTapTime ?? input.tapTime,
        seed,
        index,
        offsets,
        sniper: true,
        aim: shot.effects.aim,
        adaptiveGap: shot.effects.adaptiveGap,
      }).v6Score?.points ?? 0
    );
  }
  const context = resolveMarksmanshipShotContext({
    shotInput: input,
    shooterMotionAt: skater ? (ms) => classicMotion(skater, ms).motion : shot.motionAt,
    goalie: shot.goalie,
    seed,
    shotIndex: index,
    phaseOffsets: offsets,
    earliestTapTime: 0,
    stickEffects: shot.effects,
    scoring: DEFAULT_MARKSMANSHIP_V6_SCORING_RULES,
  });
  return context.v6Measurements ? classifyMarksmanshipV6Score(context.v6Measurements).points : 0;
}

export function officialShot(shot: OfficialShot) {
  const { input, offsets } = shot;
  const contacts =
    input.rhythmBoardContacts ??
    countRhythmBoardContacts(
      input.shooterMotionTime ?? input.shooterTapTime ?? input.tapTime,
      input.shooterFrequency ?? SHOOTER_FREQUENCY,
      offsets.shooter,
    );
  // The scene clock excludes result pauses. Include the last puck's flight once.
  const flight = shot.flightMs ?? (PUCK_START.y - GOAL_OPENING.y) / input.puckSpeedPerMs;
  return { contacts, points: measureGoal(shot), elapsedMs: input.tapTime + flight };
}
