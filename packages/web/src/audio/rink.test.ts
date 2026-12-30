import { afterEach, expect, it, vi } from 'vitest';
import { RinkAudio } from './rink';

afterEach(() => {
  vi.unstubAllGlobals();
});

function setup() {
  const start = vi.fn();
  const suspend = vi.fn();
  const node = {
    connect: vi.fn().mockReturnThis(),
    disconnect: vi.fn(),
    gain: { value: 1 },
    pan: { value: 0 },
  };
  const ctx = {
    state: 'running',
    currentTime: 0,
    suspend,
    createGain: () => node,
    createStereoPanner: () => node,
    createDynamicsCompressor: () => node,
    createBufferSource: () => ({
      ...node,
      onended: () => {},
      start() {
        start();
        this.onended();
      },
    }),
    decodeAudioData: vi.fn().mockResolvedValue({}),
  };
  vi.stubGlobal(
    'AudioContext',
    vi.fn(function () {
      return ctx;
    }),
  );
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) }),
  );
  return { ctx, start, player: new RinkAudio() };
}

it('loads after unlock, shares a decode and suppresses duplicate impacts', async () => {
  const { ctx, player, start } = setup();
  await player.play('post', 0);
  expect(fetch).not.toHaveBeenCalled();
  await player.unlock();
  await Promise.all([player.play('post', 0), player.play('post', 0)]);
  expect(start).toHaveBeenCalledTimes(1);
  ctx.currentTime = 1;
  await player.play('post', 0);
  expect(start).toHaveBeenCalledTimes(2);
  expect(ctx.decodeAudioData).toHaveBeenCalledTimes(1);
});

it('cancels pending audio on suspend', async () => {
  const { ctx, player, start } = setup();
  await player.unlock();
  const pending = player.play('glove', 1);
  await player.suspend();
  await pending;
  expect(ctx.suspend).toHaveBeenCalledOnce();
  expect(start).not.toHaveBeenCalled();
});

it('allows retry after a load error', async () => {
  const { player, start } = setup();
  await player.unlock();
  vi.mocked(fetch).mockRejectedValueOnce(new Error('offline'));
  await expect(player.play('shot', 1)).rejects.toThrow('offline');
  await player.play('shot', 1);
  expect(start).toHaveBeenCalledOnce();
});

it('leaves the shared game output running when leaving a city rink', async () => {
  const { ctx } = setup();
  const output = new AudioContext();
  const player = new RinkAudio(() => ({ context: output, bus: output.createGain() }));
  await player.unlock();
  await player.suspend();
  player.close();
  expect(ctx.suspend).not.toHaveBeenCalled();
  expect(AudioContext).toHaveBeenCalledOnce();
});
