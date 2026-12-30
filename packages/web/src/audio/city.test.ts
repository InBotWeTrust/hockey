import { expect, it, vi } from 'vitest';
import { cityFor, startCity } from './city';
import profiles from './cities.json';

it('maps all 50 versioned arenas to unique loops and three local details', () => {
  const keys = new Set();
  for (const [art, profile] of Object.entries(profiles.cities)) {
    expect(cityFor('/' + art + '?v=1')).toBe(profile);
    keys.add(profile.key);
    expect(new Set(profile.details).size).toBe(3);
    for (const cue of profile.details) expect(profiles.levels).toHaveProperty(cue);
  }
  expect(keys.size).toBe(50);
  expect(cityFor('/bonus-games/world-tour/arenas/moscow.webp')).toBeUndefined();
});

it('loads only the current city and spectators, rotates details and cancels timers', async () => {
  vi.useFakeTimers();
  try {
    const play = vi.fn().mockResolvedValue(undefined);
    const city = cityFor('/bonus-games/hockey-cities/arenas/vladivostok.webp')!;
    const stop = startCity(city, play);
    expect(play.mock.calls.map((c) => c[0])).toEqual(['city-vladivostok', 'crowd']);
    await vi.advanceTimersByTimeAsync(63000);
    stop();
    const extras = play.mock.calls.slice(2).map((c) => c[0]);
    expect(extras.length).toBeGreaterThan(2);
    extras.forEach((key, i) => {
      expect(city.details).toContain(key);
      expect(key).not.toBe(extras[i - 1]);
    });
    await vi.advanceTimersByTimeAsync(60000);
    expect(play).toHaveBeenCalledTimes(extras.length + 2);
  } finally {
    vi.useRealTimers();
  }
});

it('stops the old court on arena change, mute and unmount', async () => {
  const { renderHook, act, waitFor } = await import('@testing-library/react/pure');
  const { useCourtAudio } = await import('./challenge');
  const { RinkAudio } = await import('./rink');
  const play = vi.spyOn(RinkAudio.prototype, 'play').mockResolvedValue(undefined);
  const close = vi.spyOn(RinkAudio.prototype, 'close');
  vi.spyOn(RinkAudio.prototype, 'unlock').mockResolvedValue(undefined);
  vi.stubGlobal('AudioContext', class {});
  const court = renderHook(
    (slug: string) =>
      useCourtAudio(null, true, 1, cityFor('/bonus-games/hockey-cities/arenas/' + slug + '.webp')),
    { initialProps: 'moscow' },
  );
  try {
    const gesture = () => window.dispatchEvent(new Event('pointerup'));
    gesture();
    await waitFor(() => expect(play).toHaveBeenCalledTimes(2));
    expect(play.mock.calls[0]?.[0]).toBe('city-moscow');
    court.rerender('sochi');
    gesture();
    await waitFor(() => expect(play).toHaveBeenCalledTimes(4));
    expect(play.mock.calls[2]?.[0]).toBe('city-sochi');
    expect(close).toHaveBeenCalledTimes(1);
    act(() => court.result.current.toggle());
    gesture();
    expect(close).toHaveBeenCalledTimes(2);
    expect(play).toHaveBeenCalledTimes(4);
    act(() => court.result.current.toggle());
    gesture();
    await waitFor(() => expect(play).toHaveBeenCalledTimes(6));
    court.unmount();
    expect(close).toHaveBeenCalledTimes(3);
  } finally {
    court.unmount();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});
