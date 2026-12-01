import type { Graphics } from 'pixi.js';
import { Activity, VState, type Simulation } from '../../engine';
import type { Preview } from '../../app/types';
import type { Selection } from '../../stores/uiStore';
import { CELL, COLORS } from '../pixi/palette';

const center = (sim: Simulation, cell: number) => [sim.grid.cx(cell) * CELL + CELL / 2, sim.grid.cy(cell) * CELL + CELL / 2] as const;

function polyline(g: Graphics, sim: Simulation, cells: ArrayLike<number>, from: number, start?: [number, number]): boolean {
  if (cells.length - from < 1) return false;
  if (start) g.moveTo(start[0], start[1]);
  else {
    const [x, y] = center(sim, cells[from]);
    g.moveTo(x, y);
  }
  for (let i = from + (start ? 0 : 1); i < cells.length; i++) {
    const [x, y] = center(sim, cells[i]);
    g.lineTo(x, y);
  }
  return true;
}

function outlineRect(g: Graphics, x: number, y: number, w: number, h: number, color: number, width = 1.5): void {
  g.rect(x, y, w, h).stroke({ width, color, alpha: 1 });
}

export function drawInteraction(
  g: Graphics,
  sim: Simulation,
  opts: { hoverCell: number; preview: Preview | null; selection: Selection | null; routeDraft: number[]; alpha: number },
): void {
  g.clear();
  const grid = sim.grid;
  // Placement preview.
  const p = opts.preview;
  if (p) {
    const color = !p.ok ? COLORS.stop : p.kind === 'footprint' && p.warning ? COLORS.caution : p.kind === 'cells' && p.tone === 'demolish' ? COLORS.stop : COLORS.signal;
    for (const c of p.cells) g.rect(grid.cx(c) * CELL, grid.cy(c) * CELL, CELL, CELL);
    g.fill({ color, alpha: p.kind === 'cells' && p.tone === 'demolish' ? 0.22 : 0.3 });
    if (p.kind === 'footprint' && p.cells.length) {
      const xs = p.cells.map((c) => grid.cx(c));
      const ys = p.cells.map((c) => grid.cy(c));
      const x0 = Math.min(...xs);
      const y0 = Math.min(...ys);
      outlineRect(g, x0 * CELL, y0 * CELL, (Math.max(...xs) - x0 + 1) * CELL, (Math.max(...ys) - y0 + 1) * CELL, color, 1.2);
    }
  } else if (opts.hoverCell >= 0) {
    outlineRect(g, grid.cx(opts.hoverCell) * CELL + 0.5, grid.cy(opts.hoverCell) * CELL + 0.5, CELL - 1, CELL - 1, 0xffffff, 0.8);
  }

  // Route draft (transit tool, route mode).
  if (opts.routeDraft.length > 0) {
    const cells = opts.routeDraft.map((id) => sim.stops.get(id)?.cell ?? -1).filter((c) => c >= 0);
    if (polyline(g, sim, cells, 0)) g.stroke({ width: 1.6, color: COLORS.signal, alpha: 0.9 });
    for (const c of cells) {
      const [x, y] = center(sim, c);
      g.circle(x, y, 5).stroke({ width: 1.6, color: COLORS.signal });
    }
  }

  const sel = opts.selection;
  if (!sel) return;
  switch (sel.kind) {
    case 'building': {
      const b = sim.buildings.get(sel.id);
      if (!b) return;
      outlineRect(g, b.x * CELL - 1, b.y * CELL - 1, b.w * CELL + 2, b.h * CELL + 2, COLORS.signal, 1.6);
      if (b.accessCell >= 0) {
        const [x, y] = center(sim, b.accessCell);
        g.circle(x, y, 2.4).fill(COLORS.signal);
      }
      break;
    }
    case 'road': {
      const graph = sim.ensureGraph();
      const seg = graph.segmentOfCell[sel.cell];
      const cells = seg >= 0 ? graph.segments[seg].cells : [sel.cell];
      for (const c of cells) g.rect(grid.cx(c) * CELL, grid.cy(c) * CELL, CELL, CELL);
      g.fill({ color: COLORS.signal, alpha: 0.18 });
      outlineRect(g, grid.cx(sel.cell) * CELL, grid.cy(sel.cell) * CELL, CELL, CELL, COLORS.signal, 1.4);
      break;
    }
    case 'intersection':
    case 'stop': {
      const cell = sel.kind === 'stop' ? sim.stops.get(sel.id)?.cell ?? -1 : sel.cell;
      if (cell < 0) return;
      const [x, y] = center(sim, cell);
      g.circle(x, y, CELL * 0.75).stroke({ width: 1.6, color: COLORS.signal });
      break;
    }
    case 'vehicle': {
      const v = sim.vehicles.get(sel.id);
      if (!v) return;
      const x = (v.px + (v.x - v.px) * opts.alpha) * CELL;
      const y = (v.py + (v.y - v.py) * opts.alpha) * CELL;
      if (v.state !== VState.Entering && polyline(g, sim, v.route, v.ri + 1, [x, y])) g.stroke({ width: 2, color: COLORS.signal, alpha: 0.85, cap: 'round', join: 'round' });
      const dest = v.route[v.route.length - 1];
      const [dx, dy] = center(sim, dest);
      g.circle(dx, dy, 4).stroke({ width: 1.6, color: COLORS.signal });
      g.circle(x, y, 6).stroke({ width: 1.2, color: COLORS.signal, alpha: 0.8 });
      break;
    }
    case 'citizen': {
      const c = sim.citizens.get(sel.id);
      if (!c) return;
      const home = sim.buildings.get(c.homeId);
      const job = sim.buildings.get(c.jobId >= 0 ? c.jobId : c.schoolId);
      if (home) outlineRect(g, home.x * CELL - 1, home.y * CELL - 1, home.w * CELL + 2, home.h * CELL + 2, COLORS.go, 1.2);
      if (job) outlineRect(g, job.x * CELL - 1, job.y * CELL - 1, job.w * CELL + 2, job.h * CELL + 2, COLORS.caution, 1.2);
      if (c.vehicleId >= 0) {
        const v = sim.vehicles.get(c.vehicleId);
        if (v && v.state !== VState.Entering) {
          const x = (v.px + (v.x - v.px) * opts.alpha) * CELL;
          const y = (v.py + (v.y - v.py) * opts.alpha) * CELL;
          if (polyline(g, sim, v.route, v.ri + 1, [x, y])) g.stroke({ width: 2, color: COLORS.signal, alpha: 0.85 });
          g.circle(x, y, 6).stroke({ width: 1.2, color: COLORS.signal });
        }
      } else if (c.walkerId >= 0) {
        const w = sim.walkers.get(c.walkerId);
        if (w) {
          const x = (w.px + (w.x - w.px) * opts.alpha) * CELL;
          const y = (w.py + (w.y - w.py) * opts.alpha) * CELL;
          if (polyline(g, sim, w.path, w.i + 1, [x, y])) g.stroke({ width: 1.6, color: COLORS.signal, alpha: 0.8 });
          g.circle(x, y, 5).stroke({ width: 1.2, color: COLORS.signal });
        }
      } else if (c.location >= 0) {
        const b = sim.buildings.get(c.location);
        if (b) outlineRect(g, b.x * CELL - 2, b.y * CELL - 2, b.w * CELL + 4, b.h * CELL + 4, COLORS.signal, 1.6);
      } else if (c.activity === Activity.WaitingBus) {
        const stop = [...sim.stops.values()].find((s) => s.waiting.includes(c.id));
        if (stop) {
          const [x, y] = center(sim, stop.cell);
          g.circle(x, y, 7).stroke({ width: 1.6, color: COLORS.signal });
        }
      }
      const dest = sim.buildings.get(c.destination);
      if (dest && c.activity === Activity.Traveling) {
        g.rect(dest.x * CELL - 1, dest.y * CELL - 1, dest.w * CELL + 2, dest.h * CELL + 2).stroke({ width: 1, color: COLORS.signal, alpha: 0.6 });
      }
      break;
    }
    case 'incident': {
      const inc = sim.incidents.get(sel.id);
      if (!inc || inc.cell < 0) return;
      const [x, y] = center(sim, inc.cell);
      g.circle(x, y, inc.radius > 0 ? inc.radius * CELL : CELL).stroke({ width: 1.6, color: COLORS.stop, alpha: 0.9 });
      break;
    }
    case 'route':
      break;
  }
}
