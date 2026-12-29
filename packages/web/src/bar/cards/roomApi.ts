import { apiFetch } from '../../api/apiFetch.js';
import type { BarCharacterId, durakTable } from '@hockey/game-core';
import type { Card, Suit, Pair } from './rules.js';
export type RoomView = {
  party?: boolean;
  open?: boolean;
  free?: number;
  cost?: number;
  failure?: string;
  solo?: boolean;
  paused?: boolean;
  fast?: boolean;
  line?: { at: number; seat: string; text: string; reaction: string };
  id: string;
  owner: string;
  capacity: number;
  formats?: number[];
  readyUntil?: number | null;
  status: 'waiting' | 'confirming' | 'countdown' | 'playing' | 'ended';
  searchUntil: number | null;
  countdownAt: number | null;
  proposed: boolean;
  ready: string[];
  revision: number;
  serverNow: number;
  pending: string[];
  invitations?: { id: string; userId: string; displayName: string; avatarUrl?: string | null }[];
  left?: boolean;
  seats: {
    character?: BarCharacterId;
    place?: number;
    computer?: boolean;
    reserved?: boolean;
    userId: string;
    displayName: string;
    avatarUrl: string | null;
    count: number;
    status: string;
  }[];
  game: null | {
    player: number;
    hand: Card[];
    deckCount: number;
    trump: Suit;
    trumpCard: Card;
    attacker: number;
    defender: number;
    turn: number;
    table: Pair[];
    phase: 'attack' | 'defend' | 'throw' | 'ended';
    taking: boolean;
    deadline: number | null;
    actions: durakTable.TableAction[];
    result: string | null;
  };
};
export type RoomCommand =
  | { type: 'fill' | 'edit' | 'fast' }
  | { type: 'bot'; character: string; replace?: string }
  | { type: 'remove'; seat: string }
  | { type: 'open'; open: boolean }
  | { type: 'stats'; paused: boolean }
  | { type: 'leave' | 'renew' | 'pause' | 'propose' | 'ready' }
  | { type: 'move'; action: durakTable.TableAction };
export const joinRoom = (capacity: number | number[], searching = true) =>
  apiFetch<{ roomId: string }>('/bar/cards/rooms', {
    method: 'POST',
    body: JSON.stringify({ capacity, searching }),
  });
export const readRoom = (id: string, signal?: AbortSignal) =>
  apiFetch<RoomView>(`/bar/cards/rooms/${id}`, { ...(signal ? { signal } : {}) });
export const roomCommand = (
  id: string,
  revision: number,
  command: RoomCommand,
  signal?: AbortSignal,
) =>
  apiFetch<RoomView>(`/bar/cards/rooms/${id}`, {
    ...(signal ? { signal } : {}),
    method: 'POST',
    body: JSON.stringify({ revision, command }),
  });
export const roomInvite = (id: string, userId: string, replace?: string) =>
  apiFetch(`/bar/cards/rooms/${id}/invites`, {
    method: 'POST',
    body: JSON.stringify({ userId, replace }),
  });

export const createParty = (capacity: number, rematch?: string, repeat = true) =>
  apiFetch<{ roomId: string }>('/bar/cards/parties', {
    method: 'POST',
    body: JSON.stringify({ capacity, rematch, repeat }),
  });
export type PartyInfo = {
  id: string;
  seats: string[];
  status: RoomView['status'];
  member: boolean;
  personal: boolean;
  open: boolean;
  capacity: number;
  cost: number;
  free: number;
};
export const inspectParty = (id: string) => apiFetch<PartyInfo>('/bar/cards/parties/' + id);
export const joinParty = (id: string) =>
  apiFetch<{ roomId: string }>('/bar/cards/parties/' + id + '/join', { method: 'POST' });
export const roomHistory = (
  id: string,
  opponent: string,
  kind: 'room' | 'online' | 'maria' = 'room',
) =>
  apiFetch<{ wins: number; losses: number; draws: number; recent: string[] }>(
    '/bar/cards/' +
      (kind === 'room' ? 'rooms' : kind === 'maria' ? 'maria' : 'matches') +
      '/' +
      id +
      '/history?opponent=' +
      encodeURIComponent(opponent),
  );
