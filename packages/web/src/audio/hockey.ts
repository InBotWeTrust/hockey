import type { Room } from './preferences';
import { useEffect, useRef } from 'react';
import { sound, useScene, type Layer, type Cue } from './world';
import {
  AMATEUR_DAILY_COURT_BACKGROUND as empty,
  AMATEUR_DUEL_COURT_BACKGROUND as half,
  AMATEUR_TOURNAMENT_COURT_BACKGROUND as full,
} from '../game/matchCourt';

export function venue(art?: string): { layers: Layer[]; extras: Cue[]; fans: number } {
  if (art === full) return { layers: [['crowd', 0.19, 2]], extras: ['chant', 'organ'], fans: 0.7 };
  if (art === half) return { layers: [['crowd', 0.11, 1]], extras: ['organ'], fans: 0.41 };
  if (art === empty) return { layers: [['practiceIce', 0.07]], extras: ['farSkate'], fans: 0 };
  if (art?.includes('-cities/arenas/')) return { layers: [], extras: [], fans: 0.2 };
  if (art?.includes('/beach.'))
    return {
      layers: [
        ['beach', 0.12],
        ['breeze', 0.04],
      ],
      extras: [],
      fans: 0,
    };
  if (art?.includes('/ski-resort'))
    return {
      layers: [
        ['ski', 0.13],
        ['breeze', 0.04],
      ],
      extras: [],
      fans: 0,
    };
  const special: Record<string, Cue> = {
    'abandoned-waterpark': 'park',
    'pirate-bay': 'pirate',
    'north-pole': 'polar',
    desert: 'desert',
    'volcanic-ice': 'volcano',
    castle: 'castle',
    space: 'space',
  };
  const scene = special[art?.split('/').pop()?.split('.')[0] ?? ''];
  if (scene) return { layers: [[scene, 0.12]], extras: [], fans: 0 };
  if (art?.includes('cyberpunk')) return { layers: [['cyber', 0.15]], extras: [], fans: 0 };
  return {
    layers: [
      ['yard', 0.11],
      ['breeze', 0.04],
    ],
    extras: ['auto', 'walkers', 'kids'],
    fans: 0,
  };
}
export function useMatchAudio(
  art: string | undefined,
  active: boolean,
  muted: boolean,
  period: number,
  room: Room,
) {
  const profile = venue(art);
  useScene(profile.layers, profile.extras, active && !muted, room);
  const prev = useRef(false);
  const enabled = useRef(false);
  enabled.current = active && !muted;
  useEffect(() => {
    if (active && !prev.current && !muted && profile.fans >= 0.4) sound('whistle', 0.34);
    prev.current = active;
  }, [active, muted, profile.fans, period]);
  const pending = useRef(new Set<number>());
  useEffect(
    () => () => {
      for (const t of pending.current) window.clearTimeout(t);
      pending.current.clear();
    },
    [active, period, art, muted],
  );
  return (key: Cue, pan: number, power: number, delay = 0) => {
    if (!enabled.current || document.hidden) return;
    const emit = () => {
      if (enabled.current && !document.hidden) sound(key, power, pan, 85, room);
    };
    if (!delay) {
      emit();
      return;
    }
    const id = window.setTimeout(() => {
      pending.current.delete(id);
      emit();
    }, delay);
    pending.current.add(id);
  };
}
