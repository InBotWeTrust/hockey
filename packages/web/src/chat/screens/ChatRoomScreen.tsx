import { InviteComparison } from '../../components/duel/InviteComparison.js';
import { useDuelInviteMatch, isDuelInviteMissing } from '../useDuelInviteMatch.js';
import { scheduleChatRefresh } from '../chatRefresh.js';
import {useAmateurAccess} from '../../amateur/useAmateurAccess.js';
import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  useCallback,
  useRef,
} from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowDown, FileText, ListChecks, X } from 'lucide-react';
import {
  clearChannelPollVote,
  deleteChannelPost,
  deleteMessage,
  fetchChatList,
  fetchMessages,
  markChatAsRead,
  sendMessage,
  uploadChatAttachment,
  updateChannelPost,
  updateMessage,
  addReaction,
  removeReaction,
  voteChannelPoll,
  type ChatDTO,
  type ChatAttachmentDTO,
  type ChatMessageDTO,
  type AmateurDuelInviteMessageMetadata,
  type UserPickerItem,
} from '../api.js';
import { ordinaryDuelLockCopy, type GameplayLockDTO } from '../../api/gameplayLock.js';
import { ApiError } from '../../api/apiFetch.js';
import {
  amateurAccessDetailsFromError,
  guardAmateurMutation,
} from '../../amateur/amateurAccess.js';
import { useGameplayLockRefresh } from '../../hooks/useGameplayLockRefresh.js';
import {
  acceptAmateurDuel,
  declineAmateurDuel,
  fetchAmateurMatches,
  type AmateurDuelMatch,
} from '../../api/amateurDuel.js';
import { chatKeys } from '../../lib/queryKeys.js';
import { useChatStore } from '../chatStore.js';
import { useAuthStore } from '../../auth/authStore.js';
import { SharePicker, canForward, shareLink, tableId } from '../components/SharePicker.js';
import { copyText } from '../../platform/clipboard.js';
import { ChatBubble } from '../components/ChatBubble.js';
import { ChatInput } from '../components/ChatInput.js';
import { ChatRoomHeader } from '../components/ChatRoomHeader.js';
import { ChatRoomSearchBar } from '../components/ChatRoomSearchBar.js';
import { MessageActionsMenu } from '../components/MessageActionsMenu.js';
import { ReactionPicker } from '../components/ReactionPicker.js';
import { UserProfileSheet } from '../components/UserProfileSheet.js';
import { ChannelPostCard } from '../components/ChannelPostCard.js';
import { ChannelPostEditorSheet } from '../components/ChannelPostEditorSheet.js';
import { ChannelPollComposerSheet } from '../components/ChannelPollComposerSheet.js';
import { formatLastSeen } from '../lastSeen.js';
import { switchMyReactionTo, removeMyReaction } from '../reactionsState.js';
import { chatAvatarUrl, OFFICIAL_ACCOUNT_AVATAR_URL } from '../chatAvatar.js';
import { AccessibleModal } from '../../components/AccessibleModal.js';

const PAGE_SIZE = 50;
const VOICE_MAX_DURATION_MS = 120_000;
const VOICE_FILE_NAME = 'voice-message.webm';
const DUEL_INVITE_MATCHES_REFETCH_INTERVAL = import.meta.env.MODE === 'test' ? false : 5000;
const MESSAGE_FLASH_MS = 1200;

function scrollToAndFlashMessage(messageId: string, onDone?: () => void): number | null {
  const node = document.querySelector<HTMLElement>(`[data-message-id="${messageId}"]`);
  if (!node) return null;
  node.scrollIntoView({ block: 'center' });
  node.classList.remove('chat-bubble--flash');
  void node.offsetWidth;
  node.classList.add('chat-bubble--flash');
  return window.setTimeout(() => {
    node.classList.remove('chat-bubble--flash');
    onDone?.();
  }, MESSAGE_FLASH_MS);
}

function formatMemberCount(n: number): string {
  // Russian plural rules for "участник".
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return `${n} участник`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${n} участника`;
  return `${n} участников`;
}

function formatSubscriberCount(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return `${n} подписчик`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${n} подписчика`;
  return `${n} подписчиков`;
}

interface InfinitePages {
  pages: ChatMessageDTO[][];
  pageParams: unknown[];
}

interface ActionTarget {
  message: ChatMessageDTO;
  anchorRect: DOMRect;
}

interface PendingAttachment {
  token: number;
  fileName: string;
  previewUrl: string | null;
  previewKind: 'image' | 'file';
  media: ChatAttachmentDTO | null;
  isUploading: boolean;
}

type DuelInviteResolution = 'accepted' | 'completed' | 'declined' | 'unavailable';
type VoiceRecordingState = 'idle' | 'recording' | 'uploading';

function createAttachmentPreviewUrl(file: File): string | null {
  if (!file.type.startsWith('image/')) return null;
  if (typeof URL.createObjectURL !== 'function') return null;
  return URL.createObjectURL(file);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function parseDuelInviteMetadata(
  metadata: ChatMessageDTO['metadata'],
): AmateurDuelInviteMessageMetadata | null {
  if (!isRecord(metadata) || metadata.type !== 'amateur_duel_invite') return null;
  const strings = [
    metadata.matchId,
    metadata.templateTitle,
    metadata.challengerName,
    metadata.startsAt,
    metadata.endsAt,
  ];
  const numbers = [
    metadata.totalPeriods,
    metadata.shotsPerPeriod,
    metadata.periodDurationMs,
    metadata.breakDurationMs,
  ];
  if (!strings.every((value) => typeof value === 'string' && value.length > 0)) return null;
  if (!numbers.every((value) => typeof value === 'number' && Number.isFinite(value))) return null;
  return metadata as AmateurDuelInviteMessageMetadata;
}

function preferredVoiceMimeType(): string {
  if (
    typeof MediaRecorder !== 'undefined' &&
    MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
  ) {
    return 'audio/webm;codecs=opus';
  }
  if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('audio/webm')) {
    return 'audio/webm';
  }
  return '';
}

function formatInviteTtl(ms: number): string {
  const totalMinutes = Math.max(1, Math.round(ms / 60_000));
  if (totalMinutes < 60) return `${totalMinutes} мин`;
  const hours = Math.round(totalMinutes / 60);
  return `${hours} ч`;
}

function formatInviteReplyWindow(invite: AmateurDuelInviteMessageMetadata): string {
  const startsAt = Date.parse(invite.startsAt);
  const endsAt = Date.parse(invite.endsAt);
  const ttlMs = Number.isFinite(startsAt) && Number.isFinite(endsAt) ? endsAt - startsAt : 0;
  return formatInviteTtl(ttlMs > 0 ? ttlMs : 30 * 60_000);
}

function duelInviteExternalResolution(
  match: AmateurDuelMatch | undefined,
): DuelInviteResolution | undefined {
  if (!match) return undefined;
  if (match.status === 'settled') return 'completed';
  if (match.status === 'ready_check' || match.status === 'active') {
    return 'accepted';
  }
  if (match.status === 'cancelled' || match.status === 'expired') return 'unavailable';
  if (match.me.state !== 'invited') return 'accepted';
  return undefined;
}

function resolveDuelInvite(
  invite: AmateurDuelInviteMessageMetadata,
  match: AmateurDuelMatch | undefined,
  now = Date.now(),
): DuelInviteResolution | undefined {
  const externalResolution = duelInviteExternalResolution(match);
  if (externalResolution !== undefined) return externalResolution;
  const replyDeadline = Date.parse(invite.endsAt);
  return Number.isFinite(replyDeadline) && replyDeadline <= now ? 'unavailable' : undefined;
}

function isSameLocalDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function formatMessageDayLabel(iso: string): string {
  const date = new Date(iso);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (isSameLocalDay(date, today)) return 'Сегодня';
  if (isSameLocalDay(date, yesterday)) return 'Вчера';
  return date.toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'long',
    ...(date.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}),
  });
}

function messageDayKey(iso: string): string {
  const date = new Date(iso);
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

function DateSeparator({ label }: { label: string }): JSX.Element {
  return (
    <div
      style={{
        display: 'flex',
        justifyContent: 'center',
        margin: '10px 0',
        pointerEvents: 'none',
      }}
    >
      <span
        className="glass"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          minHeight: 28,
          padding: '6px 14px',
          borderRadius: 999,
          color: 'var(--muted)',
          fontSize: 12,
          lineHeight: 1,
          fontWeight: 900,
          letterSpacing: 0,
        }}
      >
        {label}
      </span>
    </div>
  );
}

function DuelInviteMetric({ label, value }: { label: string; value: string }): JSX.Element {
  return (
    <div
      style={{
        minWidth: 0,
        padding: '7px 8px',
        borderRadius: 12,
        background: 'var(--liquid-inset-bg)',
        border: '1px solid rgba(148, 163, 184, 0.28)',
      }}
    >
      <div
        style={{
          color: 'var(--liquid-muted)',
          fontSize: 9,
          fontWeight: 900,
          letterSpacing: 0,
          textTransform: 'uppercase',
        }}
      >
        {label}
      </div>
      <div style={{ color: 'var(--ink)', fontSize: 13, fontWeight: 900 }}>{value}</div>
    </div>
  );
}

function DuelInviteActions({
  chatId,
  invite,
  resolution,
  pending,
  lock,
  onAccept,
  onDecline,
}: {
  chatId: string;
  invite: AmateurDuelInviteMessageMetadata;
  resolution: DuelInviteResolution | undefined;
  pending: boolean;
  lock: GameplayLockDTO | null | undefined;
  onAccept: () => void;
  onDecline: () => void;
}): JSX.Element {
  const matchQuery = useDuelInviteMatch(invite.matchId, chatId, resolution === undefined);
  const effectiveResolution =
    resolution ??
    (isDuelInviteMissing(matchQuery.error)
      ? 'unavailable'
      : resolveDuelInvite(invite, matchQuery.data?.match));
  const checking = resolution === undefined && (matchQuery.isFetching || !matchQuery.data);
  const status =
    effectiveResolution === 'accepted'
      ? 'Дуэль принята'
      : effectiveResolution === 'completed'
        ? 'Дуэль завершена'
        : effectiveResolution === 'declined'
          ? 'Вы отклонили'
          : effectiveResolution === 'unavailable'
            ? 'Вызов уже недоступен'
            : null;

  const replyActions = (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
      <button
        type="button"
        className="btn"
        disabled={pending || checking || lock?.blocked === true}
        onClick={onAccept}
        style={{
          minHeight: 36,
          padding: '8px 10px',
          fontSize: 12,
          color: '#fff',
          background: 'linear-gradient(180deg, rgba(34, 197, 94, 0.84), rgba(21, 128, 61, 0.88))',
          border: '1px solid rgba(22, 101, 52, 0.38)',
          boxShadow: '0 8px 16px rgba(22, 101, 52, 0.16)',
        }}
      >
        Принять
      </button>
      <button
        type="button"
        className="btn"
        disabled={pending || checking}
        onClick={onDecline}
        style={{
          minHeight: 36,
          padding: '8px 10px',
          fontSize: 12,
          color: '#fff',
          background: 'linear-gradient(180deg, rgba(244, 63, 94, 0.82), rgba(190, 18, 60, 0.88))',
          border: '1px solid rgba(159, 18, 57, 0.38)',
          boxShadow: '0 8px 16px rgba(159, 18, 57, 0.15)',
        }}
      >
        Отклонить
      </button>
    </div>
  );
  return (
    <div
      onPointerDown={(event) => event.stopPropagation()}
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        paddingTop: 8,
        borderTop: '1px solid rgba(148, 163, 184, 0.24)',
      }}
    >
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
        <DuelInviteMetric
          label="Формат"
          value={`${invite.totalPeriods}×${invite.shotsPerPeriod}`}
        />
        <DuelInviteMetric label="Ответить" value={formatInviteReplyWindow(invite)} />
      </div>
      {!status && matchQuery.data?.match.opponent && (
        <InviteComparison key={invite.matchId} opponentId={matchQuery.data.match.opponent.user_id} match={matchQuery.data.match} actions={replyActions} />
      )}
      {lock?.blocked && !status && (
        <p className="modal-copy" style={{ margin: 0 }}>
          {ordinaryDuelLockCopy(lock)}
        </p>
      )}
      {status ? (
        <div
          style={{
            padding: '8px 10px',
            borderRadius: 999,
            background: 'var(--liquid-inset-bg)',
            color: 'var(--ink)',
            fontSize: 12,
            fontWeight: 900,
            textAlign: 'center',
          }}
        >
          {status}
        </div>
      ) : (
        replyActions
      )}
    </div>
  );
}

export function ChatRoomScreen(): JSX.Element {
  const params = useParams<{ chatId: string }>();
  const chatId = params.chatId ?? '';
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const goto = searchParams.get('goto');
  const me = useAuthStore((s) => s.user);
  const meId = me?.id ?? null;
  const amateurAccess = useAmateurAccess();
  const isAdmin = me?.role === 'admin';
  const setActive = useChatStore((s) => s.setActive);
  const resetUnread = useChatStore((s) => s.resetUnread);

  const [replyTo, setReplyTo] = useState<ChatMessageDTO | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [actionTarget, setActionTarget] = useState<ActionTarget | null>(null);
  const [pickerTarget, setPickerTarget] = useState<{
    messageId: string;
    anchorRect: DOMRect;
  } | null>(null);
  const [previewSender, setPreviewSender] = useState<UserPickerItem | null>(null);
  const [forward, setForward] = useState<ChatMessageDTO | null>(null);
  const [editingMessage, setEditingMessage] = useState<ChatMessageDTO | null>(null);
  const [editingPost, setEditingPost] = useState<ChatMessageDTO | null>(null);
  const [pollComposerOpen, setPollComposerOpen] = useState(false);
  const [gotoError, setGotoError] = useState<string | null>(null);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [pendingAttachment, setPendingAttachment] = useState<PendingAttachment | null>(null);
  const [imageViewer, setImageViewer] = useState<ChatAttachmentDTO | null>(null);
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);
  const [duelInviteResolutionByMatch, setDuelInviteResolutionByMatch] = useState<
    Record<string, DuelInviteResolution>
  >({});
  const gotoRef = useRef<string | null>(null);
  const messagesListRef = useRef<HTMLDivElement | null>(null);
  const imageAttachmentInputRef = useRef<HTMLInputElement | null>(null);
  const fileAttachmentInputRef = useRef<HTMLInputElement | null>(null);
  const attachmentUploadTokenRef = useRef(0);
  const voiceRecorderRef = useRef<MediaRecorder | null>(null);
  const voiceStreamRef = useRef<MediaStream | null>(null);
  const voiceChunksRef = useRef<Blob[]>([]);
  const voiceTimeoutRef = useRef<number | null>(null);
  const voiceCancelRef = useRef(false);
  const latestGotoRef = useRef<string | null>(goto);
  const emptyUnreadRefetchChatIdRef = useRef<string | null>(null);
  const [voiceState, setVoiceState] = useState<VoiceRecordingState>('idle');
  latestGotoRef.current = goto;
  // Auto-follow only when the user is already near the bottom; pagination
  // (loading older messages) keeps the viewport stable instead of jumping.
  const isNearBottomRef = useRef(true);
  const lastReadSentRef = useRef<string | null>(null);
  const [readViewportRevision,setReadViewportRevision] = useState(0);
  const forceInitialBottomRef = useRef(true);

  // Lazy-fetch the chat list when entering by direct URL: without this the
  // header would render the "Чат" fallback until the user visits /chat.
  // Reuses the same key as ChatListScreen, so the cache stays consistent.
  const chatListQuery = useQuery<ChatDTO[]>({
    queryKey: chatKeys.list(),
    queryFn: fetchChatList,
    staleTime: 30_000,
  });
  const duelMatchesQuery = useQuery({
    queryKey: ['amateur-duel', 'matches'],
    queryFn: fetchAmateurMatches,
    refetchInterval: DUEL_INVITE_MATCHES_REFETCH_INTERVAL,
    staleTime: 2000,
  });
  const duelInviteMatchById = useMemo(() => {
    const map = new Map<string, AmateurDuelMatch>();
    for (const match of duelMatchesQuery.data?.matches ?? []) {
      map.set(match.id, match);
    }
    return map;
  }, [duelMatchesQuery.data?.matches]);
  useGameplayLockRefresh(duelMatchesQuery.data?.duel_lock);
  const chatMeta = chatListQuery.data?.find((c) => c.id === chatId);
  const isChannel = chatMeta?.type === 'channel';
  const dmCounterpart = chatMeta?.type === 'direct' ? chatMeta.dmCounterpart : null;
  const isOfficialDialog = dmCounterpart?.accountKind === 'official';
  const chatTitle =
    chatMeta?.type === 'direct'
      ? (dmCounterpart?.displayName ?? 'Диалог')
      : (chatMeta?.name ??
        (chatMeta?.type === 'channel'
          ? 'Канал'
          : chatMeta?.type === 'system'
            ? 'Системный канал'
            : 'Чат'));
  const headerAvatarUrl = isOfficialDialog
    ? OFFICIAL_ACCOUNT_AVATAR_URL
    : (dmCounterpart?.avatarUrl ?? (chatMeta ? chatAvatarUrl(chatMeta) : null));
  const chatSubtitle =
    chatMeta?.type === 'direct'
      ? isOfficialDialog
        ? 'Официальный аккаунт'
        : formatLastSeen(dmCounterpart?.lastSeenAt ?? null)
      : chatMeta
        ? chatMeta.type === 'channel'
          ? `Канал · ${formatSubscriberCount(chatMeta.memberCount)}`
          : formatMemberCount(chatMeta.memberCount)
        : undefined;
  // Show avatar + author name on every foreign bubble in non-DM chats so
  // members can tell who said what. DMs keep the cleaner layout (header
  // already names the counterpart). Default to false until chatMeta loads,
  // so the bubble structure stays stable while tests/cold-loads warm up.
  const showAuthorOnBubbles =
    chatMeta !== undefined && chatMeta.type !== 'direct' && chatMeta.type !== 'channel';
  const counterpartLastReadAt =
    chatMeta?.type === 'direct' ? (chatMeta.dmCounterpart?.lastReadAt ?? null) : null;

  useEffect(() => {
    if (!chatId) return;
    forceInitialBottomRef.current = latestGotoRef.current === null;
    emptyUnreadRefetchChatIdRef.current = null;
    isNearBottomRef.current = true;
    setShowScrollToBottom(false);
    setActive(chatId);
    return () => setActive(null);
  }, [chatId, setActive]);

  const query = useInfiniteQuery<
    ChatMessageDTO[],
    Error,
    InfinitePages,
    ReturnType<typeof chatKeys.messages>,
    string | undefined
  >({
    queryKey: chatKeys.messages(chatId),
    enabled: chatId.length > 0,
    queryFn: async ({ pageParam }) => {
      // First fetch with ?goto=<id>: try around-mode; on failure (404 etc.) fall back
      // to the default last-page load and surface a non-blocking error banner.
      if (pageParam === undefined && goto) {
        try {
          const res = await fetchMessages(chatId, { around: goto, radius: 25 });
          return res;
        } catch {
          setGotoError('Сообщение недоступно');
          setSearchParams({}, { replace: true });
          return await fetchMessages(chatId, { limit: PAGE_SIZE });
        }
      }
      return await fetchMessages(chatId, {
        limit: PAGE_SIZE,
        ...(pageParam ? { before: pageParam } : {}),
      });
    },
    initialPageParam: undefined,
    getNextPageParam: (lastPage) => {
      if (lastPage.length < PAGE_SIZE) return undefined;
      // For the around first-page (asc order), `oldest` is the FIRST element.
      // For default before-paginated pages (desc order), oldest is the LAST.
      // Both cases: pick whichever createdAt is earliest in the page.
      let oldest = lastPage[0]?.createdAt;
      for (const m of lastPage) {
        if (oldest === undefined || m.createdAt < oldest) oldest = m.createdAt;
      }
      return oldest;
    },
    staleTime: Infinity,
    refetchOnMount: true,
  });

  // When ?goto changes (or appears), wipe the cache for this chat so the queryFn
  // re-runs with the new goto branch. Same cache-key keeps WS patches consistent.
  useEffect(() => {
    if (goto !== gotoRef.current) {
      gotoRef.current = goto;
      if (goto !== null) {
        forceInitialBottomRef.current = false;
        setGotoError(null);
        void queryClient.resetQueries({ queryKey: chatKeys.messages(chatId), exact: true });
      }
    }
  }, [goto, chatId, queryClient]);

  const { mutate: markRead } = useMutation({
    mutationFn: (read: {chatId:string; marker:string; viewerId:string|null}) => markChatAsRead(read.chatId),
    onSuccess: (_result, read) => {
      if ((useAuthStore.getState().user?.id ?? null) !== read.viewerId) return;
      queryClient.setQueryData(chatKeys.readWatermark(read.chatId,read.viewerId),read.marker);
      resetUnread(read.chatId);
      queryClient.setQueryData<ChatDTO[]>(chatKeys.list(), (chats) =>
        chats?.map((chat) => chat.id === read.chatId ? { ...chat, unreadCount: 0 } : chat),
      );
      scheduleChatRefresh(queryClient,chatKeys.unread(),chatKeys.list());
    },
    onError: (_error, read) => { if (lastReadSentRef.current === read.marker) lastReadSentRef.current = null; },
  });

  useEffect(() => {
    if (chatId.length === 0 || document.hidden || !isNearBottomRef.current) return;
    if (!query.data) return;
    if (!query.isSuccess || query.isFetching) return;
    const loadedMessageCount = query.data.pages.reduce((count, page) => count + page.length, 0);
    if ((chatMeta?.unreadCount ?? 0) > 0 && loadedMessageCount === 0) {
      if (emptyUnreadRefetchChatIdRef.current !== chatId) {
        emptyUnreadRefetchChatIdRef.current = chatId;
        void queryClient.invalidateQueries({ queryKey: chatKeys.messages(chatId), exact: true });
      }
      return;
    }
    let newest: ChatMessageDTO | undefined;
    for (const page of query.data.pages) for (const message of page)
      if (!newest || message.createdAt > newest.createdAt) newest = message;
    if (!newest) return;
    const marker = `${chatId}:${newest.id}:${newest.createdAt}`;
    if (lastReadSentRef.current === marker || queryClient.getQueryData(chatKeys.readWatermark(chatId,meId)) === marker) return;
    lastReadSentRef.current = marker;
    markRead({chatId,marker,viewerId:meId});
  }, [
    chatId,
    chatMeta?.unreadCount,
    query.data,
    query.isSuccess,
    query.isFetching,
    queryClient,
    markRead,
    meId,
    readViewportRevision,
  ]);

  // After the goto-page is loaded, scroll to the target bubble, flash it,
  // then strip ?goto from the URL so a refresh doesn't re-trigger.
  useEffect(() => {
    if (!goto || gotoError || !query.data) return;
    const handle = scrollToAndFlashMessage(goto, () => setSearchParams({}, { replace: true }));
    if (handle === null) return;
    return () => window.clearTimeout(handle);
  }, [goto, gotoError, query.data, setSearchParams]);

  const messages = useMemo<ChatMessageDTO[]>(() => {
    if (!query.data) return [];
    const all = query.data.pages.flat();
    return [...all].sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
  }, [query.data]);

  // Track whether the user is "near the bottom" so we can auto-follow new
  // messages without yanking the viewport while they read older history.
  useEffect(() => {
    const el = messagesListRef.current;
    if (!el) return;
    const onScroll = (): void => {
      const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
      const nearBottom = dist < 80;
      if (nearBottom && !isNearBottomRef.current) setReadViewportRevision(value=>value+1);
      isNearBottomRef.current = nearBottom;
      setShowScrollToBottom(dist > 360);
    };
    onScroll();
    const visible = () => { if (!document.hidden) setReadViewportRevision(value=>value+1); };
    document.addEventListener('visibilitychange',visible);
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => {el.removeEventListener('scroll', onScroll);document.removeEventListener('visibilitychange',visible);};
  }, []);

  // Scroll to bottom when the latest message changes — covers initial load,
  // incoming WS message:new, and our own onSuccess insert. Pagination keeps
  // lastMessageId stable (older messages prepend), so the viewport stays put.
  // `goto`-mode owns its own scroll (PR 7), so skip there.
  const lastMessageId = messages[messages.length - 1]?.id ?? null;
  useLayoutEffect(() => {
    if (goto) return;
    if (lastMessageId === null) return;
    const forceInitialBottom = forceInitialBottomRef.current;
    if (!forceInitialBottom && !isNearBottomRef.current) return;
    const el = messagesListRef.current;
    if (!el) return;
    const scrollToBottomNow = (): void => {
      const current = messagesListRef.current;
      if (!current) return;
      current.scrollTop = current.scrollHeight;
      isNearBottomRef.current = true;
      setShowScrollToBottom(false);
    };
    scrollToBottomNow();
    let rafTwo: number | null = null;
    const rafOne = window.requestAnimationFrame(() => {
      scrollToBottomNow();
      if (forceInitialBottom) forceInitialBottomRef.current = false;
      rafTwo = window.requestAnimationFrame(scrollToBottomNow);
    });
    return () => {
      window.cancelAnimationFrame(rafOne);
      if (rafTwo !== null) window.cancelAnimationFrame(rafTwo);
    };
  }, [lastMessageId, goto]);

  const messageById = useMemo(() => {
    const map = new Map<string, ChatMessageDTO>();
    for (const m of messages) map.set(m.id, m);
    return map;
  }, [messages]);

  const senderNameOf = useCallback(
    (msg: ChatMessageDTO): string => (msg.senderId === meId ? 'Вы' : 'Собеседник'),
    [meId],
  );

  const sendMut = useMutation({
    mutationFn: (vars: {
      content: string;
      replyToId: string | null;
      pollOptions?: string[];
      attachmentIds?: string[];
    }) => {
      const body: {
        content: string;
        replyToId?: string;
        pollOptions?: string[];
        attachmentIds?: string[];
      } = {
        content: vars.content,
      };
      if (vars.replyToId !== null) body.replyToId = vars.replyToId;
      if (vars.pollOptions !== undefined) body.pollOptions = vars.pollOptions;
      if (vars.attachmentIds !== undefined) body.attachmentIds = vars.attachmentIds;
      return sendMessage(chatId, body);
    },
    onMutate: () => {
      setAttachmentError(null);
    },
    onSuccess: (msg) => {
      setPendingAttachment(null);
      queryClient.setQueryData<InfinitePages | undefined>(chatKeys.messages(chatId), (old) => {
        if (!old) {
          // Same race as in useChatSocket.applyMessageNew: a {pages:[[msg]]}
          // shell here gets overwritten when the in-flight initial fetch
          // resolves. Refetch instead so the user sees what they sent.
          void queryClient.invalidateQueries({ queryKey: chatKeys.messages(chatId) });
          return old;
        }
        // Dedup: the WS publishMessageNew runs before the HTTP reply on the
        // server, so the WS frame can land first and applyMessageNew will have
        // already inserted this message. Skip if its id is already present.
        if (old.pages.some((page) => page.some((m) => m.id === msg.id))) return old;
        const firstPage = old.pages[0] ?? [];
        const nextFirst = [msg, ...firstPage];
        return { ...old, pages: [nextFirst, ...old.pages.slice(1)] };
      });
      // Force scroll past any "user is reading older history" guard — they
      // just sent the message, they expect to see it above the input.
      requestAnimationFrame(() => {
        const el = messagesListRef.current;
        if (el) el.scrollTop = el.scrollHeight;
      });
    },
    onError: (err) => {
      setAttachmentError(err instanceof Error ? err.message : 'Не удалось отправить сообщение');
    },
  });

  const uploadAttachmentMut = useMutation({
    mutationFn: ({ file }: { file: File; token: number }) => uploadChatAttachment(chatId, file),
    onMutate: ({ file, token }) => {
      setAttachmentError(null);
      const previewKind = file.type.startsWith('image/') ? 'image' : 'file';
      const previewUrl = createAttachmentPreviewUrl(file);
      setPendingAttachment({
        token,
        fileName: file.name || 'Файл',
        previewUrl,
        previewKind,
        media: null,
        isUploading: true,
      });
    },
    onSuccess: ({ media }, { token, file }) => {
      if (attachmentUploadTokenRef.current !== token) return;
      setPendingAttachment((current) => {
        if (current?.token !== token) return current;
        return {
          token,
          fileName: media.originalName || file.name || 'Файл',
          previewUrl: current.previewUrl,
          previewKind: current.previewKind,
          media,
          isUploading: false,
        };
      });
    },
    onError: (err, { token }) => {
      if (attachmentUploadTokenRef.current !== token) return;
      setPendingAttachment(null);
      setAttachmentError(err instanceof Error ? err.message : 'Не удалось загрузить файл');
    },
  });

  useEffect(() => {
    const previewUrl = pendingAttachment?.previewUrl;
    return () => {
      if (previewUrl && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [pendingAttachment?.previewUrl]);

  const uploadVoiceMut = useMutation({
    mutationFn: (file: File) => uploadChatAttachment(chatId, file),
    onSuccess: ({ media }) => {
      sendMut.mutate({ content: '', replyToId: replyTo?.id ?? null, attachmentIds: [media.id] });
      setReplyTo(null);
    },
    onError: (err) => {
      setAttachmentError(err instanceof Error ? err.message : 'Не удалось загрузить голосовое');
    },
  });

  const stopVoiceTracks = useCallback((): void => {
    voiceStreamRef.current?.getTracks().forEach((track) => track.stop());
    voiceStreamRef.current = null;
    if (voiceTimeoutRef.current !== null) {
      window.clearTimeout(voiceTimeoutRef.current);
      voiceTimeoutRef.current = null;
    }
  }, []);

  const stopVoiceRecording = useCallback((): void => {
    const recorder = voiceRecorderRef.current;
    if (!recorder || recorder.state === 'inactive') return;
    recorder.stop();
  }, []);

  const startVoiceRecording = useCallback(async (): Promise<void> => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setAttachmentError('Запись голоса недоступна в этом браузере');
      return;
    }
    setAttachmentError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = preferredVoiceMimeType();
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      voiceStreamRef.current = stream;
      voiceChunksRef.current = [];
      voiceCancelRef.current = false;
      voiceRecorderRef.current = recorder;
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) voiceChunksRef.current.push(event.data);
      };
      recorder.onerror = () => {
        setAttachmentError('Не удалось записать голосовое');
        setVoiceState('idle');
        stopVoiceTracks();
      };
      recorder.onstop = () => {
        const chunks = voiceChunksRef.current;
        voiceRecorderRef.current = null;
        stopVoiceTracks();
        if (voiceCancelRef.current) {
          voiceChunksRef.current = [];
          setVoiceState('idle');
          return;
        }
        if (chunks.length === 0) {
          setVoiceState('idle');
          setAttachmentError('Голосовое получилось пустым');
          return;
        }
        const blobType = recorder.mimeType || 'audio/webm';
        const file = new File([new Blob(chunks, { type: blobType })], VOICE_FILE_NAME, {
          type: blobType,
        });
        setVoiceState('uploading');
        uploadVoiceMut.mutate(file, {
          onSettled: () => setVoiceState('idle'),
        });
      };
      recorder.start();
      setVoiceState('recording');
      voiceTimeoutRef.current = window.setTimeout(() => {
        stopVoiceRecording();
      }, VOICE_MAX_DURATION_MS);
    } catch {
      setVoiceState('idle');
      stopVoiceTracks();
      setAttachmentError('Не удалось получить доступ к микрофону');
    }
  }, [stopVoiceRecording, stopVoiceTracks, uploadVoiceMut]);

  const handleVoiceAction = useCallback((): void => {
    if (voiceState === 'recording') {
      stopVoiceRecording();
      return;
    }
    if (voiceState === 'idle') {
      void startVoiceRecording();
    }
  }, [startVoiceRecording, stopVoiceRecording, voiceState]);

  useEffect(() => {
    return () => {
      if (voiceRecorderRef.current?.state === 'recording') {
        voiceCancelRef.current = true;
        voiceRecorderRef.current.stop();
      }
      stopVoiceTracks();
    };
  }, [stopVoiceTracks]);

  const replacePostInCaches = useCallback(
    (post: ChatMessageDTO): void => {
      queryClient.setQueryData<InfinitePages | undefined>(chatKeys.messages(chatId), (old) => {
        if (!old) return old;
        let touched = false;
        const pages = old.pages.map((page) =>
          page.map((message) => {
            if (message.id !== post.id) return message;
            touched = true;
            return post;
          }),
        );
        return touched ? { ...old, pages } : old;
      });
      queryClient.setQueryData<ChatMessageDTO | undefined>(chatKeys.channelPost(post.id), (old) =>
        old ? post : old,
      );
      void queryClient.invalidateQueries({ queryKey: chatKeys.list() });
    },
    [queryClient, chatId],
  );

  const replaceMessageInCaches = useCallback(
    (message: ChatMessageDTO): void => {
      queryClient.setQueryData<InfinitePages | undefined>(chatKeys.messages(chatId), (old) => {
        if (!old) return old;
        let touched = false;
        const pages = old.pages.map((page) =>
          page.map((item) => {
            if (item.id !== message.id) return item;
            touched = true;
            return message;
          }),
        );
        return touched ? { ...old, pages } : old;
      });
      void queryClient.invalidateQueries({ queryKey: chatKeys.list() });
    },
    [queryClient, chatId],
  );

  const editChannelPostMut = useMutation({
    mutationFn: ({ postId, content }: { postId: string; content: string }) =>
      updateChannelPost(postId, content),
    onSuccess: (post) => {
      replacePostInCaches(post);
      setEditingPost(null);
    },
  });

  const editMessageMut = useMutation<
    ChatMessageDTO,
    Error,
    { messageId: string; content: string },
    { prev: InfinitePages | undefined }
  >({
    mutationFn: ({ messageId, content }) => updateMessage(messageId, content),
    onMutate: async ({ messageId, content }) => {
      await queryClient.cancelQueries({ queryKey: chatKeys.messages(chatId) });
      const prev = queryClient.getQueryData<InfinitePages>(chatKeys.messages(chatId));
      const updatedAt = new Date().toISOString();
      queryClient.setQueryData<InfinitePages | undefined>(chatKeys.messages(chatId), (old) => {
        if (!old) return old;
        let touched = false;
        const pages = old.pages.map((page) =>
          page.map((message) => {
            if (message.id !== messageId) return message;
            touched = true;
            return { ...message, content, updatedAt, isEdited: true };
          }),
        );
        return touched ? { ...old, pages } : old;
      });
      return { prev };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(chatKeys.messages(chatId), ctx.prev);
    },
    onSuccess: (message) => {
      replaceMessageInCaches(message);
      setEditingMessage(null);
    },
  });

  const votePollMut = useMutation({
    mutationFn: ({ postId, optionId }: { postId: string; optionId: string }) =>
      voteChannelPoll(postId, optionId),
    onSuccess: replacePostInCaches,
  });

  const clearPollVoteMut = useMutation({
    mutationFn: (postId: string) => clearChannelPollVote(postId),
    onSuccess: replacePostInCaches,
  });

  const deleteChannelPostMut = useMutation({
    mutationFn: (postId: string) => deleteChannelPost(postId),
    onMutate: (postId) => {
      queryClient.setQueryData<InfinitePages | undefined>(chatKeys.messages(chatId), (old) => {
        if (!old) return old;
        return {
          ...old,
          pages: old.pages.map((page) => page.filter((message) => message.id !== postId)),
        };
      });
      queryClient.setQueryData<ChatMessageDTO | undefined>(chatKeys.channelPost(postId), undefined);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: chatKeys.list() });
      setEditingPost(null);
    },
  });

  const deleteMut = useMutation({
    mutationFn: (messageId: string) => deleteMessage(messageId),
    onMutate: (messageId) => {
      queryClient.setQueryData<InfinitePages | undefined>(chatKeys.messages(chatId), (old) => {
        if (!old) return old;
        return {
          ...old,
          pages: old.pages.map((page) =>
            page.map((m) => (m.id === messageId ? { ...m, isDeleted: true, content: '' } : m)),
          ),
        };
      });
    },
  });

  const addMut = useMutation<
    Awaited<ReturnType<typeof addReaction>>,
    Error,
    { messageId: string; emoji: string },
    { prev: InfinitePages | undefined }
  >({
    mutationFn: ({ messageId, emoji }) => addReaction(messageId, emoji),
    onMutate: ({ messageId, emoji }) => {
      const prev = queryClient.getQueryData<InfinitePages>(chatKeys.messages(chatId));
      queryClient.setQueryData<InfinitePages | undefined>(chatKeys.messages(chatId), (old) => {
        if (!old) return old;
        let touched = false;
        const pages = old.pages.map((page) =>
          page.map((m) => {
            if (m.id !== messageId) return m;
            const next = switchMyReactionTo(m, emoji);
            if (next === m) return m;
            touched = true;
            return next;
          }),
        );
        return touched ? { ...old, pages } : old;
      });
      return { prev };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(chatKeys.messages(chatId), ctx.prev);
    },
  });

  const removeMut = useMutation<
    void,
    Error,
    { messageId: string; emoji: string },
    { prev: InfinitePages | undefined }
  >({
    mutationFn: ({ messageId, emoji }) => removeReaction(messageId, emoji),
    onMutate: ({ messageId, emoji }) => {
      const prev = queryClient.getQueryData<InfinitePages>(chatKeys.messages(chatId));
      queryClient.setQueryData<InfinitePages | undefined>(chatKeys.messages(chatId), (old) => {
        if (!old) return old;
        let touched = false;
        const pages = old.pages.map((page) =>
          page.map((m) => {
            if (m.id !== messageId) return m;
            const next = removeMyReaction(m, emoji);
            if (next === m) return m;
            touched = true;
            return next;
          }),
        );
        return touched ? { ...old, pages } : old;
      });
      return { prev };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(chatKeys.messages(chatId), ctx.prev);
    },
  });

  const acceptDuelInviteMut = useMutation({
    mutationFn: (matchId: string) => acceptAmateurDuel(matchId),
    onMutate: (matchId) => {
      setDuelInviteResolutionByMatch((prev) => ({ ...prev, [matchId]: 'accepted' }));
    },
    onSuccess: (_data, matchId) => {
      void queryClient.invalidateQueries({ queryKey: ['amateur-duel'] });
      navigate(`/?view=amateur&match=${encodeURIComponent(matchId)}&play=1`);
    },
    onError: (err, matchId) => {
      setDuelInviteResolutionByMatch((prev) => {
        if (
          amateurAccessDetailsFromError(err) !== null ||
          (err instanceof ApiError && err.status === 409)
        ) {
          const next = { ...prev };
          delete next[matchId];
          return next;
        }
        return { ...prev, [matchId]: 'unavailable' };
      });
      void queryClient.invalidateQueries({ queryKey: ['amateur-duel'] });
    },
  });

  const declineDuelInviteMut = useMutation({
    mutationFn: (matchId: string) => declineAmateurDuel(matchId),
    onMutate: (matchId) => {
      setDuelInviteResolutionByMatch((prev) => ({ ...prev, [matchId]: 'declined' }));
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['amateur-duel'] });
    },
    onError: (err, matchId) => {
      setDuelInviteResolutionByMatch((prev) => {
        if (amateurAccessDetailsFromError(err) !== null) {
          const next = { ...prev };
          delete next[matchId];
          return next;
        }
        return { ...prev, [matchId]: 'unavailable' };
      });
      void queryClient.invalidateQueries({ queryKey: ['amateur-duel'] });
    },
  });

  const onRequestActions = useCallback((message: ChatMessageDTO, anchorRect: DOMRect): void => {
    setActionTarget({ message, anchorRect });
  }, []);
  const onCloseActions = useCallback(() => setActionTarget(null), []);

  const onOpenProfile = useCallback(
    (sender: UserPickerItem): void => {
      // Defensive guard: never open the sheet for self. Own bubbles already
      // hide their author UI, but a future regression shouldn't open a "DM
      // myself" path.
      if (sender.userId === meId) return;
      setPreviewSender(sender);
    },
    [meId],
  );
  const onCloseProfile = useCallback(() => setPreviewSender(null), []);

  const onReplyTo = useCallback((m: ChatMessageDTO) => {
    setEditingMessage(null);
    setReplyTo(m);
  }, []);
  const onJumpToReply = useCallback(
    (messageId: string): void => {
      setSearchQuery('');
      setSearchOpen(false);
      setGotoError(null);
      const flashHandle = scrollToAndFlashMessage(messageId);
      if (flashHandle !== null) return;
      forceInitialBottomRef.current = false;
      setSearchParams({ goto: messageId });
    },
    [setSearchParams],
  );
  const onEditMessage = useCallback((m: ChatMessageDTO) => {
    setReplyTo(null);
    setEditingMessage(m);
  }, []);
  // TanStack Query v5 returns a fresh result-object identity every render but
  // the .mutate function itself is memoized — depend on it directly so our
  // useCallback returns a stable ref that React.memo on ChatBubble can rely on.
  const deleteMutate = deleteMut.mutate;
  const addMutate = addMut.mutate;
  const removeMutate = removeMut.mutate;
  const onDeleteId = useCallback(
    (id: string) => {
      if (editingMessage?.id === id) setEditingMessage(null);
      deleteMutate(id);
    },
    [deleteMutate, editingMessage?.id],
  );

  const onToggleReaction = useCallback(
    (messageId: string, emoji: string): void => {
      const all = queryClient.getQueryData<InfinitePages>(chatKeys.messages(chatId));
      const msg = all?.pages.flat().find((m) => m.id === messageId);
      const existing = msg?.reactions.find((r) => r.emoji === emoji);
      if (existing?.reactedByMe) {
        removeMutate({ messageId, emoji });
      } else {
        addMutate({ messageId, emoji });
      }
    },
    [queryClient, chatId, addMutate, removeMutate],
  );

  const onPickEmojiFromMenu = useCallback(
    (emoji: string): void => {
      if (actionTarget) addMutate({ messageId: actionTarget.message.id, emoji });
    },
    [actionTarget, addMutate],
  );

  const onMoreEmoji = useCallback((): void => {
    if (!actionTarget) return;
    setPickerTarget({ messageId: actionTarget.message.id, anchorRect: actionTarget.anchorRect });
    setActionTarget(null);
  }, [actionTarget]);

  const onPickFromPicker = useCallback(
    (emoji: string): void => {
      if (pickerTarget) addMutate({ messageId: pickerTarget.messageId, emoji });
      setPickerTarget(null);
    },
    [pickerTarget, addMutate],
  );

  const clearPendingAttachment = useCallback((): void => {
    attachmentUploadTokenRef.current += 1;
    setPendingAttachment(null);
    setAttachmentError(null);
  }, []);

  const attachFile = useCallback(
    (file: File): void => {
      setAttachmentError(null);
      const token = attachmentUploadTokenRef.current + 1;
      attachmentUploadTokenRef.current = token;
      uploadAttachmentMut.mutate({ file, token });
    },
    [uploadAttachmentMut],
  );

  const handleSend = useCallback(
    (content: string, replyToId: string | null): Promise<void> => {
      const vars: { content: string; replyToId: string | null; attachmentIds?: string[] } = {
        content,
        replyToId,
      };
      if (pendingAttachment?.media) vars.attachmentIds = [pendingAttachment.media.id];
      return sendMut.mutateAsync(vars).then(() => undefined);
    },
    [pendingAttachment, sendMut],
  );

  const handleEditMessage = useCallback(
    (messageId: string, content: string): Promise<void> => {
      return editMessageMut.mutateAsync({ messageId, content }).then(() => undefined);
    },
    [editMessageMut],
  );

  const handleSendPoll = useCallback(
    (question: string, pollOptions: string[]): void => {
      sendMut.mutate({ content: question, replyToId: null, pollOptions });
    },
    [sendMut],
  );

  const trimmedQuery = searchQuery.trim().toLowerCase();
  const visibleMessages = useMemo<ChatMessageDTO[]>(() => {
    const base = isChannel ? messages.filter((message) => !message.isDeleted) : messages;
    if (trimmedQuery.length === 0) return base;
    return base.filter((m) => !m.isDeleted && m.content.toLowerCase().includes(trimmedQuery));
  }, [isChannel, messages, trimmedQuery]);

  const showInitialMessagesLoading =
    trimmedQuery.length === 0 &&
    visibleMessages.length === 0 &&
    (query.isPending || query.isFetching);
  const showInitialMessagesError =
    trimmedQuery.length === 0 && visibleMessages.length === 0 && query.isError;
  const showInitialMessagesEmpty =
    trimmedQuery.length === 0 &&
    visibleMessages.length === 0 &&
    !query.isPending &&
    !query.isFetching &&
    !query.isError;

  const actionMessage = actionTarget?.message ?? null;
  const actionIsOwn = actionMessage ? actionMessage.senderId === meId : false;
  const showComposer = chatMeta === undefined || !isChannel || isAdmin;

  const onOpenChannelComments = useCallback(
    (postId: string): void => {
      navigate(`/chat/${chatId}/posts/${postId}/comments`);
    },
    [navigate, chatId],
  );

  const onOpenChannelReactionPicker = useCallback((postId: string, anchorRect: DOMRect): void => {
    setPickerTarget({ messageId: postId, anchorRect });
  }, []);

  const onSaveChannelPost = useCallback(
    (postId: string, content: string): void => {
      editChannelPostMut.mutate({ postId, content });
    },
    [editChannelPostMut],
  );

  const onDeleteChannelPost = useCallback(
    (postId: string): void => {
      deleteChannelPostMut.mutate(postId);
    },
    [deleteChannelPostMut],
  );

  const onVoteChannelPoll = useCallback(
    (postId: string, optionId: string): void => {
      votePollMut.mutate({ postId, optionId });
    },
    [votePollMut],
  );

  const onClearChannelPollVote = useCallback(
    (postId: string): void => {
      clearPollVoteMut.mutate(postId);
    },
    [clearPollVoteMut],
  );

  const handleLoadOlderMessages = useCallback((): void => {
    const el = messagesListRef.current;
    const previousScrollHeight = el?.scrollHeight ?? 0;
    const previousScrollTop = el?.scrollTop ?? 0;
    void query.fetchNextPage().then(() => {
      window.requestAnimationFrame(() => {
        const current = messagesListRef.current;
        if (!current) return;
        const heightDelta = current.scrollHeight - previousScrollHeight;
        current.scrollTop = previousScrollTop + Math.max(0, heightDelta);
      });
    });
  }, [query.fetchNextPage]);

  const handleScrollToBottom = useCallback((): void => {
    const el = messagesListRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    isNearBottomRef.current = true;
    setShowScrollToBottom(false);
  }, []);

  return (
    <main
      className="screen"
      style={{
        // Share the shell viewport, including keyboard resize and Safari panning.
        position: 'relative',
        display: 'flex',
        flexDirection: 'column',
        height: 'var(--app-viewport-height, 100dvh)',
        minHeight: 0,
        overflow: 'hidden',
      }}
    >
      <div className="chat-edge-top chat-edge-top--overlay glass-edge-fade glass-edge-fade--top">
        <ChatRoomHeader
          title={chatTitle}
          {...(chatSubtitle !== undefined ? { subtitle: chatSubtitle } : {})}
          avatarUrl={headerAvatarUrl}
          onBack={() => navigate('/chat')}
          {...(dmCounterpart
            ? {
                onTitleClick: () => setPreviewSender(dmCounterpart),
                onTitleClickLabel: isOfficialDialog
                  ? 'Открыть официальный аккаунт'
                  : 'Открыть профиль игрока',
              }
            : chatMeta && chatMeta.type !== 'direct'
              ? { onTitleClick: () => navigate(`/chat/${chatId}/info`) }
              : {})}
          searchOpen={searchOpen}
          onToggleSearch={() => setSearchOpen((o) => !o)}
        />
        <ChatRoomSearchBar
          open={searchOpen}
          value={searchQuery}
          placeholder={`Поиск в «${chatTitle}»`}
          onChange={setSearchQuery}
        />

        {gotoError && (
          <div
            className="glass-dark"
            role="alert"
            style={{
              margin: '6px 14px 0',
              padding: '6px 12px',
              borderRadius: 10,
              fontSize: 13,
            }}
          >
            {gotoError}
          </div>
        )}
      </div>

      <div
        ref={messagesListRef}
        data-testid="messages-list"
        className="no-scrollbar"
        style={{
          flex: 1,
          minHeight: 0,
          padding: `${searchOpen ? 'calc(158px + var(--app-safe-top))' : 'calc(112px + var(--app-safe-top))'} 14px ${
            showComposer
              ? isChannel && isAdmin
                ? 'calc(140px + var(--app-dock-safe-bottom))'
                : 'calc(96px + var(--app-dock-safe-bottom))'
              : '24px'
          }`,
          display: 'flex',
          flexDirection: 'column',
          overflowY: 'auto',
        }}
      >
        {query.hasNextPage && trimmedQuery.length === 0 && (
          <button
            type="button"
            className="btn btn--ghost"
            onClick={handleLoadOlderMessages}
            disabled={query.isFetchingNextPage}
            style={{ alignSelf: 'center', margin: '4px 0 12px', fontSize: 12, padding: '8px 14px' }}
          >
            {query.isFetchingNextPage ? 'Загрузка...' : 'Загрузить ещё'}
          </button>
        )}
        {showInitialMessagesLoading && (
          <div style={{ color: 'var(--muted)', fontSize: 13, textAlign: 'center', padding: 24 }}>
            Загрузка сообщений...
          </div>
        )}
        {showInitialMessagesError && (
          <div
            role="alert"
            style={{ color: 'var(--muted)', fontSize: 13, textAlign: 'center', padding: 24 }}
          >
            Не удалось загрузить сообщения
          </div>
        )}
        {showInitialMessagesEmpty && (
          <div
            role="status"
            aria-label={isChannel ? 'Постов пока нет' : 'Сообщений пока нет'}
            className="chat-room__empty-state"
          >
            {isChannel ? 'Постов пока нет' : 'Сообщений пока нет'}
          </div>
        )}
        {visibleMessages.length === 0 && trimmedQuery.length > 0 && (
          <div style={{ color: 'var(--muted)', fontSize: 13, textAlign: 'center', padding: 24 }}>
            Ничего не найдено
          </div>
        )}
        {visibleMessages.map((m, index) => {
          const previous = visibleMessages[index - 1];
          const showDaySeparator =
            previous === undefined ||
            messageDayKey(previous.createdAt) !== messageDayKey(m.createdAt);
          const separator = showDaySeparator ? (
            <DateSeparator label={formatMessageDayLabel(m.createdAt)} />
          ) : null;
          if (isChannel) {
            return (
              <Fragment key={m.id}>
                {separator}
                <ChannelPostCard
                  post={m}
                  showViews={isAdmin}
                  canEdit={isAdmin}
                  onReact={onToggleReaction}
                  onOpenReactionPicker={onOpenChannelReactionPicker}
                  onOpenComments={onOpenChannelComments}
                  onPollVote={onVoteChannelPoll}
                  onPollClearVote={onClearChannelPollVote}
                  onEdit={setEditingPost}
                  pollDisabled={votePollMut.isPending || clearPollVoteMut.isPending}
                />
              </Fragment>
            );
          }
          const isOwn = m.senderId === meId;
          const duelInvite = parseDuelInviteMetadata(m.metadata);
          const duelInviteResolution = duelInvite
            ? (duelInviteResolutionByMatch[duelInvite.matchId] ??
              resolveDuelInvite(duelInvite, duelInviteMatchById.get(duelInvite.matchId)))
            : undefined;
          const inviteActionSlot =
            duelInvite && !isOwn && !m.isDeleted ? (
              <DuelInviteActions
                chatId={chatId}
                invite={duelInvite}
                lock={
                  duelInviteMatchById.get(duelInvite.matchId)?.duel_lock ??
                  duelMatchesQuery.data?.duel_lock
                }
                resolution={duelInviteResolution}
                pending={
                  (acceptDuelInviteMut.isPending &&
                    acceptDuelInviteMut.variables === duelInvite.matchId) ||
                  (declineDuelInviteMut.isPending &&
                    declineDuelInviteMut.variables === duelInvite.matchId)
                }
                onAccept={() =>
                  guardAmateurMutation(amateurAccess, () =>
                    acceptDuelInviteMut.mutate(duelInvite.matchId),
                  )
                }
                onDecline={() =>
                  guardAmateurMutation(amateurAccess, () =>
                    declineDuelInviteMut.mutate(duelInvite.matchId),
                  )
                }
              />
            ) : undefined;
          const isReadByCounterpart =
            counterpartLastReadAt !== null &&
            Date.parse(counterpartLastReadAt) >= Date.parse(m.createdAt);
          const replyParent = m.replyToId ? messageById.get(m.replyToId) : undefined;
          const replyTo = replyParent
            ? { senderName: senderNameOf(replyParent), content: replyParent.content }
            : null;
          return (
            <Fragment key={m.id}>
              {separator}
              <ChatBubble
                message={m}
                isOwn={isOwn}
                showAuthor={showAuthorOnBubbles}
                deliveryStatus={
                  chatMeta?.type === 'direct' && isOwn
                    ? isReadByCounterpart
                      ? 'read'
                      : 'delivered'
                    : undefined
                }
                replyTo={replyTo}
                onRequestActions={onRequestActions}
                onReact={onToggleReaction}
                onJumpToReply={onJumpToReply}
                actionSlot={inviteActionSlot}
                onOpenProfile={onOpenProfile}
                onOpenImage={setImageViewer}
              />
            </Fragment>
          );
        })}
      </div>

      {showScrollToBottom && (
        <button
          type="button"
          className="icon-btn glass-dock-icon"
          aria-label="К последним сообщениям"
          title="К последним сообщениям"
          onClick={handleScrollToBottom}
          style={{
            position: 'absolute',
            right: 18,
            bottom: showComposer
              ? isChannel && isAdmin
                ? 'calc(154px + var(--app-dock-safe-bottom))'
                : 'calc(110px + var(--app-dock-safe-bottom))'
              : 'calc(24px + var(--app-dock-safe-bottom))',
            zIndex: 25,
            width: 42,
            height: 42,
            minWidth: 42,
            minHeight: 42,
            borderRadius: 999,
            boxShadow: '0 12px 28px rgba(15, 23, 42, 0.18), inset 0 1px 0 rgba(255,255,255,0.5)',
          }}
        >
          <ArrowDown size={18} />
        </button>
      )}

      {showComposer && (
        <div className="chat-edge-bottom chat-edge-bottom--overlay glass-edge-fade glass-edge-fade--bottom">
          <input
            ref={imageAttachmentInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            hidden
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (!file) return;
              attachFile(file);
            }}
          />
          <input
            ref={fileAttachmentInputRef}
            type="file"
            hidden
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (!file) return;
              attachFile(file);
            }}
          />
          <ChatInput
            replyTo={isChannel ? null : replyTo}
            editing={
              !isChannel && editingMessage
                ? { id: editingMessage.id, content: editingMessage.content }
                : null
            }
            replyToSenderName={replyTo ? senderNameOf(replyTo) : undefined}
            placeholder={isChannel ? 'Новость...' : 'Сообщение...'}
            formattingTools={isChannel && isAdmin}
            attachmentPreview={
              pendingAttachment ? (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'auto minmax(0, 1fr) auto',
                    alignItems: 'center',
                    gap: 8,
                    padding: '8px 10px',
                    borderRadius: 16,
                    background: 'var(--liquid-inset-bg)',
                    border: '1px solid rgba(255,255,255,0.74)',
                  }}
                >
                  {pendingAttachment.previewKind === 'image' && pendingAttachment.previewUrl ? (
                    <img
                      src={pendingAttachment.previewUrl}
                      alt=""
                      style={{
                        display: 'block',
                        width: 42,
                        height: 42,
                        borderRadius: 12,
                        objectFit: 'cover',
                      }}
                    />
                  ) : (
                    <FileText size={16} color="var(--muted)" />
                  )}
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        color: 'var(--ink)',
                        fontSize: 12,
                        fontWeight: 900,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {pendingAttachment.fileName}
                    </div>
                    <div style={{ color: 'var(--muted)', fontSize: 10, fontWeight: 800 }}>
                      {pendingAttachment.isUploading ? 'Загружаем...' : 'Готово к отправке'}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label="Убрать вложение"
                    title="Убрать вложение"
                    onClick={clearPendingAttachment}
                    style={{ width: 30, height: 30, minWidth: 30, minHeight: 30 }}
                  >
                    <X size={14} />
                  </button>
                </div>
              ) : null
            }
            canSendEmpty={pendingAttachment !== null}
            onAttachImage={() => imageAttachmentInputRef.current?.click()}
            onAttachFile={() => fileAttachmentInputRef.current?.click()}
            onPasteImage={attachFile}
            voiceState={voiceState}
            onVoice={handleVoiceAction}
            extraTools={
              isChannel && isAdmin ? (
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <button
                    type="button"
                    className="icon-btn"
                    title="Опрос"
                    aria-label="Опрос"
                    disabled={sendMut.isPending}
                    onClick={() => setPollComposerOpen(true)}
                    style={{
                      width: 32,
                      height: 32,
                      minWidth: 32,
                      minHeight: 32,
                      borderRadius: 10,
                      background: 'var(--liquid-inset-bg)',
                      color: 'var(--ink)',
                    }}
                  >
                    <ListChecks size={16} />
                  </button>
                </div>
              ) : null
            }
            onClearReply={() => setReplyTo(null)}
            onClearEditing={() => setEditingMessage(null)}
            disabled={
              sendMut.isPending ||
              editMessageMut.isPending ||
              uploadAttachmentMut.isPending ||
              pendingAttachment?.isUploading === true ||
              voiceState === 'uploading'
            }
            onSend={handleSend}
            onEdit={handleEditMessage}
          />
          {attachmentError !== null && (
            <div
              role="alert"
              style={{
                marginTop: 6,
                padding: '0 4px',
                color: 'var(--red-deep)',
                fontSize: 11,
                fontWeight: 800,
                textAlign: 'center',
              }}
            >
              {attachmentError}
            </div>
          )}
        </div>
      )}

      {imageViewer && (
        <AccessibleModal
          title="Изображение"
          ariaLabel={imageViewer.originalName || 'Изображение'}
          onRequestClose={() => setImageViewer(null)}
          backdropStyle={{
            zIndex: 320,
            padding:
              'calc(14px + var(--app-safe-top)) 14px calc(14px + var(--app-dock-safe-bottom))',
          }}
          cardStyle={{
            position: 'relative',
            width: 'min(100%, 860px)',
            maxHeight: 'calc(100dvh - var(--app-safe-top) - var(--app-dock-safe-bottom) - 28px)',
            padding: 10,
            overflow: 'hidden',
          }}
          headerAction={
            <button
              type="button"
              className="icon-btn"
              aria-label="Закрыть просмотр изображения"
              title="Закрыть"
              onClick={() => setImageViewer(null)}
            >
              <X size={16} />
            </button>
          }
        >
          <img
            src={imageViewer.url}
            alt={imageViewer.originalName || 'Изображение'}
            style={{
              display: 'block',
              width: 'auto',
              height: 'auto',
              maxWidth: '100%',
              maxHeight: 'calc(100dvh - var(--app-safe-top) - var(--app-dock-safe-bottom) - 104px)',
              margin: '0 auto',
              objectFit: 'contain',
              borderRadius: 18,
              background: 'var(--liquid-inset-bg)',
            }}
          />
        </AccessibleModal>
      )}

      {forward && <SharePicker source={{ message: forward }} close={() => setForward(null)} />}
      <MessageActionsMenu
        open={actionTarget !== null}
        anchorRect={actionTarget?.anchorRect ?? null}
        isOwn={actionIsOwn}
        onReply={() => actionMessage && onReplyTo(actionMessage)}
        {...(actionMessage && canForward(actionMessage)
          ? { onForward: () => setForward(actionMessage) }
          : {})}
        {...(actionMessage
          ? {
              onCopy: () =>
                void copyText(
                  tableId(actionMessage) || !actionMessage.content
                    ? shareLink({ message: actionMessage })
                    : actionMessage.content,
                ),
            }
          : {})}
        {...(actionMessage && !actionMessage.metadata?.forwardedAuthor && !['bar_game_invite','bar_game_invite_status','bar_duel_result'].includes(String(actionMessage.metadata?.type)) && !tableId(actionMessage)
          ? { onEdit: () => onEditMessage(actionMessage) }
          : {})}
        onDelete={() => actionMessage && onDeleteId(actionMessage.id)}
        onPickEmoji={onPickEmojiFromMenu}
        onMoreEmoji={onMoreEmoji}
        onClose={onCloseActions}
      />
      <ReactionPicker
        open={pickerTarget !== null}
        anchorRect={pickerTarget?.anchorRect ?? null}
        onPick={onPickFromPicker}
        onClose={() => setPickerTarget(null)}
      />
      <UserProfileSheet
        sender={previewSender}
        onClose={onCloseProfile}
        hideMessageAction={
          isOfficialDialog && previewSender?.userId === dmCounterpart?.userId
        }
      />
      <ChannelPostEditorSheet
        post={editingPost}
        disabled={editChannelPostMut.isPending || deleteChannelPostMut.isPending}
        deleteDisabled={deleteChannelPostMut.isPending}
        onSave={onSaveChannelPost}
        onDelete={onDeleteChannelPost}
        onClose={() => setEditingPost(null)}
      />
      <ChannelPollComposerSheet
        open={pollComposerOpen}
        disabled={sendMut.isPending}
        onSubmit={handleSendPoll}
        onClose={() => setPollComposerOpen(false)}
      />
    </main>
  );
}
