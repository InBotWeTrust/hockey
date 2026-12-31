import type { ReactNode } from 'react';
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

export function CareerGains({
  units,
  levels,
  goalie = false,
}: {
  units?: number[] | undefined;
  levels?: number[] | undefined;
  goalie?: boolean;
}) {
  const values = levels ?? units?.map((value) => value / 300);
  if (!values) return null;
  return (
    <section
      className="career-gains"
      style={{ flexWrap: 'wrap' }}
      aria-label={goalie ? 'Прогресс вратаря' : 'Прогресс хоккеиста'}
    >
      {!levels && <small style={{ width: '100%', textAlign: 'center' }}>Очки развития</small>}
      {(goalie ? ['Скорость', 'Защита', 'Выносливость'] : ['Сила', 'Скорость', 'Выносливость']).map(
        (name, i) => (
          <span key={name}>
            {name}
            <b>
              {values[i]
                ? '+' + values[i]!.toLocaleString('ru-RU', { maximumFractionDigits: values[i]! < 0.0005 ? 4 : 3 })
                : '0'}
            </b>
          </span>
        ),
      )}
    </section>
  );
}
