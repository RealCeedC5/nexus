import { CELL_METERS, COST_EPOCH_TICKS, TICKS_PER_HOUR, TICK_SECONDS } from '../core/constants';
import { freeFlowSeconds, signalGreen, takeNodeCapacity } from '../core/network';
import type { Simulation } from '../core/simulation';
import { Mode, VehicleKind, VState, WalkStage, type Vehicle } from '../core/types';
import type { System } from './index';
import { busArrivesAtStop, stopIndexAtPathIndex, walkerReachedStop } from './transit';
import { onResponderArrived } from './incidents';
import {
  enterLink,
  exitLinkHead,
  updateVehicleGeometry,
  updateWalkerGeometry,
  weightOf,
} from './vehicles';

const L = CELL_METERS;
const DT = TICK_SECONDS;

/**
 * Traffic model — a mesoscopic link-queue model:
 *
 *  - Each directed road link (cell -> neighbour) holds a FIFO queue of vehicles
 *    and has a storage capacity (lanes * length / vehicle spacing).
 *  - Within a link, speed follows the Greenshields fundamental diagram,
 *    v = v_free * (1 - k / k_jam), and a vehicle can never pass the vehicle
 *    `lanes` positions ahead of it (no overtaking within a lane).
 *  - A vehicle at the end of a link moves to the next link only if
 *      (0) the intersection signal is green for its approach,
 *      (a) the next cell is not closed,
 *      (b) the next link has free storage (otherwise the queue spills back), and
 *      (c) the intersection node has capacity this tick (token bucket; nodes
 *          with >= 3 connections pass fewer vehicles, modelling signals/conflicts).
 *  - Observed link travel times feed an EMA used for congestion-aware routing.
 *
 * Links are processed in ascending id order every tick so results are
 * deterministic and independent of insertion history (important for save/load).
 */
export const trafficSystem: System = {
  name: 'traffic',
  update(sim) {
    processEntering(sim);
    const ids = Int32Array.from(sim.activeLinks).sort();
    for (let i = 0; i < ids.length; i++) processLink(sim, ids[i]);
    moveEmergency(sim);
    moveWalkers(sim);
    for (const v of sim.vehicles.values()) updateVehicleGeometry(sim, v);
    for (const w of sim.walkers.values()) updateWalkerGeometry(sim, w);
    if (sim.tick % COST_EPOCH_TICKS === 0) refreshCostSnapshot(sim);
    if (sim.tick % TICKS_PER_HOUR === 0) {
      sim.linkExitsLastHour.set(sim.linkExits);
      sim.linkExits.fill(0);
    }
  },
};

function weatherFactor(sim: Simulation): number {
  return sim.weather.rain > 0 ? 0.75 : 1;
}

/**
 * Greenshields speed (m/s) on a link: v = v_free · (1 − 0.85 · k), where k is
 * the density of OTHER vehicles (a lone vehicle drives at free-flow speed).
 */
export function linkSpeed(sim: Simulation, link: number): number {
  const storage = Math.max(1, sim.linkStorage[link]);
  const k = Math.min(1, Math.max(0, sim.linkCount[link] - 1) / storage);
  return sim.linkVf[link] * weatherFactor(sim) * Math.max(0.15, 1 - 0.85 * k);
}

function processEntering(sim: Simulation): void {
  if (sim.entering.length === 0) return;
  const remain: number[] = [];
  for (const id of sim.entering) {
    const v = sim.vehicles.get(id);
    if (!v) continue;
    const a = v.route[0];
    const b = v.route[1];
    const link = sim.grid.linkId(a, b);
    if (sim.grid.closures[b] > 0) {
      sim.rerouteRequests.add(v.id);
      v.waitTicks++;
      remain.push(id);
      continue;
    }
    if (sim.linkCount[link] + weightOf(v) <= sim.linkStorage[link] && takeNodeCapacity(sim, a)) {
      v.ri = 0;
      v.state = VState.Moving;
      enterLink(sim, v, link, 0);
      v.movedTick = sim.tick;
      updateVehicleGeometry(sim, v);
      v.px = v.x;
      v.py = v.y;
    } else {
      v.waitTicks++;
      remain.push(id);
    }
  }
  sim.entering = remain;
}

function processLink(sim: Simulation, link: number): void {
  const q = sim.linkQueue[link];
  if (!q || q.length === 0) return;
  const lanes = Math.max(1, sim.linkLanes[link]);
  const vDesired = linkSpeed(sim, link);
  // In-lane spacing so that a full link (storage reached) is evenly packed.
  const spacing = (L * lanes) / Math.max(1, sim.linkStorage[link]);
  const tick = sim.tick;
  let idx = 0;
  while (idx < q.length) {
    const v = sim.vehicles.get(q[idx])!;
    if (v.movedTick !== tick && v.state !== VState.Dwelling) {
      v.movedTick = tick;
      let limit = Infinity;
      let leaderAtSignal = false;
      if (idx >= lanes) {
        const leader = sim.vehicles.get(q[idx - lanes]);
        if (leader) {
          limit = leader.pos - spacing;
          leaderAtSignal = leader.state === VState.Signal;
        }
      }
      const target = Math.min(v.pos + vDesired * DT, limit);
      const newPos = Math.max(v.pos, Math.min(target, L));
      // Speed over the whole tick (including distance carried into the next link).
      v.speed = Math.max(0, target - v.pos) / DT;
      v.carry = idx === 0 && target > L ? Math.min(target - L, L * 0.9) : 0;
      v.pos = newPos;
      // Queued behind a red light is normal signal delay, not congestion.
      v.state = v.speed > 0.5 ? VState.Moving : leaderAtSignal ? VState.Signal : VState.Blocked;
    }
    if (idx === 0 && v.pos >= L - 0.01 && tryAdvance(sim, v, link)) continue;
    idx++;
  }
}

function blocked(sim: Simulation, v: Vehicle, reroute: boolean): false {
  v.state = VState.Blocked;
  v.speed = 0;
  v.waitTicks++;
  v.blockedTicks++;
  if (v.kind === VehicleKind.Car && (reroute || (v.blockedTicks % 36 === 0 && v.reroutes < 3))) {
    sim.rerouteRequests.add(v.id);
  }
  return false;
}

/** Try to move the head vehicle of `link` onto its next link. Returns true if it left `link`. */
function tryAdvance(sim: Simulation, v: Vehicle, link: number): boolean {
  const route = v.route;
  const node = route[v.ri + 1];
  let nextRi = v.ri + 1;

  if (v.kind === VehicleKind.Bus) {
    const r = sim.routes.get(v.routeId);
    if (v.state === VState.Dwelling) {
      if (sim.tick < v.dwellUntil) return false;
      v.state = VState.Moving;
    } else if (r && v.servedIndex !== v.ri + 1) {
      const si = stopIndexAtPathIndex(r, v.ri + 1);
      if (si >= 0) {
        v.servedIndex = v.ri + 1;
        v.state = VState.Dwelling;
        v.speed = 0;
        busArrivesAtStop(sim, v, r, r.stopIds[si]);
        return false;
      }
    }
    if (v.ri + 2 >= route.length) nextRi = 0; // loop: last cell == first cell
  } else if (v.ri + 1 >= route.length - 1) {
    // Car reached its destination cell: leave the network and park.
    exitLinkHead(sim, link, v);
    carArrives(sim, v);
    return true;
  }

  const next = route[nextRi + 1];
  if (sim.grid.closures[next] > 0) return blocked(sim, v, true);
  const nextLink = sim.grid.linkId(node, next);
  if (sim.linkStorage[nextLink] === 0 || sim.linkCount[nextLink] + weightOf(v) > sim.linkStorage[nextLink]) {
    return blocked(sim, v, false);
  }
  if (!signalGreen(sim, node, route[v.ri])) {
    v.state = VState.Signal;
    v.speed = 0;
    v.waitTicks++;
    return false; // red light: waiting at the stop line is not "stuck"
  }
  if (!takeNodeCapacity(sim, node)) return blocked(sim, v, false);

  const carry = v.carry;
  exitLinkHead(sim, link, v);
  v.ri = nextRi;
  enterLink(sim, v, nextLink, carry);
  v.blockedTicks = 0;
  v.state = VState.Moving;
  return true;
}

function carArrives(sim: Simulation, v: Vehicle): void {
  sim.vehicles.delete(v.id);
  sim.rerouteRequests.delete(v.id);
  const c = sim.citizens.get(v.citizenId);
  if (!c) return;
  c.vehicleId = -1;
  sim.arrivals.push({ citizenId: c.id, building: v.destBuilding, cell: v.destCell, mode: Mode.Car });
}

/** Emergency vehicles drive with sirens: free speed * 1.25, not bound by queues or node capacity. */
function moveEmergency(sim: Simulation): void {
  for (let i = sim.emergency.length - 1; i >= 0; i--) {
    const v = sim.vehicles.get(sim.emergency[i]);
    if (!v) {
      sim.emergency.splice(i, 1);
      continue;
    }
    if (v.state === VState.OnScene) continue;
    if (v.route.length < 2) {
      finishEmergencyLeg(sim, v, i);
      continue;
    }
    const link = sim.grid.linkId(v.route[v.ri], v.route[v.ri + 1]);
    v.speed = sim.linkVf[link] * 1.25 * weatherFactor(sim);
    v.pos += v.speed * DT;
    v.state = VState.Moving;
    while (v.pos >= L) {
      if (v.ri + 1 >= v.route.length - 1) {
        v.pos = L;
        finishEmergencyLeg(sim, v, i);
        break;
      }
      v.pos -= L;
      v.ri++;
    }
  }
}

function finishEmergencyLeg(sim: Simulation, v: Vehicle, index: number): void {
  if (v.returning) {
    sim.vehicles.delete(v.id);
    sim.emergency.splice(index, 1);
    return;
  }
  v.state = VState.OnScene;
  v.speed = 0;
  onResponderArrived(sim, v);
}

function moveWalkers(sim: Simulation): void {
  if (sim.walkers.size === 0) return;
  const done: number[] = [];
  for (const w of sim.walkers.values()) {
    w.pos += w.speed * DT;
    if (w.path.length < 2) {
      if (w.pos >= L * 0.5) done.push(w.id);
      continue;
    }
    while (w.pos >= L && w.i < w.path.length - 1) {
      w.pos -= L;
      w.i++;
    }
    if (w.i >= w.path.length - 1) done.push(w.id);
  }
  for (const id of done) {
    const w = sim.walkers.get(id)!;
    sim.walkers.delete(id);
    const c = sim.citizens.get(w.citizenId);
    if (!c) continue;
    c.walkerId = -1;
    if (w.stage === WalkStage.ToStop) {
      walkerReachedStop(sim, c, w.destCell);
    } else {
      sim.arrivals.push({ citizenId: c.id, building: w.destBuilding, cell: w.destCell, mode: c.mode });
    }
  }
}

/**
 * Every cost epoch, freeze a routing-cost snapshot from observed travel times
 * plus a penalty for current queue occupancy. Freezing makes A* a pure
 * function between epochs, so path caching is safe and runs are reproducible.
 */
export function refreshCostSnapshot(sim: Simulation): void {
  const g = sim.ensureGraph();
  for (let e = 0; e < g.edgeCount; e++) {
    const link = g.edgeLink[e];
    const free = freeFlowSeconds(sim, link);
    if (!isFinite(free)) continue;
    if (sim.linkCount[link] === 0) sim.linkTT[link] += (free - sim.linkTT[link]) * 0.3;
    const occ = sim.linkCount[link] / Math.max(1, sim.linkStorage[link]);
    sim.linkCost[link] = Math.max(free, sim.linkTT[link]) * (1 + 0.5 * occ * occ);
  }
  sim.routingVersion++;
}
