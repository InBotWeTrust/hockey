import { afterEach, expect, it, vi } from 'vitest';
import { TableAudio } from './table';
import { barPool } from '@hockey/game-core';
import { contactLevel, motion, PoolAudio } from './pool';

afterEach(() => {
  vi.unstubAllGlobals();
});

async function player<T extends PoolAudio | TableAudio = PoolAudio>(
  make: () => T = () => new PoolAudio() as T,
) {
  const played: string[] = [];
  const connect = vi.fn(function (this: unknown) {
    return this;
  });
  const param = { value: 0, setTargetAtTime: vi.fn() };
  vi.stubGlobal(
    'AudioContext',
    class {
      currentTime = 0;
      resume = vi.fn();
      createGain = () => ({ connect, gain: { ...param } });
      createStereoPanner = () => ({ connect, pan: { ...param } });
      createDynamicsCompressor = () => ({ connect });
      decodeAudioData = async (data: string) => data;
      createBufferSource = () => ({
        buffer: '',
        connect,
        stop: vi.fn(),
        start() {
          played.push(this.buffer.split('/').pop()!.split('-')[0]!);
        },
      });
    },
  );
  vi.stubGlobal('fetch', async (url: string) => ({ ok: true, arrayBuffer: async () => url }));
  const engine = make();
  await engine.start();
  return { engine, played };
}

it('plays only new contacts through a complete game including repeated animation frames', async () => {
  const { engine, played } = await player();
  let state = barPool.create(0);
  for (let i = 1; i <= 60 && state.winner === null; i++) {
    const { placement, shot } = barPool.bot(state, true, 0.5, i);
    if (placement) state = barPool.place(state, placement);
    const sim = barPool.shootWithContacts(state, shot);
    engine.prepare();
    played.length = 0;
    engine.update(sim, shot, -1, 0);
    expect(played).toHaveLength(0);
    for (let n = 0; n < sim.frames.length; n++) {
      const ms = n === sim.frames.length - 1 ? sim.durationMs : (n * 1000) / 60;
      engine.update(sim, shot, ms, n);
      engine.update(sim, shot, ms, n);
    }
    engine.finish(sim);
    expect(played).not.toContain('spectators');
    expect(played.filter((k) => k === 'cue')).toHaveLength(1);
    expect(played.filter((k) => k === 'roll')).toHaveLength(1);
    expect(played.filter((k) => k === 'foul')).toHaveLength(Number(sim.game.lastFoul));
    expect(played.filter((k) => ['balls', 'cushion', 'pocket'].includes(k))).toEqual(
      sim.contacts.filter((c) => c.speed >= 0.025 || c.kind === 'pocket').map((c) => c.kind),
    );
    state = sim.game;
  }
  expect(state.winner).not.toBeNull();
});
it('pans rolling towards moving balls and scales impact by speed', () => {
  const a = barPool.create(0).balls;
  const b = a.map((ball) => (ball.id === 0 ? { ...ball, x: 0.7 } : ball));
  expect(motion(a, a).level).toBe(0);
  expect(motion(a, b).x).toBeCloseTo(0.7);
  const contact = { kind: 'balls', ms: 100, speed: 1, x: 0.7 } as const;
  expect(contactLevel({ ...contact, speed: 0.1 })).toBeLessThan(contactLevel(contact));
});

it('loops only the dedicated pool theme without room or spectator sounds', async () => {
  const { engine, played } = await player();
  engine.open();
  const shot = barPool.shootWithContacts(barPool.create(0), { angle: 0, power: 0.05 });
  engine.finish(shot);
  engine.reset();
  expect(played).toEqual(['poolMusic', 'foul']);
});

it.each(['darts', 'checkers'] as const)(
  'plays only the %s theme alongside quiet room ambience',
  async (kind) => {
    const { engine, played } = await player(() => new TableAudio(kind));
    engine.mix(0.86, 0.2, false, 0.08, 0.09);
    engine.open();
    expect(played).toEqual([kind + 'Music', 'murmur']);
    engine.mix(0.86, 0.2, false, 0, 0);
    engine.update(0);
    expect(played).toEqual([kind + 'Music', 'murmur']);
    engine.reset();
  },
);
