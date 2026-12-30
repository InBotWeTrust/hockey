import { useEffect, useRef } from 'react';
import { POOL_STROKE_MS, type Runtime, type barPool } from '@hockey/game-core';
import { sound, useScene, type Cue } from './world';
import { tableCues } from './table';
import { NAVAL_BOMB_STEP_MS } from '../bar/games/navalAttackFrame';

const music = {
  billiards: 'poolMusic',
  armwrestling: 'armMusic',
  battleship: 'battleshipMusic',
  ochko: 'ochkoMusic',
  checkers: 'checkersMusic',
  darts: 'dartsMusic',
} as const;

export function poolContacts(a: barPool.Ball[], b: barPool.Ball[]) {
  const contacts: { key: Cue; x: number; level: number }[] = [];
  for (const [i, ball] of b.entries()) {
    const before = a[i];
    if (!before || before.pocketed) continue;
    const speed = Math.hypot(ball.x - before.x, ball.y - before.y);
    if (ball.pocketed) {
      contacts.push(
        { key: 'pocket', x: ball.x, level: 0.78 },
        { key: 'chute', x: ball.x, level: 0.16 },
      );
      continue;
    }
    if (speed < 0.0002) continue;
    const gain = Math.min(0.82, Math.sqrt(speed * 11));
    if (
      (ball.x <= 0.032 || ball.x >= 0.968 || ball.y <= 0.032 || ball.y >= 1.968) &&
      before.x > 0.032 &&
      before.x < 0.968 &&
      before.y > 0.032 &&
      before.y < 1.968
    )
      contacts.push({ key: 'cushion', x: ball.x, level: gain });
    if (
      b.some(
        (other, j) =>
          !other.pocketed &&
          j !== i &&
          Math.hypot(ball.x - other.x, ball.y - other.y) < 0.06 &&
          a[j] &&
          Math.hypot(before.x - a[j]!.x, before.y - a[j]!.y) >= 0.06,
      )
    )
      contacts.push({ key: 'balls', x: ball.x, level: gain });
  }
  return contacts;
}
export function useTableAudio(m: Runtime, now: number, paused: boolean) {
  const kind = m.game.kind;
  useScene(
    kind === 'billiards'
      ? [['poolMusic', 0.13]]
      : [
          [music[kind], 0.15],
          ['murmur', 0.075],
        ],
    kind === 'billiards' ? [] : ['dishes'],
    !paused,
    kind,
  );
  const prev = useRef({ m, now });
  useEffect(() => {
    const { m: old, now: last } = prev.current;
    prev.current = { m, now };
    if (paused || document.hidden || last > now || now - last > 1800) return;
    const crossed = (time: number) => last < time && time <= now && now - time < 300;
    const start = m.animationStart;
    const game = m.game;
    if (game.kind === 'darts' || game.kind === 'checkers') {
      if (now > start + 5000) return;
      for (const cue of tableCues(m))
        if (crossed(cue.time)) sound(cue.key, cue.level, cue.x * 1.5 - 0.75);
    } else if (game.kind === 'billiards') {
      if (m.feedback?.type === 'place' && old.feedback?.type !== 'place') sound('cueSet');
      if (m.feedback?.type !== 'shot' || !m.poolFrames.length) return;
      const hit = start + POOL_STROKE_MS;
      if (crossed(hit)) {
        sound('cue', 0.72);
        sound('roll', 0.21);
      }
      const frame = (t: number) => Math.floor((t - hit) * 0.06);
      for (
        let i = Math.max(1, frame(last) + 1, frame(now) - 10);
        i <= Math.min(frame(now), m.poolFrames.length - 1);
        i++
      ) {
        for (const c of poolContacts(m.poolFrames[i - 1]!, m.poolFrames[i]!))
          sound(c.key, c.level, c.x * 1.5 - 0.75, 42);
      }
      if (m.feedback.foul && crossed(hit + (m.poolFrames.length - 1) / 0.06)) sound('foul');
    } else if (game.kind === 'battleship') {
      if (
        game.phase === 'setup' &&
        old.game.kind === 'battleship' &&
        game.ownShips.length > old.game.ownShips.length
      )
        sound('fleet');
      const action = game.lastAction;
      if (action?.type === 'move' && crossed(start)) sound('sub');
      if (action?.type === 'attack') {
        if (crossed(start)) sound(action.cells.length > 1 ? 'air' : 'cannon');
        action.cells.forEach((mark, i) => {
          if (crossed(start + i * NAVAL_BOMB_STEP_MS))
            sound(mark.hit ? 'navalHit' : 'splash', 0.56, ((mark.cell % 12) - 5.5) / 9);
        });
        if (
          old.game.kind === 'battleship' &&
          game.enemySunk.length > old.game.enemySunk.length &&
          action.cells.length === 1
        )
          sound('sunk');
      }
    } else if (game.kind === 'armwrestling' && old.game.kind === 'armwrestling') {
      const before = old.game;
      if (game.inputs.some((input, i) => input.pressing && !before.inputs[i]?.pressing))
        sound('grip', 0.42, 0, 500);
      if (Math.abs(game.progress - before.progress) > 0.02) {
        sound('strain', 0.23, 0, 1400);
        sound('creak', 0.18, 0, 2000);
      }
      if (game.reason === 'pin' && game.winner !== null && before.winner === null) sound('slam');
    } else if (game.kind === 'ochko' && old.game.kind === 'ochko') {
      const before = old.game;
      if (game.hands.some((hand, i) => hand.length > before.hands[i]!.length)) sound('deal');
      if (game.done.some((v, i) => v && !before.done[i])) sound('stand');
      if (game.winner !== null && before.winner === null)
        sound(game.scores.includes(21) ? 'twentyOne' : 'flip');
    }
  }, [m, now, paused]);
}
export function useCards(table: readonly { defence?: unknown }[], taking: boolean) {
  useScene(
    [
      ['durakMusic', 0.15],
      ['murmur', 0.075],
    ],
    ['dishes'],
    true,
    'durak',
  );
  const n = table.length,
    covered = table.filter((p) => p.defence).length;
  const prev = useRef({ n, covered, taking });
  useEffect(() => {
    const old = prev.current;
    if (n > old.n) sound('attackCard');
    else if (covered > old.covered) sound('defenseCard');
    else if (!n && old.n) sound(old.taking ? 'collect' : 'discard');
    prev.current = { n, covered, taking };
  }, [n, covered, taking]);
}
