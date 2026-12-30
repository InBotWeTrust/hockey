import { useEffect, useState } from 'react';
import { TournamentStandingsTable } from '../../tournament/TournamentStandingsTable.js';
import './DuelRatingTable.css';

export function DuelRatingTable(props: {
  rows: Array<Record<string, unknown>>;
  currentUserId: string | null;
  onPlayerClick: (row: Record<string, unknown>) => void;
}) {
  const [row, setRow] = useState<HTMLTableRowElement | null>(null);
  const [offscreen, setOffscreen] = useState<HTMLTableRowElement | null>(null);

  useEffect(() => {
    if (!row || typeof IntersectionObserver === 'undefined') return;
    let root = row.parentElement;
    while (root && !/^(auto|scroll)$/.test(getComputedStyle(root).overflowY)) {
      root = root.parentElement;
    }
    const header = row.closest('table')?.tHead;
    const inset =
      header && getComputedStyle(header).position === 'sticky' ? header.offsetHeight : 0;
    const observer = new IntersectionObserver(
      ([entry]) =>
        setOffscreen(entry?.isIntersecting && entry.intersectionRatio >= 0.65 ? null : row),
      { root, rootMargin: `-${inset}px 0px 0px`, threshold: [0, 0.65] },
    );
    observer.observe(row);
    return () => observer.disconnect();
  }, [row]);

  const current =
    row && row === offscreen
      ? props.rows.find((item) => String(item.user_id) === props.currentUserId)
      : undefined;
  const table = {
    ...props,
    regularSource: 'head_to_head',
    dailyMetric: null,
    variant: 'duel-rating',
  } as const;

  return (
    <div className="duel-rating-standings">
      <TournamentStandingsTable {...table} currentUserRowRef={setRow} />
      {current && (
        <div className="duel-rating-pin" data-testid="duel-rating-pinned-current">
          <TournamentStandingsTable {...table} rows={[current]} hideHeader />
        </div>
      )}
    </div>
  );
}
