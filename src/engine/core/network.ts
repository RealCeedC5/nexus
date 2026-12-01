import {
  AVENUE_SPEED,
  CELL_METERS,
  CAPACITY_SCALE,
  INTERSECTION_FLOW_FACTOR,
  MAX_ROAD_SPEED,
  ROAD_AVENUE,
  SATURATION_FLOW,
  STREET_SPEED,
  TICK_SECONDS,
  VEHICLE_SPACING,
  WALK_SPEED,
} from './constants';
import type { EdgeCost, PathResult } from '../pathfinding/astar';
import { findAccessCell } from '../world/grid';
import { degreeOfCell } from '../world/roadGraph';
import { CATALOG } from '../world/catalog';
import type { Simulation } from './simulation';
import { VehicleKind, VState } from './types';

/* ------------------------------------------------------------------ links */

function lanesOfCell(sim: Simulation, cell: number): number {
  return sim.grid.roadType[cell] === ROAD_AVENUE ? 2 : 1;
}

function vfOfCell(sim: Simulation, cell: number): number {
  return sim.grid.roadType[cell] === ROAD_AVENUE ? AVENUE_SPEED : STREET_SPEED;
}

/** Recompute lanes / free-flow speed / storage for the directed link (a, dir). */
export function refreshLink(sim: Simulation, a: number, dir: number): void {
  const link = a * 4 + dir;
  const g = sim.grid;
  const b = g.neighbor(a, dir);
  if (b < 0 || !g.isRoad(a) || !g.isRoad(b)) {
    sim.linkVf[link] = 0;
    sim.linkStorage[link] = 0;
    sim.linkLanes[link] = 0;
    sim.linkTT[link] = 0;
    sim.linkCost[link] = 0;
    return;
  }
  let lanes = Math.min(lanesOfCell(sim, a), lanesOfCell(sim, b));
  let vf = Math.min(vfOfCell(sim, a), vfOfCell(sim, b));
  let storageFactor = 1;
  if (g.restrictions[a] > 0 || g.restrictions[b] > 0) {
    lanes = 1;
    vf *= 0.5;
    storageFactor = 0.5;
  }
  sim.linkLanes[link] = lanes;
  sim.linkVf[link] = vf;
  sim.linkStorage[link] = Math.max(2, Math.floor(((lanes * CELL_METERS) / VEHICLE_SPACING) * storageFactor * CAPACITY_SCALE));
  const free = CELL_METERS / vf;
  if (!(sim.linkTT[link] >= free)) sim.linkTT[link] = free;
  if (!(sim.linkCost[link] >= free)) sim.linkCost[link] = free;
}

export function refreshCellLinks(sim: Simulation, cell: number): void {
  for (let dir = 0; dir < 4; dir++) {
    refreshLink(sim, cell, dir);
    const nb = sim.grid.neighbor(cell, dir);
    if (nb >= 0) refreshLink(sim, nb, (dir + 2) % 4);
  }
}

export function refreshAllLinks(sim: Simulation): void {
  let total = 0;
  for (let c = 0; c < sim.grid.size; c++) {
    for (let dir = 0; dir < 4; dir++) {
      if (sim.grid.roadType[c] === 0) {
        const link = c * 4 + dir;
        if (sim.linkStorage[link] !== 0) refreshLink(sim, c, dir);
        continue;
      }
      refreshLink(sim, c, dir);
      total += sim.linkStorage[c * 4 + dir];
    }
  }
  sim.totalStorage = total;
}

export function freeFlowSeconds(sim: Simulation, link: number): number {
  const vf = sim.linkVf[link];
  return vf > 0 ? CELL_METERS / vf : Infinity;
}

/* --------------------------------------------------------- node capacity */

export function nodeCapacityPerTick(sim: Simulation, cell: number): number {
  let cap = SATURATION_FLOW * TICK_SECONDS * lanesOfCell(sim, cell) * CAPACITY_SCALE;
  if (degreeOfCell(sim.graph, cell) >= 3) cap *= INTERSECTION_FLOW_FACTOR;
  if (sim.grid.restrictions[cell] > 0) cap *= 0.5;
  return cap;
}

/**
 * Token-bucket capacity of a node: refills by `cap` per tick, bursts up to
 * cap + 1. Returns true (and consumes one token) if a vehicle may pass.
 */
export function takeNodeCapacity(sim: Simulation, cell: number): boolean {
  const elapsed = sim.tick - sim.nodeCapTick[cell];
  if (elapsed > 0) {
    const cap = nodeCapacityPerTick(sim, cell);
    sim.nodeCapLeft[cell] = Math.min(cap + 0.999, sim.nodeCapLeft[cell] + cap * Math.min(elapsed, 4));
    sim.nodeCapTick[cell] = sim.tick;
  }
  if (sim.nodeCapLeft[cell] >= 1) {
    sim.nodeCapLeft[cell] -= 1;
    return true;
  }
  return false;
}

/* ------------------------------------------------------------ signals */

/** Fixed-time traffic signals: 60 s cycle (12 ticks) at every intersection (degree >= 3). */
export const SIGNAL_CYCLE_TICKS = 12;
/** Expected red-light wait for a random arrival ≈ P(red) × mean remaining red ≈ 0.5 × 15 s. */
export const EXPECTED_SIGNAL_DELAY = 7.5;

function axisHasAvenue(sim: Simulation, node: number, vertical: boolean): boolean {
  const g = sim.grid;
  const a = g.neighbor(node, vertical ? 0 : 1);
  const b = g.neighbor(node, vertical ? 2 : 3);
  return (a >= 0 && g.roadType[a] === ROAD_AVENUE) || (b >= 0 && g.roadType[b] === ROAD_AVENUE);
}

/** Share of the cycle that is green for the north–south axis (avenues get the longer split). */
export function northSouthShare(sim: Simulation, node: number): number {
  const ns = axisHasAvenue(sim, node, true);
  const ew = axisHasAvenue(sim, node, false);
  return ns && !ew ? 0.65 : ew && !ns ? 0.35 : 0.5;
}

/**
 * Is the approach from cell `from` into intersection `node` green right now?
 * Non-intersections are always green. Signal offsets are staggered by cell
 * index so neighbouring junctions do not switch in lockstep.
 */
export function signalGreen(sim: Simulation, node: number, from: number): boolean {
  const n = sim.graph.nodeOfCell[node];
  if (n < 0 || sim.graph.degree[n] < 3) return true;
  const vertical = Math.abs(from - node) === sim.grid.width;
  const nsGreen = northSouthGreen(sim, node);
  return vertical ? nsGreen : !nsGreen;
}

/** Current phase of the signal at an intersection cell: true = north–south green. */
export function northSouthGreen(sim: Simulation, node: number): boolean {
  const phase = ((sim.tick + node * 7) % SIGNAL_CYCLE_TICKS) / SIGNAL_CYCLE_TICKS;
  return phase < northSouthShare(sim, node);
}

/* ------------------------------------------------------- routing costs */

/** Car routing: congestion-aware snapshot cost; closed cells are impassable. */
export function carCost(sim: Simulation): EdgeCost {
  const closures = sim.grid.closures;
  const cost = sim.linkCost;
  return (_from, to, link) => (closures[to] > 0 ? Infinity : cost[link]);
}

/** Free-flow cost (buses, emergency). `allowCell` may be entered even if closed. */
export function freeFlowCost(sim: Simulation, allowCell = -1): EdgeCost {
  const closures = sim.grid.closures;
  const vf = sim.linkVf;
  return (_from, to, link) => (closures[to] > 0 && to !== allowCell ? Infinity : CELL_METERS / vf[link]);
}

const WALK_EDGE = CELL_METERS / WALK_SPEED;
export const walkCost: EdgeCost = () => WALK_EDGE;

export const CAR_HEURISTIC = CELL_METERS / MAX_ROAD_SPEED;
export const WALK_HEURISTIC = WALK_EDGE;

export const ROUTE_CAR = 0;
export const ROUTE_WALK = 2;

function timed<T>(sim: Simulation, fn: () => T): T {
  const t = sim.profiler.now();
  const r = fn();
  sim.profiler.recordPath(sim.profiler.now() - t);
  sim.counters.pathCalls++;
  return r;
}

/** Cached car route (congestion-aware). */
export function routeCar(sim: Simulation, from: number, to: number): Int32Array | null {
  sim.ensureGraph();
  sim.pathCache.sync(sim.routingVersion);
  const cached = sim.pathCache.get(ROUTE_CAR, from, to, sim.grid.size);
  if (cached !== undefined) return cached;
  const res = timed(sim, () =>
    sim.pathfinder.find(sim.graph, { from, to, cost: carCost(sim), heuristicScale: CAR_HEURISTIC }),
  );
  const path = res.found ? res.cells : null;
  sim.pathCache.set(ROUTE_CAR, from, to, sim.grid.size, path);
  return path;
}

/** Cached pedestrian route (distance only; pedestrians ignore vehicle closures). */
export function routeWalk(sim: Simulation, from: number, to: number): Int32Array | null {
  sim.ensureGraph();
  sim.pathCache.sync(sim.routingVersion);
  const cached = sim.pathCache.get(ROUTE_WALK, from, to, sim.grid.size);
  if (cached !== undefined) return cached;
  const res = timed(sim, () => sim.pathfinder.find(sim.graph, { from, to, cost: walkCost, heuristicScale: WALK_HEURISTIC }));
  const path = res.found ? res.cells : null;
  sim.pathCache.set(ROUTE_WALK, from, to, sim.grid.size, path);
  return path;
}

/** Uncached free-flow route (buses, emergency vehicles). */
export function routeFree(sim: Simulation, from: number, to: number, allowClosedTarget = false): PathResult {
  sim.ensureGraph();
  return timed(sim, () =>
    sim.pathfinder.find(sim.graph, {
      from,
      to,
      cost: freeFlowCost(sim, allowClosedTarget ? to : -1),
      heuristicScale: CAR_HEURISTIC,
    }),
  );
}

/** Free-flow seconds along a route, including the expected wait at signalised intersections. */
export function routeFreeFlowSeconds(sim: Simulation, route: ArrayLike<number>): number {
  let s = 0;
  for (let i = 0; i + 1 < route.length; i++) {
    const link = sim.grid.linkId(route[i], route[i + 1]);
    const vf = sim.linkVf[link];
    s += vf > 0 ? CELL_METERS / vf : CELL_METERS / STREET_SPEED;
    if (i > 0 && degreeOfCell(sim.graph, route[i]) >= 3) s += EXPECTED_SIGNAL_DELAY;
  }
  return s;
}

/* ------------------------------------------------------ network changes */

/**
 * Called after any change to roads, closures or restrictions. Invalidates
 * routing caches and flags vehicles whose remaining route became invalid so
 * the path system re-plans them (dynamic route recalculation).
 */
export function onNetworkChanged(sim: Simulation, cells: number[], topology: boolean): void {
  if (topology) {
    sim.graphDirty = true;
    recomputeAccess(sim);
    sim.coverageDirty = true;
  } else {
    for (const c of cells) refreshCellLinks(sim, c);
  }
  sim.routingVersion++;
  sim.transitDirty = true;
  markInvalidRoutes(sim);
  sim.events.emit('networkChanged', { cells });
}

export function markInvalidRoutes(sim: Simulation): void {
  const g = sim.grid;
  for (const v of sim.vehicles.values()) {
    if (v.kind !== VehicleKind.Car) continue;
    const startIdx = v.state === VState.Entering ? 0 : v.ri + 1;
    for (let i = startIdx; i < v.route.length; i++) {
      const c = v.route[i];
      if (!g.isRoad(c) || (g.closures[c] > 0 && i > v.ri)) {
        sim.rerouteRequests.add(v.id);
        break;
      }
    }
  }
}

export function recomputeAccess(sim: Simulation): void {
  for (const b of sim.buildings.values()) {
    const def = CATALOG[b.kind];
    const access = findAccessCell(sim.grid, b.x, b.y, def.w, def.h);
    if (access !== b.accessCell) {
      b.accessCell = access;
      sim.coverageDirty = true;
    }
  }
}
