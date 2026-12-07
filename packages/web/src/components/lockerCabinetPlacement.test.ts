import { expect, it } from 'vitest';
import { lockerCabinetPlacement } from './lockerCabinetPlacement.js';
const placement = {left:0.23,top:0.71,width:0.24,height:0.15};
const anchor = {x:0.35,y:0.86};
it.each([{width:430,height:830},{width:375,height:570},{width:320,height:470}])('keeps equipment proportions and shelf contact at $width x $height', viewport => {
  const result = lockerCabinetPlacement(placement,anchor,viewport);
  const width = parseFloat(result.width) / 100 * viewport.width;
  const height = parseFloat(result.height);
  expect(width / height).toBeCloseTo(placement.width / placement.height * 992 / 1586);
  expect(parseFloat(result.top) + height).toBeCloseTo(anchor.y * viewport.height);
  expect(parseFloat(result.top)).toBeGreaterThan(0);
  expect(parseFloat(result.top) + height).toBeLessThan(viewport.height);
});
