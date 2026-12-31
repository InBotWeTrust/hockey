import { createRng } from '../rng.js';

type Layout = { chase: boolean; route: number; gap: number; laps: number; limit?: unknown };
export type Point = { x: number; y: number };
export function start(plan: Pick<Layout, 'chase' | 'route'>) {
  return { x: !plan.chase && plan.route === 1 ? 208 : 286, y: 610 };
}
export function course(plan: Layout, seed: string) {
  if (plan.chase) return [];
  const random = createRng(seed);
  const d = plan.gap / 2;
  function gate(x: number, y: number, vertical = false) {
    const u = vertical ? 0 : d,
      v = vertical ? d : 0;
    return { x, y, vertical, a: { x: x - u, y: y - v }, b: { x: x + u, y: y + v } };
  }
  if (plan.route === 1)
    return [
      gate(148, 492),
      gate(424, 314),
      gate(286, 235, true),
      gate(148, 314),
      gate(424, 492),
      gate(286, 560, true),
    ];
  if (plan.route === 2) {
    // Avoid short shortcuts on the timed three-lap expert course.
    const expert = !!plan.limit && plan.laps === 3 && plan.gap === 98;
    const spread = expert ? 20 : 42;
    const offset = () => Math.round(random.next() * 2 * spread) - spread;
    const mirror = random.next() < 0.5;
    const point = (x: number, y: number) => gate(mirror ? 572 - x : x, y);
    const pairs = [
      point(166 + offset() / 4, 508),
      point(166 + offset() / 4, 360 + offset()),
      point(166 + offset() / 4, 205),
      point(406 + offset() / 4, 205),
      point(406 + offset() / 4, 360 + offset()),
      point(406 + offset() / 4, 508),
    ];
    // Keep an approach lane open at each end, vary the diagonal transfers.
    if (expert || random.next() < 0.5) [pairs[1], pairs[4]] = [pairs[4]!, pairs[1]!];
    if (!expert && random.next() < 0.5) [pairs[2], pairs[3]] = [pairs[3]!, pairs[2]!];
    return pairs;
  }
  return [
    gate(163, 504),
    gate(309, 399),
    gate(146, 294),
    gate(287, 198),
    gate(438, 304),
    gate(388, 505),
  ];
}
export type Gate = ReturnType<typeof course>[number];

// Reference pace includes turning and acceleration. It depends only on the
// course, never on the keeper. The expert course keeps its fixed 15 s race.
export function courseTime(route: number, gap: number, laps: number, demand: number, seed: string) {
  if (route === 2 && gap === 98 && laps === 3) return 15000;
  const layout = { route, gap, laps, chase: false, limit: true };
  const gates = course(layout, seed);
  let point = start(layout);
  let distance = 0;
  for (let i = 0; i < laps * gates.length; i++) {
    const next = gates[i % gates.length]!;
    distance += Math.hypot(next.x - point.x, next.y - point.y);
    point = next;
  }
  const pace = route === 0 ? Math.min(80 + 2.35 * demand, 154 + 1.15 * demand)
    : route === 1 ? 90 + 2.75 * demand : 78 + 2.45 * demand;
  return Math.ceil(distance / pace) * 1000;
}
