import { useEffect, useRef, useState } from 'react';
import { Check, Link2, Search, Send, Share2, UsersRound, X } from 'lucide-react';
import { apiFetch } from '../../api/apiFetch.js';
import { AccessibleModal } from '../../components/AccessibleModal.js';
import { copyText } from '../../platform/clipboard.js';
import { isNativeAndroid } from '../../platform/runtime.js';
import {
  fetchChatList,
  searchUsers,
  type ChatMessageDTO,
  type UserPickerItem,
  type ChatDTO,
} from '../api.js';
import { UserAvatar } from './UserAvatar.js';
import './share.css';

type Target = { chatId: string } | { userId: string };
type Entry = { key: string; name: string; avatar: string | null; target: Target; kind: string };
type Source = { roomId: string } | { message: ChatMessageDTO };
export function tableId(message: ChatMessageDTO) {
  const m = message.metadata;
  return (m?.type === 'durak_table' || (m?.type === 'bar_game_invite' && m.party === true)) &&
    typeof m.roomId === 'string'
    ? m.roomId
    : null;
}
export function canForward(message: ChatMessageDTO) {
  return !message.isDeleted && (message.metadata?.type == null || !!tableId(message));
}
export function shareLink(source: Source) {
  const origin = isNativeAndroid() ? 'https://ultimatehockey.ru' : window.location.origin;
  if ('roomId' in source) return origin + '/bar/cards/join/' + source.roomId;
  const id = tableId(source.message);
  return (
    origin +
    (id ? '/bar/cards/join/' + id : '/chat/' + source.message.chatId + '?goto=' + source.message.id)
  );
}
export function SharePicker({ source, close }: { source: Source; close: () => void }) {
  const [q, setQ] = useState('');
  const [searching, setSearching] = useState(false);
  const [chats, setChats] = useState<ChatDTO[]>([]);
  const [users, setUsers] = useState<UserPickerItem[]>([]);
  const [selected, setSelected] = useState<Entry[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const sending = useRef(false);
  const request = useRef('');
  const link = shareLink(source);
  const search = q.trim().toLocaleLowerCase('ru');
  useEffect(() => {
    let active = true;
    void fetchChatList()
      .then((rows) => {
        if (active) setChats(rows);
      })
      .catch(() => {
        if (active) setNotice('Не удалось загрузить диалоги.');
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    setUsers([]);
    setSearching(!!search);
    if (!search) return;
    let active = true;
    const timer = setTimeout(
      () =>
        void searchUsers(search)
          .then((rows) => {
            if (active) setUsers(rows);
          })
          .catch(() => {
            if (active) setNotice('Не удалось найти игроков.');
          })
          .finally(() => {
            if (active) setSearching(false);
          }),
      250,
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [search]);
  const entries: Entry[] = chats
    .filter((c) => c.type !== 'channel')
    .sort((a, b) => (b.lastMessageAt ?? '').localeCompare(a.lastMessageAt ?? ''))
    .map((c) => ({
      key: c.dmCounterpart?.userId ?? c.id,
      name: c.dmCounterpart?.displayName ?? c.name ?? 'Чат',
      avatar: c.dmCounterpart?.avatarUrl ?? c.avatarUrl ?? null,
      target: { chatId: c.id },
      kind: c.type === 'direct' ? 'Диалог' : 'Чат',
    }))
    .filter((e) => e.name.toLocaleLowerCase('ru').includes(search));
  for (const u of users)
    if (u.accountKind !== 'official' && !entries.some((e) => e.key === u.userId))
      entries.push({
        key: u.userId,
        name: u.displayName,
        avatar: u.avatarUrl,
        target: { userId: u.userId },
        kind: 'Игрок',
      });
  const toggle = (e: Entry) => {
    if (sending.current) return;
    request.current = '';
    setNotice('');
    setSelected((list) =>
      list.some((i) => i.key === e.key) ? list.filter((i) => i.key !== e.key) : [...list, e],
    );
  };
  const send = async () => {
    if (sending.current || !selected.length) return;
    sending.current = true;
    setBusy(true);
    request.current ||= crypto.randomUUID();
    try {
      await apiFetch('/chat/share', {
        method: 'POST',
        body: JSON.stringify({
          requestId: request.current,
          source: 'roomId' in source ? source : { messageId: source.message.id },
          targets: selected.map((e) => e.target),
        }),
      });
      close();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Не удалось отправить. Повтори попытку.');
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };
  const systemShare = typeof navigator.share === 'function';
  const avatar = (e: Entry, size: number) =>
    e.kind === 'Чат' && !e.avatar ? (
      <span className="share-group" style={{ width: size, height: size }}>
        <UsersRound size={Math.round(size * 0.55)} aria-hidden />
      </span>
    ) : (
      <UserAvatar
        name={e.name}
        avatarUrl={e.avatar}
        size={size}
        style={{ background: 'var(--share-avatar)', color: 'var(--share-accent)' }}
      />
    );
  return (
    <AccessibleModal
      title={'roomId' in source ? 'Поделиться столом' : 'Переслать'}
      cardClassName="share-picker"
      onRequestClose={close}
      headerAction={
        <button className="icon-btn" aria-label="Закрыть" onClick={close}>
          <X size={18} />
        </button>
      }
    >
      <div className="share-body">
        <div className="share-search">
          <Search size={18} aria-hidden />
          <input
            type="search"
            aria-label="Игроки и чаты"
            placeholder="Поиск игроков и чатов"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          {q && (
            <button aria-label="Очистить поиск" onClick={() => setQ('')}>
              <X size={15} />
            </button>
          )}
        </div>
        {selected.length > 0 && (
          <div className="share-selected">
            {selected.map((e) => (
              <button key={e.key} onClick={() => toggle(e)} aria-label={'Убрать ' + e.name}>
                {avatar(e, 22)}
                <span>{e.name}</span>
                <X size={13} aria-hidden />
              </button>
            ))}
          </div>
        )}
        <div className="share-heading">
          <span>{search ? 'Результаты' : 'Последние диалоги'}</span>
          <span aria-label={'Выбрано ' + selected.length + ' из 5'}>{selected.length} / 5</span>
        </div>
        <div className="share-list">
          {entries.map((e) => {
            const active = selected.some((i) => i.key === e.key);
            return (
              <button
                key={e.key}
                aria-pressed={active}
                disabled={busy || (!active && selected.length >= 5)}
                onClick={() => toggle(e)}
              >
                {avatar(e, 38)}
                <span className="share-identity">
                  {e.name}
                  <small>{e.kind}</small>
                </span>
                <i aria-hidden="true">{active && <Check size={14} strokeWidth={3} />}</i>
              </button>
            );
          })}
          {!entries.length && (
            <p className="modal-copy">
              {searching
                ? 'Ищем игроков…'
                : search
                  ? 'Совпадений нет'
                  : 'Введи имя игрока для поиска'}
            </p>
          )}
        </div>
        {'message' in source && source.message.metadata?.party === true && (
          <small>Пересылается общая ссылка. Личное место останется за тобой.</small>
        )}
        {notice && (
          <p role="status" className="modal-copy">
            {notice}
          </p>
        )}
        <div className="share-actions">
          <button
            className="modal-primary btn btn--cta"
            disabled={busy || !selected.length}
            onClick={() => void send()}
          >
            <Send size={17} aria-hidden />
            Отправить{selected.length ? ' · ' + selected.length : ''}
          </button>
          <div className="share-shortcuts">
            <button
              aria-label="Скопировать ссылку"
              onClick={() =>
                void copyText(link).then((ok) =>
                  setNotice(ok ? 'Ссылка скопирована' : 'Не удалось скопировать ссылку'),
                )
              }
            >
              <Link2 size={18} aria-hidden />
              {systemShare ? 'Копировать' : 'Скопировать ссылку'}
            </button>
            {systemShare && (
              <button
                aria-label="Поделиться через…"
                onClick={() =>
                  void navigator.share({ url: link }).catch((e: unknown) => {
                    if (!(e instanceof Error && e.name === 'AbortError'))
                      setNotice('Не удалось поделиться ссылкой');
                  })
                }
              >
                <Share2 size={17} aria-hidden />
                Ещё
              </button>
            )}
          </div>
        </div>
      </div>
    </AccessibleModal>
  );
}
