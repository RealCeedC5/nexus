import 'pixi.js/unsafe-eval';
import { Application, Container, Graphics } from 'pixi.js';
import { heatmapField, type HeatmapField, type Simulation } from '../../engine';
import type { PathDebug, PointerEvt, Preview } from '../../app/types';
import { useUI } from '../../stores/uiStore';
import { Camera } from './camera';
import { CELL, COLORS } from './palette';
import { drawBuildings, drawGrid, drawRoads, drawTerrain, drawTransit } from '../layers/staticLayers';
import { AgentLayer } from '../layers/agentLayer';
import { HeatmapOverlay } from '../overlays/heatmapOverlay';
import { drawTrafficOverlay } from '../overlays/trafficOverlay';
import { drawInteraction } from '../overlays/interactionOverlay';
import { DebugOverlay } from '../overlays/debugOverlay';
import { drawSignals } from '../overlays/signalOverlay';

export interface RenderSource {
  sim: Simulation;
  alpha: number;
  preview: Preview | null;
  pathDebug: PathDebug | null;
  pathShow: 'astar' | 'dijkstra';
  hoverCell: number;
  worldVersion: number;
}

export interface RendererHooks {
  source(): RenderSource;
  onPointer(e: PointerEvt): void;
  onHover(cell: number, screenX: number, screenY: number): void;
  onHeatmap(field: HeatmapField | null): void;
}

/**
 * PixiJS scene: one world container (camera transform) holding layers in
 * z-order. Static layers are rebuilt only when the world changes (dirty
 * flags / versions); dynamic layers (agents, overlays) update every frame.
 * Rendering is driven by the controller's frame loop (autoStart: false), so
 * simulation and rendering are decoupled.
 */
export class CityRenderer {
  readonly app: Application;
  readonly camera = new Camera();
  private world = new Container();
  private terrain = new Graphics();
  private gridG = new Graphics();
  private roads = new Graphics();
  private buildings = new Graphics();
  private transit = new Graphics();
  private heatmap = new HeatmapOverlay();
  private traffic = new Graphics();
  private signals = new Graphics();
  private agents = new AgentLayer();
  private interaction = new Graphics();
  private debug = new DebugOverlay();

  private sim: Simulation | null = null;
  private worldVersion = -1;
  private statusSig = -1;
  private lastStatusCheck = 0;
  private lastTransit = 0;
  private lastTraffic = 0;
  private lastHeat = 0;
  private heatKey = '';
  private needsFit = true;
  /** Once the user pans/zooms, stop auto-fitting on resize. */
  private userCamera = false;
  renderMs = 0;
  renderedObjects = 0;

  private hooks: RendererHooks;
  private host: HTMLElement;
  private resizeObs: ResizeObserver;
  private pointers = new Map<number, { x: number; y: number }>();
  private drag: { id: number; sx: number; sy: number; lastX: number; lastY: number; panning: boolean; tool: boolean; button: number } | null = null;
  private pinchDist = 0;

  private constructor(app: Application, host: HTMLElement, hooks: RendererHooks) {
    this.app = app;
    this.host = host;
    this.hooks = hooks;
    this.world.addChild(
      this.terrain,
      this.gridG,
      this.roads,
      this.buildings,
      this.heatmap.sprite,
      this.transit,
      this.traffic,
      this.signals,
      this.agents.container,
      this.debug.container,
      this.interaction,
    );
    app.stage.addChild(this.world);
    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(host);
    this.attachInput();
  }

  static async create(host: HTMLElement, hooks: RendererHooks): Promise<CityRenderer> {
    const app = new Application();
    await app.init({
      background: COLORS.background,
      antialias: true,
      autoDensity: true,
      resolution: Math.min(2, window.devicePixelRatio || 1),
      autoStart: false,
      preference: 'webgl',
      width: Math.max(1, host.clientWidth),
      height: Math.max(1, host.clientHeight),
    });
    app.ticker?.stop();
    app.canvas.style.display = 'block';
    app.canvas.style.touchAction = 'none';
    host.appendChild(app.canvas);
    return new CityRenderer(app, host, hooks);
  }

  /** Viewport size in CSS pixels (renderer.screen is already resolution-independent). */
  get view(): { w: number; h: number } {
    return { w: this.app.screen.width, h: this.app.screen.height };
  }

  resize(): void {
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    this.app.renderer.resize(w, h);
    if (!this.userCamera) this.needsFit = true;
  }

  fit(): void {
    if (!this.sim) return;
    const { w, h } = this.view;
    this.camera.fit(this.sim.grid.width * CELL, this.sim.grid.height * CELL, w, h);
  }

  zoomBy(factor: number): void {
    this.userCamera = true;
    const { w, h } = this.view;
    this.camera.zoomAt(w / 2, h / 2, factor);
  }

  panBy(dx: number, dy: number): void {
    this.userCamera = true;
    this.camera.pan(dx, dy);
  }

  /** Centre the camera on a cell. */
  focus(cell: number): void {
    if (!this.sim) return;
    this.userCamera = true;
    const { w, h } = this.view;
    const x = (this.sim.grid.cx(cell) + 0.5) * CELL * this.camera.zoom;
    const y = (this.sim.grid.cy(cell) + 0.5) * CELL * this.camera.zoom;
    this.camera.x = w / 2 - x;
    this.camera.y = h / 2 - y;
  }

  render(now: number): void {
    const t0 = performance.now();
    const src = this.hooks.source();
    const sim = src.sim;
    const ui = useUI.getState();
    if (sim !== this.sim) {
      const sizeChanged = !this.sim || this.sim.grid.width !== sim.grid.width;
      this.sim = sim;
      if (sizeChanged) this.userCamera = false;
      this.worldVersion = -1;
      this.statusSig = -1;
      drawTerrain(this.terrain, sim);
      drawGrid(this.gridG, sim);
      this.heatKey = '';
      if (!this.userCamera) this.needsFit = true;
    }
    if (this.needsFit && this.view.w > 10) {
      this.fit();
      this.needsFit = false;
    }
    if (src.worldVersion !== this.worldVersion) {
      this.worldVersion = src.worldVersion;
      drawRoads(this.roads, sim);
      drawBuildings(this.buildings, sim);
      drawTransit(this.transit, sim, ui.selection?.kind === 'route' ? ui.selection.id : -1);
      this.lastTransit = now;
      this.statusSig = this.buildingSignature(sim);
      this.heatKey = '';
    }
    if (now - this.lastStatusCheck > 700) {
      this.lastStatusCheck = now;
      const sig = this.buildingSignature(sim);
      if (sig !== this.statusSig) {
        this.statusSig = sig;
        drawBuildings(this.buildings, sim);
        drawRoads(this.roads, sim);
      }
    }
    if (now - this.lastTransit > 900) {
      this.lastTransit = now;
      drawTransit(this.transit, sim, ui.selection?.kind === 'route' ? ui.selection.id : -1);
    }

    this.gridG.visible = ui.showGrid;
    this.transit.visible = ui.showTransit;

    // Heatmaps.
    const heatOn = ui.overlay !== 'none' && ui.overlay !== 'traffic';
    this.heatmap.sprite.visible = heatOn;
    const key = `${ui.overlay}:${ui.coverageService}:${sim.tick >> 6}`;
    if (heatOn && (key !== this.heatKey || now - this.lastHeat > 1500)) {
      this.heatKey = key;
      this.lastHeat = now;
      const field = heatmapField(sim, ui.overlay as Exclude<typeof ui.overlay, 'none'>, ui.coverageService);
      this.heatmap.update(field, sim.grid.width, sim.grid.height, null);
      this.hooks.onHeatmap(field);
    } else if (ui.overlay === 'none' && this.heatKey !== 'none') {
      this.heatKey = 'none';
      this.hooks.onHeatmap(null);
    }
    this.traffic.visible = ui.overlay === 'traffic';
    if (ui.overlay === 'traffic' && now - this.lastTraffic > 300) {
      this.lastTraffic = now;
      drawTrafficOverlay(this.traffic, sim);
      if (this.heatKey !== 'traffic') {
        this.heatKey = 'traffic';
        this.hooks.onHeatmap({ kind: 'traffic', values: new Float32Array(0), min: 0, max: 1, invert: false, label: 'Congestion by direction: max(occupancy, delay)', unit: '' });
      }
    }

    // Camera.
    this.world.position.set(this.camera.x, this.camera.y);
    this.world.scale.set(this.camera.zoom);
    const { w, h } = this.view;
    const visible = this.camera.visibleCells(w, h);

    this.signals.visible = this.camera.zoom >= 1.1;
    if (this.signals.visible) drawSignals(this.signals, sim, visible);

    const sel = ui.selection;
    const highlight = sel?.kind === 'vehicle' ? sel.id : sel?.kind === 'citizen' ? sim.citizens.get(sel.id)?.vehicleId ?? -1 : -1;
    this.agents.update(sim, src.alpha, visible, {
      vehicles: ui.showVehicles,
      pedestrians: ui.showPedestrians && this.camera.zoom > 0.55,
      colorByState: ui.debugMode && ui.debug.states,
      time: now,
      highlight,
    });

    drawInteraction(this.interaction, sim, {
      hoverCell: src.hoverCell,
      preview: src.preview,
      selection: sel,
      routeDraft: ui.routeDraft,
      alpha: src.alpha,
    });

    this.debug.container.visible = ui.debugMode || src.pathDebug !== null;
    if (this.debug.container.visible) {
      const flags = ui.debugMode ? ui.debug : { ...ui.debug, roadGraph: false, coords: false, destinations: false, routes: false, blockage: false, states: false };
      this.debug.update(sim, flags, src.pathDebug, src.pathShow, this.camera.zoom, src.alpha);
    }

    this.app.render();
    this.renderedObjects = this.agents.rendered + sim.buildings.size + 8;
    this.renderMs = this.renderMs * 0.9 + (performance.now() - t0) * 0.1;
  }

  private buildingSignature(sim: Simulation): number {
    let s = sim.buildings.size;
    for (const b of sim.buildings.values()) {
      if (b.closed) s = (s * 31 + b.id * 3) | 0;
      if (b.outage > 0) s = (s * 31 + b.id * 5) | 0;
      if (b.accessCell < 0) s = (s * 31 + b.id * 7) | 0;
      if (b.employees.length === 0) s = (s * 31 + b.id * 11) | 0;
    }
    let closures = 0;
    for (let c = 0; c < sim.grid.size; c++) if (sim.grid.closures[c] || sim.grid.restrictions[c]) closures = (closures * 31 + c) | 0;
    return (s * 17) ^ closures;
  }

  /* ------------------------------------------------------------- input */

  private cellAt(sx: number, sy: number): { cell: number; x: number; y: number } {
    const { cx, cy } = this.camera.toCell(sx, sy);
    const sim = this.sim;
    if (!sim) return { cell: -1, x: cx, y: cy };
    const ix = Math.floor(cx);
    const iy = Math.floor(cy);
    return { cell: sim.grid.inBounds(ix, iy) ? sim.grid.idx(ix, iy) : -1, x: cx, y: cy };
  }

  private local(e: PointerEvent | WheelEvent): { x: number; y: number } {
    const r = this.app.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private emit(type: PointerEvt['type'], e: PointerEvent, p: { x: number; y: number }): void {
    const at = this.cellAt(p.x, p.y);
    this.hooks.onPointer({ type, cell: at.cell, x: at.x, y: at.y, button: e.button, shift: e.shiftKey });
  }

  private attachInput(): void {
    const c = this.app.canvas;
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.userCamera = true;
        const p = this.local(e);
        const factor = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015));
        this.camera.zoomAt(p.x, p.y, factor);
      },
      { passive: false },
    );
    c.addEventListener('pointerdown', (e) => {
      const p = this.local(e);
      this.pointers.set(e.pointerId, p);
      c.setPointerCapture(e.pointerId);
      if (this.pointers.size === 2) {
        // Pinch: cancel any tool drag.
        if (this.drag?.tool) this.emit('leave', e, p);
        this.drag = null;
        const [a, b] = [...this.pointers.values()];
        this.pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
        return;
      }
      const tool = useUI.getState().tool;
      const panButton = e.button === 1 || e.button === 2;
      const selectLike = tool === 'select';
      this.drag = { id: e.pointerId, sx: p.x, sy: p.y, lastX: p.x, lastY: p.y, panning: panButton, tool: !panButton && !selectLike, button: e.button };
      if (this.drag.tool) this.emit('down', e, p);
    });
    c.addEventListener('pointermove', (e) => {
      const p = this.local(e);
      if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, p);
      if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        this.userCamera = true;
        if (this.pinchDist > 0) this.camera.zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, d / this.pinchDist);
        this.pinchDist = d;
        return;
      }
      const at = this.cellAt(p.x, p.y);
      this.hooks.onHover(at.cell, p.x, p.y);
      const d = this.drag;
      if (!d || d.id !== e.pointerId) return;
      if (!d.tool && !d.panning && Math.hypot(p.x - d.sx, p.y - d.sy) > 4) d.panning = true;
      if (d.panning) {
        this.userCamera = true;
        this.camera.pan(p.x - d.lastX, p.y - d.lastY);
      } else if (d.tool) this.emit('move', e, p);
      d.lastX = p.x;
      d.lastY = p.y;
    });
    const end = (e: PointerEvent) => {
      const p = this.local(e);
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) this.pinchDist = 0;
      const d = this.drag;
      if (!d || d.id !== e.pointerId) return;
      this.drag = null;
      if (d.tool) this.emit('up', e, p);
      else if (!d.panning && d.button === 0) {
        // Click with the select tool.
        this.emit('down', e, p);
        this.emit('up', e, p);
      }
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
    c.addEventListener('pointerleave', () => this.hooks.onHover(-1, 0, 0));
  }

  destroy(): void {
    this.resizeObs.disconnect();
    this.heatmap.destroy();
    this.app.destroy(true, { children: true });
  }
}
