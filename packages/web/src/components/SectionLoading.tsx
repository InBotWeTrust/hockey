import './section-loading.css';

/** Route/data loading stays inside its section; only startup may lock the app. */
export function SectionLoading({
  message = 'Идёт загрузка…',
  retry,
}: {
  message?: string;
  retry?: () => void;
}): JSX.Element {
  return (
    <div className="section-loading" role={retry ? 'alert' : 'status'} aria-live="polite">
      {!retry && (
        <span className="section-loading__puck" aria-hidden="true">
          <svg width="36" height="36" viewBox="-24 -24 48 48" fill="currentColor">
            <g transform="rotate(-13)">
              <ellipse cy="-3" rx="10" ry="4" />
              <path d="M-10 -1.2a10 4 0 0 0 20 0V3a10 4 0 0 1-20 0Z" />
            </g>
          </svg>
        </span>
      )}
      <span className={retry ? undefined : 'visually-hidden'}>{message}</span>
      {retry && <button type="button" className="btn btn--cta" onClick={retry}>Повторить</button>}
    </div>
  );
}
