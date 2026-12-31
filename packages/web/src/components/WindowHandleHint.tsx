import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import './guide-bubble.css';
import './window-handle-hint.css';

import {
  acknowledgeShortcutHint,
  hasAcknowledgedShortcutHint,
  shortcutHintAcknowledged,
  shortcutHintKey,
} from './shortcutHint.js';

const memorySeen = new Set<string>();
const copy = {
  shortcuts: {
    title: 'Игры и сообщения',
    text: 'Нажми на значок, чтобы открыть игры или сообщения. Плавающие кнопки можно перетащить в удобное место. Их положение сохранится.',
  },
  games: {
    title: 'Окно игр можно двигать',
    text: 'Потяни за полоску сверху, чтобы переместить окно. Положение сохранится.',
  },
  messages: {
    title: 'Размер сообщений можно менять',
    text: 'Потяни за полоску вверх или вниз, чтобы изменить высоту окна. Размер сохранится.',
  },
};
function hasSeen(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return memorySeen.has(key);
  }
}
function HandleHint({
  storageKey,
  kind,
  anchorRef,
}: {
  storageKey: string;
  kind: keyof typeof copy;
  anchorRef?: RefObject<HTMLElement | null> | undefined;
}): JSX.Element | null {
  const [visible, setVisible] = useState(
    () => !(kind === 'shortcuts' ? hasAcknowledgedShortcutHint(storageKey) : hasSeen(storageKey)),
  );
  const hintRef = useRef<HTMLElement>(null);
  const [position, setPosition] = useState({ left: 12, top: 12, tip: '', offset: 0 });
  useLayoutEffect(() => {
    if (!visible || !anchorRef?.current) return;
    const card =
      kind === 'shortcuts'
        ? anchorRef.current.closest('.app-shell')
        : anchorRef.current.closest('[role="dialog"]');
    if (!card) return;
    const shortcuts = kind === 'shortcuts';
    const targets = shortcuts
      ? [
          ...card.querySelectorAll(
            '.floating-games.floating-shortcut, .floating-chat.floating-shortcut',
          ),
        ]
      : [];
    const update = () => {
      if (!hintRef.current) return;
      const { width, height } = hintRef.current.getBoundingClientRect();
      const bounds = shortcuts
        ? card.getBoundingClientRect()
        : new DOMRect(0, 0, innerWidth, innerHeight);
      const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max));
      const fitY = (y: number) => clamp(y, bounds.top + 12, bounds.bottom - height - 12);
      const rects = targets.map((el) => el.getBoundingClientRect());
      const first = rects[0] ?? card.getBoundingClientRect();
      const second = rects[1] ?? first;
      const start = Math.min(first.left, second.left),
        end = Math.max(first.right, second.right);
      const upper = Math.min(first.top, second.top),
        lower = Math.max(first.bottom, second.bottom);
      const right = end + 16 + width <= bounds.right - 12;
      if (shortcuts && (right || start - 16 - width >= bounds.left + 12)) {
        const center = (upper + lower) / 2;
        const top = fitY(center - height / 2);
        setPosition({
          left: right ? end + 16 : start - width - 16,
          top,
          tip: right ? 'left' : 'right',
          offset: clamp(center - top, 26, height - 26),
        });
        return;
      }
      const handle = shortcuts
        ? first
        : (card
            .querySelector('.floating-games-window__handle span, .chat-overlay__grabber > span')
            ?.getBoundingClientRect() ?? first);
      const center = handle.left + handle.width / 2;
      const left = clamp(center - width / 2, bounds.left + 12, bounds.right - width - 12);
      const above = upper - bounds.top >= height + 28;
      const below = lower + height + 28 <= bounds.bottom;
      const top = fitY(above ? upper - height - 16 : below ? lower + 16 : handle.bottom + 16);
      setPosition({
        left,
        top,
        tip: above ? 'bottom' : 'top',
        offset: clamp(center - left, 26, width - 26),
      });
    };
    update();
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    resize?.observe(card);
    if (hintRef.current) resize?.observe(hintRef.current);
    const move = new MutationObserver(update);
    move.observe(card, { attributes: true, attributeFilter: ['style'] });
    for (const target of targets) {
      resize?.observe(target);
      move.observe(target, { attributes: true, attributeFilter: ['style'] });
    }
    window.addEventListener('resize', update);
    return () => {
      resize?.disconnect();
      move.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [visible, anchorRef, kind]);
  useEffect(() => {
    if (!visible) return;
    if (kind === 'shortcuts') {
      const onAcknowledged = (event: Event) => {
        if ((event as CustomEvent<string>).detail === storageKey) setVisible(false);
      };
      window.addEventListener(shortcutHintAcknowledged, onAcknowledged);
      return () => window.removeEventListener(shortcutHintAcknowledged, onAcknowledged);
    }
    memorySeen.add(storageKey);
    try {
      localStorage.setItem(storageKey, '1');
    } catch {
      /* Remember in memory when storage is unavailable. */
    }
  }, [kind, storageKey, visible]);
  if (!visible) return null;
  const content = copy[kind];
  const close = () => {
    if (kind === 'shortcuts') acknowledgeShortcutHint(storageKey);
    setVisible(false);
  };
  return (
    <aside
      ref={hintRef}
      data-kind={kind}
      data-tip={position.tip || undefined}
      style={
        {
          left: position.left,
          top: position.top,
          '--tip-offset': position.offset + 'px',
        } as CSSProperties
      }
      className="guide-bubble window-handle-hint"
      role="status"
      aria-live="polite"
      aria-label={
        kind === 'shortcuts'
          ? 'Подсказка: игры и сообщения'
          : kind === 'games'
            ? 'Подсказка: окно игр'
            : 'Подсказка: сообщения'
      }
    >
      <div className="guide-heading">
        <strong>{content.title}</strong>
        <button type="button" className="guide-close" aria-label="Скрыть подсказку" onClick={close}>
          <X size={18} aria-hidden="true" />
        </button>
      </div>
      <p>{content.text}</p>
      {kind === 'shortcuts' && (
        <div className="guide-buttons">
          <button type="button" onClick={close}>
            Понятно
          </button>
        </div>
      )}
    </aside>
  );
}
export function WindowHandleHint({
  owner,
  kind,
  anchorRef,
}: {
  owner?: string | undefined;
  kind: keyof typeof copy;
  anchorRef?: RefObject<HTMLElement | null> | undefined;
}): JSX.Element {
  const key =
    kind === 'shortcuts'
      ? shortcutHintKey(owner)
      : `window-handle-hint-v1:${owner ?? 'anonymous'}:${kind}`;
  return <HandleHint key={key} storageKey={key} kind={kind} anchorRef={anchorRef} />;
}

export function FloatingShortcutsHint({
  owner,
  visible,
}: {
  owner?: string | undefined;
  visible: boolean;
}): JSX.Element | null {
  const anchor = useRef<HTMLElement | null>(null);
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    if (!visible) {
      setReady(false);
      return;
    }
    const update = () => {
      const games = document.querySelector<HTMLElement>('.floating-games.floating-shortcut');
      const chat = document.querySelector('.floating-chat.floating-shortcut');
      anchor.current = games;
      setReady(Boolean(games && chat && !document.querySelector('.welcome-coach')));
    };
    update();
    const observer = new MutationObserver(update);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [visible]);
  return visible && ready
    ? createPortal(
        <div style={{ position: 'fixed', inset: 0, zIndex: 250, pointerEvents: 'none' }}>
          <WindowHandleHint owner={owner} kind="shortcuts" anchorRef={anchor} />
        </div>,
        document.body,
      )
    : null;
}
