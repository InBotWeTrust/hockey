import { Graphics, type Container, type Ticker } from 'pixi.js';

import { forEachChip, sprayMs } from '../iceSpray.js';
export { sprayMs };
export const shakeMs = 136;

export function postShift(age: number) {
  if (age < 0 || age >= shakeMs) return 0;
  const t = age / shakeMs;
  return 2.4 * Math.sin(4 * Math.PI * t) * (1 - t) ** 2;
}

export function drawSpray(g: Graphics, age: number, x: number, y: number, size: number) {
  g.clear();
  forEachChip(age, x, y, size, (px, py, r, t) => {
    g.ellipse(px, py + r * 0.65, r * 1.4, r).fill({ color: 0x669fbe, alpha: 0.52 * (1 - t) });
    g.ellipse(px, py, r * 1.3, r).fill({ color: 0xffffff, alpha: 1 - t * t });
  });
}

/** Runs on the render ticker even while the shot result pauses the scene clock. */
export class IceContact {
  private spray?: Graphics;
  private running = false;
  private start = 0;
  private type: 'save' | 'post' = 'save';
  private origin?: { x: number; y: number; size: number };

  constructor(
    private ticker: Ticker,
    private layer: Container,
    private keeper: Container,
    private now: () => number = () => performance.now(),
  ) {}

  play(type: 'save' | 'post') {
    this.stop();
    if (type === 'save' && (!this.keeper.visible || !this.keeper.children?.length)) return;
    this.type = type;
    this.start = this.now();
    this.running = true;
    this.ticker.add(this.tick);
  }

  private tick = () => {
    const age = this.now() - this.start;
    if (this.layer.destroyed || age >= (this.type === 'post' ? shakeMs : sprayMs)) {
      this.stop();
      return;
    }
    if (this.type === 'post') {
      const dx = postShift(age);
      this.layer.position.set(dx, -0.32 * dx);
      return;
    }
    const sprite = this.keeper.children[0];
    if (!sprite || !this.keeper.visible) return this.stop();
    this.origin ??= {
      x: this.keeper.x + sprite.x,
      y: this.keeper.y + sprite.y + sprite.height * 0.31,
      size: sprite.width,
    };
    this.spray ??= this.layer.addChild(new Graphics());
    drawSpray(this.spray, age, this.origin.x, this.origin.y, this.origin.size);
  };

  stop() {
    if (!this.running) return;
    this.running = false;
    this.ticker.remove(this.tick);
    if (!this.layer.destroyed && this.type === 'post') this.layer.position.set(0, 0);
    if (this.spray && !this.spray.destroyed) this.spray.clear();
    delete this.origin;
  }

  destroy() {
    this.stop();
    if (this.spray && !this.spray.destroyed) this.spray.destroy();
  }
}
