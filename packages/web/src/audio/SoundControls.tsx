import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX, X } from 'lucide-react';
import { AccessibleModal } from '../components/AccessibleModal.js';
import { PreferenceToggle as Toggle } from '../components/PreferenceToggle.js';
import {
  channels,
  change,
  enabled,
  games,
  localChange,
  rooms,
  sections,
  usePreferences,
  type Room,
  type Channel,
} from './preferences';
import './sound-controls.css';

const hints: Record<keyof typeof sections, string> = {
  city: 'Улица, транспорт и погода',
  home: 'Домашняя атмосфера',
  locker: 'Шкафчики и экипировка',
  shop: 'Фон и покупки',
  bar: 'Музыка, гости и посуда',
  games: 'Все семь игр за столами',
  hockey: 'Лёд, шайба и трибуны',
  training: 'Каток, дорожка и штанга',
  work: 'Заливка льда и уборка снега',
  season: 'История и праздничные события',
  messages: 'Личные сообщения и дуэли',
  rewards: 'Подарки, победы и новый уровень',
};
function Levels({ room }: { room?: Room }) {
  const p = usePreferences();
  const names = {
    ...channels,
    ambient:
      room === 'bar' || (room && room in games)
        ? 'Разговоры и посуда'
        : room === 'city'
          ? 'Улица'
          : room === 'hockey'
            ? 'Трибуны и площадка'
            : 'Окружение',
  };
  const keys = (Object.keys(channels) as Channel[]).filter(
    (k) =>
      !room ||
      k === 'effects' ||
      (k === 'music'
        ? room in games || ['city', 'hockey', 'bar'].includes(room)
        : room !== 'billiards'),
  );
  return (
    <div className="sound-levels">
      {keys.map((k) => {
        const value = room ? (p.local[room]?.[k] ?? 100) : p[k];
        return (
          <label key={k} data-no-drag-scroll="true">
            <span>{names[k]}</span>
            <output>{value}%</output>
            <input
              aria-label={names[k]}
              type="range"
              min="0"
              max="100"
              value={value}
              aria-valuetext={value + '%'}
              style={{ '--fill': value + '%' } as CSSProperties}
              onChange={(e) => {
                const n = e.currentTarget.valueAsNumber;
                if (room) localChange(room, { [k]: n });
                else change({ [k]: n });
              }}
            />
          </label>
        );
      })}
    </div>
  );
}
function Master() {
  const p = usePreferences();
  return (
    <Toggle
      label="Весь звук в игре"
      hint={p.master ? 'Звук включён' : 'Настройки громкости сохранены'}
      checked={p.master}
      disabled={false}
      onToggle={() => change({ master: !p.master })}
    />
  );
}
function LocalToggle({ room, hint }: { room: Room; hint: string }) {
  const p = usePreferences(),
    checked = p.local[room]?.enabled !== false;
  return (
    <Toggle
      label={rooms[room]}
      hint={hint}
      checked={checked}
      disabled={false}
      onToggle={() => localChange(room, { enabled: !checked })}
    />
  );
}
export function SoundSettings() {
  const p = usePreferences();
  return (
    <section className="sound-settings" aria-label="Настройки звука">
      <div className="sound-group">
        <Master />
        <Levels />
        <Toggle
          label="Звуки интерфейса"
          hint="Подтверждения и оповещения"
          checked={p.ui}
          disabled={false}
          onToggle={() => change({ ui: !p.ui })}
        />
        <Toggle
          label="Вибрация"
          hint="Работает отдельно от звука"
          checked={p.vibration}
          disabled={false}
          onToggle={() => change({ vibration: !p.vibration })}
        />
      </div>
      <h3>Звук по разделам</h3>
      <p className="sound-help">
        Удерживай кнопку динамика, чтобы настроить громкость в конкретном разделе.
      </p>
      <div className="sound-group">
        {(Object.keys(sections) as (keyof typeof sections)[]).map((room) => (
          <LocalToggle key={room} room={room} hint={hints[room]} />
        ))}
      </div>
    </section>
  );
}
export function SoundPanel({ room, close }: { room: Room; close: () => void }) {
  const p = usePreferences();
  return (
    <AccessibleModal
      title={rooms[room]}
      onClose={close}
      cardClassName="sound-panel"
      headerAction={
        <button className="icon-btn" aria-label="Закрыть" onClick={close}>
          <X size={18} />
        </button>
      }
    >
      <div className="sound-group">
        <Toggle
          label="Звук здесь"
          hint="Только для этого раздела"
          disabled={false}
          checked={p.local[room]?.enabled !== false}
          onToggle={() => localChange(room, { enabled: p.local[room]?.enabled === false })}
        />
        <Levels room={room} />
        <p className="sound-help">100% соответствует общей громкости в настройках.</p>
        {room in games && p.local.games?.enabled === false && (
          <LocalToggle room="games" hint="Звук всех барных игр выключен" />
        )}
        <Master />
      </div>
      <div className="modal-actions">
        <button type="button" className="modal-primary btn btn--cta" onClick={close}>
          Готово
        </button>
      </div>
    </AccessibleModal>
  );
}
export function SoundButton({ room, className = '' }: { room: Room; className?: string }) {
  const p = usePreferences();
  const [open, setOpen] = useState(false);
  const timer = useRef<number>(),
    held = useRef(false);
  const clear = () => {
    window.clearTimeout(timer.current);
  };
  useEffect(() => clear, []);
  const on = enabled(room);
  const blocked = !p.master || (room in games && p.local.games?.enabled === false);
  const label = blocked ? 'Настройки звука' : on ? 'Выключить звук' : 'Включить звук';
  return (
    <>
      <button
        className={'icon-btn sound-button ' + className}
        type="button"
        aria-label={label}
        title={label + ' · Удерживайте для настройки'}
        aria-haspopup="dialog"
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          clear();
          held.current = false;
          timer.current = window.setTimeout(() => {
            held.current = true;
            setOpen(true);
          }, 480);
        }}
        onPointerUp={clear}
        onPointerCancel={clear}
        onPointerLeave={clear}
        onContextMenu={(e) => {
          e.preventDefault();
          clear();
          held.current = true;
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setOpen(true);
          }
        }}
        onClick={(e) => {
          e.stopPropagation();
          if (held.current && e.detail) {
            held.current = false;
            return;
          }
          if (blocked) setOpen(true);
          else localChange(room, { enabled: !on });
        }}
      >
        {on ? <Volume2 size={19} /> : <VolumeX size={19} />}
      </button>
      {open && <SoundPanel room={room} close={() => setOpen(false)} />}
    </>
  );
}
