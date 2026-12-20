import { useEffect, useRef, type ReactNode, type PointerEvent } from 'react';

export function DurakHand({ children }: { children: ReactNode }) {
  const hand = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; x: number; y: number; left: number } | null>(null);
  const scrolling = useRef(false);

  useEffect(() => {
    const row = hand.current!;
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.shiftKey || event.deltaX || !event.deltaY) return;
      const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? row.clientWidth : 1;
      const before = row.scrollLeft;
      row.scrollLeft += event.deltaY * scale;
      if (row.scrollLeft !== before) event.preventDefault();
    };
    row.addEventListener('wheel', wheel, { passive: false });
    return () => row.removeEventListener('wheel', wheel);
  }, []);

  const pan = (event: PointerEvent<HTMLDivElement>) => {
    const start = drag.current;
    if (!start || start.id !== event.pointerId) return;
    const dx = start.x - event.clientX;
    if (!scrolling.current) {
      if (Math.abs(dx) < 8 || Math.abs(dx) <= Math.abs(start.y - event.clientY)) return;
      scrolling.current = true;
      if (event.type === 'pointermove') event.currentTarget.setPointerCapture?.(start.id);
    }
    event.currentTarget.scrollLeft = start.left + dx;
  };

  return (
    <div
      ref={hand}
      className="durak-hand"
      role="group"
      aria-label="Твои карты"
      onPointerDownCapture={(event) => {
        if (event.isPrimary === false) return;
        scrolling.current = false;
        drag.current = null;
        const row = event.currentTarget;
        if (event.pointerType !== 'mouse' || event.button !== 0 || row.scrollWidth <= row.clientWidth) return;
        drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, left: row.scrollLeft };
      }}
      onPointerMoveCapture={pan}
      onPointerUpCapture={(event) => {
        if (drag.current?.id !== event.pointerId) return;
        pan(event);
        drag.current = null;
        if (scrolling.current) event.stopPropagation();
      }}
      onPointerCancelCapture={() => { drag.current = null; }}
      onClickCapture={(event) => {
        if (scrolling.current && event.detail !== 0) {
          event.preventDefault();
          event.stopPropagation();
        }
      }}
    >
      {children}
    </div>
  );
}
