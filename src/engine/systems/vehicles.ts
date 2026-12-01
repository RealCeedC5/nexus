import { CELL_METERS } from '../core/constants';
import type { Simulation } from '../core/simulation';
import { VehicleKind, VState, type Vehicle, type Walker } from '../core/types';

/** Density weight of a vehicle on a link: a bus occupies the space of two cars. */
export function weightOf(v: Vehicle): number {
  return v.kind === VehicleKind.Bus ? 2 : 1;
}

export function makeVehicle(sim: Simulation, kind: Vehicle['kind'], route: Int32Array): Vehicle {
  const c0 = route[0];
  const x = sim.grid.cx(c0) + 0.5;
  const y = sim.grid.cy(c0) + 0.5;
  return {
    id: sim.nextId.vehicle++,
    kind,
    citizenId: -1,
    route,
    ri: 0,
    pos: 0,
    carry: 0,
    speed: 0,
    state: VState.Entering,
    waitTicks: 0,
    blockedTicks: 0,
    seq: 0,
    linkEnterTick: sim.tick,
    startTick: sim.tick,
    freeFlow: 0,
    destBuilding: -1,
    destCell: route[route.length - 1],
    purpose: 0,
    movedTick: -1,
    reroutes: 0,
    lane: 0,
    x,
    y,
    px: x,
    py: y,
    angle: 0,
    routeId: -1,
    passengers: [],
    dwellUntil: 0,
    servedIndex: -1,
    incidentId: -1,
    returning: false,
  };
}

export function currentLink(sim: Simulation, v: Vehicle): number {
  return sim.grid.linkId(v.route[v.ri], v.route[v.ri + 1]);
}

export function enterLink(sim: Simulation, v: Vehicle, link: number, pos: number): void {
  let q = sim.linkQueue[link];
  if (!q) q = sim.linkQueue[link] = [];
  // FIFO: a vehicle may not be placed ahead of the current tail.
  if (q.length > 0) {
    const tail = sim.vehicles.get(q[q.length - 1]);
    if (tail) pos = Math.max(0, Math.min(pos, tail.pos - 1));
  }
  q.push(v.id);
  sim.linkCount[link] += weightOf(v);
  sim.activeLinks.add(link);
  v.seq = ++sim.seqCounter;
  v.linkEnterTick = sim.tick;
  v.pos = pos;
  v.lane = (q.length - 1) % Math.max(1, sim.linkLanes[link]);
}

/** Remove the head vehicle of a link queue (normal exit). */
export function exitLinkHead(sim: Simulation, link: number, v: Vehicle): void {
  const q = sim.linkQueue[link]!;
  q.shift();
  sim.linkCount[link] = Math.max(0, sim.linkCount[link] - weightOf(v));
  if (q.length === 0) sim.activeLinks.delete(link);
  if (sim.linkExits[link] < 65535) sim.linkExits[link]++;
  // Observed travel time feeds the congestion-aware routing cost.
  const observed = (sim.tick - v.linkEnterTick) * 5;
  sim.linkTT[link] = sim.linkTT[link] * 0.75 + observed * 0.25;
}

/** Remove a vehicle from wherever it is in the network (abort, U-turn, despawn). */
export function detachVehicle(sim: Simulation, v: Vehicle): void {
  if (v.kind === VehicleKind.Emergency) {
    const i = sim.emergency.indexOf(v.id);
    if (i >= 0) sim.emergency.splice(i, 1);
    return;
  }
  if (v.state === VState.Entering) {
    const i = sim.entering.indexOf(v.id);
    if (i >= 0) sim.entering.splice(i, 1);
    return;
  }
  if (v.ri + 1 >= v.route.length) return;
  const link = currentLink(sim, v);
  const q = sim.linkQueue[link];
  if (!q) return;
  const i = q.indexOf(v.id);
  if (i >= 0) {
    q.splice(i, 1);
    sim.linkCount[link] = Math.max(0, sim.linkCount[link] - weightOf(v));
    if (q.length === 0) sim.activeLinks.delete(link);
  }
}

export function removeVehicle(sim: Simulation, v: Vehicle): void {
  detachVehicle(sim, v);
  sim.vehicles.delete(v.id);
  sim.rerouteRequests.delete(v.id);
}

/* --------------------------------------------------------------- geometry */

const LANE_OFFSET = 0.17;
const LANE_GAP = 0.11;
const SIDEWALK_OFFSET = 0.4;

/** Position on link a -> b at fraction t, offset to the right-hand side. */
function placeOnLink(sim: Simulation, a: number, b: number, t: number, offset: number, out: { x: number; y: number; angle: number }): void {
  const g = sim.grid;
  const ax = g.cx(a) + 0.5;
  const ay = g.cy(a) + 0.5;
  const bx = g.cx(b) + 0.5;
  const by = g.cy(b) + 0.5;
  const dx = bx - ax;
  const dy = by - ay;
  // Right-hand normal in screen coordinates (y grows downwards).
  out.x = ax + dx * t - dy * offset;
  out.y = ay + dy * t + dx * offset;
  out.angle = Math.atan2(dy, dx);
}

const tmp = { x: 0, y: 0, angle: 0 };

export function updateVehicleGeometry(sim: Simulation, v: Vehicle): void {
  v.px = v.x;
  v.py = v.y;
  if (v.state === VState.Entering || v.route.length < 2) return;
  const ri = Math.min(v.ri, v.route.length - 2);
  const lanes = v.kind === VehicleKind.Emergency ? 1 : Math.max(1, sim.linkLanes[sim.grid.linkId(v.route[ri], v.route[ri + 1])]);
  const lane = v.kind === VehicleKind.Emergency ? -1.2 : Math.min(v.lane, lanes - 1);
  placeOnLink(sim, v.route[ri], v.route[ri + 1], Math.min(1, v.pos / CELL_METERS), LANE_OFFSET + lane * LANE_GAP, tmp);
  v.x = tmp.x;
  v.y = tmp.y;
  v.angle = tmp.angle;
}

export function updateWalkerGeometry(sim: Simulation, w: Walker): void {
  w.px = w.x;
  w.py = w.y;
  if (w.path.length < 2) return;
  const i = Math.min(w.i, w.path.length - 2);
  placeOnLink(sim, w.path[i], w.path[i + 1], Math.min(1, w.pos / CELL_METERS), SIDEWALK_OFFSET, tmp);
  w.x = tmp.x;
  w.y = tmp.y;
}
