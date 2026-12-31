import { WindowHandleHint } from '../components/WindowHandleHint.js';
import { isAppKeyboardOpen } from '../app/viewport.js';
import {rememberChatScreen} from './chatResume.js';
import {chatBackdropStyle} from '../components/chatBackdrop.js';
import { lazy, Suspense, useRef, useState, useEffect, type ReactNode } from 'react';
import { Routes, Route, Navigate, useLocation, useNavigate, type Location } from 'react-router-dom';
import { Expand, Minimize2, X } from 'lucide-react';
import { AccessibleModal } from '../components/AccessibleModal.js';
import { ChatOverlayContext } from './ChatOverlayContext.js';
import { useChatSheetHeight } from './useChatSheetHeight.js';
import './chat-overlay.css';
const ChatList = lazy(() =>
  import('./screens/ChatListScreen.js').then((m) => ({ default: m.ChatListScreen })),
);
const ChatRoom = lazy(() =>
  import('./screens/ChatRoomScreen.js').then((m) => ({ default: m.ChatRoomScreen })),
);
const ChatInfo = lazy(() =>
  import('./screens/ChatInfoScreen.js').then((m) => ({ default: m.ChatInfoScreen })),
);
const Comments = lazy(() =>
  import('./screens/ChannelPostCommentsScreen.js').then((m) => ({
    default: m.ChannelPostCommentsScreen,
  })),
);

/** Scope the background location to keep its route, game and scene alive. */
export function ChatOverlay({
  children,
  enabled = true,
  owner,
}: {
  children: ReactNode;
  enabled?: boolean;
  owner?: string | undefined;
}): JSX.Element {
  const location = useLocation(),
    navigate = useNavigate();
  const background = useRef<Location>({
    ...location,
    pathname: '/sections',
    search: '',
    hash: '',
    state: null,
    key: 'chat-background',
  });
  const booth = location.pathname === '/chat' &&
    ['chat', 'feed'].includes(new URLSearchParams(location.search).get('view') ?? '');
  const isChat = /^\/chat(?:\/|$)/.test(location.pathname) && !booth;
  const open = enabled && isChat;
  useEffect(() => {
    if (open && !new URLSearchParams(location.search).has('new'))
      rememberChatScreen(owner, location.pathname);
  }, [open, owner, location.pathname, location.search]);
  const backgroundIndex = useRef<number | null>(null);
  if (!isChat) {
    background.current = location;
    backgroundIndex.current =
      typeof window.history.state?.idx === 'number' ? window.history.state.idx : null;
  }
  const source = background.current;
  const close = () => {
    const index = window.history.state?.idx;
    if (
      backgroundIndex.current !== null &&
      typeof index === 'number' &&
      index > backgroundIndex.current
    )
      navigate(backgroundIndex.current - index);
    else
      navigate(source.pathname + source.search + source.hash, {
        replace: true,
        state: source.state,
      });
  };
  return (
    <ChatOverlayContext.Provider value={open}>
      <Routes location={open ? source : location}>
        <Route path="*" element={<>{children}</>} />
      </Routes>
      {open && (
        <ChatSheet key={owner} owner={owner} onClose={close}>
          <Suspense fallback={<p role="status">Загрузка чата…</p>}>
            <Routes>
              <Route path="/chat" element={<ChatList embedded />} />
              <Route path="/chat/new" element={<Navigate to="/chat?new=1" replace />} />
              <Route path="/chat/:chatId" element={<ChatRoom />} />
              <Route path="/chat/:chatId/info" element={<ChatInfo />} />
              <Route path="/chat/:chatId/posts/:postId/comments" element={<Comments />} />
            </Routes>
          </Suspense>
        </ChatSheet>
      )}
    </ChatOverlayContext.Provider>
  );
}
function ChatSheet({
  children,
  onClose,
  owner,
}: {
  children: ReactNode;
  onClose: () => void;
  owner?: string | undefined;
}): JSX.Element {
  const {selection,expanded,change,grabber}=useChatSheetHeight(owner);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const update = () =>
      setKeyboardOpen(
        isAppKeyboardOpen(),
      );
    update();
    window.visualViewport?.addEventListener('resize', update);
    return () => window.visualViewport?.removeEventListener('resize', update);
  }, []);
  return (
    <AccessibleModal
      title="Чат"
      ariaLabel="Чат"
      presentation="sheet"
      smoothSheet
      dragListener={false}
      onClose={onClose}
      initialFocusRef={closeButton}
      outsideCard={<WindowHandleHint owner={owner} kind="messages" anchorRef={closeButton} />}
      cardClassName={`sheet-card game-scoreboard game-scoreboard--stable-surface chat-overlay${expanded ? ' chat-overlay--expanded' : ''}`}
      cardStyle={{ height: `${Math.round((keyboardOpen ? 1 : selection.height) * 10000) / 100}%` }}
      backdropStyle={chatBackdropStyle}
      beforeHeader={grabber}
      headerAction={
        <div className="chat-overlay__controls">
          <button
            className="icon-btn"
            aria-label={expanded ? 'Свернуть чат' : 'Развернуть чат'}
            onClick={() => change(expanded ? selection.compactHeight : 1)}
          >
            {expanded ? <Minimize2 size={18} /> : <Expand size={18} />}
          </button>
          <button ref={closeButton} className="icon-btn" aria-label="Закрыть чат" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
      }
    >
      <div className="chat-overlay__body">{children}</div>
    </AccessibleModal>
  );
}
