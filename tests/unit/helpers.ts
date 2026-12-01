import { Simulation } from '../../src/engine/core/simulation';
import { placeBuilding, placeRoad } from '../../src/engine/core/edits';
import { ROAD_AVENUE, ROAD_STREET } from '../../src/engine/core/constants';
import { lCells } from '../../src/engine/world/grid';
import type { BuildingKind } from '../../src/engine/world/catalog';
import { createCitizen } from '../../src/engine/agents/factory';
import { AgeGroup, type Citizen } from '../../src/engine/core/types';

export function makeSim(w = 24, h = 24, seed = 1, startHour = 5.5): Simulation {
  const sim = new Simulation({ seed, width: w, height: h, startHour, randomEvents: false });
  sim.settings.immigration = false;
  sim.economy.balance = 10_000_000;
  return sim;
}

export function road(sim: Simulation, x0: number, y0: number, x1: number, y1: number, avenue = false): number[] {
  const cells = lCells(sim.grid, x0, y0, x1, y1);
  const r = placeRoad(sim, cells, avenue ? ROAD_AVENUE : ROAD_STREET, { free: true });
  if (!r.ok) throw new Error(r.reason);
  sim.ensureGraph();
  return cells;
}

export function build(sim: Simulation, kind: BuildingKind, x: number, y: number): number {
  const r = placeBuilding(sim, kind, x, y, { free: true });
  if (!r.ok) throw new Error(`${kind} at ${x},${y}: ${r.reason}`);
  return r.created![0];
}

export function resident(sim: Simulation, homeId: number, age: AgeGroup = AgeGroup.Adult): Citizen {
  const c = createCitizen(sim, homeId, age);
  sim.buildings.get(homeId)!.residents.push(c.id);
  sim.addCitizenToIndex(c);
  return c;
}

export const cell = (sim: Simulation, x: number, y: number) => sim.grid.idx(x, y);

/**
 * A tiny deterministic town: an avenue (y = 10) crossed by two streets,
 * one house, an office, a shop, a park, a school and a hospital.
 */
export function smallTown(seed = 1, startHour = 5.5) {
  const sim = makeSim(24, 24, seed, startHour);
  road(sim, 0, 10, 23, 10, true);
  road(sim, 6, 0, 6, 23);
  road(sim, 16, 0, 16, 23);
  const home = build(sim, 'house', 2, 11);
  const home2 = build(sim, 'apartment', 3, 11);
  const office = build(sim, 'office', 18, 8);
  const shop = build(sim, 'shop', 12, 11);
  const park = build(sim, 'park', 10, 8);
  const school = build(sim, 'school', 3, 7);
  const hospital = build(sim, 'hospital', 7, 11);
  const police = build(sim, 'police', 17, 11);
  sim.ensureGraph();
  return { sim, home, home2, office, shop, park, school, hospital, police };
}

export function employ(sim: Simulation, c: Citizen, jobId: number): void {
  c.jobId = jobId;
  sim.buildings.get(jobId)!.employees.push(c.id);
}
