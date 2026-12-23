import { useEffect, useState, type ReactNode } from 'react';
import { Shield, Shirt } from 'lucide-react';
import './career-solo.css';
import './career-locker-room.css';

export function CareerSoloPanel({
  skater,
  goalieFatigue,
  withGear = false,
  children,
}: {
  skater: { player: { fatigue: number } };
  goalieFatigue?: number | null | undefined;
  withGear?: boolean;
  children?: ReactNode;
}) {
  return (
    <section
      className={withGear ? 'glass career-solo career-solo--gear' : 'glass career-solo'}
      aria-label="Подготовка хоккеиста"
    >
      <div className="career-fatigue-pair">
        <FatigueBar value={skater.player.fatigue} />
        {goalieFatigue != null && <FatigueBar value={goalieFatigue} goalie />}
      </div>
      {children}
    </section>
  );
}

export function FatigueBar({ value, goalie = false }: { value: number; goalie?: boolean }) {
  const fatigue = Math.round(value);
  const Icon = goalie ? Shield : Shirt;
  return (
    <div className="career-fatigue-bar">
      <strong>
        <Icon size={16} strokeWidth={1.6} /> {goalie ? 'Вратарь' : 'Хоккеист'}
      </strong>
      <span>
        Усталость <b>{fatigue}%</b>
      </span>
      <span
        className="career-track"
        data-tone="fatigue"
        role="progressbar"
        aria-label={goalie ? 'Усталость вратаря' : 'Усталость'}
        aria-valuenow={fatigue}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <i style={{ width: fatigue + '%' }} />
      </span>
    </div>
  );
}

export function IceIndicator({
  value,
  label,
  gear = false,
  goalie = false,
}: {
  value: number;
  label: string;
  gear?: boolean;
  goalie?: boolean;
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const timeout = window.setTimeout(() => setOpen(false), 2400);
    return () => window.clearTimeout(timeout);
  }, [open]);
  const pct = Math.min(100, Math.max(0, value));
  const color = gear ? (pct <= 10 ? '#d82d35' : '#087fc5') : pct >= 70 ? '#d82d35' : '#df7b12';
  return (
    <button
      type="button"
      className="icon-btn career-ring"
      aria-label={label}
      aria-expanded={open}
      onClick={() => setOpen(!open)}
      data-gear={gear || goalie}
    >
      <svg viewBox="0 0 40 40" width="40" height="40" fill="none" aria-hidden="true">
        <circle cx="20" cy="20" r="17" stroke="#1b345537" strokeWidth="2" />
        <circle
          cx="20"
          cy="20"
          r="17"
          stroke={color}
          strokeWidth="2"
          transform="rotate(-90 20 20)"
          pathLength="100"
          strokeDasharray={pct + ' 100'}
          strokeLinecap={pct ? 'round' : 'butt'}
        />
        {gear && (
          <path
            d="M27 11l-7 17h-8v-3h6l6-14"
            stroke="currentColor"
            strokeLinejoin="round"
            strokeWidth="1.5"
          />
        )}
      </svg>
      {goalie ? (
        <Shield size={18} strokeWidth={1.5} aria-hidden="true" />
      ) : (
        !gear && <Shirt size={18} strokeWidth={1.5} aria-hidden="true" />
      )}
      {open && <span>{label}</span>}
    </button>
  );
}

export function CareerGains({
  units,
  goalie = false,
}: {
  units?: number[] | undefined;
  goalie?: boolean;
}) {
  if (!units) return null;
  return (
    <section
      className="career-gains"
      aria-label={goalie ? 'Прогресс вратаря' : 'Прогресс хоккеиста'}
    >
      {(goalie ? ['Скорость', 'Защита', 'Выносливость'] : ['Сила', 'Скорость', 'Выносливость']).map(
        (name, i) => (
          <span key={name}>
            {name}
            <b>
              {units[i]
                ? '+' + (units[i]! / 300).toLocaleString('ru-RU', { maximumFractionDigits: 3 })
                : '0'}
            </b>
          </span>
        ),
      )}
    </section>
  );
}
