export type KeeperFocus = 'balanced' | 'stick' | 'glove' | 'pads';
export type KeeperStyle = { bias: number; pads: number };
export const keeperNames = {
  balanced: 'Универсал',
  stick: 'Мастер клюшки',
  glove: 'Мастер ловушки',
  pads: 'Мастер щитков',
};
const full = 3900 * 7;
const neutral = { bias: 0, pads: 0 };
export function trainKeeper(style: KeeperStyle = neutral, focus: KeeperFocus, units: number) {
  const step = Math.min(3900, Math.max(0, units)) / full;
  const approach = (x: number, target: number) =>
    Math.round((x + Math.max(-step, Math.min(step, target - x))) * full) / full;
  const bias = approach(style.bias, focus === 'stick' ? -1 : focus === 'glove' ? 1 : 0);
  const pads = approach(style.pads, focus === 'pads' ? 1 : 0);
  return { bias, pads };
}
export function zoneFor(width: number, maxGap: number, style: KeeperStyle = neutral) {
  const { bias, pads } = style;
  const focus: KeeperFocus =
    Math.max(Math.abs(bias), pads) < 0.1
      ? 'balanced'
      : pads > Math.abs(bias)
        ? 'pads'
        : bias < 0
          ? 'stick'
          : 'glove';
  const left = width / 2 - (width * bias) / 6;
  return { left, right: width - left, width, maxGap: maxGap * (1 - (2 * pads) / 3), focus };
}
