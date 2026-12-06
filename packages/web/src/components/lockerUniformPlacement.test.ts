import { expect, it } from 'vitest';
import registration from './locker-uniform-registration.json';
import { lockerUniformPlacement, type LockerUniformRegistration } from './lockerCabinetPlacement.js';
it.each([{width:430,height:896},{width:390,height:751},{width:375,height:574},{width:320,height:479}])('registers every uniform to the hook and keeps sleeves inside the opening at $width x $height', viewport => {
  for(const entry of (Object.values(registration) as LockerUniformRegistration[])) {
    const part=entry.parts.jersey!;
    const result=lockerUniformPlacement(part.canvas,part,'jersey','amateur',viewport);
    const scale=parseFloat(result.width)/part.canvas.width;
    const left=parseFloat(result.left)+part.bounds.left*scale;
    const right=left+part.bounds.width*scale;
    expect(left).toBeGreaterThanOrEqual(263/992*viewport.width-.01);
    expect(right).toBeLessThanOrEqual(703/992*viewport.width+.01);
    expect(parseFloat(result.top)+part.anchor.y*scale).toBeCloseTo(366/1586*viewport.height);
    expect(parseFloat(result.left)+part.anchor.x*scale).toBeCloseTo(486/992*viewport.width);
    expect(parseFloat(result.width)/parseFloat(result.height)).toBeCloseTo(part.canvas.width/part.canvas.height);
  }
});
it('rests helmet, gloves, shorts and socks independently on their physical support points',()=>{
  const viewport={width:430,height:896};
  for(const entry of Object.values(registration) as LockerUniformRegistration[])for(const role of ['helmet','gloves','shorts','socks'] as const){
    const part=entry.parts[role];
    if(!part)continue;
    const result=lockerUniformPlacement(part.canvas,part,role,'amateur',viewport);
    const scale=parseFloat(result.width)/part.canvas.width;
    expect(parseFloat(result.top)+part.anchor.y*scale).toBeCloseTo((role==='helmet'?292:role==='gloves'?298:1080)/1586*viewport.height);
  }
});

it('has separate helmet, gloves, shorts and socks for the corrected retro outfit',()=>{
  expect(Object.keys(registration['uniforms/retro-1960'].parts).sort()).toEqual(['gloves','helmet','jersey','shorts','socks']);
});

it('uses the wall peg contact rather than the lower mounting plate', async()=>{
  const {default:landmarks}=await import('./locker-cabinet-landmarks.json');
  expect(landmarks.hook).toEqual({x:486,y:366});
});
it('uses a low, horizontally lying folded-shorts asset for the retro kit',()=>{
  const shorts=registration['uniforms/retro-1960'].parts.shorts;
  expect(shorts.canvas.width/shorts.canvas.height).toBeGreaterThan(1.8);
});

it('loads the retro equipment from five separate files, with no atlas clipping',()=>{
  const parts=Object.values(registration['uniforms/retro-1960'].parts);
  expect(new Set(parts.map(part=>part.file)).size).toBe(5);
  for(const part of parts)expect(part.clipPath).toBe('inset(0% 0% 0% 0%)');
});

it('keeps the yard outfit to a hat, winter gloves, hoodie and trousers without gaiters',()=>{
  expect(Object.keys(registration['uniforms/yard'].parts).sort()).toEqual(['gloves','helmet','jersey','shorts']);
});

it('loads every outfit from independent equipment images without atlas clipping',()=>{
  for(const [id,entry] of Object.entries(registration)) {
    const parts=Object.values(entry.parts);
    expect(parts).toHaveLength(id==='uniforms/yard'?4:5);
    expect(new Set(parts.map(part=>part.file)).size).toBe(parts.length);
    for(const part of parts)expect(part.clipPath).toBe('inset(0% 0% 0% 0%)');
  }
});
