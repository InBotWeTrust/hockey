import { DART_FLIGHT_MS, type Runtime } from '@hockey/game-core';
import { checkersFrame } from '../bar/games/checkersMotion';
import { GameAudio } from './gameAudio';

const sets = {
  darts: { dart: 3, sisal: 3, dartMiss: 2, bull: 1, spin: 2 },
  checkers: { checker: 4, take: 3, king: 2 },
};
type Sound = keyof typeof sets.darts | keyof typeof sets.checkers;
type Cue = { key: Sound; time: number; x: number; level: number };

export function tableCues(m: Runtime): Cue[] {
  const out: Cue[] = [];
  const { game, animationStart: start, lastDart, checkersMove: move, dartRotation } = m;
  if (game.kind === 'darts') {
    if (lastDart && m.feedback?.type === 'dart') {
      const x = 0.5 + lastDart.x * 0.36;
      const time = start + DART_FLIGHT_MS;
      out.push({ key: 'dart', time: start, x: 0.5, level: 0.78 });
      out.push({
        key: Math.hypot(lastDart.x, lastDart.y) <= 1 ? 'sisal' : 'dartMiss',
        time,
        x,
        level: 0.95,
      });
      if (game.lastScore === 50 && !game.lastBust)
        out.push({ key: 'bull', time: time + 110, x, level: 0.56 });
    }
    if (dartRotation && dartRotation.start >= start)
      out.push({ key: 'spin', time: dartRotation.start, x: 0.5, level: 0.63 });
  }
  if (game.kind === 'checkers' && move && m.feedback?.type === 'checkers') {
    const duration = move.durationMs / (move.path.length - 1);
    for (const [i, to] of move.path.slice(1).entries()) {
      const frame = checkersFrame(move, game.white, (i + 0.5) * duration).moving!;
      const time = start + Math.round((i + 1) * duration);
      const x = (((game.white === 0 ? to : 63 - to) % 8) + 0.5) / 8;
      const king = Math.abs(frame.piece) === 1 && to >> 3 === (move.actor === game.white ? 0 : 7);
      out.push({ key: king ? 'king' : 'checker', time, x, level: 0.9 });
      if (frame.capture) out.push({ key: 'take', time: time + 55, x, level: 0.65 });
    }
  }
  return out;
}

export class TableAudio extends GameAudio<
  Sound | 'dartsMusic' | 'checkersMusic' | 'murmur' | 'dishes'
> {
  private nextDish = Infinity;
  private cues: Cue[] = [];
  constructor(kind: keyof typeof sets) {
    const theme = kind === 'darts' ? 'dartsMusic' : 'checkersMusic';
    super({ ...sets[kind], [theme]: 1, murmur: 2, dishes: 4 }, theme);
  }
  override open() {
    super.open();
    this.play('murmur', 1, 0.5, true);
    this.nextDish = this.ctx.currentTime + 4 + Math.random() * 5;
  }
  override reset() {
    super.reset();
    this.cues = [];
    this.nextDish = Infinity;
  }
  prepare(m: Runtime) {
    this.cues = tableCues(m);
  }
  update(now: number) {
    if (this.ctx.currentTime >= this.nextDish) {
      this.play('dishes', 0.44, 0.15 + Math.random() * 0.7);
      this.nextDish = this.ctx.currentTime + 8 + Math.random() * 9;
    }
    while (this.cues.length && this.cues[0]!.time <= now) {
      const cue = this.cues.shift()!;
      if (now - cue.time < 140) this.play(cue.key, cue.level, cue.x);
    }
  }
}
