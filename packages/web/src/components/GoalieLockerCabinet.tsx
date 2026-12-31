import { GradeDot } from '../components/EquipmentArt.js';
import { equipmentTier } from '../screens/inventoryArtwork.js';
import { useGoalieKit } from './useGoalieKit.js';
import { cosmeticArtworkUrl } from '../app/cosmeticArtwork.js';
import type { InventoryState } from '../api/inventory.js';
import { equipped, goalieEquipmentArtwork, remaining, type Slot } from '../screens/careerLockerItems.js';
import { SectionNavigationIcon } from './SectionNavigationIcon.js';
import { lockerCabinetStock } from './lockerCabinetStock.js';

const art = (name: string) => '/locker-room/career/' + name + '.webp';
type Category = Slot | 'uniform' | 'recovery';
type Box = [number, number, number, number];
function box([x, y, w, h]: Box) {
  return { left: x + '%', top: y + '%', width: w + '%', height: h + '%' };
}

// Team colours follow the uniform. The three protection targets share one equipment slot.
const targets: Array<[Category, string, Box, string?]> = [
  ['uniform', 'Маска вратаря', [24, 8, 21, 18]],
  ['goalie_protection', 'Ловушка', [45, 8, 24.5, 18.3]],
  ['nutrition', 'Питание', [69.5, 10, 16.4, 16.3], 'nutrition'],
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
}: {
  owner: string;
  state: InventoryState;
  onOpen: (slot: Category) => void;
}) {
  const { cosmetics, kit, teamArt } = useGoalieKit(owner, state);
  const stock = lockerCabinetStock(cosmetics, state);
  function clothing(role: string) {
    const part = kit?.parts[role];
    return part ? cosmeticArtworkUrl('/locker-room/v1/' + part.file) : art('club-goalie-' + role);
  }
  const pieces: Array<[string, string, Box]> = [
    ['mask', teamArt('mask'), [26, 10, 19.5, 16.3]],
    ['glove', teamArt('glove'), [45, 10, 25, 16.3]],
    [
      'food',
      art(equipped(state, 'nutrition') ? 'goalie-nutrition' : 'goalie-nutrition-empty'),
      [68.8, 11, 17, 15.2],
    ],
    ['stick', teamArt('stick'), [2.2, 21.1, 43.2, 70.7]],
    ['jersey', clothing('jersey'), [20.5, 29.8, 39, 31.4]],
    ['shorts', clothing('shorts'), [22, 60.5, 18, 7.2]],
    ['socks', clothing('socks'), [43, 60.5, 14, 7.2]],
    ['pads', teamArt('pads'), [63.9, 31, 32.8, 54.7]],
    ['skates', goalieEquipmentArtwork('goalie_skates', equipped(state, 'goalie_skates')), [18.6, 70.2, 19.5, 15]],
    [
      'recovery',
      art(stock.recovery ? 'goalie-recovery' : 'goalie-recovery-empty'),
      [40.3, 70.2, 19.5, 15],
    ],
  ];
  return (
    <section className="local-locker-cabinet" aria-label="Шкафчик вратаря">
      <div className="local-locker-cabinet__scene career-goalie">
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
                  {slot !== 'uniform' && slot !== 'recovery' && (
                    <GradeDot tier={equipmentTier(equipped(state, slot))} />
                  )}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </section>
  );
}
