import { useEffect, useRef, useState, type RefObject } from 'react';
export function DartsAimControl({
  boardRef,
  disabled,
  throwAt,
}: {
  boardRef: RefObject<SVGSVGElement>;
  disabled: boolean;
  throwAt: (point: { x: number; y: number }) => void;
}) {
  const handle = useRef<HTMLDivElement>(null);
  const drag = useRef<{ direct: boolean; id: number; x: number; y: number; started: number } | null>(null);
  const base = useRef({ x: 0, y: 0 });
  const current = useRef({ x: 0, y: 0 });
  const [holding, setHolding] = useState(false);
  const [marker, setMarker] = useState<{ x: number; y: number } | null>(null);
  const cancelAim = () => {
    drag.current = null;
    setHolding(false);
    setMarker(null);
  };
  useEffect(() => {
    const hidden = () => { if (document.hidden) cancelAim(); };
    window.addEventListener('blur', cancelAim);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      window.removeEventListener('blur', cancelAim);
      document.removeEventListener('visibilitychange', hidden);
    };
  }, []);
  const update = () => {
    const d = drag.current;
    if (!d) return;
    const seconds = (performance.now() - d.started) / 1000;
    const p = {
      x: Math.max(
        -1.1,
        Math.min(
          1.1,
          base.current.x + Math.sin(seconds * 4.2) * 0.115 + Math.sin(seconds * 7.1 + 0.6) * 0.045,
        ),
      ),
      y: Math.max(
        -1.1,
        Math.min(
          1.1,
          base.current.y +
            Math.sin(seconds * 3.3 + 1) * 0.10 +
            Math.sin(seconds * 6.2 + 2.1) * 0.04,
        ),
      ),
    };
    current.current = p;
    const board = boardRef.current;
    const matrix = board?.getScreenCTM();
    if (board && matrix) {
      const point = board.createSVGPoint();
      point.x = 150 + p.x * 111;
      point.y = 150 + p.y * 111;
      const screen = point.matrixTransform(matrix);
      setMarker({ x: screen.x, y: screen.y });
    }
  };
  const aim = (event: PointerEvent) => {
    const d = drag.current;
    const matrix = boardRef.current?.getScreenCTM();
    if (!d || d.id !== event.pointerId || !matrix) return;
    const scale = Math.hypot(matrix.a, matrix.b);
    if (!scale) return;
    // The board uses a 300-unit viewBox with the scoring radius at 111 units.
    const x = d.direct ? event.clientX - matrix.e - 150 * scale : (event.clientX - d.x) * 2;
    const y = d.direct ? event.clientY - matrix.f - 150 * scale : (event.clientY - d.y) * 2;
    base.current = {
      x: Math.max(-1.05, Math.min(1.05, x / (111 * scale))),
      y: Math.max(-1.05, Math.min(1.05, y / (111 * scale))),
    };
    update();
  };
  const begin = (event: PointerEvent, direct: boolean) => {
    if (disabled || drag.current || !handle.current || event.button > 0) return;
    event.preventDefault();
    handle.current.setPointerCapture(event.pointerId);
    base.current = { x: 0, y: 0 };
    drag.current = {
      direct,
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      started: performance.now(),
    };
    setHolding(true);
    if (direct) aim(event);
    else update();
  };
  useEffect(() => {
    const board = boardRef.current;
    if (!board || disabled) return;
    const start = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return;
      const matrix = board.getScreenCTM();
      if (!matrix) return;
      const scale = Math.hypot(matrix.a, matrix.b);
      const x = event.clientX - matrix.e - 150 * scale;
      const y = event.clientY - matrix.f - 150 * scale;
      if (scale && Math.hypot(x, y) <= 140 * scale) begin(event, true);
    };
    board.addEventListener('pointerdown', start);
    return () => board.removeEventListener('pointerdown', start);
  }, [boardRef, disabled]);
  useEffect(() => {
    if (!holding) return;
    let frame = 0;
    const tick = () => {
      update();
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [holding]);
  useEffect(() => {
    if (disabled) {
      drag.current = null;
      setHolding(false);
      setMarker(null);
    }
  }, [disabled]);
  return (
    <>
      {marker && (
        <div
          aria-hidden="true"
          style={{
            position: 'fixed',
            left: marker.x,
            top: marker.y,
            transform: 'translate(-50%,-50%)',
            width: 18,
            height: 18,
            border: '1.5px solid #ffe7a2',
            borderRadius: '50%',
            boxShadow: '0 0 0 1px #33200d,0 0 10px #ffdb8c88',
            pointerEvents: 'none',
            zIndex: 5,
          }}
        >
          <span
            style={{
              position: 'absolute',
              left: 7,
              top: 7,
              width: 3,
              height: 3,
              background: '#fff5ce',
              borderRadius: '50%',
            }}
          />
        </div>
      )}
      <div
        ref={handle}
        role="button"
        aria-label="Зажми дротик, наведи и отпусти"
        aria-disabled={disabled}
        data-holding={holding}
        style={{
          position: 'absolute',
          bottom: 'var(--darts-rest-bottom, calc(env(safe-area-inset-bottom) + 14px))',
          left: '50%',
          transform: 'translateX(-50%)',
          width: 100,
          height: 110,
          touchAction: 'none',
          zIndex: 4,
          cursor: disabled ? 'default' : 'grab',
          borderRadius: 28,
          background: holding ? 'radial-gradient(ellipse,#f4cc6833,transparent 70%)' : 'none',
        }}
        onPointerDown={(e) => begin(e.nativeEvent, false)}
        onPointerMove={(e) => aim(e.nativeEvent)}
        onPointerUp={(e) => {
          if (drag.current?.id !== e.pointerId) return;
          const point = current.current;
          drag.current = null;
          setHolding(false);
          setMarker(null);
          if (!disabled) throwAt(point);
        }}
        onPointerCancel={cancelAim}
        onLostPointerCapture={cancelAim}
      />
    </>
  );
}
