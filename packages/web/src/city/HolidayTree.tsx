import { sound } from '../audio/world.js';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { apiFetch } from '../api/apiFetch';
import { TreeOrnaments } from '../newYear/Ornaments';
import '../newYear/ornaments.css';

const Cup = lazy(() => import('../newYear/Cup.jsx'));

export function HolidayTree({ owner, enabled }: { owner: string | undefined; enabled: boolean }) {
  const tree = useRef<HTMLButtonElement>(null);
  const [arriving, setArriving] = useState(-1);
  const [open, setOpen] = useState(false);
  const [ornaments, setOrnaments] = useState<number[]>([]);
  useEffect(() => {
    if (!owner || !enabled) return;
    let active = true;
    apiFetch<{ cleared: number[]; ornaments?: number[] }>('/new-year')
      .then((state) => {
        // A Cup opened while the map was loading may already have newer results.
        if (active)
          setOrnaments((current) =>
            current.length ? current : (state.ornaments ?? state.cleared),
          );
      })
      .catch(() => {
        /* Opening the Cup refreshes progress. */
      });
    return () => {
      active = false;
    };
  }, [owner, enabled]);

  return (
    <>
      {enabled && (
        <button
          ref={tree}
          type="button"
          className="district-holiday-tree"
          aria-label="Открыть Кубок Деда Мороза"
          onClick={() => {
            setArriving(-1);
            setOpen(true);
          }}
        >
          <TreeOrnaments ornaments={ornaments} arriving={arriving} />
        </button>
      )}
      {open &&
        createPortal(
          <Suspense fallback={<div role="status">Готовим площадку…</div>}>
            <Cup
              close={() => setOpen(false)}
              onProgress={setOrnaments}
              onFinish={(levels, ball) => {
                setOrnaments(levels);
                setArriving(ball === null ? -1 : levels.lastIndexOf(ball));
  if(ball!==null)sound('ornament');
                setOpen(false);
                tree.current?.scrollIntoView?.({
                  inline: 'center',
                  block: 'nearest',
                  behavior: 'instant',
                });
              }}
            />
          </Suspense>,
          document.body,
        )}
    </>
  );
}
