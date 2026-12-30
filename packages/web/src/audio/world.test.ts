import { change, localChange, readPreferences } from './preferences';
import { renderHook, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { installAudio, sound, useScene } from './world';
import { venue } from './hockey';
import {
  AMATEUR_DAILY_COURT_BACKGROUND as daily,
  AMATEUR_DUEL_COURT_BACKGROUND as duel,
  AMATEUR_TOURNAMENT_COURT_BACKGROUND as cup,
} from '../game/matchCourt';
it('keeps the empty rink quiet and reserves the organ for competitive venues', () => {
  expect(venue(daily).fans).toBe(0);
  expect(venue(daily).extras).not.toContain('organ');
  expect(venue(duel).extras).toContain('organ');
  expect(venue(cup).fans).toBeGreaterThan(venue(duel).fans);
});
it('waits for a gesture, caches a scene, suppresses doubles and stops on hide', async () => {
  const ramp = vi.fn();
  const starts = vi.fn(),
    stops = vi.fn();
  const node = () => ({
    connect(x: unknown) {
      return x;
    },
    gain: { linearRampToValueAtTime() {}, cancelScheduledValues() {}, setTargetAtTime: ramp },
    pan: {},
    start: starts,
    stop: stops,
    disconnect() {},
  });
  const fetchClip = vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) }));
  vi.stubGlobal('fetch', fetchClip);
  vi.stubGlobal(
    'AudioContext',
    class {
      state = 'running';
      currentTime = 0;
      createGain = node;
      createBufferSource = node;
      createStereoPanner = node;
      createDynamicsCompressor = node;
      async decodeAudioData() {
        return {};
      }
      async suspend() {
        this.state = 'suspended';
      }
      async resume() {
        this.state = 'running';
      }
    },
  );
  const visible = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  installAudio();
  const hook = renderHook(() => useScene([['street', 0.1, 0]], [], true, 'city'));
  try {
    expect(fetchClip).not.toHaveBeenCalled();
    window.dispatchEvent(new Event('pointerup'));
    await waitFor(() => expect(starts).toHaveBeenCalledTimes(1));
    expect(fetchClip).toHaveBeenCalledWith('/audio/rink/street-0.mp3');
    localChange('city', { ambient: 50 });
    expect(ramp).toHaveBeenLastCalledWith(0.05, 0, 0.012);
    change({ master: false });
    expect(ramp).toHaveBeenLastCalledWith(0, 0, 0.012);
    sound('honk');
    expect(fetchClip).toHaveBeenCalledTimes(1);
    change({ master: true });
    expect(ramp).toHaveBeenLastCalledWith(0.05, 0, 0.012);
    expect(starts).toHaveBeenCalledTimes(1);
    sound('shot');
    sound('shot');
    await waitFor(() => expect(starts).toHaveBeenCalledTimes(2));
    visible.mockReturnValue(true);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(stops.mock.calls.length).toBeGreaterThanOrEqual(2);
    visible.mockReturnValue(false);
    document.dispatchEvent(new Event('visibilitychange'));
    await waitFor(() => expect(starts).toHaveBeenCalledTimes(3));
    expect(fetchClip).toHaveBeenCalledTimes(2);
    hook.result.current('scrape', 0.08, true);
    hook.result.current('scrape', 0.08, true);
    await waitFor(() => expect(starts).toHaveBeenCalledTimes(4));
    const beforeStop = stops.mock.calls.length;
    hook.result.current('scrape', 0.08, false);
    expect(stops).toHaveBeenCalledTimes(beforeStop + 1);
    expect(starts).toHaveBeenCalledTimes(4);
  } finally {
    hook.unmount();
    change(readPreferences(null));
    visible.mockRestore();
    vi.unstubAllGlobals();
  }
});
