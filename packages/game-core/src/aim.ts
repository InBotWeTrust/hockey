// Paired daily/mode rates, including the playing administrator, 2026-12-13.
// A standalone tournament uses daily rules. Head-to-head games use their duel kind.
const coefficients = new Map<string, number>([
  ['daily', 1],
  ['tournament_classic', 1],
  ['classic', 1.137265627639523],
  ['express', 0.5131261306694176],
  ['express_plus', 0.5530969096098193],
  ['marathon', 0.5002919253290997],
  ['sniper', 0.5065280289735961],
  ['rhythm', 0.4963506323730748],
]);

// Null excludes a mode entirely. Zero is a counted shot that ages past scores.
export function aimCredit(mode: string, tenths: number) {
  const scale = coefficients.get(mode);
  if (scale === undefined) return null;
  if (tenths === 18 || tenths === 20) return 2 * scale;
  return tenths === 14 || tenths === 16 || tenths === 17 ? scale : 0;
}

const decay = 2 ** (-1 / 1000);

// Oldest first. Scale the capped result so a single early goal cannot grant full aim.
export function aimRating(history: Iterable<number>) {
  let total = 0,
    weight = 0,
    count = 0;
  for (const credit of history) {
    total = total * decay + credit;
    weight = weight * decay + 1;
    count++;
  }
  if (!count) return 0;
  const percent = Math.min(100, (1000 * total) / weight) * Math.min(1, count / 1000);
  return Number(percent.toFixed(9));
}

export function aimRules(value: number, postCut = 0, defense = 50) {
  const aim = Math.min(100, Math.max(0, value));
  return {
    outer: 44,
    post: 10 - aim * 0.05 - postCut,
    gap: Math.max(0, Math.floor(aim / 20) - 1) * (1.5 - defense / 100),
  };
}

export function throughPads(x: number, center: number, gap = 0) {
  return gap > 0 && Math.abs(x - center) <= gap / 2;
}

export function aimCrossing(
  x: number,
  keeper: { xMin: number; xMax: number; centerX: number },
  center: number,
  aim: number,
  postCut = 0,
  defense = 50,
  gapScale = 1,
) {
  const { gap, outer, post } = aimRules(aim, postCut, defense);
  const blocked = x >= keeper.xMin && x <= keeper.xMax;
  if (blocked && !throughPads(x, keeper.centerX, gap * gapScale)) return 'save';
  const distance = Math.abs(x - center);
  if (distance > outer) return 'miss';
  if (distance > outer - post) return 'post';
  return blocked ? 'gap' : 'goal';
}
