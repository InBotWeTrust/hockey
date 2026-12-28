import {SectionLoading} from '../../components/SectionLoading.js';
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Plus, Search, X } from 'lucide-react';
import {
  fetchPushPreferences,
  updatePushPreferences,
  type PushPreferences,
} from '../../api/push.js';
import {
  fetchChatList,
  createGroupChat,
  pinChat,
  unpinChat,
  PinLimitError,
  PIN_LIMIT,
  type ChatDTO,
  type UserPickerItem,
  searchUsers,
} from '../api.js';
import { chatKeys } from '../../lib/queryKeys.js';
import { useChatStore } from '../chatStore.js';
import { useAuthStore } from '../../auth/authStore.js';
import { ChatListItem } from '../components/ChatListItem.js';
import { ChatListActionsMenu } from '../components/ChatListActionsMenu.js';
import { UserPickerModal } from '../components/UserPickerModal.js';
import { UserAvatar } from '../components/UserAvatar.js';
import { SearchResultsDropdown } from '../components/SearchResultsDropdown.js';
import { useDebouncedValue } from '../../lib/useDebouncedValue.js';
import {DistrictPageHeader} from '../../components/DistrictPageHeader.js';
import { AccessibleModal } from '../../components/AccessibleModal.js';
import { ChatSectionDock } from '../components/ChatSectionDock.js';
import { useFeedReadState } from '../../social/useFeedReadState.js';
import '../components/chat-section-dock.css';
import { SocialFeed } from '../../social/SocialFeed.js';

const PUSH_PREFERENCES_QUERY_KEY = ['push', 'preferences'] as const;
const CHAT_ROW_HEIGHT = 78;
const CHAT_LIST_OVERSCAN = 8;
const CHAT_VIRTUALIZATION_THRESHOLD = 60;

function useVisibleChatRange(
  count: number,
  container: RefObject<HTMLDivElement>,
): { start: number; end: number; ensureIndexVisible: (index: number) => void } {
  const [range, setRange] = useState({ start: 0, end: Math.min(count, CHAT_LIST_OVERSCAN * 2) });

  const setRangeIfChanged = useCallback((nextStart: number, nextEnd: number) => {
    setRange((current) =>
      current.start === nextStart && current.end === nextEnd
        ? current
        : { start: nextStart, end: nextEnd },
    );
  }, []);

  const update = useCallback(() => {
    const element = container.current;
    if (!element) return;
    const rect = element.getBoundingClientRect();
    const top = Math.max(0, -rect.top);
    const start = Math.max(0, Math.floor(top / CHAT_ROW_HEIGHT) - CHAT_LIST_OVERSCAN);
    const end = Math.min(
      count,
      Math.ceil((top + window.innerHeight) / CHAT_ROW_HEIGHT) + CHAT_LIST_OVERSCAN,
    );
    setRangeIfChanged(start, Math.max(start, end));
  }, [container, count, setRangeIfChanged]);

  useEffect(() => {
    if (count <= CHAT_VIRTUALIZATION_THRESHOLD) return;
    update();
    // `scroll` does not bubble. Capture sees both document scrolling and the
    // nested scroller used by the embedded chat sheet.
    document.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);
    return () => {
      document.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
    };
  }, [count, update]);

  const ensureIndexVisible = useCallback(
    (index: number) => {
      if (count <= CHAT_VIRTUALIZATION_THRESHOLD) return;
      const start = Math.max(0, Math.min(index - CHAT_LIST_OVERSCAN, count - CHAT_LIST_OVERSCAN * 2));
      const end = Math.min(count, Math.max(index + CHAT_LIST_OVERSCAN + 1, start + CHAT_LIST_OVERSCAN * 2));
      setRangeIfChanged(start, end);
    },
    [count, setRangeIfChanged],
  );

  if (count <= CHAT_VIRTUALIZATION_THRESHOLD) {
    return { start: 0, end: count, ensureIndexVisible };
  }
  if (range.start >= count || range.end === 0) {
    return { start: 0, end: CHAT_LIST_OVERSCAN * 2, ensureIndexVisible };
  }
  return { start: range.start, end: Math.min(count, range.end), ensureIndexVisible };
}

function chatHaystack(chat: ChatDTO): string {
  const parts: string[] = [];
  if (chat.type === 'direct' && chat.dmCounterpart) parts.push(chat.dmCounterpart.displayName);
  if (chat.name) parts.push(chat.name);
  if (chat.lastMessage && !chat.lastMessage.isDeleted) parts.push(chat.lastMessage.content);
  return parts.join(' ').toLowerCase();
}

export function ChatListScreen({embedded=false}:{embedded?:boolean}): JSX.Element {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const setActive = useChatStore((s) => s.setActive);
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin');
  const unreadByChat = useChatStore((s) => s.unreadByChat);
  const feedRead = useFeedReadState(!embedded);
  const activeTab = searchParams.get('view') === 'feed' ? 'feed' : 'chat';

  // Leaving any active chat as we land on the list.
  useEffect(() => {
    setActive(null);
  }, [setActive]);

  const { data, isLoading, isError, refetch } = useQuery<ChatDTO[]>({
    queryKey: chatKeys.list(),
    queryFn: fetchChatList,
    staleTime: 30_000,
  });

  const unreadCounts = {...Object.fromEntries((data ?? []).map(chat => [chat.id, chat.unreadCount])), ...unreadByChat};
  const chatUnread = Object.values(unreadCounts).reduce((sum, count) => sum + Math.max(0, count), 0);

  const { data: pushPreferences } = useQuery<PushPreferences>({
    queryKey: PUSH_PREFERENCES_QUERY_KEY,
    queryFn: fetchPushPreferences,
    staleTime: 60_000,
  });

  const [actionTarget, setActionTarget] = useState<{ chatId: string; anchorRect: DOMRect } | null>(
    null,
  );
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((label: string) => {
    setToast(label);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 2400);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Optimistic pin/unpin: rewrite the cached list on mutate, roll back on
  // server error. The server is the source of truth for the pinned_at value
  // — refetch on settled keeps client and server in sync.
  function patchPinned(chatId: string, pinnedAtIso: string | null): void {
    queryClient.setQueryData<ChatDTO[] | undefined>(chatKeys.list(), (old) => {
      if (!old) return old;
      return old.map((c) => (c.id === chatId ? { ...c, pinnedAt: pinnedAtIso } : c));
    });
  }

  const pinMut = useMutation<void, Error, string, { prev: ChatDTO[] | undefined }>({
    mutationFn: (chatId) => pinChat(chatId),
    onMutate: (chatId) => {
      const prev = queryClient.getQueryData<ChatDTO[]>(chatKeys.list());
      patchPinned(chatId, new Date().toISOString());
      return { prev };
    },
    onError: (err, _chatId, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(chatKeys.list(), ctx.prev);
      if (err instanceof PinLimitError) {
        showToast(`Можно закрепить не более ${PIN_LIMIT} чатов`);
      }
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: chatKeys.list() });
    },
  });

  const unpinMut = useMutation<void, Error, string, { prev: ChatDTO[] | undefined }>({
    mutationFn: (chatId) => unpinChat(chatId),
    onMutate: (chatId) => {
      const prev = queryClient.getQueryData<ChatDTO[]>(chatKeys.list());
      patchPinned(chatId, null);
      return { prev };
    },
    onError: (_err, _chatId, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(chatKeys.list(), ctx.prev);
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: chatKeys.list() });
    },
  });

  function patchGameNewsPreference(enabled: boolean): void {
    queryClient.setQueryData<PushPreferences | undefined>(PUSH_PREFERENCES_QUERY_KEY, (old) => {
      if (!old) return old;
      return { ...old, gameNews: enabled };
    });
  }

  const pushPreferenceMut = useMutation<
    PushPreferences,
    Error,
    boolean,
    { prev: PushPreferences | undefined }
  >({
    mutationFn: (enabled) => updatePushPreferences({ gameNews: enabled }),
    onMutate: async (enabled) => {
      await queryClient.cancelQueries({ queryKey: PUSH_PREFERENCES_QUERY_KEY });
      const prev = queryClient.getQueryData<PushPreferences>(PUSH_PREFERENCES_QUERY_KEY);
      patchGameNewsPreference(enabled);
      return { prev };
    },
    onError: (_err, _enabled, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(PUSH_PREFERENCES_QUERY_KEY, ctx.prev);
      showToast('Не удалось обновить уведомления');
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: PUSH_PREFERENCES_QUERY_KEY });
    },
  });

  const onRequestActions = useCallback((chatId: string, anchorRect: DOMRect) => {
    setActionTarget({ chatId, anchorRect });
  }, []);

  const targetChat = actionTarget ? data?.find((c) => c.id === actionTarget.chatId) : undefined;
  const targetIsPinned = targetChat?.pinnedAt !== null && targetChat !== undefined;
  const targetIsChannel = targetChat?.type === 'channel';
  const targetNotificationsMuted = targetIsChannel && pushPreferences?.gameNews === false;

  const onTogglePin = useCallback((): void => {
    if (!actionTarget || !targetChat) return;
    if (targetChat.pinnedAt !== null) {
      unpinMut.mutate(actionTarget.chatId);
    } else {
      pinMut.mutate(actionTarget.chatId);
    }
  }, [actionTarget, targetChat, pinMut, unpinMut]);

  const onToggleChannelNotifications = useCallback((): void => {
    if (!targetIsChannel) return;
    const currentEnabled = pushPreferences?.gameNews ?? true;
    pushPreferenceMut.mutate(!currentEnabled);
  }, [targetIsChannel, pushPreferences?.gameNews, pushPreferenceMut]);

  const [filter, setFilter] = useState('');
  const debouncedFilter = useDebouncedValue(filter, 300);
  const filteredChats = useMemo<ChatDTO[]>(() => {
    if (!data) return [];
    const q = filter.trim().toLowerCase();
    if (!q) return data;
    return data.filter((c) => chatHaystack(c).includes(q));
  }, [data, filter]);
  const dropdownOpen = filter.trim().length >= 2;
  const chatListRef = useRef<HTMLDivElement>(null);
  const { start: visibleStart, end: visibleEnd, ensureIndexVisible } = useVisibleChatRange(
    dropdownOpen || activeTab !== 'chat' ? 0 : filteredChats.length,
    chatListRef,
  );
  const virtual = filteredChats.length > CHAT_VIRTUALIZATION_THRESHOLD;
  const visibleChats = virtual ? filteredChats.slice(visibleStart, visibleEnd) : filteredChats;

  const pickerOpen = searchParams.get('new') === '1';
  const groupPickerOpen = searchParams.get('group') === '1';

  function openChat(chatId: string): void {
    navigate(`/chat/${chatId}`);
  }

  function openPicker(): void {
    if (isAdmin) {
      setSearchParams(embedded ? {group:'1'} : {view:'chat',group:'1'});
      return;
    }
    setSearchParams(embedded ? {new:'1'} : {view:'chat',new:'1'});
  }

  function closePicker(): void {
    setSearchParams(embedded ? {} : {view:'chat'});
  }

  return (
    <main
      className="screen chat-list-screen"
      style={{
        paddingBottom: 'calc(112px + var(--app-safe-bottom, 0px))',
      }}
    >
      {!embedded&&<DistrictPageHeader title={searchParams.get('view') === 'feed' ? 'Лента' : 'Чат'} showBack={false}/>}

      {searchParams.get('view')==='feed'?<div className="chat-feed-content"><SocialFeed/></div>:<><div
        className="chat-edge-top"
        style={{ paddingTop: 10 }}
      >
        <div
          className="chat-dock-header chat-dock-header--bare"
          style={{
            gap: 8,
          }}
        >
          <div
            className="glass-dock-field chat-list-search-field"
            style={{
              flex: 1,
            }}
          >
            <Search size={14} color="var(--muted)" aria-hidden />
            <input
              type="search"
              className="chat-list-search-input"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Поиск чатов"
              aria-label="Поиск чатов"
              style={{
                flex: 1,
                border: 'none',
                outline: 'none',
                background: 'transparent',
                fontSize: 14,
                color: 'var(--ink)',
                fontFamily: 'inherit',
              }}
            />
          </div>
          <button
            type="button"
            className="icon-btn icon-btn--dark chat-new-dialog-button"
            aria-label={isAdmin ? 'Новый групповой чат' : 'Новый диалог'}
            onClick={openPicker}
            style={{
              width: 40,
              height: 40,
              minWidth: 40,
              minHeight: 40,
              borderRadius: 999,
              padding: 0,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <Plus size={16} />
          </button>
        </div>
      </div>

      {dropdownOpen && <SearchResultsDropdown query={debouncedFilter} chatHits={filteredChats} />}

      {!dropdownOpen && isLoading && (
        <SectionLoading />
      )}

      {!dropdownOpen && isError && (
        <div className="chat-list-error" role="alert">
          <div className="chat-list-error__copy">Не удалось загрузить чаты</div>
          <button type="button" className="btn btn--ghost" onClick={() => void refetch()}>
            Повторить
          </button>
        </div>
      )}

      {!dropdownOpen && !isLoading && !isError && (data?.length ?? 0) === 0 && (
        <div style={{ padding: 24, textAlign: 'center', color: 'var(--muted)', fontSize: 13 }}>
          Здесь пока пусто. Начните диалог через «+».
        </div>
      )}

      {!dropdownOpen && (
        <div
          ref={chatListRef}
          data-chat-list
          onFocus={virtual ? (event) => {
            const row = event.target.closest('button');
            if (!row || row.parentElement !== event.currentTarget) return;
            const offset = Array.prototype.indexOf.call(event.currentTarget.children, row);
            if (offset >= 0) ensureIndexVisible(visibleStart + offset);
          } : undefined}
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
            padding: virtual
              ? `${4 + visibleStart * CHAT_ROW_HEIGHT}px 14px ${14 + (filteredChats.length - visibleEnd) * CHAT_ROW_HEIGHT}px`
              : '4px 14px 14px',
          }}
        >
          {visibleChats.map((chat) => (
            <ChatListItem
              key={chat.id}
              chat={chat}
              onOpen={openChat}
              onRequestActions={onRequestActions}
              notificationsMuted={chat.type === 'channel' && pushPreferences?.gameNews === false}
            />
          ))}
        </div>
      )}

      <ChatListActionsMenu
        open={actionTarget !== null}
        anchorRect={actionTarget?.anchorRect ?? null}
        isPinned={targetIsPinned}
        showPinAction={targetChat !== undefined && targetChat.type !== 'channel'}
        showNotificationAction={targetIsChannel}
        notificationsMuted={targetNotificationsMuted}
        notificationPending={pushPreferenceMut.isPending}
        onTogglePin={onTogglePin}
        onToggleNotifications={onToggleChannelNotifications}
        onClose={() => setActionTarget(null)}
      />

      {toast !== null && (
        <div
          role="status"
          aria-live="polite"
          className="glass-dark"
          style={{
            position: 'fixed',
            left: '50%',
            bottom: `calc(112px + var(--app-safe-bottom, 0px))`,
            transform: 'translateX(-50%)',
            padding: '10px 16px',
            borderRadius: 999,
            fontSize: 13,
            color: '#ffffff',
            zIndex: 900,
            pointerEvents: 'none',
            // Single-line toast — keeps the pill shape readable. Cap at the
            // viewport width so a longer message gets ellipsized rather than
            // overflowing horizontally.
            whiteSpace: 'nowrap',
            maxWidth: 'calc(100vw - 32px)',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {toast}
        </div>
      )}

      <UserPickerModal
        open={pickerOpen}
        onClose={closePicker}
        onPicked={(chatId) => {
          closePicker();
          navigate(`/chat/${chatId}`);
        }}
      />
      <GroupChatCreateModal
        open={groupPickerOpen}
        onClose={closePicker}
        onCreated={(chatId) => {
          closePicker();
          navigate(`/chat/${chatId}`);
        }}
      />
      </>}
      {!embedded&&<ChatSectionDock active={activeTab} chatUnread={chatUnread} feedUnread={feedRead.status.data?.unreadCount ?? 0} onChange={tab => setSearchParams({view:tab})}/>}
    </main>
  );
}

interface GroupChatCreateModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: (chatId: string) => void;
}

function GroupChatCreateModal({
  open,
  onClose,
  onCreated,
}: GroupChatCreateModalProps): JSX.Element | null {
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [raw, setRaw] = useState('');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<UserPickerItem[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => setQuery(raw.trim()), 300);
    return () => window.clearTimeout(t);
  }, [raw, open]);

  useEffect(() => {
    if (!open) {
      setName('');
      setRaw('');
      setQuery('');
      setSelected([]);
      setError(null);
    }
  }, [open]);

  const users = useQuery<UserPickerItem[]>({
    queryKey: chatKeys.users(query),
    queryFn: () => searchUsers(query),
    enabled: open && query.length >= 1,
    staleTime: 60_000,
  });

  const createMut = useMutation({
    mutationFn: () =>
      createGroupChat({
        name: name.trim(),
        memberUserIds: selected.map((user) => user.userId),
      }),
    onSuccess: async ({ chatId }) => {
      await queryClient.invalidateQueries({ queryKey: chatKeys.list() });
      onCreated(chatId);
    },
    onError: () => setError('Не удалось создать чат'),
  });

  if (!open) return null;

  const selectedIds = new Set(selected.map((user) => user.userId));
  const canCreate = name.trim().length > 0 && selected.length > 0 && !createMut.isPending;

  function toggleUser(user: UserPickerItem): void {
    setSelected((current) =>
      current.some((item) => item.userId === user.userId)
        ? current.filter((item) => item.userId !== user.userId)
        : [...current, user],
    );
  }

  return (
    <AccessibleModal
      title="Групповой чат"
      copy="Создать чат и добавить игроков."
      onRequestClose={onClose}
      closeBlocked={createMut.isPending}
      backdropStyle={{ alignItems: 'flex-start', paddingTop: 'calc(48px + var(--app-safe-top))' }}
      cardStyle={{ width: 'min(420px, calc(100vw - 28px))' }}
      headerAction={
        <button
          type="button"
          className="icon-btn"
          aria-label="Закрыть"
          disabled={createMut.isPending}
          onClick={onClose}
        >
          <X size={15} />
        </button>
      }
    >
      <div style={{ display: 'grid', gap: 16 }}>
        <input
          className="chat-create-field"
          value={name}
          onChange={(event) => setName(event.target.value)}
          aria-label="Название группового чата"
          placeholder="Название чата"
          maxLength={80}
        />

        <div style={{ display: 'grid', gap: 10 }}>
          <div className="chat-create-search">
            <Search size={14} color="var(--muted)" />
            <input
              className="chat-create-field chat-create-field--bare"
              value={raw}
              onChange={(event) => setRaw(event.target.value)}
              aria-label="Поиск участников"
              placeholder="Найти игрока"
            />
          </div>

          {selected.length > 0 && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {selected.map((user) => (
                <button
                  key={user.userId}
                  type="button"
                  className="pill"
                  onClick={() => toggleUser(user)}
                  style={{ border: 'none', cursor: 'pointer' }}
                >
                  {user.displayName} ×
                </button>
              ))}
            </div>
          )}
        </div>

        <div style={{ maxHeight: 220, overflowY: 'auto', display: 'grid', gap: 8 }}>
          {query.length > 0 && users.isFetching && (
            <div style={{ color: 'var(--muted)', fontSize: 12 }}>Поиск...</div>
          )}
          {(users.data ?? []).map((user) => {
            const picked = selectedIds.has(user.userId);
            return (
              <button
                key={user.userId}
                type="button"
                className={picked ? 'glass-dark' : 'glass'}
                onClick={() => toggleUser(user)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '9px 12px',
                  borderRadius: 16,
                  color: picked ? '#ffffff' : 'var(--ink)',
                  textAlign: 'left',
                  cursor: 'pointer',
                }}
              >
                <UserAvatar
                  avatarUrl={user.avatarUrl}
                  name={user.displayName}
                  size={32}
                  fontSize={13}
                />
                <span style={{ flex: 1, fontSize: 14, fontWeight: 800 }}>{user.displayName}</span>
                <span style={{ fontSize: 12, color: picked ? '#ffffff' : 'var(--muted)' }}>
                  {picked ? 'Добавлен' : 'Добавить'}
                </span>
              </button>
            );
          })}
        </div>

        {error && <div style={{ color: 'var(--red-deep)', fontSize: 12 }}>{error}</div>}

        <button
          type="button"
          className="modal-primary btn--cta"
          disabled={!canCreate}
          onClick={() => createMut.mutate()}
        >
          Создать чат
        </button>
      </div>
    </AccessibleModal>
  );
}
