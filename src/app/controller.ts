import { create } from 'zustand';
import {
  CAR_HEURISTIC,
  CATALOG,
  PathFinder,
  ROAD_AVENUE,
  ROAD_STREET,
  Simulation,
  WALK_HEURISTIC,
  addStop,
  bulldoze,
  carCost,
  checkBuildingPlacement,
  checkRoadPlacement,
  clockInfo,
  createRoute,
  degreeOfCell,
  deserialize,
  generateCity,
  lCells,
  parseSave,
  placeBuilding,
  placeRoad,
  populate,
  rectCells,
  removeBuilding,
  removeRoute,
  removeStop,
  serialize,
  setRoadTypes,
  stateHash,
  triggerIncident,
  walkCost,
  INCIDENT_INFO,
  type BuildingKind,
  type CityPreset,
  type HeatmapField,
  type IncidentType,
  type PathResult,
  type SaveFile,
} from '../engine';
import { CityRenderer, type RenderSource } from '../rendering/pixi/CityRenderer';
import { useSim } from '../stores/simStore';
import { useUI, type Tool } from '../stores/uiStore';
import { getSaveJson, putSave } from '../features/persistence/storage';
import type { PathDebug, PointerEvt, Preview } from './types';

export const SPEEDS = [
  { label: '1×', tps: 12, title: '1 simulated minute per second' },
  { label: '3×', tps: 36, title: '3 simulated minutes per second' },
  { label: '10×', tps: 120, title: '10 simulated minutes per second (a day ≈ 2.4 min)' },
  { label: '30×', tps: 360, title: '30 simulated minutes per second' },
  { label: '60×', tps: 720, title: '1 simulated hour per second' },
  { label: 'Max', tps: Infinity, title: 'As fast as this device allows' },
] as const;

/** Building tool -> default kind + variants offered in the tool options. */
export const BUILD_TOOLS: Partial<Record<Tool, BuildingKind[]>> = {
  residential: ['house', 'apartment', 'tower'],
  commercial: ['shop', 'market', 'mall'],
  office: ['office', 'officeTower'],
  industrial: ['factory', 'warehouse'],
  park: ['park', 'recreation'],
  school: ['school'],
  hospital: ['hospital'],
  police: ['police'],
  fire: ['fire'],
};

export interface NewCityOptions {
  preset: CityPreset;
  seed: number;
  size: number;
  maxPopulation: number;
  name: string;
  fill: number;
}

interface UndoEntry {
  label: string;
  undo: () => void;
  redo: () => void;
}

export interface HoverInfo {
  cell: number;
  sx: number;
  sy: number;
}

/** Small, high-frequency stores kept separate so the main UI does not re-render on every pointer move. */
export const useHover = create<{ hover: HoverInfo | null }>(() => ({ hover: null }));
export const useHeatmapMeta = create<{ field: Pick<HeatmapField, 'kind' | 'label' | 'min' | 'max' | 'unit' | 'invert'> | null }>(() => ({ field: null }));
export const usePathDebug = create<{ debug: PathDebug | null; show: 'astar' | 'dijkstra'; start: number }>(() => ({ debug: null, show: 'astar', start: -1 }));

const EMPTY_PATH: PathResult = { found: false, cells: new Int32Array(0), cost: Infinity, expanded: 0, pushed: 0 };

/**
 * Application controller: owns the Simulation, the frame loop (fixed
 * simulation timestep + interpolated rendering), editing tools with
 * undo/redo, persistence and publishing of UI snapshots.
 */
class Controller {
  sim: Simulation;
  renderer: CityRenderer | null = null;
  running = true;
  speed = 2;
  worldVersion = 0;
  preview: Preview | null = null;
  hoverCell = -1;
  slot: string | null = null;

  private acc = 0;
  private lastT = 0;
  private raf = 0;
  private dragStart: { cell: number } | null = null;
  private undoStack: UndoEntry[] = [];
  private redoStack: UndoEntry[] = [];
  private idRemap = new Map<number, number>();
  private unsubs: Array<() => void> = [];
  private frames = 0;
  private ticksRun = 0;
  private perfT = 0;
  private fps = 0;
  private tps = 0;
  private lastPublish = 0;
  private version = 0;
  private lastHash = '';
  private lastHashT = 0;

  constructor() {
    this.sim = this.buildCity({ preset: 'demo', seed: 20261201, size: 64, maxPopulation: 8000, name: 'Riverside', fill: 0.72 });
    this.bindSim();
  }

  /* ------------------------------------------------------------ lifecycle */

  async mount(host: HTMLElement): Promise<void> {
    if (this.renderer) return;
    this.renderer = await CityRenderer.create(host, {
      source: () => this.source(),
      onPointer: (e) => this.onPointer(e),
      onHover: (cell, sx, sy) => this.onHover(cell, sx, sy),
      onHeatmap: (f) => useHeatmapMeta.setState({ field: f ? { kind: f.kind, label: f.label, min: f.min, max: f.max, unit: f.unit, invert: f.invert } : null }),
    });
    this.lastT = performance.now();
    this.perfT = this.lastT;
    const loop = (t: number) => {
      this.frame(t);
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  unmount(): void {
    cancelAnimationFrame(this.raf);
    this.renderer?.destroy();
    this.renderer = null;
  }

  private source(): RenderSource {
    const pd = usePathDebug.getState();
    return {
      sim: this.sim,
      alpha: this.running ? Math.min(1, this.acc) : 1,
      preview: this.preview,
      pathDebug: pd.debug,
      pathShow: pd.show,
      hoverCell: this.hoverCell,
      worldVersion: this.worldVersion,
    };
  }

  /** One animation frame: advance the fixed-step simulation, then render. */
  private frame(t: number): void {
    const dt = Math.min(250, t - this.lastT);
    this.lastT = t;
    if (this.running) {
      const target = SPEEDS[this.speed].tps;
      const deadline = performance.now() + 11; // frame budget for simulation work
      if (target === Infinity) {
        while (performance.now() < deadline) {
          this.sim.step();
          this.ticksRun++;
        }
        this.acc = 1;
      } else {
        this.acc += (dt / 1000) * target;
        while (this.acc >= 1) {
          if (performance.now() > deadline) {
            this.acc = Math.min(this.acc, 1.999); // drop backlog instead of spiralling
            break;
          }
          this.sim.step();
          this.ticksRun++;
          this.acc -= 1;
        }
      }
    }
    this.renderer?.render(t);
    this.frames++;
    if (t - this.perfT >= 1000) {
      this.fps = (this.frames * 1000) / (t - this.perfT);
      this.tps = (this.ticksRun * 1000) / (t - this.perfT);
      this.frames = 0;
      this.ticksRun = 0;
      this.perfT = t;
    }
    if (t - this.lastPublish > 200) this.publish();
  }

  /* ---------------------------------------------------------- city setup */

  private buildCity(o: NewCityOptions): Simulation {
    const sim = new Simulation({ seed: o.seed, width: o.size, height: o.size, name: o.name, maxPopulation: o.maxPopulation, startHour: 5.5 });
    generateCity(sim, o.preset, o.fill);
    sim.settings.maxPopulation = o.maxPopulation;
    return sim;
  }

  private bindSim(): void {
    for (const u of this.unsubs) u();
    const sim = this.sim;
    const bump = () => this.worldVersion++;
    this.unsubs = [
      sim.events.on('networkChanged', bump),
      sim.events.on('buildingsChanged', bump),
      sim.events.on('incidentStarted', (inc) => {
        bump();
        const ui = useUI.getState();
        ui.toast({ tone: 'warn', title: INCIDENT_INFO[inc.type].label, body: inc.description });
        if (ui.debugMode && ui.debug.pauseOnEvent) {
          this.running = false;
          ui.toast({ tone: 'info', title: 'Paused on event', body: 'Turn off “Pause on event” in Debug to keep running.' });
        }
      }),
      sim.events.on('incidentEnded', bump),
    ];
    this.worldVersion++;
    this.undoStack = [];
    this.redoStack = [];
    this.idRemap.clear();
    this.preview = null;
    usePathDebug.setState({ debug: null, start: -1 });
    useUI.getState().select(null);
    this.publish(true);
  }

  newCity(o: NewCityOptions): void {
    this.sim = this.buildCity(o);
    this.slot = null;
    this.bindSim();
    this.running = true;
    useUI.getState().toast({ tone: 'success', title: `New city: ${o.name}`, body: `${this.sim.population.toLocaleString()} residents, seed ${o.seed}` });
  }

  loadSave(save: SaveFile, slot: string | null): void {
    this.sim = deserialize(save);
    this.slot = slot;
    this.bindSim();
    const ui = save.ui as { speed?: number } | undefined;
    if (ui && typeof ui.speed === 'number' && ui.speed >= 0 && ui.speed < SPEEDS.length) this.speed = ui.speed;
  }

  /** Load JSON text (import / IndexedDB). Returns errors instead of throwing. */
  loadJson(text: string, slot: string | null): { ok: true } | { ok: false; errors: string[] } {
    const parsed = parseSave(text);
    if (!parsed.ok) return parsed;
    try {
      this.loadSave(parsed.save, slot);
      return { ok: true };
    } catch (e) {
      return { ok: false, errors: [`The file passed validation but could not be loaded: ${(e as Error).message}`] };
    }
  }

  snapshot(): SaveFile {
    const ui = useUI.getState();
    return serialize(this.sim, { speed: this.speed, overlay: ui.overlay, showGrid: ui.showGrid, coverageService: ui.coverageService });
  }

  async saveTo(name: string): Promise<void> {
    const save = this.snapshot();
    save.savedAt = new Date().toISOString();
    this.sim.name = this.sim.name || name;
    const json = JSON.stringify(save);
    const ci = clockInfo(this.sim.tick);
    await putSave(
      { name, savedAt: save.savedAt, cityName: this.sim.name, day: ci.day, population: this.sim.population, balance: this.sim.economy.balance, bytes: json.length },
      json,
    );
    this.slot = name;
    this.publish(true);
  }

  async loadSlot(name: string): Promise<{ ok: true } | { ok: false; errors: string[] }> {
    const json = await getSaveJson(name);
    if (!json) return { ok: false, errors: [`Save “${name}” has no data.`] };
    return this.loadJson(json, name);
  }

  /* ------------------------------------------------------------- running */

  setRunning(on: boolean): void {
    this.running = on;
    this.acc = 0;
    this.publish(true);
  }

  toggleRunning(): void {
    this.setRunning(!this.running);
  }

  setSpeed(i: number): void {
    this.speed = Math.max(0, Math.min(SPEEDS.length - 1, i));
    this.publish(true);
  }

  /** Advance by n ticks while paused. */
  step(n = 1): void {
    this.running = false;
    for (let i = 0; i < n; i++) this.sim.step();
    this.publish(true);
  }

  populateNow(fraction: number): number {
    const n = populate(this.sim, fraction);
    this.publish(true);
    return n;
  }

  /* --------------------------------------------------------------- tools */

  private buildKind(tool: Tool): BuildingKind | null {
    const kinds = BUILD_TOOLS[tool];
    if (!kinds) return null;
    const v = useUI.getState().variants[tool];
    return (kinds.find((k) => k === v) ?? kinds[0]) as BuildingKind;
  }

  private footprintAt(kind: BuildingKind, cell: number): { x: number; y: number } {
    const def = CATALOG[kind];
    return { x: this.sim.grid.cx(cell) - ((def.w - 1) >> 1), y: this.sim.grid.cy(cell) - ((def.h - 1) >> 1) };
  }

  private updateHoverPreview(): void {
    const ui = useUI.getState();
    const kind = this.buildKind(ui.tool);
    if (!kind || this.hoverCell < 0 || ui.pendingIncident) {
      if (!this.dragStart) this.preview = null;
      return;
    }
    const { x, y } = this.footprintAt(kind, this.hoverCell);
    const def = CATALOG[kind];
    const check = checkBuildingPlacement(this.sim, kind, x, y);
    this.preview = { kind: 'footprint', cells: check.cells, ok: check.ok, warning: check.warning, reason: check.reason, label: def.label, cost: def.cost };
  }

  onHover(cell: number, sx: number, sy: number): void {
    this.hoverCell = cell;
    useHover.setState({ hover: cell >= 0 ? { cell, sx, sy } : null });
    if (!this.dragStart) this.updateHoverPreview();
  }

  onPointer(e: PointerEvt): void {
    const ui = useUI.getState();
    const sim = this.sim;
    if (e.type === 'leave') {
      this.dragStart = null;
      this.preview = null;
      return;
    }
    if (ui.pendingIncident) {
      if (e.type === 'up') this.placeIncident(ui.pendingIncident, e.cell);
      return;
    }
    switch (ui.tool) {
      case 'select':
        if (e.type === 'up') this.pick(e);
        return;
      case 'road':
      case 'bulldoze': {
        if (e.cell < 0) return;
        if (e.type === 'down') this.dragStart = { cell: e.cell };
        if (!this.dragStart) return;
        const s = this.dragStart.cell;
        const g = sim.grid;
        if (ui.tool === 'road') {
          const cells = lCells(g, g.cx(s), g.cy(s), g.cx(e.cell), g.cy(e.cell), e.shift);
          const type = ui.roadType === 'avenue' ? ROAD_AVENUE : ROAD_STREET;
          const check = checkRoadPlacement(sim, cells, type);
          this.preview = { kind: 'cells', cells, ok: check.ok, reason: check.reason, tone: 'build', label: `${check.changes.length} road cells`, cost: check.cost };
          if (e.type === 'up') {
            this.dragStart = null;
            this.preview = null;
            this.buildRoad(cells, type);
          }
        } else {
          const cells = rectCells(g, g.cx(s), g.cy(s), g.cx(e.cell), g.cy(e.cell));
          this.preview = { kind: 'cells', cells, ok: true, tone: 'demolish', label: 'Demolish', cost: 0 };
          if (e.type === 'up') {
            this.dragStart = null;
            this.preview = null;
            this.demolish(cells);
          }
        }
        return;
      }
      case 'transit':
        if (e.type === 'up') this.transitClick(e.cell);
        return;
      case 'pathDebug':
        if (e.type === 'up') this.pathClick(e.cell);
        return;
      default: {
        const kind = this.buildKind(ui.tool);
        if (kind && e.type === 'up' && e.cell >= 0) {
          const { x, y } = this.footprintAt(kind, e.cell);
          this.placeBuildingCmd(kind, x, y);
          this.updateHoverPreview();
        }
      }
    }
  }

  private pick(e: PointerEvt): void {
    const sim = this.sim;
    const ui = useUI.getState();
    let best = -1;
    let bestD = 0.5 * 0.5;
    for (const v of sim.vehicles.values()) {
      if (v.state === 0) continue;
      const d = (v.x - e.x) ** 2 + (v.y - e.y) ** 2;
      if (d < bestD) {
        bestD = d;
        best = v.id;
      }
    }
    if (best >= 0) return ui.select({ kind: 'vehicle', id: best });
    let bestW = -1;
    let bestWD = 0.35 * 0.35;
    for (const w of sim.walkers.values()) {
      const d = (w.x - e.x) ** 2 + (w.y - e.y) ** 2;
      if (d < bestWD) {
        bestWD = d;
        bestW = w.citizenId;
      }
    }
    if (bestW >= 0) return ui.select({ kind: 'citizen', id: bestW });
    const c = e.cell;
    if (c < 0) return ui.select(null);
    if (sim.grid.stopAt[c] >= 0) return ui.select({ kind: 'stop', id: sim.grid.stopAt[c] });
    const bid = sim.grid.buildingAt[c];
    if (bid >= 0) return ui.select({ kind: 'building', id: bid });
    if (sim.grid.isRoad(c)) return ui.select({ kind: degreeOfCell(sim.ensureGraph(), c) >= 3 ? 'intersection' : 'road', cell: c });
    ui.select(null);
  }

  /* ------------------------------------------------------------ commands */

  private push(entry: UndoEntry): void {
    this.undoStack.push(entry);
    if (this.undoStack.length > 100) this.undoStack.shift();
    this.redoStack = [];
    this.worldVersion++;
    this.publish(true);
  }

  private resolve(id: number): number {
    let cur = id;
    for (let i = 0; i < 50 && this.idRemap.has(cur); i++) cur = this.idRemap.get(cur)!;
    return cur;
  }

  private fail(reason?: string): void {
    useUI.getState().toast({ tone: 'error', title: 'Not possible', body: reason });
  }

  buildRoad(cells: number[], type: number): void {
    const r = placeRoad(this.sim, cells, type);
    if (!r.ok) return this.fail(r.reason);
    if (r.changes.length === 0) return;
    const changes = r.changes;
    const cost = r.cost ?? 0;
    this.push({
      label: 'Build road',
      undo: () => {
        setRoadTypes(this.sim, changes.map(([c, old]) => [c, old]));
        this.sim.addCity('construction', -cost);
      },
      redo: () => {
        setRoadTypes(this.sim, changes.map(([c, , next]) => [c, next]));
        this.sim.addCity('construction', cost);
      },
    });
  }

  demolish(cells: number[]): void {
    const r = bulldoze(this.sim, cells);
    if (!r.ok) return;
    const sel = useUI.getState().selection;
    if (sel?.kind === 'building' && r.removedBuildings.some((b) => b.id === sel.id)) useUI.getState().select(null);
    const removed = r.removedBuildings;
    const roads = r.removedRoads;
    this.push({
      label: 'Demolish',
      undo: () => {
        setRoadTypes(this.sim, roads.map(([c, old]) => [c, old]));
        for (const b of removed) {
          const rr = placeBuilding(this.sim, b.kind, b.x, b.y, { free: true });
          if (rr.ok) this.idRemap.set(this.resolve(b.id), rr.created![0]);
        }
      },
      redo: () => {
        bulldoze(this.sim, cells);
      },
    });
  }

  placeBuildingCmd(kind: BuildingKind, x: number, y: number): void {
    const r = placeBuilding(this.sim, kind, x, y);
    if (!r.ok) return this.fail(r.reason);
    const original = r.created![0];
    const cost = r.cost ?? 0;
    this.push({
      label: `Place ${CATALOG[kind].label.toLowerCase()}`,
      undo: () => {
        removeBuilding(this.sim, this.resolve(original));
        this.sim.addCity('construction', -cost);
      },
      redo: () => {
        const rr = placeBuilding(this.sim, kind, x, y, { free: true });
        if (rr.ok) {
          this.idRemap.set(this.resolve(original), rr.created![0]);
          this.sim.addCity('construction', cost);
        }
      },
    });
  }

  private transitClick(cell: number): void {
    const ui = useUI.getState();
    const sim = this.sim;
    if (cell < 0) return;
    const existing = sim.grid.stopAt[cell];
    if (ui.transitMode === 'stop') {
      if (existing >= 0) return ui.select({ kind: 'stop', id: existing });
      const r = addStop(sim, cell);
      if (!r.ok) return this.fail(r.reason);
      let id = r.created![0];
      this.push({
        label: 'Place bus stop',
        undo: () => {
          removeStop(sim, this.resolve(id));
          sim.addCity('construction', -(r.cost ?? 0));
        },
        redo: () => {
          const rr = addStop(sim, cell, { free: true });
          if (rr.ok) {
            this.idRemap.set(this.resolve(id), rr.created![0]);
            id = rr.created![0];
          }
        },
      });
      return;
    }
    if (existing < 0) return ui.toast({ tone: 'info', title: 'Click bus stops', body: 'In route mode, click existing stops in the order the bus should visit them.' });
    const draft = ui.routeDraft;
    if (draft.length >= 2 && existing === draft[0]) return this.finishRoute();
    if (draft[draft.length - 1] === existing) return;
    ui.set({ routeDraft: [...draft, existing] });
  }

  finishRoute(buses = 2): void {
    const ui = useUI.getState();
    const stops = ui.routeDraft;
    const r = createRoute(this.sim, stops, buses);
    if (!r.ok) return this.fail(r.reason);
    let id = r.created![0];
    const cost = r.cost ?? 0;
    ui.set({ routeDraft: [] });
    ui.select({ kind: 'route', id });
    ui.toast({ tone: 'success', title: 'Route created', body: `${this.sim.routes.get(id)?.name}: ${stops.length} stops, ${buses} buses` });
    this.push({
      label: 'Create bus route',
      undo: () => {
        removeRoute(this.sim, this.resolve(id));
        this.sim.addCity('construction', -cost);
      },
      redo: () => {
        const rr = createRoute(this.sim, stops.map((s) => this.resolve(s)), buses, { free: true });
        if (rr.ok) {
          this.idRemap.set(this.resolve(id), rr.created![0]);
          id = rr.created![0];
          this.sim.addCity('construction', cost);
        }
      },
    });
  }

  demolishStop(id: number): void {
    const r = removeStop(this.sim, id);
    if (!r.ok) return this.fail(r.reason);
    useUI.getState().select(null);
    this.worldVersion++;
    this.publish(true);
  }

  deleteRoute(id: number): void {
    removeRoute(this.sim, id);
    useUI.getState().select(null);
    this.worldVersion++;
    this.publish(true);
  }

  undo(): void {
    const e = this.undoStack.pop();
    if (!e) return;
    e.undo();
    this.redoStack.push(e);
    this.worldVersion++;
    useUI.getState().toast({ tone: 'info', title: `Undid: ${e.label}` });
    this.publish(true);
  }

  redo(): void {
    const e = this.redoStack.pop();
    if (!e) return;
    e.redo();
    this.undoStack.push(e);
    this.worldVersion++;
    this.publish(true);
  }

  /* ------------------------------------------------------- incidents etc */

  startIncident(type: IncidentType, opts: { routeId?: number } = {}): void {
    const target = INCIDENT_INFO[type].target;
    if (target === 'road' || target === 'area' || target === 'building') {
      useUI.getState().set({ pendingIncident: type });
      return;
    }
    const r = triggerIncident(this.sim, type, { ...opts, manual: true });
    if (!r.ok) this.fail(r.reason);
    this.publish(true);
  }

  private placeIncident(type: IncidentType, cell: number): void {
    const ui = useUI.getState();
    ui.set({ pendingIncident: null });
    if (cell < 0) return;
    const target = INCIDENT_INFO[type].target;
    const opts = target === 'building' ? { buildingId: this.sim.grid.buildingAt[cell] } : { cell };
    if (target === 'building' && opts.buildingId! < 0) return this.fail('Click a business building');
    const r = triggerIncident(this.sim, type, { ...opts, manual: true });
    if (!r.ok) return this.fail(r.reason);
    if (r.incidentId) ui.select({ kind: 'incident', id: r.incidentId });
    this.publish(true);
  }

  /* --------------------------------------------------------- path debug */

  private pathClick(cell: number): void {
    const sim = this.sim;
    const st = usePathDebug.getState();
    if (cell < 0 || !sim.grid.isRoad(cell)) {
      useUI.getState().toast({ tone: 'info', title: 'Pick a road cell', body: 'Path debug runs A* and Dijkstra between two road cells.' });
      return;
    }
    if (st.start < 0 || st.debug?.to !== undefined && st.debug.to >= 0) {
      usePathDebug.setState({ start: cell, debug: { from: cell, to: -1, mode: 'car', astar: EMPTY_PATH, dijkstra: EMPTY_PATH, astarMs: 0, dijkstraMs: 0 } });
      return;
    }
    this.runPathDebug(st.start, cell, st.debug?.mode ?? 'car');
  }

  runPathDebug(from: number, to: number, mode: 'car' | 'walk'): void {
    const sim = this.sim;
    const graph = sim.ensureGraph();
    const pf = new PathFinder();
    const cost = mode === 'car' ? carCost(sim) : walkCost;
    const h = mode === 'car' ? CAR_HEURISTIC : WALK_HEURISTIC;
    const time = (scale: number) => {
      const reps = 7;
      const t0 = performance.now();
      for (let i = 0; i < reps; i++) pf.find(graph, { from, to, cost, heuristicScale: scale });
      return (performance.now() - t0) / reps;
    };
    const astar = pf.find(graph, { from, to, cost, heuristicScale: h, trace: true });
    const dijkstra = pf.find(graph, { from, to, cost, heuristicScale: 0, trace: true });
    usePathDebug.setState({ start: from, debug: { from, to, mode, astar, dijkstra, astarMs: time(h), dijkstraMs: time(0) } });
  }

  clearPathDebug(): void {
    usePathDebug.setState({ debug: null, start: -1 });
  }

  /* ------------------------------------------------------------ publish */

  publish(force = false): void {
    const now = performance.now();
    if (!force && now - this.lastPublish < 150) return;
    this.lastPublish = now;
    const sim = this.sim;
    const ci = clockInfo(sim.tick);
    if (now - this.lastHashT > 1000) {
      this.lastHash = stateHash(sim);
      this.lastHashT = now;
    }
    const p = sim.profiler;
    useSim.setState({
      version: ++this.version,
      cityName: sim.name,
      seed: sim.seed,
      slot: this.slot,
      tick: sim.tick,
      day: ci.day,
      weekday: ci.weekdayLabel,
      time: `${String(ci.hour).padStart(2, '0')}:${String(ci.minute).padStart(2, '0')}`,
      hourF: ci.hourF,
      running: this.running,
      speed: this.speed,
      population: sim.population,
      balance: sim.economy.balance,
      live: { ...sim.metrics.live, activityCounts: [...sim.metrics.live.activityCounts] },
      latest: sim.metrics.latest,
      historyLen: sim.metrics.history.length,
      incidents: [...sim.incidents.values()].map((i) => ({ ...i })),
      log: sim.log.slice(-60),
      weather: { ...sim.weather },
      perf: {
        fps: this.fps,
        tps: this.tps,
        targetTps: SPEEDS[this.speed].tps,
        tickMs: p.tickAvgMs,
        renderMs: this.renderer?.renderMs ?? 0,
        renderedObjects: this.renderer?.renderedObjects ?? 0,
        pathCalls: p.pathCalls,
        pathAvgMs: p.pathAvgMs,
        cacheHitRate: sim.pathCache.hitRate,
        timings: p.snapshot().map((t) => ({ name: t.name, avgMs: t.avgMs, maxMs: t.maxMs })),
        stateHash: this.lastHash,
      },
      canUndo: this.undoStack[this.undoStack.length - 1]?.label ?? null,
      canRedo: this.redoStack[this.redoStack.length - 1]?.label ?? null,
      worldVersion: this.worldVersion,
    });
  }
}

export const controller = new Controller();

// Test hook: lets end-to-end tests map grid cells to screen positions and
// assert on simulation state. Read-only use is intended.
if (typeof window !== 'undefined') (window as unknown as { __NEXUS__: Controller }).__NEXUS__ = controller;
