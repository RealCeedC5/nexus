import { DIR_E, DIR_N, DIR_S, DIR_W, ROAD_NONE } from '../core/constants';

/**
 * The city grid, stored as a Structure-of-Arrays of typed arrays indexed by
 * `cell = y * width + x`. Typed arrays keep the memory layout compact and make
 * whole-grid passes (heatmaps, diffusion, graph building) cache friendly.
 */
export class Grid {
  readonly width: number;
  readonly height: number;
  readonly size: number;
  /** 0 = none, 1 = street, 2 = avenue. */
  readonly roadType: Uint8Array;
  /** Building id occupying the cell, -1 = none. */
  readonly buildingAt: Int32Array;
  /** Number of active closures (accidents / closures). > 0 blocks vehicles. */
  readonly closures: Uint8Array;
  /** Number of active restrictions (construction). > 0 halves capacity/speed. */
  readonly restrictions: Uint8Array;
  /** Bus stop id on this road cell, -1 = none. */
  readonly stopAt: Int32Array;
  /** Terrain: 1 = water (unbuildable; roads become bridges). */
  readonly water: Uint8Array;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.size = width * height;
    this.roadType = new Uint8Array(this.size);
    this.buildingAt = new Int32Array(this.size).fill(-1);
    this.closures = new Uint8Array(this.size);
    this.restrictions = new Uint8Array(this.size);
    this.stopAt = new Int32Array(this.size).fill(-1);
    this.water = new Uint8Array(this.size);
  }

  idx(x: number, y: number): number {
    return y * this.width + x;
  }

  cx(cell: number): number {
    return cell % this.width;
  }

  cy(cell: number): number {
    return (cell / this.width) | 0;
  }

  inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  isRoad(cell: number): boolean {
    return this.roadType[cell] !== ROAD_NONE;
  }

  isEmpty(cell: number): boolean {
    return this.roadType[cell] === ROAD_NONE && this.buildingAt[cell] === -1;
  }

  isClosed(cell: number): boolean {
    return this.closures[cell] > 0;
  }

  /** Neighbour in direction dir (N/E/S/W) or -1 if out of bounds. */
  neighbor(cell: number, dir: number): number {
    const x = cell % this.width;
    switch (dir) {
      case DIR_N:
        return cell >= this.width ? cell - this.width : -1;
      case DIR_E:
        return x < this.width - 1 ? cell + 1 : -1;
      case DIR_S:
        return cell + this.width < this.size ? cell + this.width : -1;
      case DIR_W:
        return x > 0 ? cell - 1 : -1;
      default:
        return -1;
    }
  }

  /** Direction from a to an adjacent cell b, or -1 if not adjacent. */
  dirTo(a: number, b: number): number {
    const d = b - a;
    if (d === -this.width) return DIR_N;
    if (d === this.width) return DIR_S;
    if (d === 1 && a % this.width !== this.width - 1) return DIR_E;
    if (d === -1 && a % this.width !== 0) return DIR_W;
    return -1;
  }

  /** Directed link id for travelling from a to adjacent b. */
  linkId(a: number, b: number): number {
    return a * 4 + this.dirTo(a, b);
  }

  manhattan(a: number, b: number): number {
    return Math.abs((a % this.width) - (b % this.width)) + Math.abs(((a / this.width) | 0) - ((b / this.width) | 0));
  }
}

/** Cells of a straight / L-shaped road drag from (x0,y0) to (x1,y1): horizontal first, then vertical. */
export function lCells(grid: Grid, x0: number, y0: number, x1: number, y1: number, verticalFirst = false): number[] {
  const out: number[] = [];
  const seen = new Set<number>();
  const push = (x: number, y: number) => {
    if (!grid.inBounds(x, y)) return;
    const c = grid.idx(x, y);
    if (!seen.has(c)) {
      seen.add(c);
      out.push(c);
    }
  };
  const runX = (y: number, from: number, to: number) => {
    const s = to >= from ? 1 : -1;
    for (let x = from; ; x += s) {
      push(x, y);
      if (x === to) break;
    }
  };
  const runY = (x: number, from: number, to: number) => {
    const s = to >= from ? 1 : -1;
    for (let y = from; ; y += s) {
      push(x, y);
      if (y === to) break;
    }
  };
  if (!verticalFirst) {
    runX(y0, x0, x1);
    runY(x1, y0, y1);
  } else {
    runY(x0, y0, y1);
    runX(y1, x0, x1);
  }
  return out;
}

/** Cells in the rectangle spanned by two corners (inclusive). */
export function rectCells(grid: Grid, x0: number, y0: number, x1: number, y1: number): number[] {
  const out: number[] = [];
  const ax = Math.max(0, Math.min(x0, x1));
  const bx = Math.min(grid.width - 1, Math.max(x0, x1));
  const ay = Math.max(0, Math.min(y0, y1));
  const by = Math.min(grid.height - 1, Math.max(y0, y1));
  for (let y = ay; y <= by; y++) for (let x = ax; x <= bx; x++) out.push(grid.idx(x, y));
  return out;
}

/**
 * First road cell adjacent to a w*h footprint at (x, y), scanning the perimeter
 * in a fixed order (top, right, bottom, left) so the result is deterministic.
 */
export function findAccessCell(grid: Grid, x: number, y: number, w: number, h: number): number {
  const candidates: Array<[number, number]> = [];
  for (let i = 0; i < w; i++) candidates.push([x + i, y + h]); // bottom (front) first
  for (let i = 0; i < h; i++) candidates.push([x + w, y + i]);
  for (let i = 0; i < w; i++) candidates.push([x + i, y - 1]);
  for (let i = 0; i < h; i++) candidates.push([x - 1, y + i]);
  for (const [cx, cy] of candidates) {
    if (!grid.inBounds(cx, cy)) continue;
    const c = grid.idx(cx, cy);
    if (grid.isRoad(c)) return c;
  }
  return -1;
}
