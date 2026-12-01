import type { Graphics } from 'pixi.js';
import { CATALOG, ROAD_AVENUE, degreeOfCell, type Building, type Simulation } from '../../engine';
import { CELL, COLORS, LANDUSE, ROUTE_COLORS } from '../pixi/palette';

/** Terrain: land + water. Rebuilt only when the city changes. */
export function drawTerrain(g: Graphics, sim: Simulation): void {
  const grid = sim.grid;
  g.clear();
  g.rect(0, 0, grid.width * CELL, grid.height * CELL).fill(COLORS.land);
  let any = false;
  for (let c = 0; c < grid.size; c++) {
    if (!grid.water[c]) continue;
    g.rect(grid.cx(c) * CELL, grid.cy(c) * CELL, CELL, CELL);
    any = true;
  }
  if (any) g.fill(COLORS.water);
  // Shoreline: a thin lighter edge where water meets land.
  for (let c = 0; c < grid.size; c++) {
    if (!grid.water[c]) continue;
    const x = grid.cx(c) * CELL;
    const y = grid.cy(c) * CELL;
    const w = grid.neighbor(c, 3);
    const e = grid.neighbor(c, 1);
    if (w >= 0 && !grid.water[w]) g.rect(x, y, 1.5, CELL);
    if (e >= 0 && !grid.water[e]) g.rect(x + CELL - 1.5, y, 1.5, CELL);
  }
  g.fill(COLORS.shore);
}

export function drawGrid(g: Graphics, sim: Simulation): void {
  const { width, height } = sim.grid;
  g.clear();
  for (let x = 0; x <= width; x++) g.moveTo(x * CELL, 0).lineTo(x * CELL, height * CELL);
  for (let y = 0; y <= height; y++) g.moveTo(0, y * CELL).lineTo(width * CELL, y * CELL);
  g.stroke({ width: 0.5, color: COLORS.grid, alpha: 1 });
  for (let x = 0; x <= width; x += 8) g.moveTo(x * CELL, 0).lineTo(x * CELL, height * CELL);
  for (let y = 0; y <= height; y += 8) g.moveTo(0, y * CELL).lineTo(width * CELL, y * CELL);
  g.stroke({ width: 0.8, color: 0x30343a, alpha: 1 });
}

/** Road surfaces, lane markings, bridges, closures and construction. */
export function drawRoads(g: Graphics, sim: Simulation): void {
  const grid = sim.grid;
  const graph = sim.ensureGraph();
  g.clear();
  for (const t of [1, 2]) {
    let any = false;
    for (let c = 0; c < grid.size; c++) {
      if (grid.roadType[c] !== t) continue;
      g.rect(grid.cx(c) * CELL, grid.cy(c) * CELL, CELL, CELL);
      any = true;
    }
    if (any) g.fill(t === ROAD_AVENUE ? COLORS.avenue : COLORS.street);
  }
  // Avenue centre lines (dashed) on straight stretches.
  const half = CELL / 2;
  for (let c = 0; c < grid.size; c++) {
    if (grid.roadType[c] !== ROAD_AVENUE) continue;
    if (degreeOfCell(graph, c) >= 3) continue;
    const x = grid.cx(c) * CELL;
    const y = grid.cy(c) * CELL;
    const e = grid.neighbor(c, 1);
    const w = grid.neighbor(c, 3);
    const n = grid.neighbor(c, 0);
    const s = grid.neighbor(c, 2);
    if ((e >= 0 && grid.isRoad(e)) || (w >= 0 && grid.isRoad(w))) g.moveTo(x + 3, y + half).lineTo(x + CELL - 3, y + half);
    if ((n >= 0 && grid.isRoad(n)) || (s >= 0 && grid.isRoad(s))) g.moveTo(x + half, y + 3).lineTo(x + half, y + CELL - 3);
  }
  g.stroke({ width: 0.7, color: COLORS.laneMark, alpha: 0.8 });
  // Bridges: rails where a road crosses water.
  for (let c = 0; c < grid.size; c++) {
    if (!grid.water[c] || !grid.isRoad(c)) continue;
    const x = grid.cx(c) * CELL;
    const y = grid.cy(c) * CELL;
    const horizontal = (grid.neighbor(c, 1) >= 0 && grid.isRoad(grid.neighbor(c, 1))) || (grid.neighbor(c, 3) >= 0 && grid.isRoad(grid.neighbor(c, 3)));
    if (horizontal) g.moveTo(x, y + 1).lineTo(x + CELL, y + 1).moveTo(x, y + CELL - 1).lineTo(x + CELL, y + CELL - 1);
    else g.moveTo(x + 1, y).lineTo(x + 1, y + CELL).moveTo(x + CELL - 1, y).lineTo(x + CELL - 1, y + CELL);
  }
  g.stroke({ width: 1, color: COLORS.bridgeRail, alpha: 0.9 });
  drawRoadStatus(g, sim);
}

function drawRoadStatus(g: Graphics, sim: Simulation): void {
  const grid = sim.grid;
  let restricted = false;
  for (let c = 0; c < grid.size; c++) {
    if (grid.restrictions[c] === 0 || !grid.isRoad(c)) continue;
    const x = grid.cx(c) * CELL;
    const y = grid.cy(c) * CELL;
    for (let k = -CELL; k < CELL; k += 5) g.moveTo(x + Math.max(0, k), y + Math.max(0, -k)).lineTo(x + Math.min(CELL, k + CELL), y + Math.min(CELL, CELL - k));
    restricted = true;
  }
  if (restricted) g.stroke({ width: 1.2, color: COLORS.restricted, alpha: 0.75 });
  let closed = false;
  for (let c = 0; c < grid.size; c++) {
    if (grid.closures[c] === 0 || !grid.isRoad(c)) continue;
    const x = grid.cx(c) * CELL;
    const y = grid.cy(c) * CELL;
    g.moveTo(x + 3, y + 3).lineTo(x + CELL - 3, y + CELL - 3).moveTo(x + CELL - 3, y + 3).lineTo(x + 3, y + CELL - 3);
    closed = true;
  }
  if (closed) g.stroke({ width: 2, color: COLORS.closed, alpha: 0.95 });
  for (let c = 0; c < grid.size; c++) {
    if (grid.closures[c] === 0 || !grid.isRoad(c)) continue;
    g.rect(grid.cx(c) * CELL + 0.5, grid.cy(c) * CELL + 0.5, CELL - 1, CELL - 1);
  }
  g.stroke({ width: 1, color: COLORS.closed, alpha: 0.6 });
}

function hashUnit(n: number): number {
  let x = (n * 2654435761) >>> 0;
  x ^= x >>> 15;
  return (x % 1000) / 1000;
}

/** Land-use buildings with kind-specific roof detail and status marks. */
export function drawBuildings(g: Graphics, sim: Simulation): void {
  g.clear();
  const inset = 1.25;
  for (const b of sim.buildings.values()) {
    const def = CATALOG[b.kind];
    const pal = LANDUSE[def.category];
    const x = b.x * CELL + inset;
    const y = b.y * CELL + inset;
    const w = b.w * CELL - inset * 2;
    const h = b.h * CELL - inset * 2;
    g.rect(x, y, w, h).fill(pal.fill).stroke({ width: 1, color: pal.edge, alignment: 1 });
    drawRoof(g, b, x, y, w, h, pal.roof, pal.edge);
  }
  // Status marks drawn on top in one pass per colour.
  for (const b of sim.buildings.values()) {
    if (b.closed || b.outage > 0) g.rect(b.x * CELL + 1, b.y * CELL + 1, b.w * CELL - 2, b.h * CELL - 2);
  }
  g.fill({ color: COLORS.shade, alpha: 0.55 });
  for (const b of sim.buildings.values()) {
    if (!b.closed) continue;
    const x = b.x * CELL + 2;
    const y = b.y * CELL + 2;
    g.moveTo(x, y + b.h * CELL - 4).lineTo(x + b.w * CELL - 4, y);
  }
  g.stroke({ width: 1.2, color: COLORS.stop, alpha: 0.7 });
  for (const b of sim.buildings.values()) {
    const def = CATALOG[b.kind];
    const unstaffed = def.jobs > 0 && def.category !== 'park' && b.employees.length === 0 && !b.closed;
    if (b.accessCell < 0 || unstaffed) g.circle(b.x * CELL + b.w * CELL - 3.5, b.y * CELL + 3.5, 1.8);
  }
  g.fill(COLORS.caution);
}

function drawRoof(g: Graphics, b: Building, x: number, y: number, w: number, h: number, roof: number, edge: number): void {
  const cx = x + w / 2;
  const cy = y + h / 2;
  switch (b.kind) {
    case 'house':
      g.rect(cx - 3, cy - 3, 6, 6).fill(roof).stroke({ width: 0.6, color: edge });
      break;
    case 'apartment':
      for (const [dx, dy] of [[0.18, 0.18], [0.56, 0.18], [0.18, 0.56], [0.56, 0.56]]) g.rect(x + w * dx, y + h * dy, w * 0.26, h * 0.26);
      g.fill(roof);
      break;
    case 'tower':
      g.rect(x + w * 0.16, y + h * 0.16, w * 0.68, h * 0.68).fill(roof).stroke({ width: 0.6, color: edge });
      g.rect(x + w * 0.36, y + h * 0.36, w * 0.28, h * 0.28).fill(edge);
      break;
    case 'shop':
    case 'market':
    case 'mall': {
      g.rect(x + w * 0.14, y + h * 0.14, w * 0.72, h * 0.5).fill(roof);
      g.rect(x + 1, y + h - 3.5, w - 2, 2).fill({ color: edge, alpha: 0.9 });
      if (b.kind === 'mall') g.rect(x + w * 0.3, y + h * 0.28, w * 0.4, h * 0.2).fill(edge);
      break;
    }
    case 'office':
    case 'officeTower': {
      g.rect(x + w * 0.14, y + h * 0.14, w * 0.72, h * 0.72).fill(roof);
      const floors = b.kind === 'officeTower' ? 6 : 4;
      for (let i = 1; i < floors; i++) g.moveTo(x + w * 0.18, y + h * (0.14 + (0.72 * i) / floors)).lineTo(x + w * 0.82, y + h * (0.14 + (0.72 * i) / floors));
      g.stroke({ width: 0.6, color: edge });
      break;
    }
    case 'factory': {
      const teeth = 4;
      for (let i = 0; i < teeth; i++) {
        const tx = x + w * 0.1 + (w * 0.8 * i) / teeth;
        g.moveTo(tx, y + h * 0.7).lineTo(tx + (w * 0.8) / teeth / 2, y + h * 0.3).lineTo(tx + (w * 0.8) / teeth, y + h * 0.7);
      }
      g.stroke({ width: 0.9, color: edge });
      g.circle(x + w * 0.82, y + h * 0.2, w * 0.06).fill(edge);
      break;
    }
    case 'warehouse':
      for (let i = 1; i < 4; i++) g.moveTo(x + w * 0.12, y + (h * i) / 4).lineTo(x + w * 0.88, y + (h * i) / 4);
      g.stroke({ width: 0.8, color: roof });
      break;
    case 'school':
      g.rect(x + w * 0.15, y + h * 0.15, w * 0.7, h * 0.32).fill(roof);
      g.rect(cx - 1, cy - 1, 2, h * 0.32).fill(COLORS.glyph);
      g.rect(cx + 1, cy - 1, 5, 3).fill(COLORS.glyph);
      break;
    case 'hospital': {
      g.rect(x + w * 0.15, y + h * 0.15, w * 0.7, h * 0.7).fill(roof);
      const s = Math.min(w, h) * 0.18;
      g.rect(cx - s / 3, cy - s, (s * 2) / 3, s * 2).rect(cx - s, cy - s / 3, s * 2, (s * 2) / 3).fill(COLORS.glyph);
      break;
    }
    case 'police':
      g.rect(x + w * 0.15, y + h * 0.15, w * 0.7, h * 0.7).fill(roof);
      g.poly([cx, cy - 4.5, cx + 4.5, cy, cx, cy + 4.5, cx - 4.5, cy]).fill(COLORS.glyph);
      break;
    case 'fire':
      g.rect(x + w * 0.15, y + h * 0.15, w * 0.7, h * 0.7).fill(roof);
      g.poly([cx, cy - 4.5, cx + 4, cy + 3.5, cx - 4, cy + 3.5]).fill(COLORS.glyph);
      break;
    case 'park':
    case 'recreation': {
      if (b.kind === 'recreation') {
        g.roundRect(x + w * 0.18, y + h * 0.25, w * 0.64, h * 0.5, h * 0.25).stroke({ width: 1.2, color: 0x6f9a7d });
      }
      const n = b.kind === 'park' ? 5 : 3;
      for (let i = 0; i < n; i++) {
        const tx = x + 3 + hashUnit(b.id * 7 + i) * (w - 6);
        const ty = y + 3 + hashUnit(b.id * 13 + i * 3) * (h - 6);
        g.circle(tx, ty, 1.6 + hashUnit(b.id + i) * 1.4);
      }
      g.fill(0x3b6a4a);
      break;
    }
  }
}

/** Bus routes as offset polylines and stops as rings. */
export function drawTransit(g: Graphics, sim: Simulation, highlightRoute = -1): void {
  const grid = sim.grid;
  g.clear();
  let k = 0;
  for (const r of sim.routes.values()) {
    if (r.path.length < 2) continue;
    const color = ROUTE_COLORS[r.colorIndex % ROUTE_COLORS.length];
    const off = (k++ % 3) - 1;
    const pts: number[] = [];
    for (let i = 0; i < r.path.length; i++) {
      pts.push(grid.cx(r.path[i]) * CELL + CELL / 2 + off * 1.6, grid.cy(r.path[i]) * CELL + CELL / 2 + off * 1.6);
    }
    g.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]);
    const strong = highlightRoute === r.id;
    g.stroke({ width: strong ? 2.6 : 1.4, color, alpha: r.valid && r.suspended === 0 ? (strong ? 1 : 0.55) : 0.2, cap: 'round', join: 'round' });
  }
  for (const s of sim.stops.values()) {
    const x = grid.cx(s.cell) * CELL + CELL / 2;
    const y = grid.cy(s.cell) * CELL + CELL / 2;
    g.circle(x, y, 3.6).fill(COLORS.background).stroke({ width: 1.4, color: COLORS.signal });
    if (s.waiting.length > 0) g.circle(x, y, 1.6).fill(COLORS.glyph);
  }
}
