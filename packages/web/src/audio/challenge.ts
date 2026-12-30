import { usePreferences, enabled, localChange, type Room } from './preferences';
import { useEffect, useRef } from 'react';
import type { WindTarget } from '@hockey/game-core';
import { startCity, type CityProfile } from './city';
import { sharedOutput } from './world';
import { RinkAudio } from './rink';

type Cue = 'gust' | 'slope';
type Play = (key: Cue, take: number, power: number, pan: number) => void;

export function challengeEvents(play: Play) {
  let lastStart = -Infinity;
  let gust = 0;
  return (key: Cue, target: WindTarget, time: number, age: number, pan: number) => {
    const start = time - age;
    if (age < 0 || age > 120 || Math.abs(start - lastStart) < 1) return;
    lastStart = start;
    const i = { player: 0, goalie: 1, goal: 2 }[target];
    if (key === 'gust') play(key, gust++ % 2, [0.94, 0.82, 0.76][i]!, pan);
    else play(key, i, [0.98, 0.9, 0.83][i]!, pan);
  };
}

export function useCourtAudio(
  cue: Cue | null,
  active: boolean,
  period: number,
  city?: CityProfile,
  room: Room = 'hockey',
) {
  const events = useRef<ReturnType<typeof challengeEvents> | null>(null);
  usePreferences();
  const muted = !enabled(room);
  useEffect(() => {
    if (!active || (!cue && !city) || muted || typeof AudioContext === 'undefined') return;
    const audio = new RinkAudio(sharedOutput, room);
    let disposed = false;
    let loading = false;
    let stopCity: (() => void) | undefined;
    const unlock = async () => {
      if (loading || document.hidden || events.current || stopCity) return;
      loading = true;
      try {
        await audio.unlock();
        if (disposed || document.hidden) return;
        if (!cue) {
          if (city) stopCity = startCity(city, audio.play.bind(audio));
          return;
        }
        await audio.prepare(cue, cue === 'gust' ? 2 : 3);
        if (!disposed && !document.hidden)
          events.current = challengeEvents((...args) => {
            void audio.play(...args).catch(() => {});
          });
      } catch {
        // Retry on the next gesture if audio is unavailable.
      } finally {
        loading = false;
      }
    };
    const visibility = () => {
      if (document.hidden) {
        events.current = null;
        stopCity?.();
        stopCity = undefined;
        audio.stop();
      } else void unlock();
    };
    window.addEventListener('pointerup', unlock, true);
    window.addEventListener('keydown', unlock, true);
    document.addEventListener('visibilitychange', visibility);
    if (navigator.userActivation?.hasBeenActive) void unlock();
    return () => {
      disposed = true;
      events.current = null;
      window.removeEventListener('pointerup', unlock, true);
      window.removeEventListener('keydown', unlock, true);
      document.removeEventListener('visibilitychange', visibility);
      stopCity?.();
      audio.close();
    };
  }, [active, cue, muted, period, city, room]);
  return { events, muted, toggle: () => localChange(room, { enabled: muted }) };
}
