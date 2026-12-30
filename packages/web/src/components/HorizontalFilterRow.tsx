import { useEffect, useRef, useState, type HTMLAttributes } from 'react';
import './HorizontalFilterRow.css';

/** Native touch scrolling, with wheel and mouse dragging on desktop. */
export function HorizontalFilterRow({ children, ...props }: HTMLAttributes<HTMLDivElement>): JSX.Element {
  const rowRef = useRef<HTMLDivElement>(null);
  const gesture = useRef<{ id: number; x: number; y: number; left: number; dragged: boolean } | null>(null);
  const suppressClick = useRef(false);
  const wheelRemainder = useRef(0);
  const [edges, setEdges] = useState({ left: false, right: false });
  const measure = (): void => {
    const row = rowRef.current;
    if (row) {
      const next = { left: row.scrollLeft > 1, right: row.scrollWidth - row.clientWidth - row.scrollLeft > 1 };
      setEdges(previous => previous.left === next.left && previous.right === next.right ? previous : next);
    }
  };

  useEffect(() => {
    const row = rowRef.current!;
    // Restoring snap on mouseup would undo small drags. Only restore it on touch/pen input.
    const wheel = (event: WheelEvent): void => {
      if (event.ctrlKey || event.metaKey || event.defaultPrevented || !event.cancelable) return;
      const max = row.scrollWidth - row.clientWidth;
      const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? row.clientWidth : 1;
      const delta = Math.abs(event.deltaX) >= Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
      if (max <= 0 || !delta) return;
      event.preventDefault();
      row.style.scrollSnapType = 'none';
      const left = Math.max(0, Math.min(max, row.scrollLeft + delta * scale + wheelRemainder.current));
      row.scrollLeft = left;
      // Some engines round scrollLeft to whole pixels.
      wheelRemainder.current = left - row.scrollLeft;
    };
    const move = (event: PointerEvent): void => {
      const active = gesture.current;
      if (!active || event.pointerId !== active.id) return;
      const dx = event.clientX - active.x;
      if (!active.dragged) {
        if (Math.abs(event.clientY - active.y) > Math.abs(dx) + 6) { gesture.current = null; return; }
        if (Math.abs(dx) < 6) return;
        active.dragged = true;
        suppressClick.current = true;
        row.style.scrollSnapType = 'none';
        row.classList.add('horizontal-filter-row--dragging');
        row.setPointerCapture?.(event.pointerId);
      }
      event.preventDefault();
      row.scrollLeft = Math.max(0, Math.min(row.scrollWidth - row.clientWidth, active.left - dx));
      measure();
    };
    const finish = (event: PointerEvent): void => {
      if (gesture.current?.id !== event.pointerId) return;
      gesture.current = null;
      row.classList.remove('horizontal-filter-row--dragging');
      if (row.hasPointerCapture?.(event.pointerId)) row.releasePointerCapture(event.pointerId);
      if (event.type === 'pointercancel') suppressClick.current = false;
      measure();
    };
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(row);
    for (const child of row.children) observer?.observe(child);
    row.addEventListener('wheel', wheel, { passive: false });
    window.addEventListener('resize', measure);
    document.addEventListener('pointermove', move, { passive: false });
    document.addEventListener('pointerup', finish);
    document.addEventListener('pointercancel', finish);
    return () => {
      observer?.disconnect();
      row.removeEventListener('wheel', wheel);
      window.removeEventListener('resize', measure);
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', finish);
      document.removeEventListener('pointercancel', finish);
    };
  }, []);
  useEffect(measure, [children]);

  return (
    <div className={`horizontal-filters${edges.left || edges.right ? ' horizontal-filters--overflow' : ''}`}>
      <div {...props} ref={rowRef} className={`horizontal-filters__row ${props.className ?? ''}`}
        onScroll={(event) => { measure(); props.onScroll?.(event); }}
        onPointerDown={(event) => {
          suppressClick.current = false;
          const row = rowRef.current!;
          wheelRemainder.current = 0;
          if (event.pointerType !== 'mouse') {
            row.style.scrollSnapType = props.style?.scrollSnapType ?? '';
          } else if (event.button === 0 && row.scrollWidth > row.clientWidth + 1) {
            gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY, left: row.scrollLeft, dragged: false };
          }
          props.onPointerDown?.(event);
        }}
        onClickCapture={(event) => {
          if (suppressClick.current && event.detail !== 0) { suppressClick.current = false; event.preventDefault(); event.stopPropagation(); return; }
          props.onClickCapture?.(event);
        }}>
        {children}
      </div>
    </div>
  );
}
