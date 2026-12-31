import type { KeeperStyle, ClassicTeam, PracticeMove } from '@hockey/game-core';
import type { EquipmentPatch } from '../api/inventory';
import { withGameRequestTimeout } from '../api/requestTimeout';
import { apiFetch } from '../api/apiFetch';
import { skillGain } from '../gym/model';
import { labels, type Plan, type Score, type Skill, type Settings } from './drills';

import type { HistoryRow } from './IceHistory';

export interface Receipt {
  style?: KeeperStyle;
  score: Score;
  before: number;
  gain: number;
}
export interface Run {
  id: string;
  seed: string;
  plan: Plan;
}
export interface Entry {
  skill: Skill;
  at: string;
  chase: boolean;
  continuous?: boolean;
  target: number;
  receipt: Receipt;
}
interface Setup {
  routeSeed?: string;
  protectionBonus?: number;
  team: ClassicTeam;
  units: number[];
  day: string;
  remaining: Record<Skill, number>;
  history: Entry[];
}
function request<T>(body: object) {
  return withGameRequestTimeout((signal) =>
    apiFetch<T>('/duel/training/keeper', { method: 'POST', body: JSON.stringify(body), signal }),
  );
}
export const readSetup = (gear: EquipmentPatch) => request<Setup>({ action: 'state', gear });
export const startDrill = (
  requestId: string,
  skill: Skill,
  settings: Settings,
  gear: EquipmentPatch,
) => request<Run>({ action: 'start', requestId, skill, settings, gear });
export const finishDrill = (id: string, ms: number, moves: PracticeMove[]) =>
  request<Receipt>({ action: 'finish', id, ms, moves });
export function historyRow({
  at,
  skill,
  chase,
  continuous,
  target,
  receipt: { score, before, gain },
}: Entry): HistoryRow {
  const details =
    skill === 'speed'
      ? (chase ? 'Сбито фишек' : 'Пройдено ворот') + ' · ' + score.passed + ' из ' + target
      : continuous
        ? 'Сейвы · ' + score.saves + ' из ' + score.shots
        : skill === 'defense'
        ? 'Сейвы · ' + score.saves + ' из ' + score.shots + (score.shots < target ? ' · Задано ' + target : '')
        : 'Очки · ' + score.points + ' из ' + target;
  return {
    at,
    title: labels[skill],
    details,
    gain: skillGain(before, gain),
    complete: continuous ? score.done :
      (skill === 'speed' ? score.passed : skill === 'defense' ? score.saves : score.points) >=
      target,
  };
}
