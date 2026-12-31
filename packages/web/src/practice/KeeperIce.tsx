import { forEachChip, sprayMs } from '../game/iceSpray';
import { useEffect, useRef, useState, type MutableRefObject, type PointerEvent } from 'react';
import { practiceDefense, type PracticeMove, RINK, type ShotResult } from '@hockey/game-core';
import { ResultModal } from '../components/ResultModal';
import { KeeperFrames, savePose, useKeeperPose } from './KeeperFrames';
import type { Plan, Score } from './drills';
import { defense, middle, feedbackMs } from './motion';

import { Shooters, Puck, animateShooters } from './Shooters';
import { Net } from './DefenseActors';
import { keeperY, contactY } from './geometry';
type Props = {
  plan: Plan;
  moves?: MutableRefObject<PracticeMove[]>;
  seed: string;
  clock: MutableRefObject<number>;
  fatigue: MutableRefObject<((ms: number) => void) | null>;
  paused: boolean;
  update: (s: Score) => void;
};

export function KeeperIce({ moves, plan, seed, clock, fatigue, paused, update }: Props) {
  const [pose, showPose] = useKeeperPose();
  const highlight = useRef<SVGRectElement>(null);
  const net = useRef<SVGGElement>(null);
  const spray = useRef<SVGPathElement>(null);
  const player = useRef<SVGGElement>(null);
  const shooters = useRef<SVGGElement>(null);
  const puck = useRef<SVGGElement>(null);
  const slider = useRef<HTMLInputElement>(null);
  const [outcome, setOutcome] = useState<ShotResult | null>(null);
  const pointer = useRef<number | null>(null);
  const target = useRef(0.5);
  const stopped = useRef(paused);
  stopped.current = paused;

  useEffect(() => {
    const guard = defense(plan, seed);
    const animate = animateShooters(shooters.current!);
    let elapsed = 0;
    let last = performance.now();
    let frameId = 0;
    let highlightedImpact = -1;
    let lastScore: Score | undefined;
    let showingResult = false;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let sprayAt: number | undefined;
    let caught = false;
    let finished = false;
    const paint = () => {
      if (finished) return;
      const body = player.current!;
      let position = target.current;
      if (!plan.focus || plan.focus === 'balanced') {
        // Pause the sway during feedback. Replay receives the same adjusted input.
        const activeMs = elapsed - (lastScore?.shots ?? 0) * feedbackMs;
        const t = Math.max(0, activeMs) / 1000;
        const amplitude = 0.085 + (plan.shooters - 2) * 0.012;
        const drift = amplitude * (Math.sin(t * 4.2) + 0.4 * Math.sin(t * 7.1));
        position = Math.max(0, Math.min(1, position + drift));
      }
      const f = guard(elapsed, position);
      if (highlight.current && highlightedImpact !== f.impact) {
        highlightedImpact = f.impact;
        const { left, right, pad } = practiceDefense.contactZone(plan, f.impact);
        const from = plan.focus === 'stick' ? -left : plan.focus === 'glove' ? pad : -pad;
        const to = plan.focus === 'stick' ? -pad : plan.focus === 'glove' ? right : pad;
        highlight.current.setAttribute('x', String(from));
        highlight.current.setAttribute('width', String(to - from));
      }
      if (moves && !f.done) {
        const prev = moves.current.at(-1);
        if (!prev || elapsed > prev[0]) moves.current.push([elapsed, position, 0]);
        else if (elapsed === prev[0]) prev[1] = position;
      }
      body.setAttribute('transform', 'translate(' + f.keeper + ' ' + keeperY + ')');
      if (lastScore !== f.score || !f.result) {
        const nextPose = f.result === 'save'
          ? savePose(f.aim - f.keeper, practiceDefense.contactZone(plan, f.impact).pad)
          : 'ready';
        sprayAt = !reduced && f.result === 'save' ? f.impact : undefined;
        caught = nextPose === 'glove';
        showPose(nextPose);
      }
      const path = spray.current!;
      if (sprayAt !== undefined && elapsed - sprayAt < sprayMs) {
        const image = body.querySelector('image[visibility="visible"]')!;
        const size = Number(image.getAttribute('width'));
        const x = Number(image.getAttribute('x')) + size / 2;
        const y = Number(image.getAttribute('y')) + size * 0.81;
        let dots = '';
        forEachChip(elapsed - sprayAt, x, y, size, (px, py, radius, t) => {
          const r = radius * Math.sqrt(1 - t * t);
          dots += 'M' + (px - r) + ' ' + py + 'h' + (2 * r);
        });
        path.setAttribute('d', dots);
      } else if (path.hasAttribute('d')) path.removeAttribute('d');
      net.current!.setAttribute('transform', 'translate(' + f.goalX + ' 0)');
      animate(f, elapsed);
      puck.current!.setAttribute('visibility', !caught && elapsed >= f.passAt ? 'visible' : 'hidden');
      puck.current!.setAttribute('transform', 'translate(' + f.puckX + ' ' + f.puckY + ')');
      if (lastScore !== f.score) {
        lastScore = f.score;
        update({ ...f.score, done: false });
        const pos = { x: f.aim, y: contactY };
        showingResult = !!f.result;
        setOutcome(
          f.result === 'save'
            ? { type: 'save', goalieContact: pos }
            : f.result === 'goal'
              ? { type: 'goal', hitPoint: pos }
              : null,
        );
      }
      if (!f.result && showingResult) {
        showingResult = false;
        setOutcome(null);
      }
      if (f.done) {
        finished = true;
        update({ ...f.score, ms: f.impact + feedbackMs });
      }
      clock.current = f.done ? f.impact + feedbackMs : elapsed;
      fatigue.current?.(clock.current);
    };
    const tick = (now: number) => {
      if (!stopped.current && !document.hidden) {
        elapsed += Math.max(0, now - last);
        paint();
      }
      last = now;
      if (!finished) frameId = requestAnimationFrame(tick);
    };
    const resume = () => {
      last = performance.now();
    };
    document.addEventListener('visibilitychange', resume);
    paint();
    frameId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frameId);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [plan, seed, moves, clock, fatigue, update, showPose]);

  function steerAt(event: PointerEvent<SVGSVGElement>) {
    if (pointer.current !== event.pointerId || paused) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - bounds.left) / bounds.width;
    const ratio = Math.max(0, Math.min(1, (x - 0.18) / 0.64));
    target.current = ratio;
    slider.current!.value = String(Math.round(ratio * 100));
  }

  return (
    <div className="keeper-ice">
      <svg
        viewBox={'0 0 ' + RINK.width + ' ' + RINK.height}
        aria-label="Последний рубеж"
        onPointerDown={(e) => {
          if (paused || e.button !== 0 || pointer.current !== null) return;
          pointer.current = e.pointerId;
          e.currentTarget.setPointerCapture(e.pointerId);
          steerAt(e);
        }}
        onPointerMove={steerAt}
        onLostPointerCapture={(e) => {
          if (pointer.current === e.pointerId) pointer.current = null;
        }}
      >
        <g ref={net} transform={`translate(${middle} 0)`}>
          <Net x={0} />
        </g>
        <g ref={player} className="keeper-pose">
          <ellipse rx={39} ry="7" cy={34} fill="#172c441f" />
          <KeeperFrames skating={false} pose={pose} />
          <path ref={spray} data-spray="" stroke="white" strokeWidth="1.5" strokeLinecap="round" pointerEvents="none" />
          {plan.focus && plan.focus !== 'balanced' && (
            <rect
              ref={highlight}
              y={contactY - keeperY - 14}
              height={28}
              rx={3}
              fill="#06c3ff"
              fillOpacity={0.38}
              stroke="#07689e"
              strokeWidth={1.2}
              vectorEffect="non-scaling-stroke"
              pointerEvents="none"
              aria-hidden="true"
            />
          )}
        </g>
        <g ref={shooters}>
          <Shooters count={plan.shooters} />
        </g>
        <g ref={puck} visibility="hidden">
          <Puck />
        </g>
      </svg>
      <input
        ref={slider}
        type="range"
        className="keeper-drag"
        aria-label="Положение вратаря"
        min="0"
        max="100"
        defaultValue="50"
        disabled={paused}
        onChange={(e) => {
          target.current = Number(e.target.value) / 100;
        }}
      />
      {outcome && (
        <ResultModal
          result={outcome}
          title={outcome.type === 'save' ? 'Сейв' : 'Гол'}
          durationMs={feedbackMs}
        />
      )}
    </div>
  );
}
