import { CELL_METERS, PATH_BUDGET_PER_TICK, WALK_SPEED } from '../core/constants';
import { routeCar, routeFreeFlowSeconds, routeWalk } from '../core/network';
import type { Simulation } from '../core/simulation';
import { AgeGroup, Mode, VehicleKind, VState, WalkStage, type Citizen, type Vehicle, type Walker } from '../core/types';
import type { System } from './index';
import type { PathRequest } from './queues';
import { failTrip } from './trips';
import { revalidateRoutes, stopTimeouts } from './transit';
import { currentLink, detachVehicle, enterLink, makeVehicle, removeVehicle, weightOf } from './vehicles';

/**
 * Pathfinding stage: processes vehicle re-route requests first (vehicles
 * already on the road), then new path requests, up to a fixed per-tick budget.
 * The budget is a count, not a time limit, so results never depend on how
 * fast the host machine is.
 */
export const pathSystem: System = {
  name: 'pathfinding',
  update(sim) {
    if (sim.transitDirty) revalidateRoutes(sim);
    stopTimeouts(sim);
    let budget = PATH_BUDGET_PER_TICK;
    if (sim.rerouteRequests.size > 0) {
      const ids = [...sim.rerouteRequests];
      sim.rerouteRequests.clear();
      for (const id of ids) {
        if (budget <= 0) {
          sim.rerouteRequests.add(id);
          continue;
        }
        const v = sim.vehicles.get(id);
        if (!v) continue;
        budget--;
        rerouteVehicle(sim, v);
      }
    }
    if (sim.pathRequests.length === 0) return;
    let i = 0;
    const reqs = sim.pathRequests;
    for (; i < reqs.length && budget > 0; i++, budget--) processRequest(sim, reqs[i]);
    sim.pathRequests = i >= reqs.length ? [] : reqs.slice(i);
  },
};

function walkSpeed(c: Citizen): number {
  return c.age === AgeGroup.Adult ? WALK_SPEED : WALK_SPEED * 0.85;
}

function processRequest(sim: Simulation, req: PathRequest): void {
  const c = sim.citizens.get(req.citizenId);
  if (!c) return;
  if (req.mode === Mode.Car) {
    const path = routeCar(sim, req.from, req.to);
    if (path && path.length >= 2) {
      spawnCar(sim, c, path, req);
      return;
    }
    // Same access cell, or no drivable route: walk instead and keep the car parked.
    if (c.hasCar && c.carAt === -1) c.carAt = c.tripOriginBuilding;
    c.mode = Mode.Walk;
    if (!path) sim.counters.pathFailures++;
  }
  const path = routeWalk(sim, req.from, req.to);
  if (!path) {
    sim.counters.pathFailures++;
    failTrip(sim, c);
    return;
  }
  spawnWalker(sim, c, path, req);
}

function spawnCar(sim: Simulation, c: Citizen, path: Int32Array, req: PathRequest): void {
  const v = makeVehicle(sim, VehicleKind.Car, path);
  v.citizenId = c.id;
  v.destBuilding = req.destBuilding;
  v.destCell = req.to;
  v.purpose = req.purpose;
  v.freeFlow = routeFreeFlowSeconds(sim, path);
  sim.vehicles.set(v.id, v);
  sim.entering.push(v.id);
  c.vehicleId = v.id;
  c.tripFreeFlow = v.freeFlow;
}

export function spawnWalker(sim: Simulation, c: Citizen, path: Int32Array, req: PathRequest): Walker {
  const g = sim.grid;
  const x = g.cx(path[0]) + 0.5;
  const y = g.cy(path[0]) + 0.5;
  const w: Walker = {
    id: sim.nextId.walker++,
    citizenId: c.id,
    path,
    i: 0,
    pos: 0,
    speed: walkSpeed(c),
    stage: req.stage,
    destBuilding: req.destBuilding,
    destCell: req.to,
    purpose: req.purpose,
    startTick: sim.tick,
    x,
    y,
    px: x,
    py: y,
  };
  sim.walkers.set(w.id, w);
  c.walkerId = w.id;
  if (req.stage === WalkStage.ToDest && c.mode === Mode.Walk) {
    c.tripFreeFlow = (Math.max(1, path.length - 1) * CELL_METERS) / w.speed;
  }
  return w;
}

/**
 * Dynamic re-routing. Re-plans from the end of the vehicle's current link.
 * If that node is closed (e.g. an accident just ahead), the vehicle performs a
 * U-turn onto the opposite link and re-plans from there. If no route exists
 * for a long time the driver parks and continues on foot.
 */
export function rerouteVehicle(sim: Simulation, v: Vehicle): void {
  if (v.kind !== VehicleKind.Car) return;
  const g = sim.grid;
  v.reroutes++;
  sim.counters.reroutes++;
  if (v.state === VState.Entering) {
    const path = routeCar(sim, v.route[0], v.destCell);
    if (path && path.length >= 2) {
      v.route = path;
      v.freeFlow = routeFreeFlowSeconds(sim, path);
    } else if (v.waitTicks > 120) abandonCar(sim, v, v.route[0]);
    return;
  }
  const from = v.route[v.ri];
  const node = v.route[v.ri + 1];
  if (!g.isRoad(node) || !g.isRoad(from)) {
    abandonCar(sim, v, g.isRoad(from) ? from : node);
    return;
  }
  if (g.closures[node] > 0) {
    // U-turn: switch to the opposite link (node -> from) and plan from `from`.
    const back = routeCar(sim, from, v.destCell);
    const reverse = g.linkId(node, from);
    if (back && sim.linkStorage[reverse] > 0 && sim.linkCount[reverse] + weightOf(v) <= sim.linkStorage[reverse]) {
      const flipped = CELL_METERS - v.pos;
      detachVehicle(sim, v);
      const route = new Int32Array(back.length + 1);
      route[0] = node;
      route.set(back, 1);
      v.route = route;
      v.ri = 0;
      enterLink(sim, v, reverse, flipped);
      v.blockedTicks = 0;
      v.state = VState.Moving;
      return;
    }
    if (v.waitTicks > 240) abandonCar(sim, v, from);
    return;
  }
  const path = routeCar(sim, node, v.destCell);
  if (!path) {
    if (v.waitTicks > 240) abandonCar(sim, v, node);
    return;
  }
  const link = currentLink(sim, v);
  const route = new Int32Array(path.length + 1);
  route[0] = from;
  route.set(path, 1);
  // Keep queue membership: the vehicle stays on the same physical link.
  v.route = route;
  v.ri = 0;
  if (sim.grid.linkId(route[0], route[1]) !== link) {
    // Should not happen; fall back to a clean re-entry.
    detachVehicle(sim, v);
    enterLink(sim, v, sim.grid.linkId(route[0], route[1]), v.pos);
  }
}

/** Driver gives up on driving: park here and continue on foot (pedestrians ignore closures). */
function abandonCar(sim: Simulation, v: Vehicle, cell: number): void {
  const c = sim.citizens.get(v.citizenId);
  removeVehicle(sim, v);
  sim.counters.tripsAborted++;
  if (!c) return;
  c.vehicleId = -1;
  c.carAt = v.destBuilding; // simplification: the car is towed to the destination
  c.mode = Mode.Walk;
  sim.pathRequests.push({
    citizenId: c.id,
    mode: Mode.Walk,
    from: cell,
    to: v.destCell,
    destBuilding: v.destBuilding,
    purpose: v.purpose,
    stage: WalkStage.ToDest,
  });
}
