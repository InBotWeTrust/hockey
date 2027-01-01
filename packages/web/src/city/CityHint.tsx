import type { ReactNode, Ref } from 'react';
import './city-tour.css';
import '../components/guide-bubble.css';

export function CityHint({
  label,
  title,
  children,
  actions,
  footer,
  cardRef,
  className,
  tip,
}: {
  label: string;
  title: string;
  children: ReactNode;
  actions: ReactNode;
  footer?: ReactNode;
  cardRef?: Ref<HTMLElement>;
  className?: string;
  tip?: 'top' | 'bottom';
}) {
  return (
    <aside
      ref={cardRef}
      className={className ? 'city-tour guide-bubble ' + className : 'city-tour guide-bubble'}
      aria-label={label}
      data-tip={tip}
    >
      <div className="guide-heading">
        <h2>{title}</h2>
      </div>
      <p>{children}</p>
      <div className="guide-buttons">{actions}</div>
      {footer}
    </aside>
  );
}
