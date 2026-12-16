import { lazy, Suspense, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { apiFetch } from '../api/apiFetch';
import { TreeOrnaments } from '../newYear/Ornaments';
import '../newYear/ornaments.css';

const Cup = lazy(() => import('../newYear/Cup.jsx'));

export function HolidayTree({ owner }: { owner: string | undefined }) {
  const [open, setOpen] = useState(false);
  const [cleared, setCleared] = useState<number[]>([]);
  useEffect(() => {
    if (!owner) return;
    let active = true;
    apiFetch<{ cleared: number[] }>('/new-year')
      .then((state) => {
        // A Cup opened while the map was loading may already have newer results.
        if (active) setCleared((current) => (current.length ? current : state.cleared));
      })
      .catch(() => {
        /* Opening the Cup refreshes progress. */
      });
    return () => {
      active = false;
    };
  }, [owner]);

  return (
    <>
      <button
        type="button"
        className="district-holiday-tree"
        aria-label="Открыть Кубок Деда Мороза"
        onClick={() => setOpen(true)}
      >
        <TreeOrnaments cleared={new Set(cleared)} />
      </button>
      {open &&
        createPortal(
          <Suspense fallback={<div role="status">Готовим площадку…</div>}>
            <Cup close={() => setOpen(false)} onProgress={setCleared} />
          </Suspense>,
          document.body,
        )}
    </>
  );
}
