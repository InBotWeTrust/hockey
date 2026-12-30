import { GameAudio } from './gameAudio';
import type { barPool } from '@hockey/game-core';

const variants = {
  cue: 2,
  cueSet: 1,
  balls: 5,
  cushion: 3,
  roll: 2,
  pocket: 4,
  chute: 1,
  foul: 1,
  poolMusic: 1,
};
type Key = keyof typeof variants;
type Frame = barPool.Ball[];
export type TracedShot = ReturnType<typeof barPool.shootWithContacts>;

export function contactLevel(c: barPool.PoolContact) {
  return c.kind === 'pocket'
    ? 0.78
    : Math.min(1, Math.sqrt(c.speed / 2.5)) * (c.kind === 'balls' ? 0.85 : 0.72);
}

export function motion(a: Frame, b: Frame) {
  let sum = 0,
    x = 0;
  for (let i = 0; i < a.length; i++) {
    const prev = a[i]!,
      next = b[i]!;
    if (prev.pocketed || next.pocketed) continue;
    const delta = Math.hypot(next.x - prev.x, next.y - prev.y);
    sum += delta;
    x += next.x * delta;
  }
  return { level: Math.min(0.46, Math.sqrt(sum * 3)), x: sum ? x / sum : 0.5 };
}

export class PoolAudio extends GameAudio<Key> {
  constructor() {
    super(variants, 'poolMusic');
  }
  override reset() {
    this.rolling = undefined;
    super.reset();
  }
  private rolling?:
    | { source: AudioBufferSourceNode; gain: GainNode; stereo: StereoPannerNode }
    | undefined;
  private cursor = 0;
  private struck = false;
  private lastReturn = -Infinity;
  place(x: number) {
    this.play('cueSet', 0.6, x);
  }
  prepare() {
    this.cursor = 0;
    this.struck = false;
    this.lastReturn = -Infinity;
  }
  update(sim: TracedShot, shot: barPool.Shot, ms: number, frame: number) {
    if (ms < 0) return;
    if (!this.struck) {
      this.struck = true;
      const x = sim.frames[0]![0]!.x;
      this.play('cue', 0.2 + 0.8 * shot.power, x);
      this.rolling = this.play('roll', 0, x, true);
    }
    const moving = motion(sim.frames[Math.max(0, frame - 1)]!, sim.frames[frame]!);
    this.rolling?.gain.gain.setTargetAtTime(moving.level, this.ctx.currentTime, 0.045);
    this.rolling?.stereo.pan.setTargetAtTime((moving.x - 0.5) * 1.6, this.ctx.currentTime, 0.05);
    while (this.cursor < sim.contacts.length && sim.contacts[this.cursor]!.ms <= ms) {
      const c = sim.contacts[this.cursor++]!;
      if (c.speed < 0.025 && c.kind !== 'pocket') continue;
      if (ms - c.ms > 130) continue;
      this.play(c.kind, contactLevel(c), c.x);
      if (c.kind === 'pocket' && c.ms - this.lastReturn > 650) {
        this.lastReturn = c.ms;
        this.play('chute', 0.39, c.x, false, 0, 0.24);
      }
    }
  }
  finish(sim: TracedShot) {
    this.rolling?.source.stop();
    this.rolling = undefined;
    if (sim.game.lastFoul) this.play('foul', 0.52);
  }
}
