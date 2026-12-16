import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const css = readFileSync('src/city/city-map.css', 'utf8');

// Lamp centre in each 4096 × 1365 panorama.
it.each([
  ['day', 1466],
  ['morning', 1470],
  ['sunset', 1472],
  ['night', 1470],
] as const)('keeps the %s foreground lamp clear of the tree', (phase, lampX) => {
  const style = document.createElement('style');
  style.textContent = css.slice(css.indexOf('.district-holiday-tree {'));
  const world = document.createElement('div');
  world.className = 'district-world';
  world.innerHTML = `<img src="city-${phase}-4096.webp"><button class="district-holiday-tree"></button>`;
  document.body.append(style, world);
  try {
    const tree = getComputedStyle(world.querySelector('button')!);
    expect(tree.clipPath).toMatch(/^polygon\(/);
    const points = tree.clipPath
      .slice(8, -1)
      .split(',')
      .map((pair) => {
        const [x, y] = pair.trim().split(/\s+/).map(parseFloat);
        return {
          x: parseFloat(tree.left) + ((x! - 50) * parseFloat(tree.width)) / 100,
          y: parseFloat(tree.top) + ((y! - 50) * parseFloat(tree.height)) / 100,
        };
      });
    // Count intersections of a horizontal ray with the button boundary.
    const covers = (px: number, py: number) => {
      const x = (px * 100) / 4096,
        y = (py * 100) / 1365;
      return (
        points.filter((a, i) => {
          const b = points[(i + 1) % points.length]!;
          return a.y > y !== b.y > y && x < a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y);
        }).length %
          2 ===
        1
      );
    };
    expect(covers(1417, 900)).toBe(true);
    expect(covers(lampX, 898)).toBe(false);
    expect(covers(lampX, 941)).toBe(false);
  } finally {
    style.remove();
    world.remove();
  }
});
