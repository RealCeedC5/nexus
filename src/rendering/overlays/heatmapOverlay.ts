import { Sprite, Texture } from 'pixi.js';
import type { HeatmapField } from '../../engine';
import { CELL } from '../pixi/palette';

/** Colour ramps as [position, r, g, b, a] stops. */
const RAMPS = {
  sequential: [
    [0, 20, 60, 80, 0],
    [0.15, 26, 110, 140, 90],
    [0.45, 54, 197, 224, 140],
    [0.7, 240, 180, 76, 175],
    [1, 239, 91, 91, 205],
  ],
  diverging: [
    [0, 239, 91, 91, 170],
    [0.35, 240, 180, 76, 90],
    [0.5, 240, 180, 76, 40],
    [0.65, 60, 207, 145, 90],
    [1, 60, 207, 145, 170],
  ],
  distance: [
    [0, 60, 207, 145, 170],
    [0.5, 240, 180, 76, 160],
    [1, 239, 91, 91, 190],
  ],
} as const;

function sample(ramp: readonly (readonly number[])[], t: number, out: number[]): void {
  const x = Math.max(0, Math.min(1, t));
  for (let i = 1; i < ramp.length; i++) {
    if (x <= ramp[i][0]) {
      const a = ramp[i - 1];
      const b = ramp[i];
      const f = (x - a[0]) / (b[0] - a[0] || 1);
      for (let k = 0; k < 4; k++) out[k] = a[k + 1] + (b[k + 1] - a[k + 1]) * f;
      return;
    }
  }
  const last = ramp[ramp.length - 1];
  for (let k = 0; k < 4; k++) out[k] = last[k + 1];
}

export function rampFor(field: HeatmapField): readonly (readonly number[])[] {
  if (field.kind === 'happiness') return RAMPS.diverging;
  if (field.kind === 'coverage') return RAMPS.distance;
  return RAMPS.sequential;
}

export function rampCss(field: HeatmapField): string {
  const ramp = rampFor(field);
  return `linear-gradient(90deg, ${ramp.map((s) => `rgba(${s[1]},${s[2]},${s[3]},${Math.max(0.35, s[4] / 255)}) ${s[0] * 100}%`).join(', ')})`;
}

/**
 * Heatmaps are rendered into a W×H canvas (one pixel per cell) that is
 * uploaded as a single texture and scaled up with linear filtering — one
 * sprite and one draw call regardless of city size.
 */
export class HeatmapOverlay {
  readonly sprite = new Sprite();
  private canvas: HTMLCanvasElement | null = null;
  private texture: Texture | null = null;
  private w = 0;
  private h = 0;

  private ensure(w: number, h: number): void {
    if (this.canvas && this.w === w && this.h === h) return;
    this.texture?.destroy(true);
    this.canvas = document.createElement('canvas');
    this.canvas.width = w;
    this.canvas.height = h;
    this.w = w;
    this.h = h;
    this.texture = Texture.from(this.canvas);
    this.texture.source.scaleMode = 'linear';
    this.sprite.texture = this.texture;
    this.sprite.scale.set(CELL);
  }

  update(field: HeatmapField, w: number, h: number, roadsOnly: Uint8Array | null): void {
    this.ensure(w, h);
    const ctx = this.canvas!.getContext('2d')!;
    const img = ctx.createImageData(w, h);
    const ramp = rampFor(field);
    const tmp = [0, 0, 0, 0];
    for (let i = 0; i < w * h; i++) {
      const v = field.values[i];
      const o = i * 4;
      if (Number.isNaN(v) || (roadsOnly && !roadsOnly[i])) {
        img.data[o + 3] = 0;
        continue;
      }
      let t = Number.isFinite(v) ? (v - field.min) / Math.max(1e-9, field.max - field.min) : 1;
      if (field.kind === 'traffic' && v <= 0.001) {
        img.data[o + 3] = 0;
        continue;
      }
      if (!Number.isFinite(v) && field.kind === 'coverage') t = 1;
      sample(ramp, t, tmp);
      img.data[o] = tmp[0];
      img.data[o + 1] = tmp[1];
      img.data[o + 2] = tmp[2];
      img.data[o + 3] = tmp[3];
    }
    ctx.putImageData(img, 0, 0);
    this.texture!.source.update();
  }

  destroy(): void {
    this.texture?.destroy(true);
    this.sprite.destroy();
  }
}
