import { fatiguePercent, type openForecast } from './fatigue';

function duration(ms: number) {
  const seconds = Math.max(1, Math.round(ms / 1000));
  const minutes = Math.floor(seconds / 60);
  if (!minutes) return seconds + ' с';
  return minutes + ' мин' + (seconds % 60 ? ' ' + (seconds % 60) + ' с' : '');
}

export function FatigueForecast({
  title,
  activeMs,
  approximate,
  rows,
}: ReturnType<typeof openForecast>) {
  return (
    <section className="gym-load ice-load" aria-label="Прогноз усталости" aria-live="polite">
      <h3>
        {title}
        <span>
          {approximate && '≈ '}
          {duration(activeMs)}
        </span>
      </h3>
      {rows.map(({ name, before, after }) => (
        <div key={name}>
          <span>{name}</span>
          <strong>
            {fatiguePercent(before)} → {fatiguePercent(after)}
          </strong>
        </div>
      ))}
    </section>
  );
}
