import { Assets, Container, Sprite, Texture } from 'pixi.js';
import { GOAL } from '@hockey/game-core';
import type { Scale } from '../coords.js';

// gate.webp: 640×344, aspect 1.86:1 — +10% сверх предыдущих 90×48.
const GATE_W = 99;
const GATE_H = 53; // 99 / 1.86

export interface GoalOptions {
  spriteUrl?: string | undefined;
  gateWidth?: number | undefined;
  gateAspect?: number | undefined;
  visualYScale?: number | undefined;
  visualYOffset?: number | undefined;
  visualOffsetXScale?: number | undefined;
  visualMaxOffsetX?: number | undefined;
  spriteAnchorY?: number | undefined;
}

export class Goal {
  readonly container = new Container();
  private readonly sprite: Sprite;
  private readonly gateWidth: number;
  private readonly gateHeight: number;
  private readonly visualYScale: number;
  private readonly visualYOffset: number;
  private readonly visualOffsetXScale: number;
  private readonly visualMaxOffsetX: number | undefined;
  private destroyed = false;

  constructor(options: GoalOptions = {}) {
    this.gateWidth = options.gateWidth ?? GATE_W;
    this.gateHeight = this.gateWidth / (options.gateAspect ?? GATE_W / GATE_H);
    this.visualYScale = options.visualYScale ?? 1;
    this.visualYOffset = options.visualYOffset ?? 0;
    this.visualOffsetXScale = options.visualOffsetXScale ?? 1;
    this.visualMaxOffsetX = options.visualMaxOffsetX;
    this.sprite = new Sprite(Texture.EMPTY);
    this.sprite.anchor.set(0.5, options.spriteAnchorY ?? 0.5);
    Assets.load<Texture>(options.spriteUrl ?? '/sprites/gate.webp')
      .then((tex) => {
        if (this.destroyed) return;
        this.sprite.texture = tex;
      })
      .catch(() => undefined);

    this.container.addChild(this.sprite);
  }

  setSlipRotation(radians: number): void {
    if (!this.destroyed) this.sprite.rotation = radians;
  }

  update(scale: Scale, offsetRinkX = 0, offsetRinkY = 0): void {
    if (this.destroyed) return;
    const s = scale.factor;
    this.sprite.width = this.gateWidth * s;
    this.sprite.height = this.gateHeight * s;
    const scaledOffsetX = offsetRinkX * this.visualOffsetXScale;
    const visualOffsetX =
      this.visualMaxOffsetX === undefined
        ? scaledOffsetX
        : Math.max(-this.visualMaxOffsetX, Math.min(this.visualMaxOffsetX, scaledOffsetX));
    const rawX = GOAL.x + GOAL.width / 2 + visualOffsetX;
    const goalLineY = (GOAL.y + GOAL.height + offsetRinkY) * this.visualYScale + this.visualYOffset;
    const cx = rawX * s;
    const cy = goalLineY * s;
    this.sprite.position.set(cx, cy);
    this.container.position.set(scale.offsetX, scale.offsetY);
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
