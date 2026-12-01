import { CATEGORY_INDEX, type Simulation } from '../core/simulation';
import { Activity, AgeGroup, type Building, type Citizen } from '../core/types';
import { CATALOG, type BuildingCategory } from '../world/catalog';
import { removeVehicle } from '../systems/vehicles';
import { isCovered } from './wellbeing';
import { createCitizen } from './factory';
import { presenceDelta } from './presence';

const JOB_CATEGORIES: BuildingCategory[] = ['commercial', 'office', 'industrial', 'school', 'hospital', 'police', 'fire', 'recreation'];

function remove(list: number[], id: number): void {
  const i = list.indexOf(id);
  if (i >= 0) list.splice(i, 1);
}

/** Remove a citizen from the city and from every structure that references it. */
export function removeCitizen(sim: Simulation, c: Citizen, reason: string): void {
  presenceDelta(sim, c, -1);
  const home = sim.buildings.get(c.homeId);
  if (home) remove(home.residents, c.id);
  const job = sim.buildings.get(c.jobId);
  if (job) remove(job.employees, c.id);
  const school = sim.buildings.get(c.schoolId);
  if (school) remove(school.students, c.id);
  if (c.vehicleId >= 0) {
    const v = sim.vehicles.get(c.vehicleId);
    if (v) removeVehicle(sim, v);
  }
  if (c.walkerId >= 0) sim.walkers.delete(c.walkerId);
  if (c.activity === Activity.WaitingBus) for (const s of sim.stops.values()) remove(s.waiting, c.id);
  if (c.busRoute >= 0) {
    const r = sim.routes.get(c.busRoute);
    if (r) for (const id of r.busIds) {
      const bus = sim.vehicles.get(id);
      if (bus) remove(bus.passengers, c.id);
    }
  }
  sim.removeCitizenFromIndex(c);
  sim.counters.departuresEmigrated += reason === 'emigrated' ? 1 : 0;
}

/** Job matching: logit choice among nearby workplaces with vacancies the citizen qualifies for. */
export function findJob(sim: Simulation, c: Citizen): boolean {
  const home = sim.buildings.get(c.homeId);
  if (!home || home.accessCell < 0 || c.age !== AgeGroup.Adult) return false;
  sim.ensureSpatial();
  const comp = sim.graph.componentOfCell[home.accessCell];
  if (comp < 0) return false;
  const hx = home.x;
  const hy = home.y;
  const cands: Building[] = [];
  for (const cat of JOB_CATEGORIES) {
    const ids = sim.spatial.nearest(CATEGORY_INDEX[cat], hx, hy, 10, (id) => {
      const b = sim.buildings.get(id)!;
      const def = CATALOG[b.kind];
      return (
        !b.closed &&
        b.accessCell >= 0 &&
        sim.graph.componentOfCell[b.accessCell] === comp &&
        b.employees.length < def.jobs &&
        def.minEducation <= c.education
      );
    });
    for (const id of ids) cands.push(sim.buildings.get(id)!);
  }
  if (cands.length === 0) return false;
  const utils = cands.map((b) => {
    const def = CATALOG[b.kind];
    return def.jobTier * 1.2 - 0.025 * sim.grid.manhattan(home.accessCell, b.accessCell);
  });
  let max = -Infinity;
  for (const u of utils) max = Math.max(max, u);
  const i = sim.rng.weightedIndex(utils.map((u) => Math.exp(u - max)));
  const job = cands[i];
  c.jobId = job.id;
  job.employees.push(c.id);
  return true;
}

export function assignSchool(sim: Simulation, c: Citizen): boolean {
  const home = sim.buildings.get(c.homeId);
  if (!home || home.accessCell < 0) return false;
  sim.ensureSpatial();
  const comp = sim.graph.componentOfCell[home.accessCell];
  const ids = sim.spatial.nearest(CATEGORY_INDEX.school, home.x, home.y, 1, (id) => {
    const b = sim.buildings.get(id)!;
    return b.accessCell >= 0 && sim.graph.componentOfCell[b.accessCell] === comp && b.students.length < CATALOG[b.kind].students;
  });
  if (ids.length === 0) return false;
  const school = sim.buildings.get(ids[0])!;
  c.schoolId = school.id;
  school.students.push(c.id);
  return true;
}

/** Residential buildings with free capacity, plus a weight reflecting attractiveness. */
export function vacancies(sim: Simulation): { list: Building[]; weights: number[]; total: number } {
  const list: Building[] = [];
  const weights: number[] = [];
  let total = 0;
  for (const b of sim.buildings.values()) {
    const def = CATALOG[b.kind];
    if (def.category !== 'residential' || b.accessCell < 0 || b.outage > 0) continue;
    const free = def.residents - b.residents.length;
    if (free <= 0) continue;
    let attract = def.comfort;
    if (isCovered(sim, 'hospital', b.accessCell)) attract += 0.2;
    if (isCovered(sim, 'school', b.accessCell)) attract += 0.15;
    if (isCovered(sim, 'park', b.accessCell)) attract += 0.15;
    list.push(b);
    weights.push(free * attract);
    total += free;
  }
  return { list, weights, total };
}

/** Create a new resident in a weighted-random vacant home. Returns null if none is available. */
export function immigrate(sim: Simulation, vac = vacancies(sim)): Citizen | null {
  if (vac.list.length === 0) return null;
  const i = sim.rng.weightedIndex(vac.weights);
  if (i < 0) return null;
  const home = vac.list[i];
  const c = createCitizen(sim, home.id);
  home.residents.push(c.id);
  sim.addCitizenToIndex(c);
  sim.counters.arrivalsImmigrated++;
  const def = CATALOG[home.kind];
  const free = def.residents - home.residents.length;
  if (free <= 0) {
    vac.list.splice(i, 1);
    vac.weights.splice(i, 1);
  } else vac.weights[i] = free * def.comfort;
  vac.total--;
  if (c.age === AgeGroup.Child) assignSchool(sim, c);
  else if (c.age === AgeGroup.Adult) findJob(sim, c);
  return c;
}

/** Lay off all employees of a building (business closure / demolition). */
export function layoff(sim: Simulation, b: Building): number {
  const n = b.employees.length;
  for (const id of b.employees) {
    const c = sim.citizens.get(id);
    if (c && c.jobId === b.id) c.jobId = -1;
  }
  b.employees = [];
  return n;
}
