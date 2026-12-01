import { CELL } from './palette';

/** 2D camera: world container offset + uniform zoom, with screen <-> world helpers. */
export class Camera {
  x = 0;
  y = 0;
  zoom = 1;
  minZoom = 0.25;
  maxZoom = 6;

  toWorld(sx: number, sy: number): { x: number; y: number } {
    return { x: (sx - this.x) / this.zoom, y: (sy - this.y) / this.zoom };
  }

  /** Screen position -> fractional cell coordinates. */
  toCell(sx: number, sy: number): { cx: number; cy: number } {
    const w = this.toWorld(sx, sy);
    return { cx: w.x / CELL, cy: w.y / CELL };
  }

  zoomAt(sx: number, sy: number, factor: number): void {
    const before = this.toWorld(sx, sy);
    this.zoom = Math.max(this.minZoom, Math.min(this.maxZoom, this.zoom * factor));
    this.x = sx - before.x * this.zoom;
    this.y = sy - before.y * this.zoom;
  }

  pan(dx: number, dy: number): void {
    this.x += dx;
    this.y += dy;
  }

  fit(worldW: number, worldH: number, viewW: number, viewH: number, margin = 24): void {
    const z = Math.min((viewW - margin * 2) / worldW, (viewH - margin * 2) / worldH);
    this.zoom = Math.max(this.minZoom, Math.min(this.maxZoom, z));
    this.x = (viewW - worldW * this.zoom) / 2;
    this.y = (viewH - worldH * this.zoom) / 2;
  }

  /** Visible world rectangle in cell units. */
  visibleCells(viewW: number, viewH: number): { x0: number; y0: number; x1: number; y1: number } {
    const a = this.toCell(0, 0);
    const b = this.toCell(viewW, viewH);
    return { x0: a.cx, y0: a.cy, x1: b.cx, y1: b.cy };
  }
}
