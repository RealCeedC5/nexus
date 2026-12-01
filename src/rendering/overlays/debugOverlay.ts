import { BitmapText, Container, Graphics } from 'pixi.js';
import { VehicleKind, VState, type Simulation } from '../../engine';
import type { PathDebug } from '../../app/types';
import type { DebugFlags } from '../../stores/uiStore';
import { CELL, COLORS, lerpColor } from '../pixi/palette';

/** Developer overlays: road graph, A* search, agent destinations/routes/states, blockages, coordinates. */
export class DebugOverlay {
  readonly container = new Container();
  private graphG = new Graphics();
  private pathG = new Graphics();
  private dynG = new Graphics();
  private labels = new Container();
  private graphVersion = -1;
  private pathKey: PathDebug | null = null;
  private pathMode = '';
  private labelSim: Simulation | null = null;

  constructor() {
    this.container.addChild(this.graphG, this.pathG, this.dynG, this.labels);
  }

  update(sim: Simulation, flags: DebugFlags, path: PathDebug | null, show: 'astar' | 'dijkstra', zoom: number, alpha: number): void {
    this.graphG.visible = flags.roadGraph;
    if (flags.roadGraph && this.graphVersion !== sim.graphVersion) this.drawGraph(sim);
    if (path !== this.pathKey || show !== this.pathMode) this.drawPath(sim, path, show);
    this.drawDynamic(sim, flags, alpha);
    this.labels.visible = flags.coords && zoom >= 0.9;
    if (this.labels.visible && this.labelSim !== sim) this.buildLabels(sim);
  }

  private drawGraph(sim: Simulation): void {
    const g = this.graphG;
    const graph = sim.ensureGraph();
    this.graphVersion = sim.graphVersion;
    g.clear();
    const grid = sim.grid;
    for (let n = 0; n < graph.nodeCount; n++) {
      const a = graph.cellOfNode[n];
      for (let e = graph.offsets[n]; e < graph.offsets[n + 1]; e++) {
        const b = graph.cellOfNode[graph.targets[e]];
        if (b < a) continue;
        g.moveTo(grid.cx(a) * CELL + CELL / 2, grid.cy(a) * CELL + CELL / 2).lineTo(grid.cx(b) * CELL + CELL / 2, grid.cy(b) * CELL + CELL / 2);
      }
    }
    g.stroke({ width: 0.6, color: 0x7f8a96, alpha: 0.55 });
    for (const c of graph.intersections) g.circle(grid.cx(c) * CELL + CELL / 2, grid.cy(c) * CELL + CELL / 2, 2.2);
    g.fill(COLORS.signal);
    for (const c of graph.deadEnds) g.circle(grid.cx(c) * CELL + CELL / 2, grid.cy(c) * CELL + CELL / 2, 2);
    g.fill(COLORS.caution);
  }

  private drawPath(sim: Simulation, path: PathDebug | null, show: 'astar' | 'dijkstra'): void {
    this.pathKey = path;
    this.pathMode = show;
    const g = this.pathG;
    g.clear();
    if (!path) return;
    const grid = sim.grid;
    const res = show === 'astar' ? path.astar : path.dijkstra;
    const explored = res.explored ?? new Int32Array(0);
    const n = explored.length;
    // Explored nodes coloured by expansion order (early = violet, late = cyan).
    const steps = 12;
    for (let s = 0; s < steps; s++) {
      const from = Math.floor((s * n) / steps);
      const to = Math.floor(((s + 1) * n) / steps);
      if (to <= from) continue;
      for (let i = from; i < to; i++) g.rect(grid.cx(explored[i]) * CELL + 2, grid.cy(explored[i]) * CELL + 2, CELL - 4, CELL - 4);
      g.fill({ color: lerpColor(0x5b3fa8, COLORS.signal, s / (steps - 1)), alpha: 0.42 });
    }
    if (res.frontier) {
      for (const c of res.frontier) g.rect(grid.cx(c) * CELL + 3, grid.cy(c) * CELL + 3, CELL - 6, CELL - 6);
      g.stroke({ width: 1, color: COLORS.caution, alpha: 0.8 });
    }
    if (res.found && res.cells.length > 1) {
      g.moveTo(grid.cx(res.cells[0]) * CELL + CELL / 2, grid.cy(res.cells[0]) * CELL + CELL / 2);
      for (let i = 1; i < res.cells.length; i++) g.lineTo(grid.cx(res.cells[i]) * CELL + CELL / 2, grid.cy(res.cells[i]) * CELL + CELL / 2);
      g.stroke({ width: 3, color: COLORS.caution, alpha: 1, cap: 'round', join: 'round' });
    }
    g.circle(grid.cx(path.from) * CELL + CELL / 2, grid.cy(path.from) * CELL + CELL / 2, 5).fill(COLORS.go);
    if (path.to >= 0) g.circle(grid.cx(path.to) * CELL + CELL / 2, grid.cy(path.to) * CELL + CELL / 2, 5).fill(COLORS.stop);
  }

  private drawDynamic(sim: Simulation, flags: DebugFlags, alpha: number): void {
    const g = this.dynG;
    g.clear();
    const grid = sim.grid;
    if (flags.blockage) {
      let any = false;
      for (const link of sim.activeLinks) {
        if (sim.linkCount[link] < sim.linkStorage[link]) continue;
        const a = (link / 4) | 0;
        const b = grid.neighbor(a, link % 4);
        g.moveTo(grid.cx(a) * CELL + CELL / 2, grid.cy(a) * CELL + CELL / 2).lineTo(grid.cx(b) * CELL + CELL / 2, grid.cy(b) * CELL + CELL / 2);
        any = true;
      }
      if (any) g.stroke({ width: 4, color: COLORS.stop, alpha: 0.55, cap: 'round' });
    }
    if (flags.routes || flags.destinations || flags.states) {
      let count = 0;
      for (const v of sim.vehicles.values()) {
        if (v.kind !== VehicleKind.Car || v.state === VState.Entering) continue;
        if (++count > 400) break;
        const x = (v.px + (v.x - v.px) * alpha) * CELL;
        const y = (v.py + (v.y - v.py) * alpha) * CELL;
        if (flags.routes) {
          g.moveTo(x, y);
          for (let i = v.ri + 1; i < v.route.length; i++) g.lineTo(grid.cx(v.route[i]) * CELL + CELL / 2, grid.cy(v.route[i]) * CELL + CELL / 2);
        }
        if (flags.destinations) {
          const d = v.route[v.route.length - 1];
          g.moveTo(x, y).lineTo(grid.cx(d) * CELL + CELL / 2, grid.cy(d) * CELL + CELL / 2);
        }
      }
      if (count > 0) g.stroke({ width: 0.7, color: COLORS.signal, alpha: 0.35 });
    }
  }

  private buildLabels(sim: Simulation): void {
    this.labelSim = sim;
    for (const child of this.labels.removeChildren()) child.destroy();
    const { width, height } = sim.grid;
    for (let y = 0; y < height; y += 4) {
      for (let x = 0; x < width; x += 4) {
        const t = new BitmapText({ text: `${x},${y}`, style: { fontFamily: 'monospace', fontSize: 9, fill: '#c9ced6' } });
        t.scale.set(0.5);
        t.position.set(x * CELL + 1.5, y * CELL + 1);
        t.alpha = 0.75;
        this.labels.addChild(t);
      }
    }
  }
}
