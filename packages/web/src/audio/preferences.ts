import { useSyncExternalStore } from 'react';

export const games = {
  billiards: 'Бильярд',
  darts: 'Дартс',
  checkers: 'Шашки',
  battleship: 'Морской бой',
  armwrestling: 'Армрестлинг',
  ochko: 'Очко',
  durak: 'Дурак',
};
export const sections = {
  city: 'Карта города',
  home: 'Квартира',
  locker: 'Раздевалка',
  shop: 'Магазин и банк',
  bar: 'Бар',
  games: 'Барные игры',
  hockey: 'Хоккейные матчи',
  training: 'Тренировки и спортзал',
  work: 'Работа и уборка',
  season: 'Сюжет и события',
  messages: 'Сообщения и приглашения',
  rewards: 'Награды и достижения',
};
export const rooms = { ...sections, ...games };
export type Room = keyof typeof rooms;
export const channels = { effects: 'Эффекты', music: 'Музыка', ambient: 'Окружение' };
export type Channel = keyof typeof channels;
const defaults = { effects: 80, music: 40, ambient: 60 };
type Mix = Record<Channel, number>;
type Preferences = Mix & {
  master: boolean;
  ui: boolean;
  vibration: boolean;
  local: Partial<Record<Room, Partial<Mix> & { enabled?: boolean }>>;
};
const key = 'hockey.audio.v1';
export function readPreferences(raw: string | null): Preferences {
  const p: Preferences = { master: true, ui: true, vibration: true, ...defaults, local: {} };
  try {
    const input = JSON.parse(raw ?? '{}');
    for (const k of ['master', 'ui', 'vibration'] as const)
      if (typeof input[k] === 'boolean') p[k] = input[k];
    const mix = (src: Mix, dst: Partial<Mix>) => {
      for (const k of Object.keys(channels) as Channel[])
        if (Number.isFinite(src[k])) dst[k] = Math.max(0, Math.min(100, src[k]));
    };
    mix(input, p);
    for (const room of Object.keys(rooms) as Room[]) {
      const row = input.local?.[room];
      if (!row) continue;
      const saved: Partial<Mix> & { enabled: boolean } = { enabled: row.enabled !== false };
      p.local[room] = saved;
      mix(row, saved);
    }
  } catch {
    /* Invalid or unavailable device storage. */
  }
  return p;
}
function load() {
  try {
    return readPreferences(localStorage.getItem(key));
  } catch {
    return readPreferences(null);
  }
}
let prefs = load();
export const preferences = () => prefs;
const listeners = new Set<() => void>();
export function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
function publish(next: Preferences) {
  prefs = next;
  for (const listener of listeners) listener();
}
if (typeof window !== 'undefined')
  window.addEventListener('storage', (e) => {
    if (e.key === key) publish(readPreferences(e.newValue));
  });
export function change(patch: Partial<Preferences>) {
  const next = { ...prefs, ...patch };
  try {
    localStorage.setItem(key, JSON.stringify(next));
  } catch {
    /* Keep session settings. */
  }
  publish(next);
}
export function localChange(room: Room, patch: Partial<Mix> & { enabled?: boolean }) {
  change({ local: { ...prefs.local, [room]: { enabled: true, ...prefs.local[room], ...patch } } });
}
export function usePreferences() {
  return useSyncExternalStore(subscribe, preferences, preferences);
}
export function enabled(room: Room) {
  return (
    prefs.master &&
    prefs.local[room]?.enabled !== false &&
    (!(room in games) || prefs.local.games?.enabled !== false)
  );
}
export function volume(room: Room, channel: Channel, ui = false) {
  if (!enabled(room) || (ui && !prefs.ui)) return 0;
  return (prefs[channel] / defaults[channel]) * ((prefs.local[room]?.[channel] ?? 100) / 100);
}
export function channelOf(key: string, loop = false): Channel {
  if (key.endsWith('Music') || key === 'mapTheme' || key === 'organ') return 'music';
  if (
    loop ||
    [
      'dishes',
      'chair',
      'glass',
      'pour',
      'auto',
      'bus',
      'walkers',
      'birds',
      'honk',
      'kids',
      'chant',
      'cheer',
      'applause',
      'groan',
      'gasp',
      'farSkate',
      'spectators',
    ].includes(key)
  )
    return 'ambient';
  return 'effects';
}
export function eventRoom(key: string, current: Room): Room {
  if (['message', 'invite', 'accepted'].includes(key)) return 'messages';
  if (
    [
      'stars',
      'achievement',
      'weekly',
      'unwrap',
      'gift',
      'level',
      'league',
      'trophy',
      'podium',
      'record',
      'win',
      'loss',
      'draw',
    ].includes(key)
  )
    return 'rewards';
  if (['story', 'ornament', 'festive'].includes(key)) return 'season';
  if (['clothes', 'equipStick', 'food', 'skates', 'recovery'].includes(key)) return 'locker';
  if (['shovel', 'skid', 'snow', 'bumper'].includes(key)) return 'work';
  if (
    [
      'drill',
      'lift',
      'plates',
      'rack',
      'cone',
      'tumble',
      'iceFall',
      'exhale',
      'footstep',
      'stick',
    ].includes(key)
  )
    return 'training';
  if (key === 'barDoor') return 'bar';
  return current;
}
export function isInterface(key: string) {
  return [
    'message',
    'invite',
    'accepted',
    'purchase',
    'coins',
    'stars',
    'achievement',
    'weekly',
    'level',
    'league',
    'trophy',
    'record',
    'story',
    'gift',
    'unwrap',
    'podium',
    'recovery',
    'technique',
    'series',
  ].includes(key);
}
