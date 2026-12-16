import { drawPiece } from '../newYear/snowmanGear';
import { createPortal } from 'react-dom';
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { impactShake } from '../newYear/impactShake';
import './city-celebration.css';

// Paint once per scatter. CSS moves the eight small canvases and gathers them again.
const snowParts = [
  ['base', 21, -48, -2, -135],
  ['middle', 16, 42, 0, 140],
  ['head', 14, 0, -12, 26],
  ['helmet', 14, -78, 2, -210],
  ['carrot', 7, 24, 8, 48],
  ['leftGlove', 7, -28, 8, -76],
  ['rightGlove', 7, 72, -6, 80],
  ['scarf', 6, 10, -32, 164],
] as const;
function paintPart(el: HTMLCanvasElement | null) {
  if (!el || !window.CanvasRenderingContext2D) return;
  const c = el.getContext('2d');
  if (!c) return;
  const [kind, radius] = snowParts[Number(el.dataset.index)]!;
  c.setTransform(2, 0, 0, 2, 0, 0);
  c.clearRect(0, 0, 96, 96);
  drawPiece(c, { kind, radius, x: 48, y: 48, angle: 0 });
}

// Foot positions on the ice, paths and pavement in the city panorama.
const spots = [
  [5.4, 60],
  [10.5, 58],
  [14, 55],
  [18, 72],
  [22.7, 70],
  [27.5, 73],
  [31.9, 74],
  [36.8, 74],
  [39.1, 72],
  [46.3, 64],
  [49.1, 74],
  [54, 73],
  [59.7, 68],
  [63, 74],
  [67.6, 73],
  [72.4, 51],
  [75.2, 74],
  [81, 73],
  [87.6, 74],
  [93.7, 65],
  [97.4, 71],
] as const;
type Spot = readonly [number, number];
type Guest = 'snowman' | 'maiden' | 'skater';

function sidewalkVisit(left: number): { guest: Guest; spot: Spot } {
  return { guest: 'skater', spot: [left - 2, 76] };
}
type Action = 'idle' | 'break' | 'scatter' | 'cast' | 'cheer';

function bounds(layer: HTMLElement) {
  const box = layer.getBoundingClientRect();
  const view = layer.closest('.district-viewport')?.getBoundingClientRect();
  if (!view || !box.width) return null;
  return {
    left: ((view.left - box.left) * 100) / box.width,
    right: ((view.right - box.left) * 100) / box.width,
  };
}

function SnowDust() {
  return createPortal(
    <div className="city-snow-dust" aria-hidden="true">
      {Array.from({ length: 36 }, (_, i) => (
        <i
          key={i}
          style={
            {
              left: ((i * 37.7) % 100) + '%',
              width: 2 + (i % 5) + 'px',
              animationDelay: ((i * 53) % 140) + 'ms',
              animationDuration: 570 + ((i * 71) % 320) + 'ms',
              '--fall': 7 + ((i * 7) % 14) + (i % 6) + 'dvh',
              '--drift': ((i * 17) % 43) - 21 + 'px',
            } as CSSProperties
          }
        />
      ))}
    </div>,
    document.body,
  );
}

function GuestVisit({ spot, guest, onLeave }: { spot: Spot; guest: Guest; onLeave: () => void }) {
  const skating = guest === 'skater';
  const movement = skating ? ' city-guest-skating' : guest === 'snowman' ? ' city-guest-local' : '';
  const [pileReady, setPileReady] = useState(false);
  const [action, setAction] = useState<Action>('idle');
  useEffect(() => {
    if (skating && action === 'idle') return;
    // Only the settled pile accepts another tap, before the reverse frames begin.
    const ready = action === 'break' ? window.setTimeout(() => setPileReady(true), 580) : undefined;
    const gathering =
      action === 'break' ? window.setTimeout(() => setPileReady(false), 2620) : undefined;
    const timer = window.setTimeout(
      action === 'break' || action === 'scatter' ? () => setAction('idle') : onLeave,
      { idle: 18000, break: 3200, scatter: 3200, cast: 6400, cheer: 2150 }[action],
    );
    return () => {
      window.clearTimeout(ready);
      window.clearTimeout(gathering);
      window.clearTimeout(timer);
    };
  }, [action, onLeave, skating]);
  const snow = guest !== 'maiden';
  return (
    <div
      className={'city-guest is-' + action + movement}
      style={{
        left: spot[0] + '%',
        top: spot[1] + '%',
        // Constant speed regardless of where the viewport was when the guest arrived.
        animationDuration: skating ? (102 - spot[0]) / 2.5 + 's' : undefined,
      }}
      onAnimationEnd={(event) => {
        if (skating && event.animationName === 'guest-skate') onLeave();
      }}
    >
      <button
        type="button"
        className={'city-guest-body city-guest-' + (snow ? 'snowman' : 'maiden')}
        aria-label={
          pileReady
            ? 'Разбросать части снеговика'
            : snow
              ? 'Рассыпать снеговика'
              : 'Попросить Снегурочку запустить снежинку'
        }
        disabled={action !== 'idle' && !pileReady}
        onClick={(event) => {
          if (snow) impactShake(event.currentTarget.closest('.district-world'), 'snowman');
          if (pileReady) {
            setPileReady(false);
            setAction('scatter');
          } else setAction(snow ? 'break' : 'cast');
        }}
      />
      {action === 'scatter' && (
        <div className="city-snow-parts" aria-hidden="true">
          {snowParts.map(([kind, , dx, dy, spin], i) => (
            <canvas
              key={kind}
              ref={paintPart}
              data-index={i}
              width={192}
              height={192}
              className="city-snow-piece"
              style={
                { '--dx': dx + '%', '--dy': dy + '%', '--spin': spin + 'deg' } as CSSProperties
              }
            />
          ))}
        </div>
      )}
      {(action === 'break' || action === 'scatter') &&
        !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches && (
          <SnowDust key={action} />
        )}
      {(action === 'cast' || action === 'cheer') && (
        <div className="city-guest-flight">
          {action === 'cast' && (
            <button
              type="button"
              className="city-guest-flake"
              aria-label="Поймать снежинку"
              onClick={() => setAction('cheer')}
            />
          )}
          {action === 'cheer' && (
            <div className="city-guest-burst" aria-hidden="true">
              {Array.from({ length: 16 }, (_, i) => (
                <i
                  key={i}
                  style={
                    {
                      '--angle': i * 22.5 + 'deg',
                      '--distance': (i % 2 ? 7 : 4) + 'dvh',
                    } as CSSProperties
                  }
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

type Salute = { x: number; count: number };
const interval = 0.56;
const showSeconds = (count: number) => (count - 1) * interval + 2.2;
function randomCount() {
  return 3 + 2 * Math.floor(Math.random() * 3);
}

function Fireworks({ x, count }: Salute) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current;
    const context = el?.getContext('2d');
    if (!context) return;
    const c = context;
    const colors = ['#ffc054', '#ff556b', '#65e8ff', '#c690ff'];
    const shots = Array.from({ length: count }, (_, index) => ({
      dx: [-45, 54, 0, -58, 31, -22, 56][index]!,
      delay: index * interval,
      y: 96 + Math.random() * 56,
      color: colors[Math.floor(Math.random() * colors.length)]!,
      sparks: Array.from({ length: 54 }, (_, i) => {
        const angle = i * 2.4,
          radius = 30 + Math.random() * 63;
        return {
          vx: Math.cos(angle) * radius,
          vy: Math.sin(angle) * radius,
          life: 0.8 + Math.random() * 0.6,
        };
      }),
    }));
    const start = performance.now();
    let frame = 0;
    function paint(now: number) {
      const seconds = (now - start) / 1000;
      c.clearRect(0, 0, 320, 320);
      for (const { dx, delay, y, color, sparks } of shots) {
        const t = seconds - delay - 0.68;
        if (t < -0.68 || t > 1.5) continue;
        c.save();
        c.translate(160 + dx, y);
        c.lineCap = 'round';
        c.shadowColor = color;
        c.shadowBlur = 4;
        c.lineWidth = 2;
        if (t < 0) {
          const h = (310 - y) * (-t / 0.68) ** 1.6;
          c.strokeStyle = '#fff2ae';
          c.beginPath();
          c.moveTo(0, h);
          c.lineTo(0, h + 14);
          c.stroke();
        } else {
          for (const { vx, vy, life } of sparks) {
            if (t >= life) continue;
            c.globalAlpha = Math.min(1, (life - t) * 2);
            c.strokeStyle = t < 0.12 ? '#fffbd9' : color;
            c.beginPath();
            for (const dt of [Math.max(0, t - 0.11), t]) {
              const travel = 1 - Math.exp(-3.1 * dt);
              c.lineTo(vx * travel, vy * travel + 36 * dt * dt);
            }
            c.stroke();
          }
        }
        c.restore();
      }
      if (seconds < showSeconds(count)) frame = requestAnimationFrame(paint);
    }
    frame = requestAnimationFrame(paint);
    return () => cancelAnimationFrame(frame);
  }, [count]);
  return (
    <canvas
      data-launches={count}
      aria-hidden="true"
      ref={canvas}
      width={320}
      height={320}
      className="city-fireworks"
      style={{ left: x + '%' }}
    />
  );
}

export function CityCelebration() {
  const layer = useRef<HTMLDivElement>(null);
  const hasVisited = useRef(false);
  const hasLaunched = useRef(false);
  const [visit, setVisit] = useState<{ guest: Guest; spot: Spot } | null>(null);
  const leave = useCallback(() => setVisit(null), []);
  const [show, setShow] = useState<Salute | null>(null);
  useEffect(() => {
    const root = layer.current;
    if (!root || visit) return;
    let timer: number;
    function arrive() {
      const view = bounds(root!);
      if (!view || document.hidden) {
        timer = window.setTimeout(arrive, 3000);
        return;
      }
      const visible = spots.filter(([x]) => x > view.left + 1.6 && x < view.right - 1.6);
      const spot = visible[Math.floor(Math.random() * visible.length)];
      if (!spot) {
        timer = window.setTimeout(arrive, 3000);
        return;
      }
      hasVisited.current = true;
      const roll = Math.random();
      if (
        roll >= 0.25 &&
        roll < 0.5 &&
        !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      )
        setVisit(sidewalkVisit(view.left));
      else setVisit({ guest: roll < 0.5 ? 'snowman' : 'maiden', spot });
    }
    const delay = hasVisited.current
      ? 30_000 + Math.random() * 60_000
      : 3500 + Math.random() * 7500;
    timer = window.setTimeout(arrive, delay);
    return () => window.clearTimeout(timer);
  }, [visit]);
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    let timer: number;
    function launch() {
      const view = layer.current && bounds(layer.current);
      if (show !== null) setShow(null);
      else if (view && !document.hidden) {
        hasLaunched.current = true;
        setShow({
          x: view.left + (0.2 + Math.random() * 0.6) * (view.right - view.left),
          count: randomCount(),
        });
      } else timer = window.setTimeout(launch, 4000);
    }
    timer = window.setTimeout(
      launch,
      show !== null
        ? showSeconds(show.count) * 1000
        : hasLaunched.current
          ? 40_000 + Math.random() * 80_000
          : 9000 + Math.random() * 24000,
    );
    return () => window.clearTimeout(timer);
  }, [show]);
  return (
    <div className="city-celebration" ref={layer}>
      {visit && <GuestVisit {...visit} onLeave={leave} />}
      {show !== null && <Fireworks {...show} />}
    </div>
  );
}
