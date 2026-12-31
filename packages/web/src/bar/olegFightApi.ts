import type { FightState, FightHeldInput } from '@hockey/game-core';
import { apiFetch } from '../api/apiFetch.js';
export interface BarAccess {
  blockedUntil: string | null;
  fightId: string | null;
}
export interface OlegSnapshot {
  id: string;
  state: FightState;
  serverNow: number;
  outcome: string | null;
  nextSeq: number;
}
export type OlegCommand = { actionId: string; seq: number; phaseId: number } & (
  | { kind: 'attack' }
  | { kind: 'input'; input: FightHeldInput }
);
export interface BarVisit {
  visitId: string;
  step: number;
}
export function fetchBarAccess(visit?: BarVisit, options: Pick<RequestInit, 'signal' | 'keepalive'> = {}) {
  return apiFetch<BarAccess>('/bar/access', visit
    ? { ...options, method: 'POST', body: JSON.stringify(visit) }
    : options);
}
export const fetchOlegFight = (id: string, signal?: AbortSignal) => apiFetch<OlegSnapshot>(`/bar/fights/${id}`, { ...(signal ? { signal } : {}) });
export const commandOlegFight = (id: string, command: OlegCommand, signal?: AbortSignal) =>
  apiFetch<OlegSnapshot>(`/bar/fights/${id}/commands`, {
    ...(signal ? { signal } : {}),
    method: 'POST',
    body: JSON.stringify(command),
  });
export const acknowledgeOlegFight = (id: string) =>
  apiFetch<BarAccess>(`/bar/fights/${id}/acknowledge`, { method: 'POST' });
