import profiles from './cities.json';
import type { RinkAudio } from './rink';

export type CityProfile = (typeof profiles.cities)[keyof typeof profiles.cities];
const cities = new Map(Object.entries(profiles.cities));
const levels = new Map(Object.entries(profiles.levels));

export function cityFor(art?: string) {
  return cities.get(art?.split(/[?#]/)[0]?.replace(/^\//, '') ?? '');
}

// The caller owns playback and stops all sources when leaving the arena.
export function startCity(city: CityProfile, play: RinkAudio['play']) {
  void play(city.key, 0, 0.125, 0, true).catch(() => {});
  void play('crowd', 0, 0.058, 0, true).catch(() => {});
  let previous: string | undefined;
  let timer: number;
  const schedule = (first: boolean) => {
    timer = window.setTimeout(
      () => {
        const pool = city.details.filter((key) => key !== previous);
        const key = pool[Math.floor(Math.random() * pool.length)]!;
        previous = key;
        void play(key, 0, levels.get(key) ?? 0.13, Math.random() < 0.5 ? -0.44 : 0.44).catch(
          () => {},
        );
        schedule(false);
      },
      first ? 2800 + Math.random() * 1700 : 12000 + Math.random() * 11000,
    );
  };
  schedule(true);
  return () => window.clearTimeout(timer);
}
