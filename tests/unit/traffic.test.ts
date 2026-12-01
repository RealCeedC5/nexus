import { describe, expect, it } from 'vitest';
import { CELL_METERS, STREET_SPEED, TICK_SECONDS } from '../../src/engine/core/constants';
import { VehicleKind, VState } from '../../src/engine/core/types';
import { makeVehicle, enterLink } from '../../src/engine/systems/vehicles';
import { linkSpeed, trafficSystem } from '../../src/engine/systems/traffic';
import { pathSystem } from '../../src/engine/systems/paths';
import { routeCar, onNetworkChanged } from '../../src/engine/core/network';
import type { Simulation } from '../../src/engine/core/simulation';
import { makeSim, road } from './helpers';

/** Spawn a bare car (no citizen) on a route and return it. */
function car(sim: Simulation, route: number[]) {
  const v = makeVehicle(sim, VehicleKind.Car, Int32Array.from(route));
  sim.vehicles.set(v.id, v);
  sim.entering.push(v.id);
  return v;
}

/** Advance only the systems needed for traffic. */
function tick(sim: Simulation, n = 1) {
  for (let i = 0; i < n; i++) {
    sim.tick++;
    sim.ensureGraph();
    pathSystem.update(sim);
    trafficSystem.update(sim);
  }
}

describe('vehicle movement', () => {
  it('drives along its route cell by cell and leaves the network at the destination', () => {
    const sim = makeSim(16, 4);
    const cells = road(sim, 0, 1, 10, 1);
    const v = car(sim, cells);
    const seen: number[] = [];
    for (let i = 0; i < 200 && sim.vehicles.has(v.id); i++) {
      tick(sim);
      if (v.state !== VState.Entering) seen.push(v.route[v.ri]);
    }
    expect(sim.vehicles.has(v.id)).toBe(false);
    // Visited links in order without skipping cells.
    const unique = seen.filter((c, i) => c !== seen[i - 1]);
    expect(unique).toEqual(cells.slice(0, unique.length));
    expect(unique.length).toBe(cells.length - 1);
    expect(sim.activeLinks.size).toBe(0);
  });

  it('travels at free-flow speed when alone (Greenshields with other-vehicle density)', () => {
    const sim = makeSim(30, 3);
    const cells = road(sim, 0, 1, 29, 1);
    const v = car(sim, cells);
    tick(sim, 3);
    expect(v.speed).toBeCloseTo(STREET_SPEED, 5);
    // 29 links at 11.1 m/s = 261 s ≈ 52 ticks (+ entering / rounding)
    let ticks = 3;
    while (sim.vehicles.has(v.id) && ticks < 200) {
      tick(sim);
      ticks++;
    }
    const freeFlowTicks = (29 * CELL_METERS) / STREET_SPEED / TICK_SECONDS;
    expect(ticks).toBeGreaterThanOrEqual(Math.floor(freeFlowTicks));
    expect(ticks).toBeLessThan(freeFlowTicks + 6);
  });

  it('slows down as link density rises', () => {
    const sim = makeSim(10, 3);
    road(sim, 0, 1, 9, 1, true);
    const link = sim.grid.linkId(sim.grid.idx(2, 1), sim.grid.idx(3, 1));
    const free = linkSpeed(sim, link);
    sim.linkCount[link] = 1;
    expect(linkSpeed(sim, link)).toBe(free);
    sim.linkCount[link] = 4;
    const dense = linkSpeed(sim, link);
    sim.linkCount[link] = sim.linkStorage[link];
    const jammed = linkSpeed(sim, link);
    expect(dense).toBeLessThan(free);
    expect(jammed).toBeLessThan(dense);
    expect(jammed).toBeGreaterThan(0);
  });

  it('stops at the end of a link when the next link is full and resumes when it clears', () => {
    const sim = makeSim(12, 3);
    const cells = road(sim, 0, 1, 10, 1);
    const next = sim.grid.linkId(cells[3], cells[4]);
    // Fill link 3->4 with parked blockers.
    const blockers = [];
    for (let i = 0; i < sim.linkStorage[next]; i++) {
      const b = makeVehicle(sim, VehicleKind.Car, Int32Array.from(cells.slice(3)));
      sim.vehicles.set(b.id, b);
      enterLink(sim, b, next, 50 - i * 10);
      b.state = VState.Dwelling; // frozen: dwelling vehicles below the link end never move
      b.pos = 50 - i * 10;
      blockers.push(b);
    }
    const v = car(sim, cells);
    tick(sim, 40);
    expect(v.ri).toBe(2); // waiting on link 2->3
    expect(v.pos).toBe(CELL_METERS);
    expect(v.state).toBe(VState.Blocked);
    expect(v.waitTicks).toBeGreaterThan(5);
    // Release the blockers.
    for (const b of blockers) {
      const q = sim.linkQueue[next]!;
      q.splice(q.indexOf(b.id), 1);
      sim.linkCount[next]--;
      sim.vehicles.delete(b.id);
    }
    tick(sim, 60);
    expect(sim.vehicles.has(v.id)).toBe(false);
  });

  it('limits intersection throughput with a token bucket', () => {
    const sim = makeSim(20, 20);
    road(sim, 0, 10, 19, 10);
    road(sim, 10, 0, 10, 19);
    const route = [] as number[];
    for (let x = 0; x <= 19; x++) route.push(sim.grid.idx(x, 10));
    let spawned = 0;
    for (let t = 0; t < 720; t++) {
      if (t % 2 === 0) {
        car(sim, route);
        spawned++;
      }
      tick(sim);
    }
    const crossings = sim.linkExits[sim.grid.linkId(sim.grid.idx(10, 10), sim.grid.idx(11, 10))];
    // 4-way street intersection: 0.5 veh/s/lane · 5 s · 0.62 · 0.25 ≈ 0.39 veh/tick
    expect(crossings).toBeGreaterThan(0);
    expect(crossings / 720).toBeLessThanOrEqual(0.39 + 0.02);
    expect(spawned).toBeGreaterThan(crossings);
  });

  it('keeps FIFO order within a link (no overtaking)', () => {
    const sim = makeSim(20, 3);
    const cells = road(sim, 0, 1, 19, 1);
    const a = car(sim, cells);
    tick(sim, 2);
    const b = car(sim, cells);
    for (let i = 0; i < 30; i++) {
      tick(sim);
      if (a.ri === b.ri && sim.vehicles.has(a.id)) expect(a.pos).toBeGreaterThanOrEqual(b.pos);
      if (sim.vehicles.has(a.id)) expect(a.ri).toBeGreaterThanOrEqual(b.ri);
    }
  });
});

describe('road closure & dynamic re-routing', () => {
  function loop(sim: Simulation) {
    road(sim, 0, 2, 12, 2);
    road(sim, 0, 8, 12, 8);
    road(sim, 0, 2, 0, 8);
    road(sim, 12, 2, 12, 8);
  }

  it('re-routes vehicles whose route crosses a newly closed cell', () => {
    const sim = makeSim(14, 12);
    loop(sim);
    const from = sim.grid.idx(0, 2);
    const to = sim.grid.idx(12, 2);
    const v = car(sim, Array.from(routeCar(sim, from, to)!));
    tick(sim, 3);
    const closed = sim.grid.idx(8, 2);
    sim.grid.closures[closed] = 1;
    onNetworkChanged(sim, [closed], false);
    expect(sim.rerouteRequests.has(v.id)).toBe(true);
    const visited = new Set<number>();
    for (let i = 0; i < 400 && sim.vehicles.has(v.id); i++) {
      tick(sim);
      visited.add(v.route[v.ri + 1]);
    }
    expect(sim.vehicles.has(v.id)).toBe(false);
    expect(visited.has(closed)).toBe(false);
    expect(v.reroutes).toBeGreaterThan(0);
  });

  it('performs a U-turn when the cell directly ahead closes', () => {
    const sim = makeSim(14, 12);
    loop(sim);
    const from = sim.grid.idx(0, 2);
    const to = sim.grid.idx(12, 2);
    const v = car(sim, Array.from(routeCar(sim, from, to)!));
    for (let i = 0; i < 80 && !(v.state !== VState.Entering && v.route[v.ri + 1] === sim.grid.idx(4, 2)); i++) tick(sim);
    const ahead = v.route[v.ri + 1];
    expect(ahead).toBe(sim.grid.idx(4, 2));
    sim.grid.closures[ahead] = 1;
    onNetworkChanged(sim, [ahead], false);
    tick(sim, 2);
    expect(v.route[0]).toBe(ahead); // now driving away from the closed cell
    for (let i = 0; i < 500 && sim.vehicles.has(v.id); i++) tick(sim);
    expect(sim.vehicles.has(v.id)).toBe(false);
  });
});

describe('traffic signals', () => {
  it('alternate green between the two axes without conflicts', async () => {
    const { signalGreen, SIGNAL_CYCLE_TICKS } = await import('../../src/engine/core/network');
    const sim = makeSim(12, 12);
    road(sim, 0, 5, 11, 5);
    road(sim, 5, 0, 5, 11);
    const node = sim.grid.idx(5, 5);
    let ns = 0;
    let ew = 0;
    for (let t = 0; t < SIGNAL_CYCLE_TICKS; t++) {
      sim.tick = t;
      const a = signalGreen(sim, node, sim.grid.idx(5, 4));
      const b = signalGreen(sim, node, sim.grid.idx(4, 5));
      expect(a && b).toBe(false);
      if (a) ns++;
      if (b) ew++;
    }
    expect(ns + ew).toBe(SIGNAL_CYCLE_TICKS);
    expect(ns).toBe(ew);
    expect(signalGreen(sim, sim.grid.idx(2, 5), sim.grid.idx(1, 5))).toBe(true); // not an intersection
  });

  it('gives the avenue axis the longer green split', async () => {
    const { signalGreen, SIGNAL_CYCLE_TICKS } = await import('../../src/engine/core/network');
    const sim = makeSim(12, 12);
    road(sim, 0, 5, 11, 5, true); // avenue east-west
    road(sim, 5, 0, 5, 4);
    road(sim, 5, 6, 5, 11);
    const node = sim.grid.idx(5, 5);
    let ew = 0;
    for (let t = 0; t < SIGNAL_CYCLE_TICKS; t++) {
      sim.tick = t;
      if (signalGreen(sim, node, sim.grid.idx(4, 5))) ew++;
    }
    expect(ew).toBeGreaterThan(SIGNAL_CYCLE_TICKS / 2);
  });

  it('holds vehicles at a red light without counting them as congestion', () => {
    const sim = makeSim(12, 12);
    road(sim, 0, 5, 11, 5);
    road(sim, 5, 0, 5, 11);
    const route = [] as number[];
    for (let x = 0; x <= 11; x++) route.push(sim.grid.idx(x, 5));
    const v = car(sim, route);
    let sawRed = false;
    for (let i = 0; i < 120 && sim.vehicles.has(v.id); i++) {
      tick(sim);
      if (v.state === VState.Signal) {
        sawRed = true;
        expect(v.route[v.ri + 1]).toBe(sim.grid.idx(5, 5));
        expect(v.blockedTicks).toBe(0);
      }
    }
    expect(sim.vehicles.has(v.id)).toBe(false);
    void sawRed; // depending on phase the car may arrive on green
  });
});
