import { useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import { type PracticeMove, DRIFT_DT, RINK, type DriftControl } from '@hockey/game-core';
import { KeeperFrames, useKeeperPose } from './KeeperFrames';
import { idleSize } from './geometry';
import type { Plan, Score } from './drills';
import {
  coneLifetime,
  type Strike,
  course,
  slalom,
  steer,
  start,
  released,
  type Gate,
  type Point,
} from './slalom';

import { ConeBody, ConeShade } from './Cone';

const translate = (point: Point) => 'translate(' + point.x + ' ' + point.y + ')';
// Even at full boost the minimum distance between hits keeps the pool below six.
const slots = [0, 1, 2, 3, 4, 5];
function drawFallenCone(el: SVGGElement, hit: Strike | undefined, ms: number, reduced: boolean) {
  if (!hit) {
    if (el.getAttribute('opacity') !== '0') el.setAttribute('opacity', '0');
    return;
  }
  const age = ms - hit.at;
  const side = hit.dx < 0 ? -1 : 1;
  const slide = Math.min(1, age / 420);
  const turn = Math.min(1, age / 235);
  const bounce = Math.min(1, Math.max(0, age - 235) / 175);
  const travel = reduced ? 0 : 26 * (1 - (1 - slide) ** 3);
  const lift = reduced ? 0 : Math.sin(turn * Math.PI) * 9 + 3 * Math.sin(bounce * Math.PI);
  const angle = side * (reduced ? 90 : 90 * turn * turn - 11 * Math.sin(bounce * Math.PI));
  const x = hit.point.x + hit.dx * travel,
    y = hit.point.y + 13 + hit.dy * travel;
  el.setAttribute('transform', translate({ x, y }));
  el.setAttribute('opacity', String(Math.min(1, (coneLifetime - age) / 300)));
  const shadow = el.firstElementChild!;
  shadow.setAttribute('cx', String(16 * side * turn));
  shadow.setAttribute('opacity', String(0.85 - lift / 18));
  el.lastElementChild!.setAttribute(
    'transform',
    'translate(0 ' + (-lift - 11 * turn) + ') rotate(' + angle + ') scale(1.38)',
  );
}

// Sample in simulation time so the scratches last the same 300 ms on every display.
const bladeOpacity = [0.8, 0.69, 0.58, 0.47, 0.36, 0.26, 0.17, 0.1, 0.04];
type Blades = { left: string; right: string };
function bladesAt(position: Point, lean: number): Blades {
  const angle = (lean * Math.PI) / 180;
  const dx = idleSize * 0.27 * Math.cos(angle),
    dy = idleSize * 0.27 * Math.sin(angle);
  const y = position.y + idleSize * 0.055;
  return {
    left: (position.x - dx).toFixed(1) + ' ' + (y - dy).toFixed(1),
    right: (position.x + dx).toFixed(1) + ' ' + (y + dy).toFixed(1),
  };
}

function drawMarks(group: SVGGElement, samples: (Blades | null)[]) {
  for (let i = 0; i < bladeOpacity.length; i++) {
    const path = group.children[i]!;
    const a = samples[i * 2],
      b = samples[i * 2 + 1],
      c = samples[i * 2 + 2];
    if (!a || !b) {
      if (path.hasAttribute('d')) path.removeAttribute('d');
      continue;
    }
    const end = c ?? b;
    path.setAttribute(
      'd',
      'M' +
        a.left +
        'L' +
        b.left +
        ' ' +
        end.left +
        'M' +
        a.right +
        'L' +
        b.right +
        ' ' +
        end.right,
    );
  }
}

type Cones = Map<Point, SVGGElement>;
function Pair({
  gate,
  active,
  passed,
  cones,
}: {
  gate: Gate;
  active: boolean;
  passed: boolean;
  cones: Cones;
}) {
  const { a, b } = gate;
  return (
    <g
      data-gate={active ? 'active' : passed ? 'passed' : 'next'}
      color={active ? '#ff6007' : passed ? '#109a86' : '#36587d'}
      opacity={passed ? 0.55 : 1}
    >
      <g strokeLinecap="round">
        <line
          x1={a.x}
          y1={a.y}
          x2={b.x}
          y2={b.y}
          stroke="white"
          strokeWidth={active ? 11 : 5}
          opacity=".82"
        />
        <line
          x1={a.x}
          y1={a.y}
          x2={b.x}
          y2={b.y}
          stroke="currentColor"
          strokeDasharray={active ? '12 9' : '5 9'}
          strokeWidth={active ? 6 : 2}
          opacity={active ? 1 : 0.56}
        />
      </g>
      {[a, b].map((p, i) => (
        <g key={i} transform={'translate(' + p.x + ' ' + p.y + ')'}>
          {active && <ellipse rx="23" ry="10" stroke="white" strokeWidth="2" fill="#ff862944" />}
          <g transform="translate(0 5)">
            <g
              ref={(el) => {
                if (el) cones.set(p, el);
                else cones.delete(p);
              }}
            >
              <ConeBody />
            </g>
          </g>
        </g>
      ))}
    </g>
  );
}

type Props = {
  plan: Plan;
  moves?: MutableRefObject<PracticeMove[]>;
  clock?: MutableRefObject<number>;
  seed: string;
  paused: boolean;
  passed: number;
  fatigue: MutableRefObject<((ms: number) => void) | null>;
  update: (s: Score) => void;
  setElapsed: (ms: number) => void;
};

export function SlalomIce({
  moves,
  clock,
  plan,
  seed,
  paused,
  passed,
  fatigue,
  update,
  setElapsed,
}: Props) {
  const gates = useMemo(() => course(plan, seed), [plan, seed]);
  const { run, samples } = useMemo(
    () => ({
      run: slalom(plan, gates, seed),
      samples: [] as (Blades | null)[],
    }),
    [plan, gates, seed],
  );
  const cones = useMemo<Cones>(() => new Map(), []);
  const avatar = useRef<SVGGElement>(null);
  const target = useRef<SVGGElement>(null);
  const countdown = useRef<SVGCircleElement>(null);
  const toppled = useRef<SVGGElement>(null);
  const [pose, showPose] = useKeeperPose();
  const burst = useRef<SVGGElement>(null);
  const trail = useRef<SVGGElement>(null);
  const guide = useRef<SVGGElement>(null);
  const direction = useRef<SVGLineElement>(null);
  const pad = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (paused) return;
    const rink = pad.current!;
    const stick = guide.current!;
    let bounds: DOMRect;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    let shownTarget = run.target;
    let pointer: number | undefined;
    let origin = start(plan);
    let control: DriftControl = released;
    let pendingInput: DriftControl | undefined;
    let frame = 0,
      last = 0,
      carry = 0;
    let previous = run.score;
    const marks = trail.current!;
    const tick = (now: number) => {
      frame = 0;
      if (document.hidden) return;
      carry += Math.max(0, now - last);
      last = now;
      let redraw = false;
      while (carry >= 1000 * DRIFT_DT && !run.score.done) {
        const c = pendingInput ?? control;
        if (moves && (run.ms || c.held)) {
          const x = c.held ? (c.x === 0 && c.y === 0 ? 2 : c.x) : 0,
            y = c.held ? c.y : 0;
          const previousMove = moves.current.at(-1);
          if (!previousMove || previousMove[1] !== x || previousMove[2] !== y)
            moves.current.push([Math.round(run.ms / (1000 * DRIFT_DT)), x, y]);
        }
        run.step(c);
        if (clock) clock.current = run.ms;
        const moving = !run.fallTicks && Math.hypot(run.velocity.x, run.velocity.y) > 40;
        if (moving || samples.length) {
          samples.unshift(
            moving ? bladesAt(run.position, reduced ? 0 : run.velocity.x / 42) : null,
          );
          if (samples.length > bladeOpacity.length * 2 + 1) samples.pop();
          if (!moving && !samples.some(Boolean)) samples.length = 0;
          redraw = true;
        }
        pendingInput = undefined;
        carry -= 1000 * DRIFT_DT;
      }
      const { position, velocity, score, ms } = run;
      const at = 'translate(' + position.x + ' ' + position.y + ')';
      const hitWall = run.boardHit;
      const age = hitWall ? ms - hitWall.at : Infinity;
      const falling = run.fallTicks > 0;
      const strike = run.strikes.at(-1);
      const hit = Math.max(run.lastHit, strike?.at ?? -Infinity);
      const impact = !falling && ms - hit < 180;
      const side =
        hitWall && hit === hitWall.at
          ? -hitWall.nx
          : strike && hit === strike.at
            ? strike.dx
            : -velocity.x;
      showPose(falling ? 'fall' : impact ? 'impact' : 'ready');
      const lean = reduced || falling || impact ? 0 : velocity.x / 42;
      const mirror = (falling || impact) && side < 0 ? ' scale(-1 1)' : '';
      avatar.current!.setAttribute('transform', at + ' rotate(' + lean + ')' + mirror);
      if (hitWall && age < 320 && !reduced) {
        burst.current!.setAttribute('opacity', String(1 - age / 320));
        burst.current!.setAttribute(
          'transform',
          translate(hitWall.point) + ' scale(' + (0.25 + age / 380) + ')',
        );
      } else if (burst.current!.getAttribute('opacity') !== '0')
        burst.current!.setAttribute('opacity', '0');
      if (run.target) {
        if (shownTarget !== run.target) {
          target.current!.setAttribute('transform', translate(run.target));
          shownTarget = run.target;
        }
        countdown.current!.setAttribute('stroke-dashoffset', String(100 * (1 - run.remaining)));
        countdown.current!.setAttribute('stroke', run.remaining < 0.25 ? '#eb4a22' : '#087bcd');
        for (const i of slots)
          drawFallenCone(toppled.current!.children[i] as SVGGElement, run.strikes[i], ms, reduced);
      } else {
        for (const [point, el] of cones) {
          const angle = run.coneAngle(point);
          if (!angle && !el.hasAttribute('transform')) continue;
          if (!angle) el.removeAttribute('transform');
          else
            el.setAttribute(
              'transform',
              (reduced ? '' : translate(run.coneShift(point))) +
                ' rotate(' +
                (reduced ? Math.sign(angle) * 90 : angle) +
                ')',
            );
        }
      }
      if (redraw) drawMarks(marks, samples);
      if (previous !== score) {
        previous = score;
        update(score);
      }
      const time = Math.floor(ms / 100) * 100;
      if (time !== shown || score.done) {
        shown = time;
        setElapsed(score.done ? ms : time);
        fatigue.current?.(ms);
      }
      if (!score.done) frame = requestAnimationFrame(tick);
    };
    let shown = 0;
    const wake = () => {
      if (!frame && !document.hidden && !run.score.done && (control.held || run.ms > 0)) {
        last = performance.now();
        frame = requestAnimationFrame(tick);
      }
    };
    const clear = () => {
      pointer = undefined;
      control = released;
      stick.setAttribute('visibility', 'hidden');
    };
    const visibility = () => {
      clear();
      pendingInput = undefined;
      cancelAnimationFrame(frame);
      frame = 0;
      wake();
    };
    const down = (e: PointerEvent) => {
      if (pointer !== undefined || e.button !== 0) return;
      pointer = e.pointerId;
      rink.setPointerCapture(e.pointerId);
      bounds = rink.getBoundingClientRect();
      origin = { x: e.clientX, y: e.clientY };
    };
    const move = (e: PointerEvent) => {
      if (e.pointerId !== pointer) return;
      const engaged = control.held;
      ({ origin, control } = steer(origin, { x: e.clientX, y: e.clientY }));
      // Center brakes a live drag. Only lifting the thumb lets the skates coast.
      if (engaged && !control.held && run.ms > 0) control = { x: 0, y: 0, held: true };
      pendingInput = control;
      if (control.held) {
        stick.setAttribute(
          'transform',
          translate({ x: origin.x - bounds.left, y: origin.y - bounds.top }),
        );
        direction.current!.setAttribute('x2', String(e.clientX - origin.x));
        direction.current!.setAttribute('y2', String(e.clientY - origin.y));
        stick.setAttribute('visibility', 'visible');
      }
      wake();
    };
    const up = (e: PointerEvent) => {
      if (e.pointerId !== pointer) return;
      if (e.type !== 'pointerup') pendingInput = undefined;
      clear();
    };
    rink.addEventListener('pointerdown', down);
    rink.addEventListener('pointermove', move);
    rink.addEventListener('pointerup', up);
    rink.addEventListener('pointercancel', up);
    rink.addEventListener('lostpointercapture', up);
    window.addEventListener('blur', clear);
    document.addEventListener('visibilitychange', visibility);
    wake();
    return () => {
      cancelAnimationFrame(frame);
      clear();
      rink.removeEventListener('pointerdown', down);
      rink.removeEventListener('pointermove', move);
      rink.removeEventListener('pointerup', up);
      rink.removeEventListener('pointercancel', up);
      rink.removeEventListener('lostpointercapture', up);
      window.removeEventListener('blur', clear);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [run, moves, clock, samples, cones, plan, paused, fatigue, update, setElapsed, showPose]);
  const spawn = start(plan);
  const active = gates.length ? passed % gates.length : 0;
  return (
    <div className="keeper-ice">
      <svg
        ref={pad}
        viewBox={'0 0 ' + RINK.width + ' ' + RINK.height}
        aria-label={plan.chase ? 'Сбей фишки' : 'Вратарский слалом'}
      >
        <ConeShade />
        <g ref={trail} fill="none" stroke="#f7fcff" pointerEvents="none">
          {bladeOpacity.map((opacity) => (
            <path
              key={opacity}
              opacity={opacity}
              strokeWidth=".95"
              vectorEffect="non-scaling-stroke"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}
        </g>
        {run.target && (
          <g data-target="active" ref={target} transform={translate(run.target)} color="#ff6007">
            <circle r="39" fill="#ffffff49" stroke="white" strokeWidth="8" />
            <circle
              ref={countdown}
              r="39"
              pathLength="100"
              strokeDasharray="100 100"
              transform="rotate(-90)"
              strokeWidth="5.5"
              strokeLinecap="round"
              fill="none"
              stroke="#087bcd"
            />
            <g transform="translate(0 13) scale(1.38)">
              <ConeBody />
            </g>
          </g>
        )}
        {gates.map((gate, i) => (
          <Pair cones={cones} key={i} gate={gate} active={i === active} passed={i < active} />
        ))}
        <g
          ref={avatar}
          transform={'translate(' + spawn.x + ' ' + spawn.y + ')'}
          pointerEvents="none"
        >
          <ellipse rx="34" ry="6" fill="#172c4433" />
          <KeeperFrames skating pose={pose} />
        </g>
        <g ref={burst} opacity="0" pointerEvents="none">
          <circle
            r="35"
            fill="none"
            stroke="white"
            strokeWidth="3"
            vectorEffect="non-scaling-stroke"
          />
          {Array.from({ length: 12 }, (_, i) => (
            <ellipse
              key={i}
              transform={'rotate(' + i * 30 + ')'}
              cx={i % 2 ? 24 : 42}
              rx="4"
              ry="2"
              fill="white"
            />
          ))}
        </g>

        {plan.chase && (
          <g ref={toppled} color="#ff6007" pointerEvents="none">
            {slots.map((i) => (
              <g key={i} opacity="0">
                <ellipse rx="23" ry="5" fill="#17355955" />
                <g>
                  <ConeBody shadow={false} />
                </g>
              </g>
            ))}
          </g>
        )}
      </svg>
      {/* Match DriftGame's screen-space ring regardless of rink scale. */}
      <svg aria-hidden="true" pointerEvents="none">
        <g
          ref={guide}
          data-steering=""
          visibility="hidden"
          fill="none"
          stroke="#e9f8ff80"
          strokeWidth="2"
        >
          <circle r="25" />
          <line ref={direction} />
        </g>
      </svg>
    </div>
  );
}
