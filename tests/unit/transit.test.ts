import { describe, expect, it } from 'vitest';
import { addStop, createRoute, removeStop } from '../../src/engine/core/edits';
import { Mode } from '../../src/engine/core/types';
import { hourOf } from '../../src/engine/core/clock';
import { build, employ, makeSim, resident, road } from './helpers';

function corridor() {
  const sim = makeSim(40, 10, 1, 5.5);
  road(sim, 0, 5, 39, 5);
  const s1 = addStop(sim, sim.grid.idx(2, 5), { free: true }).created![0];
  const s2 = addStop(sim, sim.grid.idx(36, 5), { free: true }).created![0];
  return { sim, s1, s2 };
}

describe('public transport', () => {
  it('builds a closed loop path through all stops and spawns buses', () => {
    const { sim, s1, s2 } = corridor();
    const r = createRoute(sim, [s1, s2], 3, { free: true });
    expect(r.ok).toBe(true);
    const route = sim.routes.get(r.created![0])!;
    expect(route.valid).toBe(true);
    expect(route.path[0]).toBe(route.path[route.path.length - 1]);
    expect(route.stopPathIndex[0]).toBe(0);
    expect(route.busIds).toHaveLength(3);
    expect(route.lengthM).toBe(2 * 34 * 100);
  });

  it('rejects routes with fewer than two stops', () => {
    const { sim, s1 } = corridor();
    expect(createRoute(sim, [s1, s1], 2, { free: true }).ok).toBe(false);
  });

  it('carries a car-less commuter by bus between distant stops', () => {
    const { sim, s1, s2 } = corridor();
    createRoute(sim, [s1, s2], 3, { free: true });
    const home = build(sim, 'house', 2, 6);
    const office = build(sim, 'office', 35, 6);
    const c = resident(sim, home);
    c.hasCar = false;
    c.carAt = -1;
    employ(sim, c, office);
    while (hourOf(sim.tick) < 11) sim.step();
    expect(c.location).toBe(office);
    expect(c.mode).toBe(Mode.Bus);
    const route = [...sim.routes.values()][0];
    expect(route.ridersToday).toBeGreaterThanOrEqual(1);
    expect(sim.stops.get(s1)!.boardingsToday).toBeGreaterThanOrEqual(1);
  });

  it('invalidates a route when one of its two stops is removed', () => {
    const { sim, s1, s2 } = corridor();
    const id = createRoute(sim, [s1, s2], 2, { free: true }).created![0];
    removeStop(sim, s2);
    sim.step();
    const r = sim.routes.get(id)!;
    expect(r.valid).toBe(false);
    expect(r.busIds).toHaveLength(0);
  });
});
