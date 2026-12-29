import type { BarGameId } from '@hockey/game-core';
export type BarInviteMetadata = {
  stars?:number;counter?:boolean;
  party?: boolean; cost?: number;
  type: 'bar_game_invite'; inviteId: string; kind: BarGameId | 'cards'; senderId: string; receiverId: string;
  capacity: number; capacities?: number[]; expiresAt: string; status: 'pending' | 'accepted' | 'declined' | 'cancelled' | 'expired'|'countered';
  matchId: string | null; roomId: string | null;
};
const kinds = ['cards', 'darts', 'checkers', 'billiards', 'ochko', 'armwrestling', 'battleship'];
export function parseBarInvite(value: unknown): BarInviteMetadata | null {
  if (!value || typeof value !== 'object') return null;
  const m = value as Record<string, unknown>;
  if (m.type !== 'bar_game_invite' || typeof m.inviteId !== 'string' || !kinds.includes(String(m.kind)) || typeof m.senderId !== 'string' || typeof m.receiverId !== 'string' || typeof m.capacity !== 'number' || typeof m.expiresAt !== 'string' || !Number.isFinite(Date.parse(m.expiresAt)) || !['pending', 'accepted', 'declined', 'cancelled', 'expired','countered'].includes(String(m.status)) || !(m.matchId === null || typeof m.matchId === 'string') || !(m.roomId === null || typeof m.roomId === 'string')) return null;
  if (m.capacities !== undefined && (!Array.isArray(m.capacities) || !m.capacities.length || m.capacities.some(n => typeof n !== 'number' || !Number.isInteger(n) || n < 2 || n > 6))) return null;
  if(m.stars!==undefined&&(typeof m.stars!=='number'||!Number.isSafeInteger(m.stars)||m.stars<0))return null;
  return m as BarInviteMetadata;
}
