import type { ReactNode } from 'react';
import { cosmeticArtworkUrl } from '../app/cosmeticArtwork.js';
import type { InventoryState } from '../api/inventory.js';
import { useCosmeticsStore } from '../stores/cosmeticsStore.js';
import { equipped, goalieSkates, remaining, type Slot } from '../screens/careerLockerItems.js';
import { SectionNavigationIcon } from './SectionNavigationIcon.js';
import { lockerCabinetAppearance } from './lockerCabinetAppearance.js';
import { lockerCabinetStock } from './lockerCabinetStock.js';
import type { LockerUniformRegistration } from './lockerCabinetPlacement.js';
import uniforms from './locker-uniform-registration.json';

const registrations: Record<string, LockerUniformRegistration> = uniforms;
const art = (name: string) => '/locker-room/career/' + name + '.webp';
type Category = Slot | 'uniform' | 'recovery';
type Box = [number, number, number, number];
function box([x, y, w, h]: Box) {
  return { left: x + '%', top: y + '%', width: w + '%', height: h + '%' };
}

// The mask and jersey use the same team colours. All three save zones share one protection slot.
const targets: Array<[Category, string, Box, string?]> = [
  ['uniform', 'Маска вратаря', [16.5, 8, 21, 18]],
  ['goalie_protection', 'Ловушка', [37.5, 8, 24.5, 18.3]],
  ['nutrition', 'Питание', [62, 10, 16.4, 16.3], 'nutrition'],
  ['goalie_protection', 'Клюшка вратаря', [0, 9, 16, 77]],
  ['uniform', 'Форма вратаря', [18.5, 28, 41.5, 40.5], 'uniform'],
  ['goalie_protection', 'Щитки', [62.8, 32, 35.2, 54], 'goalie'],
  ['goalie_skates', 'Коньки вратаря', [18, 70, 20.5, 15.5], 'skates'],
  ['recovery', 'Восстановление', [40, 70, 20.5, 15.5], 'recovery'],
];

export function GoalieLockerCabinet({
  owner,
  state,
  onOpen,
  children,
}: {
  owner: string;
  state: InventoryState;
  onOpen: (slot: Category) => void;
  children: ReactNode;
}) {
  const cosmetics = useCosmeticsStore((s) => (s.ownerId === owner ? s.data : null));
  const stock = lockerCabinetStock(cosmetics, state);
  const { uniform } = lockerCabinetAppearance('amateur', cosmetics, state);
  const kit = uniform === 'uniforms/default' ? undefined : registrations[uniform];
  function clothing(role: string) {
    const part = kit?.parts[role];
    return part ? cosmeticArtworkUrl('/locker-room/v1/' + part.file) : art('club-goalie-' + role);
  }
  const protection = equipped(state, 'goalie_protection');
  const pieces: Array<[string, string, Box]> = [
    ['mask', art(kit ? 'goalie-mask' : 'club-goalie-mask'), [17, 10, 20, 16.3]],
    ['glove', art('goalie-glove'), [37.5, 10, 25, 16.3]],
    [
      'food',
      art(equipped(state, 'nutrition') ? 'goalie-nutrition' : 'goalie-nutrition-empty'),
      [61.3, 11, 17, 15.2],
    ],
    ['stick', art('gStick'), [-0.3, 9.2, 16.9, 77]],
    ['jersey', clothing('jersey'), [20.5, 29.8, 39, 31.4]],
    ['shorts', clothing('shorts'), [22, 60.5, 18, 7.2]],
    ['socks', clothing('socks'), [43, 60.5, 14, 7.2]],
    ['pads', art('goalie-pads'), [63.9, 31, 32.8, 54.7]],
    ['skates', goalieSkates(equipped(state, 'goalie_skates')), [18.6, 70.2, 19.5, 15]],
    [
      'recovery',
      art(stock.recovery ? 'goalie-recovery' : 'goalie-recovery-empty'),
      [40.3, 70.2, 19.5, 15],
    ],
  ];
  return (
    <section className="local-locker-cabinet" aria-label="Шкафчик вратаря">
      <div
        className="local-locker-cabinet__scene career-goalie"
        data-team={kit ? 'custom' : 'club'}
        data-grade={protection?.rarity ?? 'club'}
      >
        <svg width="0" height="0" aria-hidden="true">
          <defs>
            <filter id="locker-club-blue" colorInterpolationFilters="sRGB">
              <feColorMatrix
                type="matrix"
                values="0 1 0 0 0 .21 .6 .19 0 0 .80 -.95 1.15 0 0 0 0 0 1 0"
              />
            </filter>
          </defs>
        </svg>
        <img className="local-locker-cabinet__background" src={art('goalie-cabinet')} alt="" />
        {pieces.map(([id, src, rect]) => (
          <img
            key={id}
            className="local-locker-cabinet__item"
            src={src}
            data-part={id}
            style={box(rect)}
            alt=""
            draggable={false}
          />
        ))}
        {targets.map(([slot, label, rect, icon]) => {
          const value =
            slot === 'uniform' || slot === 'recovery'
              ? (stock[slot] ?? '—')
              : remaining(equipped(state, slot), slot);
          return (
            <button
              key={label}
              type="button"
              className="local-locker-cabinet__target"
              aria-label={label + ', ' + (value === '∞' ? 'клубный инвентарь' : value)}
              onClick={() => onOpen(slot)}
              style={box(rect)}
            >
              {icon && (
                <span className={'local-locker-cabinet__stock career-badge--' + slot}>
                  <SectionNavigationIcon id={icon} label={label} />
                  {value}
                </span>
              )}
            </button>
          );
        })}
        {children}
      </div>
    </section>
  );
}
