import { GradeDot } from '../components/EquipmentArt.js';
import { equipmentTier } from '../screens/inventoryArtwork.js';
import { equipped } from '../screens/careerLockerItems.js';
import { Fragment, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchMyInventory } from '../api/inventory.js';
import { useAuthStore } from '../auth/authStore.js';
import { useCosmeticsStore } from '../stores/cosmeticsStore.js';
import { SectionNavigationIcon } from './SectionNavigationIcon.js';
import uniformRegistration from './locker-uniform-registration.json';
import { lockerUniformPlacement, type LockerUniformRegistration, type LockerUniformRole } from './lockerCabinetPlacement.js';
import { lockerCabinetPlacement } from './lockerCabinetPlacement.js';
import { lockerCabinetStock } from './lockerCabinetStock.js';
import { lockerCabinetAppearance } from './lockerCabinetAppearance.js';
import layout from './locker-cabinet-layout.json';
import variantData from './locker-cabinet-variants.json';
import './local-locker-cabinet.css';
import { cosmeticArtworkUrl } from '../app/cosmeticArtwork.js';

type Level = 'beginner' | 'amateur' | 'professional';
export type LockerCategory = 'uniform' | 'stick' | 'skates' | 'nutrition' | 'recovery' | 'arena';
const targets: Array<{ kind: LockerCategory; label: string; left: number; top: number; width: number; height: number }> = [
  { kind: 'uniform', label: 'Выбрать форму', left: 23, top: 8, width: 52, height: 61 },
  { kind: 'stick', label: 'Выбрать клюшку', left: 2, top: 12, width: 15, height: 74 },
  { kind: 'skates', label: 'Выбрать коньки', left: 23, top: 71, width: 24, height: 15 },
  { kind: 'recovery', label: 'Открыть восстановление', left: 51, top: 70, width: 24, height: 16 },
  { kind: 'nutrition', label: 'Выбрать питание', left: 79, top: 45, width: 19, height: 12 },
  { kind: 'arena', label: 'Выбрать площадку', left: 79, top: 31, width: 19, height: 11 },
];
const stockLabels: Record<LockerCategory, string> = {
  uniform: 'Комплектов формы', stick: 'Клюшек', skates: 'Пар коньков',
  nutrition: 'Банок питания', recovery: 'Применений восстановления', arena: 'Площадок',
};
const levels: Record<Level, string> = {
  beginner: 'Дворовая',
  amateur: 'Любительская',
  professional: 'Профи',
};
const labels: Record<string, string> = {
  uniform: 'Выбранная форма', stick: 'Выбранная клюшка', skates: 'Выбранные коньки',
  recovery: 'Сумка восстановления', nutrition: 'Энергетики', arena: 'Фото стадиона',
};

interface Variant { file: string; parts: Array<{ key: string; placement: {
  left: number; top: number; width: number; height: number; clipPath: string;
} }>; }
const variants: Record<string, Variant> = variantData.assets;
const registeredUniforms: Record<string, LockerUniformRegistration> = uniformRegistration;

/** Cabinet bound to actual ownership, equipment and stock. */
export function LocalLockerCabinet({ level, onOpen, resources, showStock, children }: {
  level: Level;
  onOpen?: (kind: LockerCategory) => void;
  showStock?: boolean;
  resources?: Record<'stick' | 'skates' | 'nutrition', string>;
  children?: ReactNode;
}): JSX.Element {
  const shownLevel = level;
  const scene = useRef<HTMLDivElement>(null);
  const press = useRef<{ id: number; x: number; y: number } | null>(null);
  const dragged = useRef(false);
  const trackMovement = (event: PointerEvent<HTMLDivElement>) => {
    const start = press.current;
    if (start?.id === event.pointerId && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 8)
      dragged.current = true;
  };
  const [viewport, setViewport] = useState({width: 430, height: 688});
  useLayoutEffect(() => {
    const measure = () => {
      const rect = scene.current?.getBoundingClientRect();
      if (rect && rect.width > 0 && rect.height > 0) setViewport({width:rect.width,height:rect.height});
    };
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    if (scene.current) observer?.observe(scene.current);
    return () => observer?.disconnect();
  }, []);
  const owner = useAuthStore(state => state.user?.id);
  const cosmetics = useCosmeticsStore(state => state.ownerId === owner ? state.data : null);
  const inventory = useQuery({
    queryKey: ['inventory', 'me'], queryFn: fetchMyInventory,
    // Career cabinets share the live inventory query owned by the room.
    enabled: !resources,
  });
  const appearance = lockerCabinetAppearance(shownLevel, cosmetics, inventory.data);
  if (resources && !showStock && !inventory.data?.equipped.nutritionItemId) appearance.nutrition = 'nutrition-empty';
  const stock = lockerCabinetStock(cosmetics, inventory.data);
  function badge(kind: LockerCategory) {
    if (resources && (kind === 'stick' || kind === 'skates' || kind === 'nutrition')) return resources[kind];
    return stock[kind]?.toLocaleString('ru-RU') ?? '—';
  }
  function badgeDescription(kind: LockerCategory) {
    if (resources && (kind === 'stick' || kind === 'skates' || kind === 'nutrition')) {
      const value = resources[kind];
      return value === '∞' ? 'Клубный инвентарь' : value === '—' ? 'Не выбрано' : 'Остаток ' + value;
    }
    return `${stockLabels[kind]}: ${stock[kind] ?? 'загружается'}`;
  }
  const anchors: Record<string, {x:number;y:number}> = {
    uniform:{x:0.5,y:0.67}, top:{x:0.5,y:0.19}, jersey:{x:0.5,y:0.24}, folded:{x:0.5,y:0.67},
    stick:{x:0.1,y:0.855}, skates:{x:0.35,y:0.855}, recovery:{x:0.625,y:0.855},
    nutrition:{x:0.885,y:0.568}, arena:{x:0.885,y:0.417},
  };
  const foldedOffset = shownLevel === 'beginner' ? 0.018 : shownLevel === 'amateur' ? 0.025 : 0;
  return (
    <section className="local-locker-cabinet" aria-label="Шкафчик игрока" aria-busy={inventory.isPending}>
      <div ref={scene} className={`local-locker-cabinet__scene local-locker-cabinet__scene--${shownLevel}`}
        onPointerDownCapture={event => {
          if (event.button !== 0 || event.isPrimary === false) return;
          dragged.current = false;
          press.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
        }}
        onPointerMoveCapture={trackMovement}
        onPointerUpCapture={event => { trackMovement(event); press.current = null; }}
        onPointerCancelCapture={() => { dragged.current = true; press.current = null; }}
        onClickCapture={event => {
          if (dragged.current && event.detail !== 0) {
            event.preventDefault();
            event.stopPropagation();
          }
        }}>
        <img className="local-locker-cabinet__background" src={cosmeticArtworkUrl(`/locker-room/v1/${shownLevel}.webp`)}
          alt={`${levels[shownLevel]} раздевалка`} />
        {layout.layers.map(({ id, placement }) => {
          const variantId = id === 'uniform' ? appearance.uniform
            : id === 'stick' ? appearance.stick : id === 'skates' ? appearance.skates
            : id === 'nutrition' ? appearance.nutrition : id === 'recovery' ? appearance.recovery : id;
          const variant = variants[variantId];
          const registration = registeredUniforms[variantId];
          if (registration) return (
            <Fragment key={id}>
              {Object.entries(registration.parts).map(([role, part]) => (
                <img key={role} className="local-locker-cabinet__item" data-item={id} data-part={role}
                  src={cosmeticArtworkUrl(`/locker-room/v1/${part.file}`)} alt={labels[id] ?? id}
                  style={{...lockerUniformPlacement(part.canvas,part,role as LockerUniformRole,shownLevel,viewport),clipPath:part.clipPath}} />
              ))}
            </Fragment>
          );
          if (variant) return (
            <Fragment key={id}>
              {variant.parts.map(part => (
                <img key={part.key} className="local-locker-cabinet__item" data-item={id} data-part={part.key}
                  src={cosmeticArtworkUrl(`/locker-room/v1/${variant.file}`)} alt={labels[id] ?? id}
                  style={{ ...lockerCabinetPlacement({ ...part.placement,
                    top: part.placement.top + (part.key === 'folded' ? foldedOffset : 0),
                  }, anchors[part.key] ?? anchors[id]!, viewport), clipPath:part.placement.clipPath }} />
              ))}
            </Fragment>
          );
          const style = lockerCabinetPlacement(placement, anchors[id]!, viewport);
          return (
            <img key={id} className="local-locker-cabinet__item" data-item={id} src={cosmeticArtworkUrl(`/locker-room/v1/${id}.webp`)}
              alt={labels[id] ?? id} style={style} />
          );
        })}
        {appearance.arenaCover && <img className="local-locker-cabinet__arena-photo"
          src={appearance.arenaCover} alt="Выбранная домашняя площадка"
          style={lockerCabinetPlacement({left:0.804,top:0.33,width:0.166,height:0.07}, {x:0.885,y:0.40}, viewport)} />}
        {onOpen && targets.map(target => (
          <button key={target.kind} type="button" className="local-locker-cabinet__target"
            aria-label={target.label} aria-describedby={`locker-stock-${target.kind}`} data-no-section-swipe="true" onClick={() => onOpen(target.kind)}
            style={{ left: `${target.left}%`, top: `${target.top}%`, width: `${target.width}%`, height: `${target.height}%` }}>
            <span id={`locker-stock-${target.kind}`}
              className={`local-locker-cabinet__stock local-locker-cabinet__stock--${target.kind}${stock[target.kind] === 0 ? ' local-locker-cabinet__stock--empty' : ''}`}
              aria-label={badgeDescription(target.kind)} title={badgeDescription(target.kind)}>
              <SectionNavigationIcon id={target.kind} label={stockLabels[target.kind]} />
              <span aria-hidden="true">{badge(target.kind)}</span>
              {resources && inventory.data && (target.kind === 'stick' || target.kind === 'skates' || target.kind === 'nutrition') && (
                <GradeDot tier={equipmentTier(equipped(inventory.data, target.kind))} />
              )}
            </span>
          </button>
        ))}
        {children}
      </div>
    </section>
  );
}
