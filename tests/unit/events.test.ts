import { describe, expect, it } from 'vitest';
import { triggerIncident, resolveIncident } from '../../src/engine/systems/incidents';
import { updateEnergy } from '../../src/engine/systems/services';
import { isOperational } from '../../src/engine/agents/presence';
import { createRoute, addStop } from '../../src/engine/core/edits';
import { VehicleKind } from '../../src/engine/core/types';
import { TICKS_PER_HOUR } from '../../src/engine/core/constants';
import { employ, makeSim, resident, road, smallTown } from './helpers';

describe('events and their consequences', () => {
  it('road accident blocks the cell, dispatches emergency services and clears afterwards', () => {
    const t = smallTown(1, 10);
    employ(t.sim, resident(t.sim, t.home), t.police);
    const cell = t.sim.grid.idx(12, 10);
    const r = triggerIncident(t.sim, 'accident', { cell });
    expect(r.ok).toBe(true);
    expect(t.sim.grid.closures[cell]).toBe(1);
    const inc = t.sim.incidents.get(r.incidentId!)!;
    const responder = t.sim.vehicles.get(inc.responderId)!;
    expect(responder.kind).toBe(VehicleKind.Emergency);
    for (let i = 0; i < 2 * TICKS_PER_HOUR && inc.state === 'active'; i++) t.sim.step();
    expect(inc.state).toBe('resolved');
    expect(inc.responderArrivedTick).toBeGreaterThan(inc.startTick);
    expect(t.sim.grid.closures[cell]).toBe(0);
    expect(t.sim.economy.today.emergency + t.sim.economy.yesterday.emergency).toBeGreaterThan(0);
  });

  it('accidents without reachable emergency services take hours to clear', () => {
    const t = smallTown(1, 10);
    const r = triggerIncident(t.sim, 'accident', { cell: t.sim.grid.idx(12, 10) });
    const inc = t.sim.incidents.get(r.incidentId!)!;
    expect(inc.responderId).toBe(-1);
    expect(inc.endTick - inc.startTick).toBe(3 * TICKS_PER_HOUR);
  });

  it('road closure stays until reopened and rejects duplicates', () => {
    const t = smallTown(1, 10);
    const cell = t.sim.grid.idx(20, 10);
    const r = triggerIncident(t.sim, 'closure', { cell, manual: true });
    expect(t.sim.grid.closures[cell]).toBe(1);
    expect(triggerIncident(t.sim, 'closure', { cell }).ok).toBe(false);
    t.sim.stepMany(TICKS_PER_HOUR);
    expect(t.sim.grid.closures[cell]).toBe(1);
    expect(resolveIncident(t.sim, r.incidentId!)).toBe(true);
    expect(t.sim.grid.closures[cell]).toBe(0);
  });

  it('construction halves link capacity and speed on part of a segment', () => {
    const t = smallTown(1, 10);
    const a = t.sim.grid.idx(20, 10);
    const b = t.sim.grid.idx(21, 10);
    const link = t.sim.grid.linkId(a, b);
    const vf = t.sim.linkVf[link];
    const storage = t.sim.linkStorage[link];
    triggerIncident(t.sim, 'construction', { cell: a });
    expect(t.sim.linkVf[link]).toBeCloseTo(vf / 2, 6);
    expect(t.sim.linkStorage[link]).toBeLessThan(storage);
  });

  it('heatwave raises energy consumption', () => {
    const t = smallTown(1, 19);
    for (let i = 0; i < 20; i++) employ(t.sim, resident(t.sim, t.home2), t.office);
    updateEnergy(t.sim);
    const before = t.sim.metrics.live.energyMW;
    triggerIncident(t.sim, 'heatwave');
    updateEnergy(t.sim);
    expect(t.sim.metrics.live.energyMW).toBeGreaterThan(before);
  });

  it('power outage disables buildings and cuts their energy use', () => {
    const t = smallTown(1, 11);
    employ(t.sim, resident(t.sim, t.home2), t.office);
    const office = t.sim.buildings.get(t.office)!;
    const r = triggerIncident(t.sim, 'outage', { cell: t.sim.grid.idx(18, 8) });
    expect(office.outage).toBe(1);
    expect(isOperational(office)).toBe(false);
    updateEnergy(t.sim);
    expect(office.energyKw).toBe(0);
    resolveIncident(t.sim, r.incidentId!);
    expect(office.outage).toBe(0);
    expect(isOperational(office)).toBe(true);
  });

  it('business closure lays off staff and the business reopens when the event ends', () => {
    const t = smallTown(1, 10);
    const w = resident(t.sim, t.home2);
    employ(t.sim, w, t.shop);
    const r = triggerIncident(t.sim, 'businessClosure', { buildingId: t.shop });
    expect(t.sim.buildings.get(t.shop)!.closed).toBe(true);
    expect(w.jobId).toBe(-1);
    resolveIncident(t.sim, r.incidentId!);
    expect(t.sim.buildings.get(t.shop)!.closed).toBe(false);
  });

  it('transit disruption removes the buses of a route until it ends', () => {
    const sim = makeSim(30, 8, 1, 10);
    road(sim, 0, 4, 29, 4);
    const s1 = addStop(sim, sim.grid.idx(2, 4), { free: true }).created![0];
    const s2 = addStop(sim, sim.grid.idx(27, 4), { free: true }).created![0];
    const route = createRoute(sim, [s1, s2], 2, { free: true }).created![0];
    const r = sim.routes.get(route)!;
    expect(r.busIds).toHaveLength(2);
    const inc = triggerIncident(sim, 'transitDisruption', { routeId: route });
    expect(r.busIds).toHaveLength(0);
    expect(r.suspended).toBe(1);
    resolveIncident(sim, inc.incidentId!);
    expect(r.busIds).toHaveLength(2);
  });

  it('disease outbreak infects an initial share of the population', () => {
    const t = smallTown(1, 10);
    for (let i = 0; i < 30; i++) resident(t.sim, t.home2);
    triggerIncident(t.sim, 'outbreak');
    const infected = [...t.sim.citizens.values()].filter((c) => c.infection === 1).length;
    expect(infected).toBeGreaterThanOrEqual(3);
  });
});
