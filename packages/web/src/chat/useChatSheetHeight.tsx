import { useRef, useState } from 'react';
import './chat-sheet-handle.css';
import {
  readChatSheetHeight,
  saveChatSheetHeight,
  withChatSheetHeight,
  type ChatSheetHeight,
} from './chatSheetHeight.js';

export function useChatSheetHeight(owner?: string, initialHeight?: number) {
  const [selection, setSelection] = useState(() => readChatSheetHeight(owner, initialHeight));
  const current = useRef(selection);
  current.current = selection;
  const start = useRef<{
    id: number;
    y: number;
    height: number;
    viewport: number;
    moved: boolean;
  } | null>(null);
  const expanded = selection.height === 1;
  const choose = (next: ChatSheetHeight, persist = true) => {
    current.current = next;
    setSelection(next);
    if (persist) saveChatSheetHeight(owner, next);
  };
  const change = (height: number, persist = true) =>
    choose(withChatSheetHeight(current.current, height), persist);
  const grabber = (
    <div
      role="slider"
      tabIndex={0}
      className="chat-overlay__grabber"
      aria-label="Высота чата"
      aria-orientation="vertical"
      aria-valuemin={33}
      aria-valuemax={100}
      aria-valuenow={Math.round(selection.height * 100)}
      aria-valuetext={`${Math.round(selection.height * 100)}% экрана`}
      onKeyDown={(e) => {
        const heights: Record<string, number> = {
          ArrowUp: selection.height + 0.05,
          ArrowDown: selection.height - 0.05,
          Home: 1 / 3,
          End: 1,
        };
        const next = heights[e.key];
        if (next === undefined) return;
        e.preventDefault();
        change(next);
      }}
      onPointerDown={(e) => {
        if (e.button !== 0 || e.isPrimary === false || start.current) return;
        const dialog = e.currentTarget.closest('[role="dialog"]');
        const viewport =
          e.currentTarget.closest('[role="presentation"]')?.getBoundingClientRect().height ||
          window.innerHeight;
        start.current = {
          id: e.pointerId,
          y: e.clientY,
          height: dialog?.getBoundingClientRect().height || viewport * selection.height,
          viewport,
          moved: false,
        };
        e.currentTarget.setPointerCapture?.(e.pointerId);
      }}
      onPointerMove={(e) => {
        const d = start.current;
        if (!d || d.id !== e.pointerId) return;
        const dy = d.y - e.clientY;
        if (Math.abs(dy) > 2) d.moved = true;
        if (!d.moved) return;
        e.preventDefault();
        change((d.height + dy) / d.viewport, false);
      }}
      onPointerUp={(e) => {
        const d = start.current;
        if (!d || d.id !== e.pointerId) return;
        if (d.moved) saveChatSheetHeight(owner, current.current);
        start.current = null;
      }}
      onPointerCancel={() => {
        if (start.current?.moved) saveChatSheetHeight(owner, current.current);
        start.current = null;
      }}
      onLostPointerCapture={() => {
        if (start.current?.moved) saveChatSheetHeight(owner, current.current);
        start.current = null;
      }}
    >
      <span />
    </div>
  );
  return { selection, expanded, change, grabber };
}
