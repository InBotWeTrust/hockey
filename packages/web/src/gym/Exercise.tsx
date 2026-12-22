import { createPress } from './press.js';
import { useEffect, useRef } from 'react';
import { gymSession, treadmill, type GymAttempt, type GymTouch } from '@hockey/game-core';
import { createBelt } from './belt.js';

export function Exercise({
  attempt,
  finish,
}: {
  attempt: GymAttempt;
  finish: (touches: GymTouch[]) => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const hud = useRef<HTMLElement>(null);
  const submit = useRef(finish);
  submit.current = finish;
  useEffect(() => {
    const el = canvas.current!,
      ctx = el.getContext('2d')!;
    const g = gymSession(attempt),
      draw = g.run ? createBelt(ctx) : null,
      lift = g.press ? createPress(ctx) : null;
    const log: GymTouch[] = [];
    let prev = 0;
    let start: number | undefined,
      frame = 0,
      ended = false;
    const elapsed = () => (start === undefined ? 0 : Math.floor(performance.now() - start));
    function animate() {
      const at = elapsed();
      if (g.advance(at)) {
        ended = true;
        submit.current(log);
        return;
      }
      if (g.press && lift) {
        const p = g.press;
        lift(p, (at - prev) / 1000);
        prev = at;
        hud.current!.textContent =
          p.reps +
          ' / ' +
          p.goal +
          '  ·  ' +
          (p.phase === 'ready'
            ? 'Нажми для старта'
            : p.phase === 'fall'
              ? p.exhausted
                ? 'Слишком тяжело'
                : 'Время вышло'
              : p.phase === 'lower'
                ? 'Есть!'
                : (2.5 - p.age).toFixed(1) + ' с');
      } else if (g.run && draw) {
        draw(g.run);
        hud.current!.textContent =
          Math.ceil(g.run.duration - g.run.time) +
          ' с  ·  ♥ ' +
          Math.round(g.run.pulse) +
          (g.run.breathless ? '  Сбавь темп' : '');
      }
      frame = requestAnimationFrame(animate);
    }
    let drag: { id: number; x: number; y: number } | undefined;
    function handle(e: PointerEvent) {
      if (ended || log.length >= 898) return;
      const swipe = e.type !== 'pointerdown';
      if (swipe && drag?.id !== e.pointerId) return;
      const pos =
        e.currentTarget === button.current
          ? { x: 200, y: 500 }
          : treadmill.canvasPoint(el.getBoundingClientRect(), e.clientX, e.clientY);
      const x = Math.round(pos.x),
        y = Math.round(pos.y);
      if (x < 0 || x > 400 || y < 0 || y > 650) return;
      const at = elapsed();
      if (g.advance(at)) return;
      if (g.press) {
        if (swipe || (g.press.phase !== 'ready' && g.press.phase !== 'lift')) return;
        start ??= performance.now();
        const tap = { x, y, at };
        log.push(tap);
        g.touch(tap);
        return;
      }
      if (swipe) {
        if (!drag || y - drag.y < 40 || Math.abs(x - drag.x) >= 75) return;
        drag = undefined;
      } else {
        if (treadmill.hitFoot(g.run, x, y) === null) return;
        if (g.run.drill === 'hill') {
          el.setPointerCapture(e.pointerId);
          drag = { id: e.pointerId, x, y };
        }
      }
      start ??= performance.now();
      const tap = { x, y, at, ...(swipe ? { swipe: true as const } : {}) };
      log.push(tap);
      g.touch(tap);
      if (!swipe && e.pointerType === 'mouse' && g.run.drill === 'jump' && g.run.contact) {
        const other = { x: 400 - x, y, at };
        log.push(other);
        g.touch(other);
      }
    }
    function release(e: PointerEvent) {
      if (drag?.id === e.pointerId) drag = undefined;
    }
    el.onpointerdown = el.onpointermove = handle;
    el.onpointerup = el.onpointercancel = release;
    const btn = button.current;
    if (btn) btn.onpointerdown = handle;
    animate();
    return () => {
      if (btn) btn.onpointerdown = null;
      cancelAnimationFrame(frame);
      el.onpointerdown = el.onpointermove = el.onpointerup = el.onpointercancel = null;
    };
  }, [attempt]);
  const lifting = attempt.config.exercise === 'barbell';
  return (
    <div className={lifting ? 'gym-field gym-lift' : 'gym-field'}>
      <strong ref={hud} />
      <canvas
        aria-label={lifting ? 'Жим' : 'Беговая дорожка'}
        width={800}
        height={1200}
        ref={canvas}
      />
      {lifting ? (
        <button className="gym-go" ref={button}>
          Жми
        </button>
      ) : (
        <span>Нажимай на следы</span>
      )}
    </div>
  );
}
