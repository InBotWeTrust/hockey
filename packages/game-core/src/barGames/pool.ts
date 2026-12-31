import type { Player, Winner, Point } from './darts.js';
import { createRng } from '../rng.js';
export const R = 0.026;
export const POCKETS: Point[] = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: 1, y: 1 },
  { x: 0, y: 2 },
  { x: 1, y: 2 },
];
export interface Ball extends Point {
  id: number;
  pocketed: boolean;
}
export type Group = 'solids' | 'stripes';
export interface Game {
  kind: 'billiards';
  turn: Player;
  winner: Winner;
  balls: Ball[];
  groups: [Group | null, Group | null];
  break: boolean;
  ballInHand: boolean;
  lastFoul: boolean;
}
export interface Shot {
  angle: number;
  power: number;
  spin?: Point | undefined;
}
export interface Events {
  firstContact: number | null;
  pocketed: number[];
  railAfter: boolean;
  scratch: boolean;
}
export interface Simulation extends Events {
  game: Game;
  frames: Ball[][];
  durationMs: number;
}
export const group = (id: number): Group => (id < 8 ? 'solids' : 'stripes');
export function create(turn: Player): Game {
  const balls: Ball[] = [{ id: 0, x: 0.5, y: 1.52, pocketed: false }];
  const order = [1, 9, 2, 10, 8, 3, 4, 11, 5, 12, 13, 6, 14, 15, 7];
  let k = 0;
  for (let row = 0; row < 5; row++)
    for (let col = 0; col <= row; col++)
      balls.push({
        id: order[k++]!,
        x: 0.5 + (col - row / 2) * R * 2.015,
        y: 0.5 - row * R * Math.sqrt(3) * 1.008,
        pocketed: false,
      });
  return {
    kind: 'billiards',
    turn,
    winner: null,
    balls,
    groups: [null, null],
    break: true,
    ballInHand: false,
    lastFoul: false,
  };
}
const free = (balls: Ball[], p: Point) =>
  p.x >= R &&
  p.x <= 1 - R &&
  p.y >= R &&
  p.y <= 2 - R &&
  !POCKETS.some((q) => Math.hypot(p.x - q.x, p.y - q.y) < 0.068) &&
  !balls.some((b) => b.id !== 0 && !b.pocketed && Math.hypot(b.x - p.x, b.y - p.y) < R * 2 + 0.001);
export function place(g: Game, p: Point): Game {
  if (!g.ballInHand || ![p.x, p.y].every(Number.isFinite) || !free(g.balls, p))
    throw new Error('Invalid cue placement');
  return {
    ...g,
    ballInHand: false,
    balls: g.balls.map((b) => (b.id === 0 ? { ...b, ...p, pocketed: false } : b)),
  };
}
function respot(balls: Ball[]): Ball[] {
  const other = balls.filter((b) => b.id !== 8);
  for (let step = 0; step < 2000; step++) {
    const y = 0.5 + step * 0.001;
    if (y > 2 - R) break;
    const p = { x: 0.5, y };
    if (!other.some((b) => !b.pocketed && Math.hypot(b.x - p.x, b.y - p.y) < R * 2 + 0.001))
      return balls.map((b) => (b.id === 8 ? { ...b, ...p, pocketed: false } : b));
  }
  throw new Error('No respot position');
}
export function resolve(g: Game, e: Events): Game {
  const current = g.groups[g.turn];
  const remaining = g.balls.filter(
    (b) => !b.pocketed && b.id > 0 && b.id !== 8 && group(b.id) === current,
  ).length;
  const legalFirst =
    e.firstContact !== null &&
    (current
      ? remaining === 0
        ? e.firstContact === 8
        : e.firstContact !== 8 && group(e.firstContact) === current
      : e.firstContact !== 8);
  const foul = e.scratch || !legalFirst || (!e.pocketed.length && !e.railAfter);
  let balls = g.balls.map((b) => (e.pocketed.includes(b.id) ? { ...b, pocketed: true } : b));
  let winner: Winner = null;
  if (e.pocketed.includes(8)) {
    if (g.break) balls = respot(balls);
    else winner = !foul && current !== null && remaining === 0 ? g.turn : g.turn === 0 ? 1 : 0;
  }
  const groups: [Group | null, Group | null] = [...g.groups];
  const first = e.pocketed.find((id) => id !== 0 && id !== 8);
  if (!g.break && !foul && !current && first !== undefined) {
    groups[g.turn] = group(first);
    groups[g.turn === 0 ? 1 : 0] = group(first) === 'solids' ? 'stripes' : 'solids';
  }
  const keep =
    !foul &&
    e.pocketed.some((id) => id !== 0 && id !== 8 && (g.break || group(id) === groups[g.turn]));
  return {
    ...g,
    balls,
    groups,
    winner,
    turn: keep ? g.turn : g.turn === 0 ? 1 : 0,
    break: false,
    ballInHand: foul,
    lastFoul: foul,
  };
}
export function validSpin(spin: Point | undefined): boolean {
  return (
    spin === undefined ||
    (Number.isFinite(spin.x) && Number.isFinite(spin.y) && Math.hypot(spin.x, spin.y) <= 1)
  );
}
export function shoot(g: Game, s: Shot, pace: 'classic' | 'responsive' = 'responsive', recordFrames = true): Simulation {
  return simulate(g, s, pace, recordFrames);
}

export interface PoolContact {
  kind: 'balls' | 'cushion' | 'pocket';
  ms: number;
  x: number;
  speed: number;
}

// Only local playback needs the contact timeline. Keep match payloads unchanged.
export function shootWithContacts(g: Game, s: Shot, pace: 'classic' | 'responsive' = 'responsive') {
  const contacts: PoolContact[] = [];
  return { ...simulate(g, s, pace, true, contacts), contacts };
}

function simulate(g: Game, s: Shot, pace: 'classic' | 'responsive', recordFrames: boolean, contacts?: PoolContact[]): Simulation {
  if (
    g.winner !== null ||
    !validSpin(s.spin) ||
    ![s.angle, s.power].every(Number.isFinite) ||
    Math.abs(s.angle) > Math.PI * 4 ||
    s.power < 0.03 ||
    s.power > 1
  )
    throw new Error('Invalid shot');
  const balls = g.balls.map((b) => ({ ...b }));
  const cue = balls.find((b) => b.id === 0)!;
  if (g.ballInHand || cue.pocketed) throw new Error('Place the cue ball');
  // Keep fine control at low power, with more pace towards a full stroke.
  const speedScale = pace === 'classic' ? 2.8 : 2.8 + 0.8 * s.power;
  const clothDeceleration = pace === 'classic' ? 0.4 : 0.32;
  const velocity = balls.map((b) => ({
    x: b.id === 0 ? Math.cos(s.angle) * s.power * speedScale : 0,
    y: b.id === 0 ? Math.sin(s.angle) * s.power * speedScale : 0,
  }));
  const events: Events = { firstContact: null, pocketed: [], railAfter: false, scratch: false };
  const frames: Ball[][] = recordFrames ? [balls.map((b) => ({ ...b }))] : [];
  const dt = 1 / 240;
  // Contact offset is local to the cue: x is side spin, negative y is follow.
  // Spin decays on the cloth; longitudinal spin transfers only at first ball contact.
  let sideSpin = (s.spin?.x ?? 0) * s.power * 0.65;
  let longitudinalSpin = -(s.spin?.y ?? 0) * s.power * 1.1;
  const railSpin = (v: Point, nx: number, ny: number) => {
    const transfer =
      Math.min(Math.hypot(v.x, v.y) * 0.35, Math.abs(sideSpin)) * Math.sign(sideSpin);
    v.x += ny * transfer;
    v.y -= nx * transfer;
    sideSpin *= 0.55;
  };
  let ticks = 0;
  for (; ticks < 240 * 12; ticks++) {
    for (let i = 0; i < balls.length; i++) {
      const b = balls[i]!,
        v = velocity[i]!;
      if (b.pocketed) continue;
      b.x += v.x * dt;
      b.y += v.y * dt;
      if (POCKETS.some((p) => Math.hypot(b.x - p.x, b.y - p.y) < 0.059)) {
        contacts?.push({ kind: 'pocket', ms: (ticks + 1) * dt * 1000, x: b.x, speed: Math.hypot(v.x, v.y) });
        b.pocketed = true;
        v.x = 0;
        v.y = 0;
        events.pocketed.push(b.id);
        if (b.id === 0) events.scratch = true;
        continue;
      }
      let rail = false;
      if (contacts && (b.x < R || b.x > 1 - R || b.y < R || b.y > 2 - R)) {
        contacts.push({
          kind: 'cushion', ms: (ticks + 1) * dt * 1000, x: b.x,
          speed: Math.abs(b.x < R || b.x > 1 - R ? v.x : v.y),
        });
      }
      if (b.x < R) {
        b.x = R;
        v.x = Math.abs(v.x) * 0.85;
        if (b.id === 0) railSpin(v, 1, 0);
        rail = true;
      }
      if (b.x > 1 - R) {
        b.x = 1 - R;
        v.x = -Math.abs(v.x) * 0.85;
        if (b.id === 0) railSpin(v, -1, 0);
        rail = true;
      }
      if (b.y < R) {
        b.y = R;
        v.y = Math.abs(v.y) * 0.85;
        if (b.id === 0) railSpin(v, 0, 1);
        rail = true;
      }
      if (b.y > 2 - R) {
        b.y = 2 - R;
        v.y = -Math.abs(v.y) * 0.85;
        if (b.id === 0) railSpin(v, 0, -1);
        rail = true;
      }
      if (rail && events.firstContact !== null) events.railAfter = true;
    }
    for (let i = 0; i < balls.length; i++)
      for (let j = i + 1; j < balls.length; j++) {
        const a = balls[i]!,
          b = balls[j]!;
        if (a.pocketed || b.pocketed) continue;
        const dx = b.x - a.x,
          dy = b.y - a.y,
          d = Math.hypot(dx, dy);
        if (d >= 2 * R || d < 1e-10) continue;
        const nx = dx / d,
          ny = dy / d;
        const va = velocity[i]!,
          vb = velocity[j]!;
        const relative = (va.x - vb.x) * nx + (va.y - vb.y) * ny;
        const overlap = (2 * R - d) / 2;
        a.x -= nx * overlap;
        a.y -= ny * overlap;
        b.x += nx * overlap;
        b.y += ny * overlap;
        if (relative <= 0) continue;
        contacts?.push({ kind: 'balls', ms: (ticks + 1) * dt * 1000, x: (a.x + b.x) / 2, speed: relative });
        const firstCueContact = events.firstContact === null && (a.id === 0 || b.id === 0);
        if (firstCueContact) events.firstContact = a.id === 0 ? b.id : a.id;
        const impulse = relative * 0.98;
        va.x -= impulse * nx;
        va.y -= impulse * ny;
        vb.x += impulse * nx;
        vb.y += impulse * ny;
        if (firstCueContact && longitudinalSpin !== 0) {
          const vc = a.id === 0 ? va : vb;
          vc.x += Math.cos(s.angle) * longitudinalSpin;
          vc.y += Math.sin(s.angle) * longitudinalSpin;
          longitudinalSpin = 0;
        }
      }
    sideSpin *= Math.exp(-0.7 * dt);
    longitudinalSpin *= Math.exp(-0.7 * dt);
    let moving = false;
    for (let i = 0; i < balls.length; i++) {
      const b = balls[i]!,
        v = velocity[i]!;
      const speed = Math.hypot(v.x, v.y);
      const factor = speed ? Math.max(0, speed - clothDeceleration * dt) / speed : 0;
      v.x *= factor;
      v.y *= factor;
      b.x = Math.round(b.x * 1e9) / 1e9;
      b.y = Math.round(b.y * 1e9) / 1e9;
      if (Math.hypot(v.x, v.y) > 0.008) moving = true;
      else {
        v.x = 0;
        v.y = 0;
      }
    }
    if (recordFrames && ticks % 4 === 0) frames.push(balls.map((b) => ({ ...b })));
    if (!moving) break;
  }
  if (recordFrames) frames.push(balls.map((b) => ({ ...b })));
  // Resolve against the pre-shot board so pocketing one's last ball and the eight together loses.
  const result = resolve(g, events);
  result.balls = balls.map((b) => ({ ...b }));
  if (g.break && events.pocketed.includes(8)) result.balls = respot(result.balls);
  return { ...events, game: result, frames, durationMs: Math.ceil(((ticks + 1) * 1000) / 240) };
}
export function timeout(g: Game): Game {
  return { ...g, turn: g.turn === 0 ? 1 : 0, ballInHand: true, lastFoul: true };
}
function legacyBot(g: Game): { placement: Point | null; shot: Shot } {
  let state = g;
  let placement: Point | null = null;
  if (g.ballInHand) {
    outer: for (let y = 1.5; y > 0.1; y -= 0.1)
      for (let x = 0.1; x < 0.95; x += 0.1)
        if (free(g.balls, { x, y })) {
          placement = { x, y };
          state = place(g, placement);
          break outer;
        }
  }
  const cue = state.balls.find((b) => b.id === 0)!;
  const own = state.groups[state.turn];
  let targets = state.balls.filter(
    (b) => !b.pocketed && b.id > 0 && b.id !== 8 && (!own || group(b.id) === own),
  );
  if (!targets.length) targets = state.balls.filter((b) => b.id === 8 && !b.pocketed);
  let best: Shot = { angle: -Math.PI / 2, power: 1 };
  let cost = Infinity;
  for (const b of targets)
    for (const p of POCKETS) {
      const d = Math.hypot(p.x - b.x, p.y - b.y);
      const ghost = { x: b.x - ((p.x - b.x) / d) * 2 * R, y: b.y - ((p.y - b.y) / d) * 2 * R };
      const distance = Math.hypot(ghost.x - cue.x, ghost.y - cue.y);
      const c = d + distance;
      if (c < cost) {
        cost = c;
        best = {
          angle: Math.atan2(ghost.y - cue.y, ghost.x - cue.x),
          power: Math.max(0.2, Math.min(1, (d + distance) * 0.28 + 0.15)),
        };
      }
    }
  if (g.break) best = { angle: -Math.PI / 2, power: 1 };
  return { placement, shot: best };
}

function clearPath(g: Game, a: Point, b: Point, ignored: number[]): boolean {
  const dx=b.x-a.x,dy=b.y-a.y,length=dx*dx+dy*dy;
  return g.balls.every(ball=>{
    if(ball.pocketed||ignored.includes(ball.id))return true;
    const t=Math.max(0,Math.min(1,((ball.x-a.x)*dx+(ball.y-a.y)*dy)/(length||1)));
    return Math.hypot(ball.x-a.x-t*dx,ball.y-a.y-t*dy)>2*R+.002;
  });
}
export function bot(g: Game, smart = true, accuracyRoll?: number, strategySeed?: number, positionPlay = false, maxPower = 1): {placement: Point|null; shot: Shot} {
  if (smart && positionPlay && !g.break) return positionalBot(g, accuracyRoll, strategySeed,maxPower);
  const fallback=legacyBot(g);
  fallback.shot={...fallback.shot,power:Math.min(fallback.shot.power,maxPower)};
  if(!smart)return fallback;
  const variation = strategySeed === undefined ? null : createRng(String(strategySeed));
  const strategy = variation ? Math.floor(variation.next() * 3) : 0;
  const state=fallback.placement?place(g,fallback.placement):g;
  const cue=state.balls.find(b=>b.id===0)!;
  if (g.break) {
    const apex = state.balls.find(ball => ball.id === 1 && !ball.pocketed);
    if (!variation || !apex) return fallback;
    const breaks = [
      { offset: 0, power: 1 },
      { offset: -.038, power: 1 },
      { offset: -.06, power: .8 },
      { offset: .06, power: .8 },
      { offset: .1, power: 1 },
      { offset: -.08, power: .8 },
      { offset: .08, power: .9 },
      { offset: -.15, power: .9 },
    ];
    const opening = breaks[Math.floor(variation.next() * breaks.length)]!;
    return {
      placement: fallback.placement,
      shot: { angle: Math.atan2(apex.y - cue.y, apex.x + opening.offset - cue.x), power: opening.power },
    };
  }
  const own=state.groups[state.turn];
  let targets=state.balls.filter(b=>!b.pocketed&&b.id>0&&b.id!==8&&(!own||group(b.id)===own));
  if(own&&!targets.length)targets=state.balls.filter(b=>!b.pocketed&&b.id===8);
  const pots:{shot:Shot;cost:number}[]=[];
  const safeties:{shot:Shot;cost:number}[]=[];
  for(const ball of targets){
    const distance=Math.hypot(ball.x-cue.x,ball.y-cue.y);
    if(clearPath(state,cue,ball,[0,ball.id]))safeties.push({shot:{angle:Math.atan2(ball.y-cue.y,ball.x-cue.x),power:Math.min(.65,.25+distance*.18)},cost:distance});
    // Mirror the target across each cushion as a fallback when a straight route is blocked.
    for(const image of [{x:2*R-ball.x,y:ball.y},{x:2*(1-R)-ball.x,y:ball.y},{x:ball.x,y:2*R-ball.y},{x:ball.x,y:2*(2-R)-ball.y}]){
      const travel=Math.hypot(image.x-cue.x,image.y-cue.y);
      safeties.push({shot:{angle:Math.atan2(image.y-cue.y,image.x-cue.x),power:Math.min(.85,.3+travel*.2)},cost:travel+1});
    }
    for(const pocket of POCKETS){
      const d=Math.hypot(pocket.x-ball.x,pocket.y-ball.y);
      if(d<1e-6||!clearPath(state,ball,pocket,[0,ball.id]))continue;
      const ux=(pocket.x-ball.x)/d,uy=(pocket.y-ball.y)/d;
      const ghost={x:ball.x-ux*2*R,y:ball.y-uy*2*R};
      if(ghost.x<R||ghost.x>1-R||ghost.y<R||ghost.y>2-R||!clearPath(state,cue,ghost,[0,ball.id]))continue;
      const travel=Math.hypot(ghost.x-cue.x,ghost.y-cue.y);
      const alignment=((ghost.x-cue.x)*ux+(ghost.y-cue.y)*uy)/(travel||1);
      if(alignment<.18)continue;
      pots.push({shot:{angle:Math.atan2(ghost.y-cue.y,ghost.x-cue.x),power:Math.max(.15,Math.min(.9,(d+travel)*.28+.15))},cost:d+travel+(1-alignment)*1.5});
    }
  }
  let best = fallback.shot;
  let bestValue = -Infinity;
  let bestDifficulty = 0;
  const evaluate=(shot:Shot,difficulty:number)=>{
    shot={...shot,power:Math.min(shot.power,maxPower)};
    const sim=shoot(state,shot,'responsive',false);
    const legalPocket=(id:number)=>id>0&&id!==8&&(!own||group(id)===own);
    let value=sim.game.winner===state.turn?10000:sim.game.winner!==null?-10000:
      (sim.game.lastFoul?-1000:5)+(sim.scratch?-1000:0)+sim.pocketed.filter(legalPocket).length*100-
      sim.pocketed.filter(id=>id>0&&id!==8&&!legalPocket(id)).length*10+(sim.game.turn===state.turn?2:0)-shot.power;
    if (variation) {
      const nextCue = sim.game.balls.find(ball => ball.id === 0)!;
      const remaining = sim.game.balls.filter(ball => !ball.pocketed && ball.id > 0 && ball.id !== 8);
      const ownDistances = remaining.filter(ball => !own || group(ball.id) === own)
        .map(ball => Math.hypot(ball.x - nextCue.x, ball.y - nextCue.y));
      const enemyDistances = remaining.filter(ball => !own || group(ball.id) !== own)
        .map(ball => Math.hypot(ball.x - nextCue.x, ball.y - nextCue.y));
      // Preserve the preference for legal pots, varying position and defensive priorities within that tier.
      if (strategy === 1 && ownDistances.length) value += (2 - Math.min(...ownDistances)) * 6;
      if (strategy === 2 && enemyDistances.length) value += Math.min(...enemyDistances) * 4;
      value += variation.next() * 4;
    }
    if (value > bestValue) {
      bestValue = value;
      best = shot;
      bestDifficulty = difficulty;
    }
  };
  // Bound work per decision: 12 pot simulations, then at most 6 safety simulations.
  for(const candidate of pots.sort((a,b)=>a.cost-b.cost).slice(0,4))
    for(const factor of [.8,1,1.2])evaluate({...candidate.shot,power:Math.min(1,candidate.shot.power*factor)},candidate.cost);
  if(bestValue<90)for(const candidate of safeties.sort((a,b)=>a.cost-b.cost).slice(0,6))evaluate(candidate.shot,candidate.cost);
  if (accuracyRoll !== undefined) {
    // Longer routes and thin cuts amplify a seeded human aiming error.
    const spread = .006 + Math.min(.08, bestDifficulty * .025);
    best = {...best, angle: best.angle + (accuracyRoll - .5) * spread};
  }
  return {placement:fallback.placement,shot:best};
}

interface PotCandidate {
  shot: Shot;
  cost: number;
}
function legalTargets(g: Game): Ball[] {
  const own = g.groups[g.turn];
  const balls = g.balls.filter(
    (b) => !b.pocketed && b.id > 0 && b.id !== 8 && (!own || group(b.id) === own),
  );
  return own && !balls.length ? g.balls.filter((b) => !b.pocketed && b.id === 8) : balls;
}
function directPots(g: Game): PotCandidate[] {
  const cue = g.balls.find((b) => b.id === 0)!;
  const result: PotCandidate[] = [];
  for (const ball of legalTargets(g))
    for (const pocket of POCKETS) {
      const d = Math.hypot(pocket.x - ball.x, pocket.y - ball.y);
      if (d < 1e-6 || !clearPath(g, ball, pocket, [0, ball.id])) continue;
      const ux = (pocket.x - ball.x) / d,
        uy = (pocket.y - ball.y) / d;
      const ghost = { x: ball.x - ux * 2 * R, y: ball.y - uy * 2 * R };
      const travel = Math.hypot(ghost.x - cue.x, ghost.y - cue.y);
      const alignment = ((ghost.x - cue.x) * ux + (ghost.y - cue.y) * uy) / (travel || 1);
      if (
        ghost.x < R ||
        ghost.x > 1 - R ||
        ghost.y < R ||
        ghost.y > 2 - R ||
        alignment < 0.18 ||
        !clearPath(g, cue, ghost, [0, ball.id])
      )
        continue;
      result.push({
        shot: {
          angle: Math.atan2(ghost.y - cue.y, ghost.x - cue.x),
          power: Math.max(0.15, Math.min(0.9, (d + travel) * 0.28 + 0.15)),
        },
        cost: d + travel + (1 - alignment) * 1.5,
      });
    }
  return result.sort((a, b) => a.cost - b.cost);
}
function positionalBot(
  g: Game,
  accuracyRoll?: number,
  strategySeed?: number,
  maxPower = 1,
): { placement: Point | null; shot: Shot } {
  const fallback = bot(g, true, undefined, strategySeed, false,maxPower);
  const placements: { point: Point | null; cost: number }[] = [
    { point: fallback.placement, cost: Infinity },
  ];
  if (g.ballInHand) {
    for (const ball of legalTargets(g))
      for (const pocket of POCKETS) {
        const d = Math.hypot(pocket.x - ball.x, pocket.y - ball.y);
        if (d < 1e-6 || !clearPath(g, ball, pocket, [0, ball.id])) continue;
        const ux = (pocket.x - ball.x) / d,
          uy = (pocket.y - ball.y) / d;
        for (const gap of [0.14, 0.3, 0.55]) {
          const point = { x: ball.x - ux * (2 * R + gap), y: ball.y - uy * (2 * R + gap) };
          if (free(g.balls, point) && clearPath(g, point, ball, [0, ball.id]))
            placements.push({ point, cost: d + gap * 0.25 });
        }
      }
  }
  const options = g.ballInHand
    ? placements
        .sort((a, b) => a.cost - b.cost)
        .filter(
          (p, i, all) =>
            all.findIndex(
              (q) =>
                q.point &&
                p.point &&
                Math.hypot(q.point.x - p.point.x, q.point.y - p.point.y) < 0.015,
            ) === i,
        )
        .slice(0, 8)
    : placements;
  const rng = strategySeed === undefined ? null : createRng(`pool-position:${strategySeed}`);
  type Probe = {
    shot: Shot;
    placement: Point | null;
    state: Game;
    cost: number;
    value: number;
    nextState: Game | null;
  };
  const probes: Probe[] = [];
  let best: Probe | null = null;
  let count = 0;
  const evaluate = (state: Game, placement: Point | null, shot: Shot, cost: number): void => {
    shot={...shot,power:Math.min(shot.power,maxPower)};
    if (count >= 72) return;
    count++;
    const sim = shoot(state, shot, 'responsive', false);
    const own = state.groups[state.turn];
    const ownPot = (id: number) => id > 0 && id !== 8 && (!own || group(id) === own);
    let value =
      sim.game.winner === state.turn
        ? 10000
        : sim.game.winner !== null
          ? -10000
          : (sim.game.lastFoul ? -1000 : 5) +
            (sim.scratch ? -1000 : 0) +
            sim.pocketed.filter(ownPot).length * 100 -
            sim.pocketed.filter((id) => id > 0 && id !== 8 && !ownPot(id)).length * 10 -
            shot.power -
            Math.hypot(shot.spin?.x ?? 0, shot.spin?.y ?? 0) * 0.75;
    if (sim.game.winner === null && !sim.game.lastFoul && sim.game.turn === state.turn) {
      // A reachable ghost-ball route matters more than mere cue-to-ball distance.
      const next = directPots(sim.game)[0];
      value += next ? 12 + Math.max(0, 24 - next.cost * 8) : -20;
    }
    value += rng ? rng.next() * 0.5 : 0;
    const nextState =
      sim.game.winner === null && !sim.game.lastFoul && sim.game.turn === state.turn
        ? sim.game
        : null;
    const probe = { state, placement, shot, cost, value, nextState };
    probes.push(probe);
    if (!best || value > best.value) best = probe;
  };
  const fallbackState = fallback.placement ? place(g, fallback.placement) : g;
  evaluate(fallbackState, fallback.placement, fallback.shot, 3);
  for (const { point } of options) {
    const state = point ? place(g, point) : g;
    for (const candidate of directPots(state).slice(0, g.ballInHand ? 2 : 4))
      for (const factor of g.ballInHand ? [0.85, 1.1] : [0.8, 1, 1.2])
        evaluate(
          state,
          point,
          { ...candidate.shot, power: Math.min(1, candidate.shot.power * factor) },
          candidate.cost,
        );
  }
  // Refine a bounded set with follow, draw and side spin using the same physics.
  for (const candidate of [...probes].sort((a, b) => b.value - a.value).slice(0, 4))
    for (const spin of [
      { x: 0, y: -0.75 },
      { x: 0, y: 0.75 },
      { x: -0.65, y: 0 },
      { x: 0.65, y: 0 },
      { x: -0.4, y: 0.6 },
      { x: 0.4, y: 0.6 },
      { x: -0.4, y: -0.6 },
      { x: 0.4, y: -0.6 },
    ])
      evaluate(candidate.state, candidate.placement, { ...candidate.shot, spin }, candidate.cost);
  // Confirm a real next pot for the finalists without an unbounded game-tree search.
  let selected: Probe | null = null;
  for (const candidate of [...probes].sort((a, b) => b.value - a.value).slice(0, 3)) {
    let value = candidate.value;
    if (candidate.nextState) {
      const nextState = candidate.nextState;
      const own = nextState.groups[nextState.turn];
      let nextPot = false;
      for (const next of directPots(nextState).slice(0, 2)) {
        if (count >= 72) break;
        count++;
        const result = shoot(nextState, next.shot, 'responsive', false);
        if (
          result.game.winner === nextState.turn ||
          (!result.game.lastFoul &&
            result.pocketed.some((id) => id > 0 && id !== 8 && (!own || group(id) === own)))
        ) {
          nextPot = true;
          break;
        }
      }
      value += nextPot ? 32 : -12;
    }
    if (!selected || value > selected.value) selected = { ...candidate, value };
  }
  const chosen = selected ?? (best as Probe | null);
  if (!chosen) return fallback;
  const spread = 0.006 + Math.min(0.08, chosen.cost * 0.025);
  return {
    placement: chosen.placement,
    shot:
      accuracyRoll === undefined
        ? chosen.shot
        : { ...chosen.shot, angle: chosen.shot.angle + (accuracyRoll - 0.5) * spread },
  };
}
