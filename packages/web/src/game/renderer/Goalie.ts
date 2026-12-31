import { glovePocket, sideUrl, type SavePose } from '../savePose';
import { goalkeeperSpriteLayout, type GoalkeeperSpriteLayout } from '../goalkeeperSpriteLayout.js';
import { Assets, Container, Sprite, Texture } from 'pixi.js';
import { type GoalieState } from '@hockey/game-core';
import type { Scale } from '../coords.js';

// goalkeeper.webp / save.webp: 1024×1024 square. Save-поза в отдельном
// файле с раскинутыми щитками визуально не заполняет кадр так плотно, как
// idle-спрайт, поэтому рисуем её крупнее, чтобы фигура совпадала.
// +10% сверх предыдущих 63/80.
const IDLE_SIZE = 69;
const SAVE_SIZE = 88;

export interface GoalieOptions {
  idleSpriteUrl?: string | undefined;
  saveSpriteUrl?: string | undefined;
  visualYScale?: number | undefined;
  visualYOffset?: number | undefined;
  visualXScale?: number | undefined;
  visualXCenter?: number | undefined;
  visualMinX?: number | undefined;
  visualMaxX?: number | undefined;
  sizeScale?: number | undefined;
  idleSizeScale?: number | undefined;
  saveSizeScale?: number | undefined;
  saveVisualYOffset?: number | undefined;
}

export class Goalie {
  readonly container = new Container();
  private readonly sprite: Sprite;
  private readonly visualYScale: number;
  private readonly visualYOffset: number;
  private readonly visualXScale: number;
  private readonly visualXCenter: number;
  private readonly visualMinX: number | undefined;
  private readonly visualMaxX: number | undefined;
  private readonly sizeScale: number;
  private readonly idleSizeScale: number;
  private readonly saveSizeScale: number;
  private readonly saveVisualYOffset: number;
  private idleLayout: GoalkeeperSpriteLayout;
  private saveLayout: GoalkeeperSpriteLayout;
  private idleTex: Texture = Texture.EMPTY;
  private saveTex: Texture = Texture.EMPTY;
  private isSaving = false;
  private isSlipping = false;
  private destroyed = false;
  private appearanceRevision = 0;
  private appearanceKey = '';

  constructor(options: GoalieOptions = {}) {
    this.visualYScale = options.visualYScale ?? 1;
    this.visualYOffset = options.visualYOffset ?? 0;
    this.visualXScale = options.visualXScale ?? 1;
    this.visualXCenter = options.visualXCenter ?? 286;
    this.visualMinX = options.visualMinX;
    this.visualMaxX = options.visualMaxX;
    this.sizeScale = options.sizeScale ?? 1;
    this.idleSizeScale = options.idleSizeScale ?? 1;
    this.saveSizeScale = options.saveSizeScale ?? 1;
    this.saveVisualYOffset = options.saveVisualYOffset ?? 0;
    this.idleLayout = goalkeeperSpriteLayout(options.idleSpriteUrl ?? '/sprites/goalkeeper.webp');
    this.saveLayout = goalkeeperSpriteLayout(options.saveSpriteUrl ?? '/sprites/save.webp');
    this.sprite = new Sprite(Texture.EMPTY);
    this.sprite.anchor.set(0.5, 0.5);
    this.container.addChild(this.sprite);
    this.loadSides(options.saveSpriteUrl ?? '/sprites/save.webp', 0);
    Assets.load<Texture>(options.idleSpriteUrl ?? '/sprites/goalkeeper.webp')
      .then((tex) => {
        if (this.destroyed || this.appearanceRevision !== 0) return;
        this.idleTex = tex;
        if (!this.isSaving && !this.isSlipping) this.sprite.texture = tex;
      })
      .catch(() => undefined);
    Assets.load<Texture>(options.saveSpriteUrl ?? '/sprites/save.webp')
      .then((tex) => {
        if (this.destroyed || this.appearanceRevision !== 0) return;
        this.saveTex = tex;
        this.refreshTexture();
      })
      .catch(() => undefined);
  }

  setAppearance(options: GoalieOptions): void {
    const urls = [
      options.idleSpriteUrl ?? '/sprites/goalkeeper.webp',
      options.saveSpriteUrl ?? '/sprites/save.webp',
    ];
    const key = JSON.stringify(urls);
    if (key === this.appearanceKey) return;
    this.appearanceKey = key;
    const revision = ++this.appearanceRevision;
    void Promise.all(urls.map((url) => Assets.load<Texture>(url)))
      .then((textures) => {
        if (this.destroyed || revision !== this.appearanceRevision) return;
        this.idleLayout = goalkeeperSpriteLayout(urls[0]!);
        this.saveLayout = goalkeeperSpriteLayout(urls[1]!);
        this.idleTex = textures[0]!;
        this.saveTex = textures[1]!;
        this.loadSides(urls[1]!, revision);
        this.refreshTexture();
      })
      .catch(() => {
        if (revision === this.appearanceRevision) this.appearanceKey = '';
      });
  }

  private sideTextures: Partial<Record<SavePose, Texture>> = {};
  private pose: SavePose = 'save';

  private pocket = glovePocket('');

  glovePoint() {
    const [u, v] = this.sideTextures.glove ? this.pocket : glovePocket('');
    return {
      x: this.container.x + this.sprite.x + (u! - 0.5) * this.sprite.width,
      y: this.container.y + this.sprite.y + (v! - 0.5) * this.sprite.height,
    };
  }

  private loadSides(base: string, revision: number) {
    this.sideTextures = {};
    for (const pose of ['stick', 'glove'] as const) {
      const url = sideUrl(base, pose);
      if (!url) continue;
      if (pose === 'glove') this.pocket = glovePocket(url);
      void Assets.load<Texture>(url)
        .then((texture) => {
          if (this.destroyed || revision !== this.appearanceRevision) return;
          this.sideTextures[pose] = texture;
          this.refreshTexture();
        })
        .catch(() => undefined);
    }
  }

  private refreshTexture() {
    if (this.destroyed) return;
    const texture = this.isSaving
      ? (this.sideTextures[this.pose] ?? this.saveTex)
      : this.isSlipping
        ? this.saveTex
        : this.idleTex;
    if (texture !== Texture.EMPTY) this.sprite.texture = texture;
  }

  setSavePose(saving: boolean, pose: SavePose = 'save'): void {
    if (this.destroyed) return;
    this.isSaving = saving;
    this.pose = saving ? pose : 'save';
    this.refreshTexture();
  }

  setSlipPose(slipping: boolean): void {
    if (this.isSlipping === slipping) return;
    this.isSlipping = slipping;
    this.refreshTexture();
  }

  update(state: GoalieState, scale: Scale): void {
    if (this.destroyed) return;
    const s = scale.factor;
    const size =
      (this.isSaving || this.isSlipping
        ? SAVE_SIZE * this.saveSizeScale
        : IDLE_SIZE * this.idleSizeScale) *
      this.sizeScale *
      s;
    const layout = this.isSaving || this.isSlipping ? this.saveLayout : this.idleLayout;
    this.sprite.width = size * layout.scale;
    this.sprite.height = size * layout.scale;
    // Без визуального clamp — диапазон движения задан patterns.ts /
    // game-core. Дополнительный clamp здесь создавал плато у бортов.
    const scaledX =
      this.visualXCenter + (state.position.x - this.visualXCenter) * this.visualXScale;
    const x = Math.max(
      this.visualMinX ?? -Infinity,
      Math.min(this.visualMaxX ?? Infinity, scaledX),
    );
    const poseYOffset = this.isSaving || this.isSlipping ? this.saveVisualYOffset : 0;
    this.sprite.position.set(
      x * s + size * layout.offsetX,
      (state.position.y * this.visualYScale + this.visualYOffset + poseYOffset) * s +
        size * layout.offsetY,
    );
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
