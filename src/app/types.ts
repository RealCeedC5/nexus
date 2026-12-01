import type { PathResult } from '../engine';

export type Preview =
  | { kind: 'footprint'; cells: number[]; ok: boolean; warning?: string; reason?: string; label: string; cost: number }
  | { kind: 'cells'; cells: number[]; ok: boolean; reason?: string; tone: 'build' | 'demolish'; label: string; cost: number };

export interface PathDebug {
  from: number;
  to: number;
  mode: 'car' | 'walk';
  astar: PathResult;
  dijkstra: PathResult;
  astarMs: number;
  dijkstraMs: number;
}

export interface PointerEvt {
  type: 'down' | 'move' | 'up' | 'leave';
  cell: number;
  /** World position in cell units (fractional). */
  x: number;
  y: number;
  button: number;
  shift: boolean;
}
