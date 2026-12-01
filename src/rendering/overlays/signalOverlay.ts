import type { Graphics } from 'pixi.js';
import type { Simulation } from '../../engine';
import { northSouthGreen } from '../../engine/core/network';
import { CELL, COLORS } from '../pixi/palette';

/** Signal heads at visible intersections: short bars on each approach, green or red. */
export function drawSignals(g: Graphics, sim: Simulation, view: { x0: number; y0: number; x1: number; y1: number }): void {
  g.clear();
  const grid = sim.grid;
  const graph = sim.ensureGraph();
  const red: number[] = [];
  const green: number[] = [];
  for (const c of graph.intersections) {
    const x = grid.cx(c);
    const y = grid.cy(c);
    if (x < view.x0 - 1 || x > view.x1 + 1 || y < view.y0 - 1 || y > view.y1 + 1) continue;
    const ns = northSouthGreen(sim, c);
    const px = x * CELL;
    const py = y * CELL;
    // North & south approaches (horizontal bars), east & west approaches (vertical bars).
    for (const [dir, bx, by, w, h] of [
      [0, px + 2, py - 0.6, CELL - 4, 1.4],
      [2, px + 2, py + CELL - 0.8, CELL - 4, 1.4],
      [3, px - 0.6, py + 2, 1.4, CELL - 4],
      [1, px + CELL - 0.8, py + 2, 1.4, CELL - 4],
    ] as const) {
      const nb = grid.neighbor(c, dir);
      if (nb < 0 || !grid.isRoad(nb)) continue;
      const isNS = dir === 0 || dir === 2;
      (isNS === ns ? green : red).push(bx, by, w, h);
    }
  }
  for (let i = 0; i < green.length; i += 4) g.rect(green[i], green[i + 1], green[i + 2], green[i + 3]);
  if (green.length) g.fill({ color: COLORS.go, alpha: 0.9 });
  for (let i = 0; i < red.length; i += 4) g.rect(red[i], red[i + 1], red[i + 2], red[i + 3]);
  if (red.length) g.fill({ color: COLORS.stop, alpha: 0.9 });
}
