import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { X } from 'lucide-react';
import { BarRatingTab } from '../components/duel/BarRatingTab';
import { UserProfileSheet } from '../chat/components/UserProfileSheet.js';
import { useAuthStore } from '../auth/authStore.js';
import { SegmentedTabs } from '../components/SegmentedTabs';
import { BarGamesLobby } from './games/BarGamesLobby.js';
import { availableBarGames } from './useBarNovice.js';
function currentSeason() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Moscow',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(new Date());
  return (
    parts.find((x) => x.type === 'year')!.value + '-' + parts.find((x) => x.type === 'month')!.value
  );
}
import type { OnlineBarGame } from './barLobbyNavigation';
import type { UserPickerItem } from '../chat/api';
export function Scoreboard({
  novice,
  style,
  label,
  disabled,
  paused,
  selection,
  onChoose,
  onOpen,
  onResume,
}: {
  novice: boolean;
  onResume: () => void;
  selection: OnlineBarGame | null;
  onChoose: (id: OnlineBarGame) => void;
  style: CSSProperties;
  label: string;
  disabled: boolean;
  paused: boolean;
  onOpen: (id: OnlineBarGame) => void;
}) {
  const games = availableBarGames(novice);
  const [automaticIndex, setAutomaticIndex] = useState(0);
  const index =
    selection === null ? automaticIndex % games.length : Math.max(0, games.findIndex((game) => game.id === selection));
  const screen = useRef<HTMLButtonElement>(null);
  const wheelGesture = useRef({ at: -Infinity, delta: 0, done: false });
  const start = useRef<{ id: number; x: number; y: number; moved: boolean } | null>(null);
  const blockClick = useRef(false);
  const [direction, setDirection] = useState(1);
  const step = (delta: number) => {
    setDirection(delta);
    onChoose(games[(index + delta + games.length) % games.length]!.id);
  };
  const [held, setHeld] = useState(false);
  const item = games[index]!;
  useEffect(() => {
    const el = screen.current;
    if (!el || disabled || paused) return;
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey || !e.cancelable) return;
      const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (!delta) return;
      e.preventDefault();
      e.stopPropagation();
      const g = wheelGesture.current;
      if (e.timeStamp - g.at > 180 || g.delta * delta < 0) {
        g.delta = 0;
        g.done = false;
      }
      g.at = e.timeStamp;
      g.delta += delta * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? el.clientWidth : 1);
      if (!g.done && Math.abs(g.delta) >= 16) {
        g.done = true;
        step(g.delta > 0 ? 1 : -1);
      }
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [disabled, paused, step]);
  useEffect(() => {
    if (disabled || paused || held || typeof window.matchMedia !== 'function') return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
    let timer: number | undefined;
    const sync = () => {
      window.clearTimeout(timer);
      if (document.hidden || reduce.matches) return;
      timer = window.setTimeout(
        () => {
          setDirection(1);
          setAutomaticIndex((index + 1) % games.length);
          if (selection !== null) onResume();
        },
        selection === null ? 4500 : 10000,
      );
    };
    sync();
    document.addEventListener('visibilitychange', sync);
    reduce.addEventListener('change', sync);
    return () => {
      window.clearTimeout(timer);
      reduce.removeEventListener('change', sync);
      document.removeEventListener('visibilitychange', sync);
    };
  }, [disabled, paused, held, selection, index, games.length, onResume]);
  return (
    <button
      ref={screen}
      className="bar-map-target"
      data-map-target="scoreboard"
      style={style}
      disabled={disabled}
      aria-label={label}
      aria-description={item.label + ' · Листайте влево или вправо'}
      data-own-pan=""
      onPointerDown={(e) => {
        if (e.button !== 0 || !e.isPrimary) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
        blockClick.current = false;
        setHeld(true);
      }}
      onPointerMove={(e) => {
        const d = start.current;
        if (d && d.id === e.pointerId && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 8)
          d.moved = true;
      }}
      onPointerUp={(e) => {
        const d = start.current;
        if (!d || d.id !== e.pointerId) return;
        start.current = null;
        setHeld(false);
        const dx = e.clientX - d.x,
          dy = e.clientY - d.y;
        blockClick.current = d.moved || Math.hypot(dx, dy) > 8;
        if (Math.abs(dx) >= 20 && Math.abs(dx) > Math.abs(dy) * 1.2) step(dx < 0 ? 1 : -1);
      }}
      onLostPointerCapture={(e) => {
        if (start.current?.id !== e.pointerId) return;
        start.current = null;
        blockClick.current = true;
        setHeld(false);
      }}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        step(e.key === 'ArrowRight' ? 1 : -1);
      }}
      onClick={(e) => {
        if (e.detail !== 0 && blockClick.current) {
          e.preventDefault();
          return;
        }
        onOpen(item.id);
      }}
    >
      <span className="rating-tv" data-direction={direction} aria-hidden="true">
        <svg viewBox="0 0 200 120" preserveAspectRatio="none" fill="none">
          <defs>
            <linearGradient id="tv-arena" x2=".28" y2="1">
              <stop stopColor="#04142b" />
              <stop offset=".44" stopColor="#1253a7" />
              <stop offset=".8" stopColor="#062361" />
              <stop offset="1" stopColor="#010c26" />
            </linearGradient>
            <linearGradient id="tv-beam" x2="0" y2="1">
              <stop stopColor="#a1eeff" stopOpacity=".45" />
              <stop offset="1" stopColor="#358fff" stopOpacity="0" />
            </linearGradient>
            <linearGradient id="tv-ribbon">
              <stop stopColor="#ac0824" />
              <stop offset=".55" stopColor="#f62b42" />
              <stop offset="1" stopColor="#bd0926" />
            </linearGradient>
            <linearGradient id="tv-ice" x2="0" y2="1">
              <stop stopColor="#fff" />
              <stop offset=".68" stopColor="#f5fbff" />
              <stop offset="1" stopColor="#acd6ff" />
            </linearGradient>
          </defs>
          <rect width="200" height="120" fill="url(#tv-arena)" />
          <path fill="#0c3775" d="M37 0H142L65 120H-40Z" />
          <path fill="#1675dd" opacity=".6" d="M115 0H125L48 120H38Z M170 0H239L162 120H93Z" />
          <path fill="#06214c" d="M215 0H235L163 120H143Z" />
          <path
            stroke="#74eaff"
            strokeWidth="1.2"
            opacity=".7"
            d="M131 0L54 120 M207 0L130 120 M43 0L-34 120"
          />
          <path d="M109 16L152 16L99 80H18Z M159 15L191 8L185 68H97Z" fill="url(#tv-beam)" />
          <path d="M94 14Q146 22 210 2" stroke="#001335" strokeWidth="9" />
          <path
            d="M94 14Q146 22 210 2"
            stroke="#dbfdff"
            strokeWidth="3"
            strokeDasharray="4 3"
            className="rating-tv__lights"
          />
          <path d="M0 85L200 57V76L0 108Z" fill="#041734" opacity=".34" />
          <path
            d="M0 106L200 99M0 113L200 103M112 108L92 120M45 109L-8 120M151 108L185 120"
            stroke="#75dcff"
            opacity=".5"
          />
          <g transform="translate(11 8) skewX(-12)" fill="white">
            <rect width="20" height="17" fill="#ed193d" />
            <text x="4" y="14" fontSize="16">
              4
            </text>
            <text x="24" y="13" fontSize="12" letterSpacing=".4">
              ПЕРИОД
            </text>
          </g>
          <text
            transform="translate(12 67) skewX(-10)"
            textLength="174"
            lengthAdjust="spacingAndGlyphs"
            fontSize="37"
            fill="url(#tv-ice)"
            className="rating-tv__title"
          >
            РЕЙТИНГИ
          </text>
          <g transform="translate(12 76)">
            <path d="M5 0H174L168 25H0Z" fill="#021839" />
            <path d="M5 0H36L30 25H0Z" fill="url(#tv-ribbon)" />
            <path d="M15 6L25 12.5L15 19Z" fill="white" />
            <path d="M39 0H164L158 25H33Z" fill="#effaff" />
            <path d="M167 0H174L168 25H161Z M177 0H180L174 25H171Z" fill="#f32348" />
            <g key={item.id} className="rating-tv__caption">
              <text
                textAnchor="middle"
                x="98"
                y="18"
                fontSize={item.label.length > 9 ? 13 : 15}
                fill="#071f48"
                letterSpacing=".3"
              >
                {item.label.toUpperCase()}
              </text>
            </g>
          </g>
          <g transform="translate(100 109) skewX(-12)">
            {games.map((game, i) => (
              <rect
                key={game.id}
                x={(i - (games.length - 1) / 2) * 13 - 5}
                width="10"
                height="3"
                fill={i === index ? '#fff' : '#94cfff'}
                opacity={i === index ? 1 : 0.45}
              />
            ))}
          </g>
        </svg>
        <span key={index} className="rating-tv__wipe" />
      </span>
      {!disabled && (
        <span className="bar-map-pulse" aria-hidden="true">
          <span className="bar-map-pulse__ring" />
        </span>
      )}
    </button>
  );
}
export type TerminalTab = 'play' | 'rating';

export function BarTerminal({
  novice,
  tab,
  select,
  initial,
  onChoose,
  close,
}: {
  novice: boolean;
  tab: TerminalTab;
  select: (tab: TerminalTab) => void;
  initial: OnlineBarGame;
  onChoose: (game: OnlineBarGame) => void;
  close: () => void;
}) {
  const currentUserId = useAuthStore((s) => s.user?.id ?? null);
  const [profile, setProfile] = useState<UserPickerItem | null>(null);
  const [season, setSeason] = useState(currentSeason);
  const [rulesOpen, setRulesOpen] = useState(false);
  useEffect(() => {
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('[role=dialog]'))
        close();
    }
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [close]);
  return (
    <section
      className="bar-space__actions bar-space__actions--terminal"
      aria-label="Играть онлайн"
      data-tab={tab}
    >
      <div className="bar-terminal-header">
        <span>Играть онлайн</span>
        <button className="icon-btn" aria-label="Закрыть терминал" onClick={close}>
          <X size={19} />
        </button>
      </div>
      <SegmentedTabs<TerminalTab>
        ariaLabel="Разделы онлайн-игр"
        activeTab={tab}
        items={[
          { id: 'play', label: 'Играть' },
          { id: 'rating', label: 'Рейтинг' },
        ]}
        onChange={select}
      />
      <BarGamesLobby
        novice={novice}
        initial={initial}
        onChoose={onChoose}
        embedded
        rating={
          tab === 'rating'
            ? {
                openRules: () => setRulesOpen(true),
                render: (game) => (
                  <BarRatingTab
                    scope={game}
                    currentUserId={currentUserId}
                    seasonKey={season}
                    setSeasonKey={setSeason}
                    rulesOpen={rulesOpen}
                    closeRules={() => setRulesOpen(false)}
                    onOpenProfile={setProfile}
                  />
                ),
              }
            : undefined
        }
      />
      {profile && <UserProfileSheet sender={profile} onClose={() => setProfile(null)} />}
    </section>
  );
}
