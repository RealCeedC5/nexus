import type { Graphics } from 'pixi.js';
import type { Simulation } from '../../engine';
import { CELL, congestionColor } from '../pixi/palette';

/**
 * Directional traffic overlay: every used link is drawn as a short line on
 * its own (right-hand) side of the road, coloured by congestion =
 * max(occupancy, 1 − observed speed / free-flow speed).
 */
export function drawTrafficOverlay(g: Graphics, sim: Simulation): void {
  const grid = sim.grid;
  const graph = sim.ensureGraph();
  g.clear();
  const buckets = new Map<number, number[]>();
  for (let e = 0; e < graph.edgeCount; e++) {
    const link = graph.edgeLink[e];
    const used = sim.linkCount[link] > 0 || sim.linkExitsLastHour[link] > 0 || sim.linkExits[link] > 0;
    if (!used) continue;
    const occ = sim.linkCount[link] / Math.max(1, sim.linkStorage[link]);
    const free = 100 / Math.max(0.1, sim.linkVf[link]);
    const slow = Math.max(0, 1 - free / Math.max(free, sim.linkTT[link]));
    const level = Math.max(occ, slow);
    const bucket = Math.min(10, Math.round(level * 10));
    let arr = buckets.get(bucket);
    if (!arr) buckets.set(bucket, (arr = []));
    arr.push(link);
  }
  for (const [bucket, links] of buckets) {
    for (const link of links) {
      const a = (link / 4) | 0;
      const b = grid.neighbor(a, link % 4);
      const ax = grid.cx(a) * CELL + CELL / 2;
      const ay = grid.cy(a) * CELL + CELL / 2;
      const bx = grid.cx(b) * CELL + CELL / 2;
      const by = grid.cy(b) * CELL + CELL / 2;
      const dx = (bx - ax) / CELL;
      const dy = (by - ay) / CELL;
      const off = 3.4;
      g.moveTo(ax - dy * off + dx * 2, ay + dx * off + dy * 2).lineTo(bx - dy * off - dx * 2, by + dx * off - dy * 2);
    }
    g.stroke({ width: 2.4, color: congestionColor(bucket / 10), alpha: 0.9, cap: 'round' });
  }
}
