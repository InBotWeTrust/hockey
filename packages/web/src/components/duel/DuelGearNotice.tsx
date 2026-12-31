import { FittedNotice } from '../../game/FittedNotice.js';
import { useEffect, useRef, useState } from 'react';
import type { AmateurDuelMatch, DuelGearChange } from '../../api/amateurDuel.js';
import { goalieEquipmentArtwork } from '../../screens/careerLockerItems.js';
import { artworkForInventoryItem, equipmentTier, placeholderArtworkForKind } from '../../screens/inventoryArtwork.js';
import { EquipmentArt } from '../EquipmentArt.js';
import './duel-gear-notice.css';

type Snapshot = Pick<AmateurDuelMatch, 'id' | 'status'> & {
  me: Pick<AmateurDuelMatch['me'], 'gear_changes'>;
};

// A first snapshot can contain the entire match so far. Only subsequent
// confirmations should interrupt play, even if polling repeats an old snapshot.
export function useDuelGearNotice(id: string, match: Snapshot | null) {
  const seen = useRef({ id: '', keys: new Set<string>() });
  const [queue, setQueue] = useState<DuelGearChange[]>([]);
  const changes = match?.me.gear_changes;
  const status = match?.status;
  useEffect(() => {
    if (!status) return;
    const initial = seen.current.id !== id;
    if (initial) seen.current = { id, keys: new Set() };
    const fresh = (changes ?? []).filter(change => {
      if (seen.current.keys.has(change.from)) return false;
      seen.current.keys.add(change.from);
      return true;
    });
    if (initial || status !== 'active') setQueue([]);
    else if (fresh.length) setQueue(current => [...current, ...fresh]);
  }, [id, status, changes]);
  const first = status === 'active' && seen.current.id === id ? queue[0] : undefined;
  useEffect(() => {
    if (!first) return;
    const timer = window.setTimeout(() => setQueue(current => current.slice(1)), 3000);
    return () => window.clearTimeout(timer);
  }, [first]);
  return first;
}

const labels = {
  stick: ['Новая клюшка', 'Клюшка сломалась. Играешь клубной'],
  skates: ['Новые коньки', 'Хоккеист перешёл на клубные коньки'],
  goalie_skates: ['Новые коньки вратаря', 'Вратарь перешёл на клубные коньки'],
  goalie_protection: ['Новая защита вратаря', 'Вратарь перешёл на клубную защиту'],
  nutrition: ['Новое спортпитание', 'Спортпитание закончилось'],
} as const;
const grades = {
  1: { rarity: 'common', name: 'бронза' },
  2: { rarity: 'rare', name: 'серебро' },
  3: { rarity: 'legendary', name: 'золото' },
} as const;

function ChangeContent({change: {slot, tier}, size = 30}: {change: DuelGearChange; size?: number}) {
  const item = tier ? grades[tier] : undefined;
  const src = slot === 'goalie_skates' || slot === 'goalie_protection'
    ? goalieEquipmentArtwork(slot, item)
    : item ? artworkForInventoryItem({kind:slot, rarity:item.rarity}) : placeholderArtworkForKind(slot);
  return <>
    <EquipmentArt src={src} tier={equipmentTier(item)} size={size} />
    <span>{item ? labels[slot][0] + ' · ' + item.name : labels[slot][1]}</span>
  </>;
}

export function DuelGearNotice({change}: {change: DuelGearChange}) {
  return <FittedNotice key={change.from} fit aria-live="polite"
    className="duel-fatigue-notice duel-condition-notice--ice duel-rest-notice duel-gear-notice">
    <ChangeContent change={change} size={20} />
  </FittedNotice>;
}

export function DuelGearSummary({changes}: {changes: DuelGearChange[] | undefined}) {
  if (!changes?.length) return null;
  return <section aria-label="Замены за дуэль">
    <div className="section-label">Замены за дуэль</div>
    {changes.map(change => <div className="duel-gear-summary-row" key={change.from}>
      <ChangeContent change={change} />
    </div>)}
  </section>;
}
