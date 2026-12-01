import { ROAD_AVENUE, ROAD_NONE, ROAD_STREET } from './constants';
import { onNetworkChanged } from './network';
import type { Simulation } from './simulation';
import { Activity, AgeGroup, Mode, Purpose, VehicleKind, WalkStage, type BusRoute, type Citizen, type CommandResult, type Policy } from './types';
import { CATALOG, ROAD_COST, type BuildingKind } from '../world/catalog';
import { findAccessCell } from '../world/grid';
import { createCitizen } from '../agents/factory';
import { assignSchool, findJob, removeCitizen, vacancies } from '../agents/lifecycle';
import { presenceDelta } from '../agents/presence';
import { endIncident } from '../systems/incidents';
import { rebuildRoute, removeBuses } from '../systems/transit';
import { removeVehicle } from '../systems/vehicles';

/* ================================================================ buildings */

export interface PlacementCheck {
  ok: boolean;
  reason?: string;
  warning?: string;
  cost: number;
  cells: number[];
}

export function checkBuildingPlacement(sim: Simulation, kind: BuildingKind, x: number, y: number, free = false): PlacementCheck {
  const def = CATALOG[kind];
  const g = sim.grid;
  const cells: number[] = [];
  for (let dy = 0; dy < def.h; dy++) {
    for (let dx = 0; dx < def.w; dx++) {
      const cx = x + dx;
      const cy = y + dy;
      if (!g.inBounds(cx, cy)) return { ok: false, reason: 'Outside the map', cost: def.cost, cells };
      const c = g.idx(cx, cy);
      cells.push(c);
      if (g.water[c]) return { ok: false, reason: 'Cannot build on water', cost: def.cost, cells };
      if (g.isRoad(c)) return { ok: false, reason: 'Occupied by road — bulldoze it first', cost: def.cost, cells };
      const bid = g.buildingAt[c];
      if (bid >= 0) {
        const other = sim.buildings.get(bid);
        return { ok: false, reason: `Occupied by ${other ? CATALOG[other.kind].label : 'a building'} — bulldoze it first`, cost: def.cost, cells };
      }
    }
  }
  if (!free && def.cost > sim.economy.balance) return { ok: false, reason: `Insufficient funds ($${def.cost.toLocaleString()})`, cost: def.cost, cells };
  const access = findAccessCell(g, x, y, def.w, def.h);
  return {
    ok: true,
    cost: free ? 0 : def.cost,
    cells,
    warning: access < 0 ? 'No adjacent road — the building will not function until connected' : undefined,
  };
}

export function placeBuilding(sim: Simulation, kind: BuildingKind, x: number, y: number, opts: { free?: boolean } = {}): CommandResult {
  const check = checkBuildingPlacement(sim, kind, x, y, opts.free);
  if (!check.ok) return { ok: false, reason: check.reason };
  const def = CATALOG[kind];
  const id = sim.nextId.building++;
  for (const c of check.cells) sim.grid.buildingAt[c] = id;
  sim.buildings.set(id, {
    id,
    kind,
    x,
    y,
    w: def.w,
    h: def.h,
    accessCell: findAccessCell(sim.grid, x, y, def.w, def.h),
    residents: [],
    employees: [],
    students: [],
    visitors: 0,
    workersPresent: 0,
    closed: false,
    closedUntil: 0,
    outage: 0,
    revenueToday: 0,
    expensesToday: 0,
    revenueYesterday: 0,
    expensesYesterday: 0,
    profitEma: 0,
    lossDays: 0,
    customersToday: 0,
    customersYesterday: 0,
    energyKw: 0,
    builtTick: sim.tick,
  });
  if (check.cost > 0) sim.addCity('construction', check.cost);
  sim.spatialDirty = true;
  sim.coverageDirty = true;
  sim.events.emit('buildingsChanged', { ids: [id] });
  return { ok: true, created: [id], cost: check.cost, cells: check.cells };
}

/** Send a citizen standing in a building that is about to disappear somewhere sensible. */
function evacuate(sim: Simulation, c: Citizen, fromCell: number, removedId: number): void {
  presenceDelta(sim, c, -1);
  let home = c.homeId !== removedId ? sim.buildings.get(c.homeId) : undefined;
  if (!home) {
    const vac = vacancies(sim);
    const options = vac.list.filter((b) => b.id !== removedId);
    if (options.length > 0) {
      home = options[sim.rng.int(0, options.length)];
      c.homeId = home.id;
      home.residents.push(c.id);
    }
  }
  if (!home || home.accessCell < 0 || fromCell < 0) {
    if (home) {
      c.location = home.id;
      c.activity = Activity.Home;
      c.activityUntil = 0;
      return;
    }
    removeCitizen(sim, c, 'displaced');
    return;
  }
  c.location = -1;
  c.activity = Activity.Traveling;
  c.destination = home.id;
  c.purpose = Purpose.Home;
  c.mode = Mode.Walk;
  c.tripStart = sim.tick;
  sim.pathRequests.push({ citizenId: c.id, mode: Mode.Walk, from: fromCell, to: home.accessCell, destBuilding: home.id, purpose: Purpose.Home, stage: WalkStage.ToDest });
}

export interface RemovedBuilding {
  id: number;
  kind: BuildingKind;
  x: number;
  y: number;
}

export function removeBuilding(sim: Simulation, id: number): RemovedBuilding | null {
  const b = sim.buildings.get(id);
  if (!b) return null;
  const present: Citizen[] = [];
  for (const c of sim.citizens.values()) {
    if (c.homeId === id) c.homeId = -1;
    if (c.jobId === id) c.jobId = -1;
    if (c.schoolId === id) c.schoolId = -1;
    if (c.carAt === id) c.carAt = c.hasCar ? c.homeId : -1;
    if (c.location === id) present.push(c);
  }
  for (const c of present) evacuate(sim, c, b.accessCell, id);
  for (let y = b.y; y < b.y + b.h; y++) for (let x = b.x; x < b.x + b.w; x++) sim.grid.buildingAt[sim.grid.idx(x, y)] = -1;
  sim.buildings.delete(id);
  sim.spatialDirty = true;
  sim.coverageDirty = true;
  sim.events.emit('buildingsChanged', { ids: [id] });
  return { id, kind: b.kind, x: b.x, y: b.y };
}

/* ==================================================================== roads */

export type RoadChange = [cell: number, oldType: number, newType: number];

export function roadCellCost(sim: Simulation, cell: number, type: number): number {
  const base = type === ROAD_AVENUE ? ROAD_COST.avenue : ROAD_COST.street;
  const cur = sim.grid.roadType[cell];
  const bridge = sim.grid.water[cell] ? 4 : 1;
  if (cur === ROAD_NONE) return base * bridge;
  if (cur === ROAD_STREET && type === ROAD_AVENUE) return (ROAD_COST.avenue - ROAD_COST.street) * bridge;
  return 0;
}

export function checkRoadPlacement(sim: Simulation, cells: number[], type: number, free = false): { ok: boolean; reason?: string; cost: number; changes: RoadChange[] } {
  const g = sim.grid;
  const changes: RoadChange[] = [];
  let cost = 0;
  for (const c of cells) {
    if (c < 0 || c >= g.size) return { ok: false, reason: 'Outside the map', cost, changes };
    const bid = g.buildingAt[c];
    if (bid >= 0) {
      const b = sim.buildings.get(bid);
      return {
        ok: false,
        reason: `(${g.cx(c)}, ${g.cy(c)}) is occupied by ${b ? CATALOG[b.kind].label : 'a building'} — bulldoze it first`,
        cost,
        changes,
      };
    }
    const cur = g.roadType[c];
    if (cur === type || (cur === ROAD_AVENUE && type === ROAD_STREET)) continue;
    cost += roadCellCost(sim, c, type);
    changes.push([c, cur, type]);
  }
  if (!free && cost > sim.economy.balance) return { ok: false, reason: `Insufficient funds ($${cost.toLocaleString()})`, cost, changes };
  return { ok: true, cost: free ? 0 : cost, changes };
}

export function placeRoad(sim: Simulation, cells: number[], type = ROAD_STREET, opts: { free?: boolean } = {}): CommandResult & { changes: RoadChange[] } {
  const check = checkRoadPlacement(sim, cells, type, opts.free);
  if (!check.ok) return { ok: false, reason: check.reason, changes: [] };
  if (check.changes.length === 0) return { ok: true, cost: 0, changes: [], cells: [] };
  for (const [c, , t] of check.changes) sim.grid.roadType[c] = t;
  if (check.cost > 0) sim.addCity('construction', check.cost);
  const changed = check.changes.map((ch) => ch[0]);
  onNetworkChanged(sim, changed, true);
  return { ok: true, cost: check.cost, changes: check.changes, cells: changed };
}

/**
 * Remove road cells safely: resolve incidents on them, remove stops, and pull
 * vehicles / pedestrians off the affected links before the graph changes.
 */
export function clearRoadCells(sim: Simulation, cells: number[]): RoadChange[] {
  const g = sim.grid;
  const set = new Set(cells.filter((c) => g.isRoad(c)));
  if (set.size === 0) return [];
  for (const inc of sim.incidents.values()) {
    if (inc.state === 'active' && inc.cells.some((c) => set.has(c))) endIncident(sim, inc);
  }
  for (const c of set) {
    const sid = g.stopAt[c];
    if (sid >= 0) removeStop(sim, sid);
  }
  const touches = (route: ArrayLike<number>, from: number, to: number) => {
    for (let i = from; i <= to && i < route.length; i++) if (set.has(route[i])) return true;
    return false;
  };
  for (const v of [...sim.vehicles.values()]) {
    const affected = v.kind === VehicleKind.Emergency ? touches(v.route, 0, v.route.length - 1) : touches(v.route, v.ri, v.ri + 1);
    if (!affected) continue;
    if (v.kind === VehicleKind.Bus) {
      const r = sim.routes.get(v.routeId);
      if (r) removeBuses(sim, r);
      continue;
    }
    const c = sim.citizens.get(v.citizenId);
    removeVehicle(sim, v);
    if (c) returnToOrigin(sim, c);
  }
  for (const w of [...sim.walkers.values()]) {
    if (!touches(w.path, w.i, w.i + 1)) continue;
    sim.walkers.delete(w.id);
    const c = sim.citizens.get(w.citizenId);
    if (c) returnToOrigin(sim, c);
  }
  const changes: RoadChange[] = [];
  for (const c of set) {
    changes.push([c, g.roadType[c], ROAD_NONE]);
    g.roadType[c] = ROAD_NONE;
    g.closures[c] = 0;
    g.restrictions[c] = 0;
  }
  onNetworkChanged(sim, [...set], true);
  return changes;
}

/** Trip aborted because the road under the traveller was demolished. */
function returnToOrigin(sim: Simulation, c: Citizen): void {
  sim.counters.tripsAborted++;
  c.vehicleId = -1;
  c.walkerId = -1;
  const origin = sim.buildings.get(c.tripOriginBuilding) ?? sim.buildings.get(c.homeId);
  if (!origin) {
    removeCitizen(sim, c, 'displaced');
    return;
  }
  c.location = origin.id;
  c.activity = Activity.Home;
  c.activityUntil = 0;
  if (c.hasCar && c.carAt < 0) c.carAt = origin.id;
}

/** Apply road types directly (used by undo). */
export function setRoadTypes(sim: Simulation, changes: Array<[cell: number, type: number]>): void {
  const removals = changes.filter(([, t]) => t === ROAD_NONE).map(([c]) => c);
  if (removals.length) clearRoadCells(sim, removals);
  const adds = changes.filter(([c, t]) => t !== ROAD_NONE && sim.grid.buildingAt[c] < 0);
  for (const [c, t] of adds) sim.grid.roadType[c] = t;
  if (adds.length) onNetworkChanged(sim, adds.map(([c]) => c), true);
}

export interface BulldozeResult extends CommandResult {
  removedBuildings: RemovedBuilding[];
  removedRoads: RoadChange[];
}

export function bulldoze(sim: Simulation, cells: number[]): BulldozeResult {
  const g = sim.grid;
  const buildingIds = new Set<number>();
  const roads: number[] = [];
  for (const c of cells) {
    if (c < 0 || c >= g.size) continue;
    if (g.buildingAt[c] >= 0) buildingIds.add(g.buildingAt[c]);
    else if (g.isRoad(c)) roads.push(c);
  }
  const removedBuildings: RemovedBuilding[] = [];
  for (const id of buildingIds) {
    const r = removeBuilding(sim, id);
    if (r) removedBuildings.push(r);
  }
  const removedRoads = clearRoadCells(sim, roads);
  const ok = removedBuildings.length > 0 || removedRoads.length > 0;
  return { ok, reason: ok ? undefined : 'Nothing to demolish', removedBuildings, removedRoads };
}

/* ================================================================== transit */

export const STOP_COST = 1000;
export const BUS_COST = 12_000;

export function addStop(sim: Simulation, cell: number, opts: { free?: boolean; name?: string } = {}): CommandResult {
  const g = sim.grid;
  if (cell < 0 || cell >= g.size || !g.isRoad(cell)) return { ok: false, reason: 'Bus stops must be placed on a road' };
  if (g.stopAt[cell] >= 0) return { ok: false, reason: 'There is already a stop here' };
  if (!opts.free && sim.economy.balance < STOP_COST) return { ok: false, reason: 'Insufficient funds' };
  const id = sim.nextId.stop++;
  sim.stops.set(id, {
    id,
    cell,
    name: opts.name ?? `Stop ${id}`,
    waiting: [],
    boardingsToday: 0,
    waitTicksToday: 0,
    boardingsYesterday: 0,
    waitTicksYesterday: 0,
  });
  g.stopAt[cell] = id;
  if (!opts.free) sim.addCity('construction', STOP_COST);
  return { ok: true, created: [id], cost: opts.free ? 0 : STOP_COST };
}

export function removeStop(sim: Simulation, id: number): CommandResult {
  const s = sim.stops.get(id);
  if (!s) return { ok: false, reason: 'No such stop' };
  for (const cid of s.waiting) {
    const c = sim.citizens.get(cid);
    if (!c) continue;
    c.busRoute = -1;
    c.mode = Mode.Walk;
    const dest = sim.buildings.get(c.destination);
    if (dest && dest.accessCell >= 0) {
      c.activity = Activity.Traveling;
      sim.pathRequests.push({ citizenId: c.id, mode: Mode.Walk, from: s.cell, to: dest.accessCell, destBuilding: dest.id, purpose: c.purpose, stage: WalkStage.ToDest });
    } else returnToOrigin(sim, c);
  }
  s.waiting = [];
  sim.grid.stopAt[s.cell] = -1;
  sim.stops.delete(id);
  for (const r of sim.routes.values()) {
    if (r.stopIds.includes(id)) {
      r.stopIds = r.stopIds.filter((x) => x !== id);
      sim.transitDirty = true;
    }
  }
  return { ok: true };
}

const ROUTE_NAMES = ['Line 1', 'Line 2', 'Line 3', 'Line 4', 'Line 5', 'Line 6', 'Line 7', 'Line 8'];

export function createRoute(sim: Simulation, stopIds: number[], buses = 2, opts: { free?: boolean; name?: string } = {}): CommandResult {
  const unique = stopIds.filter((id, i) => stopIds.indexOf(id) === i && sim.stops.has(id));
  if (unique.length < 2) return { ok: false, reason: 'Select at least two different stops' };
  const cost = opts.free ? 0 : buses * BUS_COST;
  if (cost > sim.economy.balance) return { ok: false, reason: `Insufficient funds ($${cost.toLocaleString()})` };
  const id = sim.nextId.route++;
  const r: BusRoute = {
    id,
    name: opts.name ?? ROUTE_NAMES[(id - 1) % ROUTE_NAMES.length],
    colorIndex: (id - 1) % 6,
    stopIds: unique,
    path: new Int32Array(0),
    stopPathIndex: [],
    busTarget: Math.max(1, Math.min(8, buses)),
    busIds: [],
    suspended: 0,
    valid: false,
    error: '',
    lengthM: 0,
    cycleSeconds: 0,
    ridersToday: 0,
    ridersYesterday: 0,
  };
  sim.routes.set(id, r);
  sim.ensureGraph();
  rebuildRoute(sim, r, true);
  if (!r.valid) {
    sim.routes.delete(id);
    return { ok: false, reason: r.error || 'Route could not be built' };
  }
  if (cost > 0) sim.addCity('construction', cost);
  return { ok: true, created: [id], cost };
}

export function removeRoute(sim: Simulation, id: number): CommandResult {
  const r = sim.routes.get(id);
  if (!r) return { ok: false, reason: 'No such route' };
  r.valid = false;
  removeBuses(sim, r);
  for (const s of sim.stops.values()) {
    s.waiting = s.waiting.filter((cid) => {
      const c = sim.citizens.get(cid);
      if (!c || c.busRoute !== id) return !!c;
      const dest = sim.buildings.get(c.destination);
      c.busRoute = -1;
      c.mode = Mode.Walk;
      if (dest && dest.accessCell >= 0) {
        c.activity = Activity.Traveling;
        sim.pathRequests.push({ citizenId: c.id, mode: Mode.Walk, from: s.cell, to: dest.accessCell, destBuilding: dest.id, purpose: c.purpose, stage: WalkStage.ToDest });
      } else returnToOrigin(sim, c);
      return false;
    });
  }
  sim.routes.delete(id);
  return { ok: true };
}

export function setRouteBuses(sim: Simulation, id: number, buses: number): CommandResult {
  const r = sim.routes.get(id);
  if (!r) return { ok: false, reason: 'No such route' };
  const n = Math.max(1, Math.min(8, Math.round(buses)));
  const extra = Math.max(0, n - r.busTarget) * BUS_COST;
  if (extra > sim.economy.balance) return { ok: false, reason: 'Insufficient funds' };
  if (extra > 0) sim.addCity('construction', extra);
  r.busTarget = n;
  rebuildRoute(sim, r, true);
  return { ok: true, cost: extra };
}

/* =========================================================== population etc */

/** Fill residential buildings up to `fraction` of capacity (respecting the population cap). */
export function populate(sim: Simulation, fraction: number): number {
  sim.ensureGraph();
  let added = 0;
  for (const b of sim.buildings.values()) {
    const def = CATALOG[b.kind];
    if (def.category !== 'residential' || b.accessCell < 0) continue;
    const target = Math.floor(def.residents * fraction);
    while (b.residents.length < target && sim.population < sim.settings.maxPopulation) {
      const c = createCitizen(sim, b.id);
      b.residents.push(c.id);
      sim.addCitizenToIndex(c);
      added++;
    }
  }
  for (const c of sim.citizens.values()) {
    if (c.age === AgeGroup.Child && c.schoolId < 0) assignSchool(sim, c);
    else if (c.age === AgeGroup.Adult && c.jobId < 0) findJob(sim, c);
  }
  return added;
}

export function setPolicy(sim: Simulation, patch: Partial<Policy>): void {
  const p = sim.policy;
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  if (patch.incomeTax !== undefined) p.incomeTax = clamp(patch.incomeTax, 0, 0.3);
  if (patch.salesTax !== undefined) p.salesTax = clamp(patch.salesTax, 0, 0.2);
  if (patch.propertyTax !== undefined) p.propertyTax = clamp(patch.propertyTax, 0, 0.3);
  if (patch.businessTax !== undefined) p.businessTax = clamp(patch.businessTax, 0, 0.3);
  if (patch.busFare !== undefined) p.busFare = clamp(patch.busFare, 0, 10);
}
