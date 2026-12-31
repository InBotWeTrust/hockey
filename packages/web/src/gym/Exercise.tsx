import { createPress } from './press.js';
import { useEffect, useRef, useState } from 'react';
import { LogOut, Pause } from 'lucide-react';
import {
  gymSession,
  replayGym,
  treadmill,
  type GymAttempt,
  type GymTouch,
} from '@hockey/game-core';
import { createBelt } from './belt.js';
import { scoreboard } from './scoreboard.js';
import { GymDialog, Pair } from './GymDialog.js';

export function Exercise({
  attempt,
  finish,
  cancel,
}: {
  attempt: GymAttempt;
  finish: (touches: GymTouch[]) => void;
  cancel: () => void;
}) {
  const button = useRef<HTMLButtonElement>(null),
    canvas = useRef<HTMLCanvasElement>(null),
    field = useRef<HTMLElement>(null);
  const [dialog, show] = useState<{ exit: boolean; reps: number }>();
  const [saving, setSaving] = useState(false);
  const actions = useRef<{
    pause: (exit: boolean) => void;
    resume: () => void;
    stop: () => void;
  }>();
  const submit = useRef(finish),
    leave = useRef(cancel);
  submit.current = finish;
  leave.current = cancel;
  useEffect(() => {
    const el = canvas.current!,
      ctx = el.getContext('2d')!,
      hud = scoreboard(field.current!);
    const g = gymSession(attempt),
      draw = g.run ? createBelt(ctx) : null,
      lift = g.press ? createPress(ctx) : null;
    const log: GymTouch[] = [];
    let prev = 0,
      start: number | undefined,
      frame = 0,
      ended = false,
      paused: number | undefined,
      delay: number | undefined;
    const elapsed = () =>
      start === undefined ? 0 : Math.floor((paused ?? performance.now()) - start);
    function animate() {
      if (ended || paused !== undefined) return;
      const at = elapsed();
      if (g.advance(at)) {
        ended = true;
        submit.current(log);
        return;
      }
      if (g.press && lift) {
        lift(g.press, (at - prev) / 1000);
        prev = at;
        hud.press(g.press);
      } else if (g.run && draw) {
        draw(g.run);
        hud.run(g.run);
      }
      frame = requestAnimationFrame(animate);
    }
    let drag: { id: number; x: number; y: number } | undefined;
    function press() {
      if (!g.press || ended || paused !== undefined || log.length >= 898) return;
      const at = elapsed();
      if (g.advance(at) || (g.press.phase !== 'ready' && g.press.phase !== 'lift')) return;
      start ??= performance.now();
      const tap = { x: 200, y: 500, at };
      log.push(tap);
      g.touch(tap);
    }
    function handle(e: PointerEvent) {
      if (g.press) {
        if (e.button === 0) press();
        return;
      }
      if (ended || paused !== undefined || log.length >= 898) return;
      const swipe = e.type !== 'pointerdown';
      if (swipe && drag?.id !== e.pointerId) return;
      const pos = treadmill.canvasPoint(el.getBoundingClientRect(), e.clientX, e.clientY);
      const x = Math.round(pos.x),
        y = Math.round(pos.y);
      if (x < 0 || x > 400 || y < 0 || y > 650) return;
      const at = elapsed();
      if (g.advance(at)) return;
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
    function pause(exit = false) {
      if (ended || paused !== undefined) return;
      paused = performance.now();
      drag = undefined;
      cancelAnimationFrame(frame);
      if (g.advance(elapsed())) {
        ended = true;
        submit.current(log);
        return;
      }
      show({ exit, reps: g.press?.reps ?? 0 });
    }
    function resume() {
      if (ended || paused === undefined) return;
      if (start !== undefined) start += performance.now() - paused;
      paused = undefined;
      show(undefined);
      animate();
    }
    function stop() {
      if (ended) return;
      ended = true;
      if (!g.press?.reps) {
        leave.current();
        return;
      }
      // Replay includes the lowering animation and any unfinished rep's timeout.
      // The server rejects a result before that duration has actually elapsed.
      const score = replayGym(attempt, log);
      const remaining = (score?.activeMs ?? 0) - elapsed();
      if (remaining <= 0) {
        submit.current(log);
        return;
      }
      setSaving(true);
      delay = window.setTimeout(() => submit.current(log), remaining);
    }
    actions.current = { pause, resume, stop };
    const hide = () => {
      if (document.hidden) pause();
    };
    const btn = button.current;
    function key(e: KeyboardEvent) {
      if (e.code !== 'Space' || paused !== undefined || ended || e.repeat || log.length >= 898)
        return;
      if (e.target instanceof HTMLButtonElement && e.target !== btn) return;
      if (g.press) {
        e.preventDefault();
        press();
        return;
      }
      const at = elapsed();
      if (g.advance(at) || g.run.drill !== 'jump') return;
      e.preventDefault();
      for (const p of treadmill.targets(g.run)) {
        const tap = { x: Math.round(p.x), y: Math.round(p.y), at };
        log.push(tap);
        g.touch(tap);
      }
    }
    const keyboardClick = (e: MouseEvent) => {
      if (e.detail === 0) press();
    };
    if (btn) {
      btn.onpointerdown = handle;
      btn.onclick = keyboardClick;
    } else {
      el.onpointerdown = el.onpointermove = handle;
      el.onpointerup = el.onpointercancel = release;
    }
    document.addEventListener('visibilitychange', hide);
    document.addEventListener('keydown', key);
    animate();
    return () => {
      ended = true;
      actions.current = undefined;
      clearTimeout(delay);
      cancelAnimationFrame(frame);
      if (btn) btn.onpointerdown = btn.onclick = null;
      el.onpointerdown = el.onpointermove = el.onpointerup = el.onpointercancel = null;
      document.removeEventListener('visibilitychange', hide);
      document.removeEventListener('keydown', key);
    };
  }, [attempt]);
  const config = attempt.config,
    lifting = config.exercise === 'barbell';
  const resume = () => actions.current?.resume(),
    stop = () => actions.current?.stop();
  const stopText = lifting ? 'Завершить' : 'К тренировке';
  return (
    <section
      ref={field}
      id="play"
      data-mode={lifting ? 'bar' : 'run'}
      data-game-interaction=""
      className="gym-playing"
    >
      <canvas
        aria-label={lifting ? 'Жим' : 'Беговая дорожка'}
        width={1000}
        height={1500}
        ref={canvas}
      />
      <header
        id="score"
        className="gym-scoreboard game-scoreboard-stack gym-menu"
        aria-label="Меню игры"
      >
        <div className="game-scoreboard game-scoreboard--stable-surface">
          <div className="game-scoreboard__row gym-score-row">
            <div className="game-scoreboard__metric">
              <span className="game-scoreboard__label">{lifting ? 'Жимы' : 'Дистанция'}</span>
              <strong className="game-scoreboard__value" id="counter" />
            </div>
            <div
              className="game-scoreboard__metric game-scoreboard__metric--timer"
              id="timer"
              role="timer"
            >
              <span className="game-scoreboard__label">{lifting ? 'На жим' : 'Время'}</span>
              <strong className="game-scoreboard__value" id="clock" />
            </div>
            <div className="game-scoreboard__metric">
              <span className="game-scoreboard__label">{lifting ? 'Вес' : 'Шаги'}</span>
              <strong className="game-scoreboard__value" id="combo" />
            </div>
          </div>
        </div>
        <div className="gym-notice-row">
          <button
            className="icon-btn"
            aria-label="Выйти из упражнения"
            onClick={() => actions.current?.pause(true)}
          >
            <LogOut size={18} />
          </button>
          <div
            id="notice"
            role="status"
            className="duel-fatigue-notice initial-training-feedback-notice--scoreboard fitted-scoreboard-notice gym-hint"
          >
            <span>
              <b id="callout" />
              <span id="tips" />
            </span>
          </div>
          <button
            className="icon-btn"
            aria-label="Пауза"
            onClick={() => actions.current?.pause(false)}
          >
            <Pause size={18} />
          </button>
        </div>
      </header>
      <section id="controls" className="mode-setup-card">
        {lifting ? (
          <div id="power">
            <div className="muscle-load">
              <span>Подъём</span>
              <span className="muscle-track" aria-hidden="true">
                <span id="muscleFill" />
              </span>
              <strong id="muscleValue" />
            </div>
            <button className="btn btn--cta" id="pull" ref={button} />
          </div>
        ) : (
          <div id="feet">
            <div id="breath">
              <span id="heart" />
              <span id="pulseTrack">
                <i />
              </span>
              <strong id="breathing" />
            </div>
          </div>
        )}
      </section>
      {dialog && (
        <GymDialog
          title={
            dialog.exit ? (lifting ? 'Завершить тренировку?' : 'Выйти из упражнения?') : 'Пауза'
          }
          close={resume}
          primary={saving ? 'Сохраняем результат…' : dialog.exit ? stopText : 'Продолжить'}
          confirm={dialog.exit ? stop : resume}
          secondary={dialog.exit ? 'Продолжить' : stopText}
          other={dialog.exit ? resume : stop}
          busy={saving}
        >
          {config.exercise === 'barbell' ? (
            <>
              <Pair label="Вес">{config.weight} кг</Pair>
              <Pair label="Жимы">
                {dialog.reps} из {config.goal}
              </Pair>
              <p className="modal-copy">При выходе засчитаем только полные жимы.</p>
            </>
          ) : (
            <p>
              {dialog.exit
                ? 'Забег не попадёт в историю. Очки, форма и усталость останутся прежними.'
                : 'Таймер остановлен. При выходе забег не засчитается.'}
            </p>
          )}
        </GymDialog>
      )}
    </section>
  );
}
