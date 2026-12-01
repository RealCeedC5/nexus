import { BUS_CRUISE_SPEED, CELL_METERS, TICKS_PER_MINUTE } from '../core/constants';
import { routeFree } from '../core/network';
import type { Simulation } from '../core/simulation';
import {
  Activity,
  AgeGroup,
  Mode,
  VehicleKind,
  VState,
  WalkStage,
  type BusRoute,
  type BusStop,
  type Citizen,
  type Vehicle,
} from '../core/types';
import { enterLink, makeVehicle, removeVehicle } from './vehicles';

export const BUS_CAPACITY = 40;
export const MAX_WAIT_TICKS = 30 * TICKS_PER_MINUTE;

/** Index into route.stopIds of the stop located at path index `pi`, or -1. */
export function stopIndexAtPathIndex(r: BusRoute, pi: number): number {
  const last = r.path.length - 1;
  for (let i = 0; i < r.stopPathIndex.length; i++) {
    const spi = r.stopPathIndex[i];
    if (spi === pi || (spi === 0 && pi === last)) return i;
  }
  return -1;
}

/** Queue a pedestrian leg for the path system. */
export function requestWalk(sim: Simulation, c: Citizen, from: number, to: number, stage: WalkStage): void {
  c.activity = Activity.Traveling;
  c.location = -1;
  sim.pathRequests.push({
    citizenId: c.id,
    mode: Mode.Walk,
    from,
    to,
    destBuilding: c.destination,
    purpose: c.purpose,
    stage,
  });
}

/** Citizen continues on foot to its destination (bus gave up / route removed). */
function walkToDestination(sim: Simulation, c: Citizen, fromCell: number): void {
  const dest = sim.buildings.get(c.destination);
  c.busRoute = -1;
  c.mode = Mode.Walk;
  const to = dest && dest.accessCell >= 0 ? dest.accessCell : -1;
  if (to < 0) {
    const home = sim.buildings.get(c.homeId);
    if (!home || home.accessCell < 0) return;
    c.destination = home.id;
    c.purpose = 0;
    requestWalk(sim, c, fromCell, home.accessCell, WalkStage.ToDest);
    return;
  }
  requestWalk(sim, c, fromCell, to, WalkStage.ToDest);
}

export function walkerReachedStop(sim: Simulation, c: Citizen, cell: number): void {
  const stopId = sim.grid.stopAt[cell];
  const stop = stopId >= 0 ? sim.stops.get(stopId) : undefined;
  const route = sim.routes.get(c.busRoute);
  if (!stop || !route || !route.valid || route.suspended > 0) {
    walkToDestination(sim, c, cell);
    return;
  }
  c.activity = Activity.WaitingBus;
  c.location = -1;
  c.stopArrivalTick = sim.tick;
  stop.waiting.push(c.id);
}

export function busArrivesAtStop(sim: Simulation, bus: Vehicle, r: BusRoute, stopId: number): void {
  const stop = sim.stops.get(stopId);
  if (!stop) {
    bus.dwellUntil = sim.tick + 2;
    return;
  }
  let moved = 0;
  // Alight.
  const staying: number[] = [];
  for (const pid of bus.passengers) {
    const c = sim.citizens.get(pid);
    if (!c) continue;
    if (c.alightStop === stopId) {
      walkToDestination(sim, c, stop.cell);
      c.mode = Mode.Bus; // the trip still counts as a bus trip
      moved++;
    } else staying.push(pid);
  }
  bus.passengers = staying;
  // Board (FIFO).
  const still: number[] = [];
  for (const cid of stop.waiting) {
    const c = sim.citizens.get(cid);
    if (!c || c.activity !== Activity.WaitingBus) continue;
    if (c.busRoute === r.id && bus.passengers.length < BUS_CAPACITY) {
      const fare = c.age === AgeGroup.Child ? 0 : sim.policy.busFare;
      if (fare > 0) {
        c.money -= fare;
        sim.addCity('fares', fare);
      }
      bus.passengers.push(cid);
      c.activity = Activity.Traveling;
      stop.boardingsToday++;
      stop.waitTicksToday += sim.tick - c.stopArrivalTick;
      r.ridersToday++;
      moved++;
    } else still.push(cid);
  }
  stop.waiting = still;
  bus.dwellUntil = sim.tick + 4 + Math.ceil(moved / 3);
}

/** Passengers who waited too long give up and walk instead. Runs once per minute. */
export function stopTimeouts(sim: Simulation): void {
  if (sim.tick % TICKS_PER_MINUTE !== 0) return;
  for (const stop of sim.stops.values()) {
    if (stop.waiting.length === 0) continue;
    const still: number[] = [];
    for (const cid of stop.waiting) {
      const c = sim.citizens.get(cid);
      if (!c || c.activity !== Activity.WaitingBus) continue;
      if (sim.tick - c.stopArrivalTick > MAX_WAIT_TICKS) walkToDestination(sim, c, stop.cell);
      else still.push(cid);
    }
    stop.waiting = still;
  }
}

function dropWaiting(sim: Simulation, routeId: number): void {
  for (const stop of sim.stops.values()) {
    const still: number[] = [];
    for (const cid of stop.waiting) {
      const c = sim.citizens.get(cid);
      if (!c) continue;
      if (c.busRoute === routeId) walkToDestination(sim, c, stop.cell);
      else still.push(cid);
    }
    stop.waiting = still;
  }
}

export function removeBuses(sim: Simulation, r: BusRoute): void {
  for (const id of r.busIds) {
    const bus = sim.vehicles.get(id);
    if (!bus) continue;
    const here = bus.route[Math.min(bus.ri + 1, bus.route.length - 1)];
    for (const pid of bus.passengers) {
      const c = sim.citizens.get(pid);
      if (c) walkToDestination(sim, c, here);
    }
    bus.passengers = [];
    removeVehicle(sim, bus);
  }
  r.busIds = [];
}

export function spawnBuses(sim: Simulation, r: BusRoute): void {
  if (!r.valid || r.suspended > 0 || r.path.length < 2) return;
  const n = Math.max(0, r.busTarget);
  const len = r.path.length - 1;
  for (let k = 0; k < n; k++) {
    const ri = Math.floor((k * len) / n);
    const bus = makeVehicle(sim, VehicleKind.Bus, r.path);
    bus.routeId = r.id;
    bus.ri = ri;
    bus.state = VState.Moving;
    bus.destCell = -1;
    sim.vehicles.set(bus.id, bus);
    enterLink(sim, bus, sim.grid.linkId(r.path[ri], r.path[ri + 1]), 0);
    r.busIds.push(bus.id);
  }
}

function samePath(a: Int32Array, b: number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** Recompute a route's loop path from its stops (A* between consecutive stops). */
export function rebuildRoute(sim: Simulation, r: BusRoute, force = false): void {
  const stops = r.stopIds.map((id) => sim.stops.get(id)).filter((s): s is BusStop => !!s && sim.grid.isRoad(s.cell));
  if (stops.length !== r.stopIds.length) r.stopIds = stops.map((s) => s.id);
  if (stops.length < 2) {
    invalidate(sim, r, 'A route needs at least two stops');
    return;
  }
  const path: number[] = [];
  const stopPathIndex: number[] = [];
  for (let i = 0; i < stops.length; i++) {
    const a = stops[i];
    const b = stops[(i + 1) % stops.length];
    const res = routeFree(sim, a.cell, b.cell);
    if (!res.found) {
      invalidate(sim, r, `No open road between ${a.name} and ${b.name}`);
      return;
    }
    stopPathIndex.push(path.length === 0 ? 0 : path.length - 1);
    const start = path.length === 0 ? 0 : 1;
    for (let k = start; k < res.cells.length; k++) path.push(res.cells[k]);
  }
  if (path.length < 2) {
    invalidate(sim, r, 'Stops are too close together');
    return;
  }
  if (!force && r.valid && samePath(r.path, path) && (r.busIds.length > 0 || r.suspended > 0 || r.busTarget === 0)) return;
  removeBuses(sim, r);
  r.path = Int32Array.from(path);
  r.stopPathIndex = stopPathIndex;
  r.lengthM = (path.length - 1) * CELL_METERS;
  r.cycleSeconds = r.lengthM / BUS_CRUISE_SPEED + stops.length * 40;
  r.valid = true;
  r.error = '';
  spawnBuses(sim, r);
}

function invalidate(sim: Simulation, r: BusRoute, error: string): void {
  if (r.valid || r.busIds.length) {
    removeBuses(sim, r);
    dropWaiting(sim, r.id);
  }
  r.valid = false;
  r.error = error;
}

export function revalidateRoutes(sim: Simulation): void {
  for (const r of sim.routes.values()) rebuildRoute(sim, r);
  sim.transitDirty = false;
}

export function suspendRoute(sim: Simulation, r: BusRoute): void {
  r.suspended++;
  removeBuses(sim, r);
  dropWaiting(sim, r.id);
}

export function resumeRoute(sim: Simulation, r: BusRoute): void {
  r.suspended = Math.max(0, r.suspended - 1);
  if (r.suspended === 0) rebuildRoute(sim, r, true);
}
