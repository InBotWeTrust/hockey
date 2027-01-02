import { addAmateurSkillUnits, checkRange } from './amateurProgression.js';

// Same keys as the amateur duel API. express_plus is Mix.
const DUELS = {
  classic: { weights: [2, 3, 2, 3, 3, 3], player: [12, 7], goalie: 12 },
  express: { weights: [1, 3, 1, 4, 3, 2], player: [7, 4], goalie: 7 },
  express_plus: { weights: [2, 3, 2, 3, 4, 3], player: [10, 6], goalie: 10 },
  sniper: { weights: [2, 2, 1, 2, 5, 2], player: [10, 6], goalie: 12 },
  marathon: { weights: [1, 2, 5, 3, 3, 5], player: [15, 9], goalie: 13 },
  rhythm: { weights: [1, 3, 3, 3, 4, 4], player: [10, 6], goalie: 10 },
} as const;

const BONUS = {
  speed: [0, 6, 0],
  accuracy: [2, 2, 0],
  marksmanship: [2, 2, 0],
  rhythm: [0, 4, 2],
  endurance: [0, 0, 6],
} as const;
const MULTIPLIERS = {
  globalRecord: 3,
  personalRecord: 2,
  firstClear: 1.5,
  repeat: 1,
  failed: 0.25,
  abandoned: 0,
};
const TRAINING = { barbell: 0, run: 2, speed: 3, defense: 4, endurance: 5 } as const;

interface IceAttempt {
  /** Active time excluding explicit pauses and waiting. */
  activeMs: number;
  shots: number;
}

/** One verified result. Cancelled matches and duplicate settlements are filtered by the server. */
export type AmateurActivity =
  | { kind: 'lesson'; lesson: number; firstCompletion: boolean }
  | { kind: 'gym'; exercise: 'barbell' | 'run'; quality: number; intensity?: number }
  | (IceAttempt & { kind: 'duel'; format: keyof typeof DUELS; faced: number; tournament?: boolean })
  | (IceAttempt & { kind: 'daily' })
  | (IceAttempt & {
      kind: 'open';
      trainingVersion?: number;
      ownGoalie: boolean;
      outcome?: 'save' | 'miss' | 'goal';
      priorShots?: number;
      priorEntryShots?: number;
    })
  | (IceAttempt & { kind: 'goalie'; trainingVersion?: number; skill: 'speed' | 'defense' | 'endurance'; quality: number; intensity?: number; paceFactor?: number })
  | (IceAttempt & {
      kind: 'bonus';
      challenge: keyof typeof BONUS;
      outcome: keyof typeof MULTIPLIERS;
    });

/** Tournament progression has its own rules. A reused daily result is never billed twice. */
export type AmateurWearEvent =
  | AmateurActivity
  // Period wear can settle before the overall challenge outcome is known.
  | (IceAttempt & { kind: 'bonus' })
  | (IceAttempt & {
      kind: 'tournament';
      faced: number;
      reusedDaily: boolean;
    });

export interface AmateurLoad {
  total: number;
  floor: number;
}

export interface AmateurSkillGain {
  units: number;
  load: number;
  workoutQuality: number;
}

function checkCount(value: number, name: string) {
  if (!Number.isSafeInteger(value) || value < 0) throw new RangeError(name);
}

export function checkAmateurActivity(event: AmateurWearEvent) {
  if ('activeMs' in event) {
    checkCount(event.activeMs, 'Invalid active time');
    checkCount(event.shots, 'Invalid shot count');
  }
  if ('quality' in event) checkRange(event.quality, 0, 1, 'Workout quality');
  if (event.kind === 'duel' || event.kind === 'tournament')
    checkCount(event.faced, 'Invalid opposing shot count');
  if (event.kind === 'open') {
    checkCount(event.priorShots ?? 0, 'Invalid previous shot count');
    if (event.priorEntryShots !== undefined) {
      checkCount(event.priorEntryShots, 'Invalid open practice streak');
      // A legacy session can outlast the daily reward window.
      checkRange(event.priorEntryShots, 0, event.priorShots ?? 0, 'Open practice streak');
    }
  }
  if (event.kind === 'lesson') {
    checkCount(event.lesson, 'Invalid lesson');
    checkRange(event.lesson, 1, 7, 'Lesson');
  }
}

function gain(points = 0, load = points, workoutQuality = 0): AmateurSkillGain {
  return { units: addAmateurSkillUnits(0, points), load, workoutQuality };
}

export const OPEN_ENDURANCE_TIERS = [
  { shots: 26, percent: 10 },
  { shots: 51, percent: 20 },
  { shots: 76, percent: 30 },
  { shots: 100, percent: 50 },
] as const;

export function openEndurancePercent(shots: number) {
  let percent = 0;
  for (const tier of OPEN_ENDURANCE_TIERS) {
    if (shots < tier.shots) break;
    percent = tier.percent;
  }
  return percent;
}

// Round the cumulative bonus once, so settling individual shots matches a single batch.
function openBonusUnits(shots: number) {
  return addAmateurSkillUnits(0, (2 * shots * openEndurancePercent(shots)) / 10000);
}

function timedLoad(activeMs: number): AmateurLoad {
  const total = activeMs / 150000;
  return { total, floor: total / 6 };
}

/** Skill order: shot power, skating speed, endurance, goalie speed, defense, goalie endurance.
 * Form load and workout support continue accruing even at maximum lifetime skill.
 */
export function amateurActivity(event: AmateurActivity) {
  checkAmateurActivity(event);
  type Trio = [AmateurSkillGain, AmateurSkillGain, AmateurSkillGain];
  const skills: [...Trio, ...Trio] = [gain(), gain(), gain(), gain(), gain(), gain()];
  const result = {
    skills,
    player: { total: 0, floor: 0 },
    goalie: { total: 0, floor: 0 },
  };
  if ('activeMs' in event && event.activeMs === 0) return result;
  switch (event.kind) {
    case 'lesson':
      if (event.firstCompletion) {
        for (const i of [0, 1, 2] as const) skills[i] = gain(2, 0);
      }
      break;
    case 'duel': {
      const { weights, player, goalie } = DUELS[event.format];
      if (!event.tournament) weights.forEach((value, i) => {
        skills[i] = gain(value / 3, value);
      });
      if (!event.tournament || event.shots > 0) result.player = { total: player[0], floor: player[1] };
      if (!event.tournament || event.faced > 0) result.goalie = { total: goalie, floor: goalie * 0.6 };
      break;
    }
    case 'daily': {
      const fraction = Math.min(1, event.shots / 90);
      [4, 2, 4].forEach((value, i) => {
        skills[i] = gain(value * fraction, 4 * fraction);
      });
      result.player = { total: 10, floor: 3 };
      break;
    }
    case 'open': {
      const available = Math.max(0, 100 - (event.priorShots ?? 0));
      const part = Math.min(event.shots, available) / 100;
      skills[0] = gain(2 * part);
      skills[1] = gain(5 * part, 10 * part, part);
      skills[2] = gain(2 * part);
      // Old entries lack a trusted streak counter. Their load and credit stay unchanged.
      if (available > 0 && event.priorEntryShots !== undefined) {
        const before = event.priorEntryShots;
        const after = before + Math.min(event.shots, available);
        skills[2].units += openBonusUnits(after) - openBonusUnits(before);
      }
      result.player = timedLoad(event.activeMs);
      if (event.ownGoalie) {
        // A missing outcome means a pre-156 receipt or the best possible forecast.
        const weight = event.outcome === 'miss' ? 0 : event.outcome === 'goal' ? 0.5 : 1;
        for (const i of [3, 4, 5] as const) skills[i] = gain(4 * part * weight,4 * part);
        result.goalie = timedLoad(event.activeMs * ((event.trainingVersion ?? 0) >= 172 ? 1.5 : 1));
      }
      break;
    }
    case 'bonus': {
      const factor = event.shots ? MULTIPLIERS[event.outcome] : 0;
      BONUS[event.challenge].forEach((base, i) => {
        skills[i] = gain(base * factor);
      });
      result.player = timedLoad(event.activeMs);
      break;
    }
    case 'gym':
    case 'goalie': {
      const i = TRAINING[event.kind === 'gym' ? event.exercise : event.skill];
      const points = 13 * event.quality;
      skills[i] = gain(points, points, event.quality);
      const intensity = event.intensity ?? 0;
      checkRange(intensity, 0, 1, 'Training intensity');
      const effort = 1 + intensity * 0.25;
      if (event.kind === 'gym') result.player = { total: 6 * effort, floor: 2 * effort };
      else {
        const pace = event.paceFactor ?? 1;
        checkRange(pace, 1, 4, 'Training pace');
        const multiplier = (event.trainingVersion ?? 0) >= 172 ? 2 : 1;
        result.goalie = timedLoad(event.activeMs * pace * effort * multiplier);
      }
      break;
    }
  }
  return result;
}

// Contribution before the shared daily cap across all activities.
export function openDiscipline(shots: number) {
  return shots >= 100 ? 1 : shots >= 50 ? 0.5 : 0;
}
