import { useGameMenu } from '../city/GameMenuContext.js';
import { X } from 'lucide-react';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { apiFetch } from '../api/apiFetch.js';
import { fetchMyInventory, type EquipmentPatch, type InventoryState } from '../api/inventory.js';
import { SectionPanorama } from '../components/SectionPanorama.js';
import { SectionLoading } from '../components/SectionLoading.js';
import { LocalLockerCabinet, type LockerCategory } from '../components/LocalLockerCabinet.js';
import { GoalieLockerCabinet } from '../components/GoalieLockerCabinet.js';
import { LockerCosmetics, type LockerCosmeticsControls } from '../components/LockerCosmetics.js';
import { CareerRecoveryModal } from './CareerRecoveryModal.js';
import { available, equipped, remaining, type Slot } from './careerLockerItems.js';
import { CareerLockerModal } from './CareerLockerModal.js';
import '../city/city-tour.css';
import './locker-room-screen.css';
import './career-locker-room.css';

interface Athlete {
  fatigue: { total: number };
  skills: { form: { percent: number } }[];
}
interface Career {
  player: Athlete;
  goalie: Athlete | null;
}
const pages = [
  { id: 'hockeyPlayer', label: 'Хоккеист', image: '' },
  { id: 'goalie', label: 'Вратарь', image: '' },
];

export function CareerLockerRoom({
  owner,
  level,
  preview,
}: {
  owner: string;
  preview?: (patch: EquipmentPatch) => Promise<InventoryState>;
  level: 'beginner' | 'amateur' | 'professional';
}) {
  const navigate = useNavigate();
  const { setShortcutHost } = useGameMenu();
  const cosmetics = useRef<LockerCosmeticsControls>(null);
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [slot, setSlot] = useState<Slot | null>(null);
  const [index, setIndex] = useState(0);
  const inventory = useQuery({ queryKey: ['inventory', 'me'], queryFn: fetchMyInventory, enabled: !preview, refetchOnMount:'always' });
  const career = useQuery({
    queryKey: ['career', owner], enabled: !preview,
    queryFn: ({ signal }) => apiFetch<Career>('/me/career', { signal }),
    refetchOnMount: 'always',
  });
  const state = inventory.data;
  const team = career.data;
  const hasGoalie = Boolean(team?.goalie && state?.goalieItems);
  const active = hasGoalie ? index : 0;
  const view = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; x: number; left: number; moved: boolean } | null>(null);
  const blocked = useRef(false);
  const pending = useRef<number | null>(null);
  function select(next: number) {
    setIndex(next);
    const el = view.current;
    if (!el) return;
    pending.current = next;
    el.scrollTo?.({
      left: next * el.clientWidth,
      behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
        ? 'instant'
        : 'smooth',
    });
  }
  function finishDrag(e: PointerEvent<HTMLDivElement>) {
    const start = drag.current;
    if (!start || e.pointerId !== start.id) return;
    drag.current = null;
    if (!start.moved) return;
    e.currentTarget.classList.remove('dragging');
    const dx = start.x - e.clientX;
    select(
      e.type === 'pointerup' && Math.abs(dx) > Math.min(64, e.currentTarget.clientWidth * 0.16)
        ? dx > 0
          ? 1
          : 0
        : active,
    );
  }
  function open(kind: LockerCategory | Slot) {
    if (preview && (kind === 'arena' || kind === 'uniform' || kind === 'recovery')) return;
    if (kind === 'arena' || kind === 'uniform') cosmetics.current?.open(kind);
    else if (kind === 'recovery') setRecoveryOpen(true);
    else setSlot(kind);
  }
  const playerKey = 'hockey.locker.intro.v1:' + owner;
  const goalieKey = 'hockey.locker.goalie-intro.v1:' + owner;
  const guideKey = active ? goalieKey : playerKey;
  const [dismissed, setDismissed] = useState(() => {
    try {
      return new Set(preview ? [] : [playerKey, goalieKey].filter(key => localStorage.getItem(key) === 'seen'));
    } catch { return new Set<string>(); }
  });
  const lastShown = useRef<string | null>(null);
  function dismiss(key: string) {
    setDismissed(previous => new Set(previous).add(key));
  }
  const loaded = level === 'amateur' && hasGoalie && !!state && !inventory.isFetching &&
    !career.isFetching && !inventory.isError && !career.isError;
  const guide = loaded && !dismissed.has(guideKey) && (['stick', 'skates', 'nutrition', 'goalie_protection', 'goalie_skates'] as const)
    .some(kind => available(state, kind).length > 0);
  useEffect(() => {
    const previous = lastShown.current;
    if (previous && previous !== guideKey) {
      dismiss(previous);
      lastShown.current = null;
    }
    if (!guide) return;
    lastShown.current = guideKey;
    if (preview) return;
    try { localStorage.setItem(guideKey, 'seen'); } catch { /* Optional local hint. */ }
  }, [guide, preview, guideKey]);
  return (
    <SectionPanorama
      label="Раздевалка"
      className={'locker-room-scene locker-room-scene--cabinet career-locker' + (guide ? ' welcome-locker' : '')}
      pages={hasGoalie ? pages : pages.slice(0, 1)}
      selected={pages[active]!.id}
      onSelect={(id) => select(id === 'goalie' ? 1 : 0)}
      columns={1}
      swipeEnabled={false}
      panorama={null}
      storageKey={'section-scroll:' + owner + ':locker-room'}
    >
      <section className="locker-room-content">
        {guide ? <aside className="city-tour welcome-coach" aria-label="Подсказка Арсенича">
          <div className="city-tour-heading">
            <h2>{active ? 'Инвентарь вратаря' : 'Твой инвентарь'}</h2>
            <button type="button" aria-label="Пропустить знакомство" onClick={()=>dismiss(guideKey)}><X size={18}/></button>
          </div>
          <p aria-live="polite">{active
            ? 'У вратаря свои коньки. Щитки, ловушка и клюшка меняются вместе. Спортпитание у вас общее.'
            : 'Нажми на клюшку, коньки или спортпитание, чтобы выбрать подарок. Клубные вещи со знаком ∞ не изнашиваются.'}</p>
          <div className="city-tour-actions">
            <button type="button" className="btn btn--cta" onClick={() => active ? dismiss(guideKey) : select(1)}>
              {active ? 'Понятно' : 'К вратарю'}
            </button>
          </div>
        </aside> : <header className="career-locker-header">
          <h1 className="bonus-games-catalog__title screen-title-on-arena">Раздевалка</h1>
          <div className="shortcut-dock" ref={setShortcutHost} />
        </header>}
        {!team || !state ? (
          career.isError || inventory.isError ? (
            <div role="alert" className="career-retry">
              Не удалось загрузить раздевалку.
              <button
                type="button"
                className="btn btn--cta"
                onClick={() => {
                  void career.refetch();
                  void inventory.refetch();
                }}
              >
                Повторить
              </button>
            </div>
          ) : (
            <SectionLoading />
          )
        ) : (
          <>
            <div
              ref={view}
              className="career-view"
              aria-label="Панорама раздевалки"
              onScroll={(e) => {
                const el = e.currentTarget;
                if (!el.clientWidth || drag.current?.moved) return;
                const page = Math.round(el.scrollLeft / el.clientWidth);
                if (pending.current !== null && pending.current !== page) return;
                pending.current = null;
                setIndex(page > 0 && hasGoalie ? 1 : 0);
              }}
              onWheel={() => {
                pending.current = null;
              }}
              onPointerDownCapture={(e) => {
                blocked.current = false;
                pending.current = null;
                if (!hasGoalie || e.pointerType !== 'mouse' || e.button !== 0) return;
                drag.current = {
                  id: e.pointerId,
                  x: e.clientX,
                  left: e.currentTarget.scrollLeft,
                  moved: false,
                };
              }}
              onPointerMoveCapture={(e) => {
                const start = drag.current;
                if (!start || start.id !== e.pointerId) return;
                const delta = start.x - e.clientX;
                if (!start.moved && Math.abs(delta) < 8) return;
                if (!start.moved) {
                  start.moved = blocked.current = true;
                  e.currentTarget.setPointerCapture?.(start.id);
                  e.currentTarget.classList.add('dragging');
                }
                e.currentTarget.scrollLeft = start.left + delta;
              }}
              onPointerUpCapture={finishDrag}
              onPointerCancelCapture={finishDrag}
              onLostPointerCapture={finishDrag}
              onClickCapture={(e) => {
                if (blocked.current && e.detail) {
                  e.preventDefault();
                  e.stopPropagation();
                }
              }}
            >
              <div className="career-rail">
                <div
                  className="career-page"
                  aria-hidden={active !== 0}
                  ref={(el) => {
                    el?.toggleAttribute('inert', active !== 0);
                  }}
                >
                  <LocalLockerCabinet
                    showStock={guide}
                    level={level}
                    onOpen={open}
                    resources={{
                      stick: remaining(equipped(state, 'stick'), 'stick'),
                      skates: remaining(equipped(state, 'skates'), 'skates'),
                      nutrition: remaining(equipped(state, 'nutrition'), 'nutrition'),
                    }}
                  />
                </div>
                {hasGoalie && team.goalie && (
                  <div
                    className="career-page"
                    aria-hidden={active !== 1}
                    ref={(el) => {
                      el?.toggleAttribute('inert', active !== 1);
                    }}
                  >
                    <GoalieLockerCabinet owner={owner} state={state} onOpen={open} />
                  </div>
                )}
              </div>
            </div>
            {!preview && <LockerCosmetics controlsRef={cosmetics} hideControls />}
            {recoveryOpen && (
              <CareerRecoveryModal
                owner={owner}
                state={state}
                fatigue={{ player: team.player.fatigue.total, goalie: hasGoalie && team.goalie ? team.goalie.fatigue.total : null }}
                initial={active === 1 ? 'goalie' : 'player'}
                close={() => setRecoveryOpen(false)}
                shop={() => navigate('/inventory?category=recovery')}
              />
            )}
            {slot && <CareerLockerModal {...(preview ? {saveEquipment: preview} : {})} slot={slot} state={state} close={() => setSlot(null)} />}
          </>
        )}
      </section>
    </SectionPanorama>
  );
}
