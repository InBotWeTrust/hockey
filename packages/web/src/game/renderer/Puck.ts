import { Container, Graphics } from 'pixi.js';
import { PUCK_START, type Vec2 } from '@hockey/game-core';
import type { Scale } from '../coords.js';

const PUCK_RADIUS = 3.3;
const PUCK_BLACK = 0x111111;
const PUCK_SHADOW = 0x0f172a;
const PUCK_TRAIL_OUTER = 0xd6dde8;
const PUCK_TRAIL_INNER = 0xb6c2d2;
const TRAIL_MAX_LENGTH = 154;
const TRAIL_MIN_DISTANCE = 1;

// Shared by the Pixi rink and the SVG practice overlay, in rink coordinates.
export function puckGeometry(factor: number, radiusScaleX: number, radiusScaleY: number) {
  const rx = PUCK_RADIUS * factor * radiusScaleX;
  const ry = PUCK_RADIUS * factor * radiusScaleY;
  return {
    body: { rx, ry, color: PUCK_BLACK },
    shadow: { x: factor * 0.8, y: factor * 1.8, rx: rx * 1.75, ry: Math.max(1, ry * 0.7), color: PUCK_SHADOW },
  };
}

export interface PuckOptions {
  radiusScaleX?: number | undefined;
  radiusScaleY?: number | undefined;
  rotation?: number | undefined;
  visualYScale?: number | undefined;
  visualYOffset?: number | undefined;
  flightVisualYOffset?: number | undefined;
  bladeOffsetX?: number | undefined;
  bladeOffsetY?: number | undefined;
}

// Puck sits at the blade toe, offset from the body centre.
// Left grip carries the puck on the left side of the body (negative x),
// right grip — on the right (positive x). Y is the same: puck is in front.
// Keep the puck on the blade after the player sprite scale adjustment.
export const BLADE_OFFSET: Record<'left' | 'right', Vec2> = {
  left: { x: -13, y: -33 },
  right: { x: 13, y: -33 },
};

type Glove = { glovePoint(): Vec2 };

export class Puck {
  readonly container = new Container();
  private readonly trail = new Container();
  private readonly trailOuter = new Graphics();
  private readonly trailInner = new Graphics();
  private geometryScale = Number.NaN;
  private readonly shadow = new Graphics();
  private readonly body = new Graphics();
  private readonly offset: Vec2;
  private readonly radiusScaleX: number;
  private readonly radiusScaleY: number;
  private readonly visualYScale: number;
  private readonly visualYOffset: number;
  private readonly flightVisualYOffset: number;
  private flight: {
    start: Vec2;
    end: Vec2;
    startedAt: number;
    durationMs: number;
    easing: 'linear' | 'ease-out';
    sample?: (elapsedMs: number) => Vec2;
    fullVisualOffset: boolean;
    waypoint?: {
      position: Vec2;
      progress: number;
    };
  } | null = null;
  private held: Vec2 | Glove | null = null;
  private heldSampled = false;
  private destroyed = false;

  constructor(grip: 'left' | 'right' = 'right', options: PuckOptions = {}) {
    this.offset = BLADE_OFFSET[grip];
    if (options.bladeOffsetX !== undefined || options.bladeOffsetY !== undefined) {
      const gripDirection = grip === 'left' ? -1 : 1;
      this.offset = {
        x:
          options.bladeOffsetX !== undefined
            ? Math.abs(options.bladeOffsetX) * gripDirection
            : this.offset.x,
        y: options.bladeOffsetY ?? this.offset.y,
      };
    }
    this.radiusScaleX = options.radiusScaleX ?? 1;
    this.radiusScaleY = options.radiusScaleY ?? 1;
    this.visualYScale = options.visualYScale ?? 1;
    this.visualYOffset = options.visualYOffset ?? 0;
    this.flightVisualYOffset = options.flightVisualYOffset ?? 0;
    this.container.rotation = options.rotation ?? 0;
    this.trail.addChild(this.trailOuter, this.trailInner);
    this.container.addChild(this.trail);
    this.container.addChild(this.shadow);
    this.container.addChild(this.body);
  }

  bladePoint(shooterX: number): Vec2 {
    return { x: shooterX + this.offset.x, y: PUCK_START.y + this.offset.y };
  }

  shotPath(shooterX: number, targetY: number): { start: Vec2; end: Vec2 } {
    const start = this.bladePoint(shooterX);
    return {
      start,
      end: { x: shooterX, y: targetY },
    };
  }

  resetAtStart(scale: Scale, shooterX = PUCK_START.x): void {
    if (this.destroyed) return;
    this.flight = null;
    this.held = null;
    this.clearMotionEffects();
    this.draw(this.bladePoint(shooterX), scale);
  }

  playShot(start: Vec2, end: Vec2, now: number, durationMs = 300, sample?: (elapsedMs: number) => Vec2): void {
    if (this.destroyed) return;
    this.held = null;
    this.flight = {
      start,
      end,
      startedAt: now,
      durationMs,
      easing: 'linear',
      fullVisualOffset: false,
      ...(sample ? { sample } : {}),
    };
  }

  playOutcomeMotion(
    start: Vec2,
    end: Vec2,
    now: number,
    durationMs: number,
    waypoint?: { position: Vec2; progress: number },
  ): void {
    if (this.destroyed) return;
    this.held = null;
    this.flight = {
      start,
      end,
      startedAt: now,
      durationMs,
      easing: 'ease-out',
      fullVisualOffset: true,
      ...(waypoint ? { waypoint } : {}),
    };
  }

  holdInGlove(goalie: Glove): void {
    if (this.destroyed) return;
    this.flight = null;
    this.held = goalie;
    this.clearMotionEffects();
  }

  holdAt(pos: Vec2, sampledCoordinates = false): void {
    if (this.destroyed) return;
    this.held = pos;
    this.heldSampled = sampledCoordinates;
    this.flight = null;
    this.clearMotionEffects();
  }

  release(): void {
    if (this.destroyed) return;
    this.held = null;
    this.clearMotionEffects();
  }

  update(now: number, scale: Scale): void {
    if (this.destroyed) return;
    if (this.held) {
      if ('glovePoint' in this.held) {
        const { x, y } = this.held.glovePoint();
        this.ensureGeometry(scale);
        this.container.position.set(x, y);
        return;
      }
      this.draw(this.held, scale, this.heldSampled ? 0 : this.flightVisualYOffset);
      return;
    }
    if (!this.flight) return;
    const progress = this.flight.sample && this.flight.durationMs <= 0 ? 1 : Math.min(
      1,
      Math.max(0, (now - this.flight.startedAt) / this.flight.durationMs),
    );
    const flight = this.flight;
    let segmentStart = flight.start;
    let segmentEnd = flight.end;
    let t = flight.easing === 'ease-out' ? 1 - (1 - progress) ** 2 : progress;
    if (flight.waypoint) {
      if (progress <= flight.waypoint.progress) {
        segmentEnd = flight.waypoint.position;
        t = flight.waypoint.progress === 0 ? 1 : progress / flight.waypoint.progress;
      } else {
        segmentStart = flight.waypoint.position;
        const reboundProgress =
          (progress - flight.waypoint.progress) / (1 - flight.waypoint.progress);
        t = 1 - (1 - reboundProgress) ** 2;
      }
    }
    const sampled = flight.sample?.(Math.max(0, Math.min(flight.durationMs, now - flight.startedAt)));
    const x = sampled?.x ?? segmentStart.x + (segmentEnd.x - segmentStart.x) * t;
    const y = sampled?.y ?? segmentStart.y + (segmentEnd.y - segmentStart.y) * t;
    this.draw(
      { x, y },
      scale,
      flight.sample ? 0 : flight.fullVisualOffset ? this.flightVisualYOffset : this.flightVisualYOffset * t,
      progress >= 1 ? null : { start: segmentStart, progress },
    );
    if (progress >= 1) {
      this.held = sampled ?? flight.end;
      this.heldSampled = sampled !== undefined;
      this.flight = null;
      this.clearMotionEffects();
    }
  }

  isFlying(): boolean {
    return this.flight !== null;
  }

  isHeld(): boolean {
    return this.held !== null;
  }

  private ensureGeometry(scale: Scale): void {
    if (this.geometryScale !== scale.factor) {
      this.geometryScale = scale.factor;
      const { body, shadow } = puckGeometry(scale.factor, this.radiusScaleX, this.radiusScaleY);
      this.shadow.clear().ellipse(shadow.x, shadow.y, shadow.rx, shadow.ry).fill(shadow.color);
      this.body.clear().ellipse(0, 0, body.rx, body.ry).fill(body.color);
      const width = Math.max(1.05, PUCK_RADIUS * scale.factor * 0.52);
      // Unit-length trails are transformed each frame, never retessellated in flight.
      this.trailOuter.clear().rect(0, -width * 1.7 / 2, 1, width * 1.7)
        .fill({ color: PUCK_TRAIL_OUTER, alpha: 0.24 });
      this.trailInner.clear().rect(0, -width / 2, 0.9, width)
        .fill({ color: PUCK_TRAIL_INNER, alpha: 0.42 });
    }
  }

  private draw(
    p: Vec2,
    scale: Scale,
    extraVisualYOffset = 0,
    flightTrail: { start: Vec2; progress: number } | null = null,
  ): void {
    this.ensureGeometry(scale);
    this.drawTrail(p, scale, flightTrail);
    this.shadow.visible = true;
    this.shadow.alpha = flightTrail ? 0.2 : 0.12;

    this.container.position.set(
      p.x * scale.factor + scale.offsetX,
      (p.y * this.visualYScale + this.visualYOffset + extraVisualYOffset) * scale.factor +
        scale.offsetY,
    );
  }

  private drawTrail(
    p: Vec2,
    scale: Scale,
    flightTrail: { start: Vec2; progress: number } | null,
  ): void {
    this.trail.visible = false;
    if (!flightTrail) return;

    const dx = (flightTrail.start.x - p.x) * scale.factor;
    const dy = (flightTrail.start.y - p.y) * this.visualYScale * scale.factor;
    const distance = Math.hypot(dx, dy);
    if (distance < TRAIL_MIN_DISTANCE) return;

    this.trail.visible = true;
    this.trail.rotation = Math.atan2(dy, dx);
    this.trail.scale.set(Math.min(TRAIL_MAX_LENGTH * scale.factor, distance), 1);
    this.trail.alpha = Math.max(0.28, 1 - flightTrail.progress * 0.46);
  }

  private clearMotionEffects(): void {
    this.trail.visible = false;
    this.shadow.visible = false;
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    try {
      this.container.destroy({ children: true });
    } catch {
      // Pixi may already have destroyed this through the parent stage.
    }
  }
}
