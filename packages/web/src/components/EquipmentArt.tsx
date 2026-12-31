import { useState } from 'react';
import { protectionParts, type EquipmentTier } from '../screens/inventoryArtwork.js';
import './equipment-art.css';

const names = { bronze: 'Бронза', silver: 'Серебро', gold: 'Золото' };

export function GradeDot({ tier }: { tier: EquipmentTier | undefined }) {
  return tier ? <span className="gear-grade" data-tier={tier} role="img" aria-label={names[tier]} title={names[tier]} /> : null;
}

type Props = {
  src: string;
  tier?: EquipmentTier | undefined;
  size?: number | string;
  alt?: string;
  fallback?: string;
};

// Locker sprites share a full cabinet canvas. Frame each object in the same square.
const frames: Record<string, [number, number, number]> = {
  stick: [60, 505, 650],
  skates: [220, 808, 204],
  pair: [250, 815, 224],
  nutrition: [562, 530, 154],
  'nutrition-empty': [560, 558, 154],
  recovery: [383, 826, 216],
};

export function EquipmentArt({ src, tier, size = 56, alt = '', fallback }: Props) {
  const [failed, setFailed] = useState<string>();
  const url = failed === src && fallback ? fallback : src;
  const sprite = url.match(/^\/locker-room\/v1\/([^/.]+)(?:\/[^/.]+)?\.webp/)?.[1];
  const frame = sprite && frames[sprite === 'sticks' ? 'stick' : sprite === 'skates' && url.includes('/skates/') ? 'pair' : sprite];
  const kit = url.includes('/gear/protection/') ? protectionParts(tier) : null;
  return (
    <span className="gear-art" style={{ width: size, height: size }}>
      {kit ? (
        <span className="gear-kit">
          <img alt={alt} data-part="pads" src={url} />
          <img alt="" data-part="stick" src={kit.stick} />
          <img alt="" data-part="glove" src={kit.glove} />
        </span>
      ) : (
        <img alt={alt} src={url} decoding="async"
          onError={fallback && url !== fallback ? () => setFailed(src) : undefined}
          style={frame ? {
            width: 64100 / frame[2] + '%', height: 102400 / frame[2] + '%',
            left: 50 - frame[0] * 100 / frame[2] + '%', top: 50 - frame[1] * 100 / frame[2] + '%',
            transformOrigin: frame[0] / 6.41 + '% ' + frame[1] / 10.24 + '%',
            transform: sprite?.startsWith('stick') ? 'rotate(39deg)' : undefined,
            filter: 'none', opacity: 1,
          } : undefined} />
      )}
      <GradeDot tier={tier} />
    </span>
  );
}
