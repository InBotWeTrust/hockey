import { describe, expect, it, vi } from 'vitest';
import { Graphics, type Container } from 'pixi.js';
import { Puck } from './Puck.js';

describe('Puck', () => {
  it('applies a perspective rotation to the rendered puck', () => {
    const puck = new Puck('right', { rotation: -0.36 });

    puck.resetAtStart({ factor: 1, offsetX: 0, offsetY: 0 });

    expect(puck.container.rotation).toBeCloseTo(-0.36);
  });

  it('mirrors a custom blade offset by grip', () => {
    const leftPuck = new Puck('left', { bladeOffsetX: 41, bladeOffsetY: 29 });
    const rightPuck = new Puck('right', { bladeOffsetX: 41, bladeOffsetY: 29 });

    expect(leftPuck.bladePoint(100).x).toBe(59);
    expect(rightPuck.bladePoint(100).x).toBe(141);
  });

  it.each([
    ['left' as const, 59],
    ['right' as const, 141],
  ])('flies from the %s blade point to the physical shooter line', (grip, x) => {
    const puck = new Puck(grip, { bladeOffsetX: 41, bladeOffsetY: 29 });

    const path = puck.shotPath(100, 60);

    expect(path.start).toEqual({ x, y: 609 });
    expect(path.end).toEqual({ x: 100, y: 60 });
  });

  it('does not move backward when the render clock is behind shot start time', () => {
    const puck = new Puck('right');
    const scale = { factor: 1, offsetX: 0, offsetY: 0 };

    puck.playShot({ x: 100, y: 500 }, { x: 100, y: 100 }, 1000, 300);
    puck.update(950, scale);

    expect(puck.container.position.x).toBe(100);
    expect(puck.container.position.y).toBe(500);
  });

  it('holds the completed shot endpoint until it is explicitly released', () => {
    const puck = new Puck('right');
    const scale = { factor: 1, offsetX: 0, offsetY: 0 };

    puck.playShot({ x: 100, y: 500 }, { x: 180, y: 100 }, 1000, 300);
    puck.update(1300, scale);

    expect(puck.isFlying()).toBe(false);
    expect(puck.isHeld()).toBe(true);
    expect(puck.container.position.x).toBe(180);
    expect(puck.container.position.y).toBe(100);

    puck.release();
    expect(puck.isHeld()).toBe(false);
  });

  it('eases an outcome motion before holding its endpoint', () => {
    const puck = new Puck('right');
    const scale = { factor: 1, offsetX: 0, offsetY: 0 };

    puck.playOutcomeMotion({ x: 100, y: 80 }, { x: 200, y: 180 }, 1000, 300);
    puck.update(1150, scale);

    expect(puck.container.position.x).toBeCloseTo(175);
    expect(puck.container.position.y).toBeCloseTo(155);
    expect(puck.isFlying()).toBe(true);

    puck.update(1300, scale);
    expect(puck.container.position.x).toBe(200);
    expect(puck.container.position.y).toBe(180);
    expect(puck.isFlying()).toBe(false);
    expect(puck.isHeld()).toBe(true);
  });

  it('keeps the perspective flight offset continuous when outcome motion starts', () => {
    const puck = new Puck('right', { flightVisualYOffset: 40 });
    const scale = { factor: 1, offsetX: 0, offsetY: 0 };

    puck.playShot({ x: 100, y: 500 }, { x: 100, y: 100 }, 1000, 300);
    puck.update(1300, scale);
    expect(puck.container.position.y).toBe(140);

    puck.playOutcomeMotion({ x: 100, y: 100 }, { x: 200, y: 200 }, 1300, 300);
    puck.update(1300, scale);

    expect(puck.container.position.y).toBe(140);
  });

  it('changes direction at an outcome waypoint before easing the rebound', () => {
    const puck = new Puck('right');
    const scale = { factor: 1, offsetX: 0, offsetY: 0 };

    puck.playOutcomeMotion(
      { x: 100, y: 60 },
      { x: 100, y: 120 },
      1000,
      400,
      { position: { x: 100, y: 20 }, progress: 0.4 },
    );
    puck.update(1160, scale);
    expect(puck.container.position.y).toBe(20);

    puck.update(1280, scale);
    expect(puck.container.position.y).toBeCloseTo(95);
  });
});

it('renders a shared piecewise trajectory and holds its exact water endpoint', () => {
  const puck = new Puck();
  const scale = { factor: 1, offsetX: 0, offsetY: 0 };
  puck.playShot({ x: 100, y: 500 }, { x: 100, y: 200 }, 1000, 400,
    elapsed => ({ x: 100, y: elapsed <= 100 ? 500 - elapsed * 2 : 300 - (elapsed - 100) / 3 }));
  puck.update(1200, scale);
  expect(puck.container.position.y).toBeCloseTo(300 - 100 / 3);
  puck.update(1400, scale);
  expect(puck.container.position.y).toBe(200);
  expect(puck.isHeld()).toBe(true);
});

it('finishes a zero-duration sampled flight without leaving the puck flying', () => {
  const puck = new Puck('right', { flightVisualYOffset: -127 });
  puck.playShot({ x: 100, y: 500 }, { x: 100, y: 200 }, 1000, 0, () => ({ x: 100, y: 200 }));
  puck.update(1000, { factor: 1, offsetX: 0, offsetY: 0 });
  expect(puck.isFlying()).toBe(false);
  expect(puck.container.position.y).toBe(200);
  puck.update(1100, { factor: 1, offsetX: 0, offsetY: 0 });
  expect(puck.container.position.y).toBe(200);
});


it('reuses puck, shadow and trail geometry through repeated shots and held frames', () => {
  const puck = new Puck('right');
  const scale = { factor: 0.6, offsetX: 0, offsetY: 0 };
  puck.resetAtStart(scale);
  puck.playShot({ x: 100, y: 500 }, { x: 140, y: 100 }, 0, 300);
  puck.update(100, scale);
  const dirty = vi.fn();
  const observe = (node: Container): void => {
    if (node instanceof Graphics) node.context.on('update', dirty);
    for (const child of node.children ?? []) observe(child);
  };
  observe(puck.container);
  const children = puck.container.children.length;
  for (let shot = 0; shot < 90; shot++) {
    const start = shot * 2000;
    puck.release();
    puck.resetAtStart(scale, 100 + shot);
    puck.playShot({ x: 100 + shot, y: 500 }, { x: 140, y: 100 }, start, 300);
    for (let ms = 16; ms < 300; ms += 16) puck.update(start + ms, scale);
    puck.update(start + 300, scale);
    for (let ms = 320; ms < 1000; ms += 16) puck.update(start + ms, scale);
  }
  expect(dirty.mock.calls.length).toBe(0);
  expect(puck.container.children).toHaveLength(children);
  expect(puck.isHeld()).toBe(true);
  expect(puck.container.position.x).toBe(140 * scale.factor);
  puck.destroy();
});

it('rebuilds cached geometry on resize and keeps flight trail and shadow visibility', () => {
  const puck = new Puck('right');
  const scale = { factor: 1, offsetX: 0, offsetY: 0 };
  puck.resetAtStart(scale);
  const trail = puck.container.children[0] as Container;
  const shadow = puck.container.children[1] as Graphics;
  const body = puck.container.children[2] as Graphics;
  const dirty = vi.fn();
  body.context.on('update', dirty);
  puck.playShot({ x: 100, y: 500 }, { x: 140, y: 100 }, 0, 300);
  puck.update(100, scale);
  expect(trail.visible).toBe(true);
  expect(trail.rotation).toBeCloseTo(Math.atan2(400, -40));
  expect(shadow.alpha).toBe(0.2);
  expect(dirty.mock.calls.length).toBe(0);
  const originalWidth = body.width;
  puck.update(150, { ...scale, factor: 0.5 });
  expect(body.width).toBeCloseTo(originalWidth / 2);
  expect(dirty.mock.calls.length).toBeGreaterThan(0);
  dirty.mockClear();
  puck.update(300, { ...scale, factor: 0.5 });
  expect(trail.visible).toBe(false);
  expect(shadow.visible).toBe(false);
  puck.update(320, { ...scale, factor: 0.5 });
  expect(shadow.visible).toBe(true);
  expect(shadow.alpha).toBe(0.12);
  expect(dirty.mock.calls.length).toBe(0);
  puck.destroy();
});

it('follows the glove without an ice shadow or trail and releases for the next shot', () => {
  const scale = {factor:2, offsetX:12, offsetY:17};
  const puck = new Puck('right',{visualYScale:0.72,visualYOffset:205,flightVisualYOffset:-127});
  const pocket = {x:620,y:180};
  puck.playShot({x:300,y:560},{x:300,y:94},0,300);
  puck.update(220,scale);
  puck.holdInGlove({glovePoint:()=>pocket});
  expect(puck.isFlying()).toBe(false);
  expect(puck.isHeld()).toBe(true);
  for(const x of [620,655]){
    pocket.x=x;
    puck.update(400,scale);
    expect(puck.container.x).toBe(x);
    expect(puck.container.y).toBe(180);
    expect(puck.container.children[0]!.visible).toBe(false);
    expect(puck.container.children[1]!.visible).toBe(false);
  }
  puck.release();
  expect(puck.isHeld()).toBe(false);
  puck.resetAtStart(scale,150);
  expect(puck.container.x).toBe(puck.bladePoint(150).x*2+12);
  puck.destroy();
});
