export const sprayMs = 340;
// Fixed particle paths keep a replay independent of frame rate and gameplay RNG.
const chips = Array.from({ length: 48 }, (_, i) => ({
  side: i % 2 ? 1 : -1,
  delay: (i * 13) % 46,
  range: 0.1 + ((i * 31) % 47) / 140,
  lift: 0.025 + ((i * 19) % 43) / 265,
  radius: 0.006 + ((i * 23) % 17) / 1450,
  lifetime: 162 + ((i * 41) % 132),
}));

export function forEachChip(age: number, x: number, y: number, size: number,
  draw: (px: number, py: number, r: number, t: number) => void) {
  if (age < 0 || age >= sprayMs) return;
  for (const chip of chips) {
    const t = (age - chip.delay) / chip.lifetime;
    if (t < 0 || t >= 1) continue;
    const px = x + chip.side * size * (0.36 + chip.range * (1 - (1 - t) ** 2));
    const py = y - size * chip.lift * 4 * t * (1 - t);
    const r = size * chip.radius * (1 - 0.5 * t);
    draw(px, py, r, t);
  }
}
