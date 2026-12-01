import { hourOf, isWeekend } from '../core/clock';
import { BUS_CRUISE_SPEED, CELL_METERS, WALK_SPEED } from '../core/constants';
import { CATEGORY_INDEX, type Simulation } from '../core/simulation';
import { AgeGroup, Mode, Purpose, type Building, type Citizen } from '../core/types';
import { CATALOG, isOpenAt, type BuildingCategory } from '../world/catalog';
import { isOperational } from './presence';

/**
 * Discrete choice models (multinomial logit), the standard tool of transport
 * demand modelling: each alternative j gets a utility U_j and is chosen with
 * probability P(j) = exp(U_j) / Σ_k exp(U_k). Sampling uses the seeded RNG,
 * so choices are random but reproducible.
 */
function logitPick(sim: Simulation, utilities: number[]): number {
  if (utilities.length === 0) return -1;
  let max = -Infinity;
  for (const u of utilities) if (u > max) max = u;
  const w = utilities.map((u) => Math.exp(u - max));
  return sim.rng.weightedIndex(w);
}

const PURPOSE_QUERIES: Partial<Record<Purpose, Array<[BuildingCategory, number]>>> = {
  [Purpose.Shop]: [['commercial', 8]],
  [Purpose.Eat]: [['commercial', 8]],
  [Purpose.Leisure]: [
    ['park', 5],
    ['recreation', 3],
    ['commercial', 4],
  ],
  [Purpose.Health]: [['hospital', 4]],
};

export function carAvailable(c: Citizen, originBuilding: number): boolean {
  return c.age !== AgeGroup.Child && c.hasCar && c.carAt === originBuilding;
}

/** Candidate buildings for a purpose: reachable, open, operating, nearest first. */
export function destinationCandidates(sim: Simulation, purpose: Purpose, originCell: number): Building[] {
  const queries = PURPOSE_QUERIES[purpose];
  if (!queries || originCell < 0) return [];
  sim.ensureSpatial();
  const comp = sim.graph.componentOfCell[originCell];
  if (comp < 0) return [];
  const hour = hourOf(sim.tick);
  const weekend = isWeekend(sim.tick);
  const ox = sim.grid.cx(originCell);
  const oy = sim.grid.cy(originCell);
  const out: Building[] = [];
  for (const [cat, k] of queries) {
    const ids = sim.spatial.nearest(CATEGORY_INDEX[cat], ox, oy, k, (id) => {
      const b = sim.buildings.get(id);
      if (!b || b.accessCell < 0 || sim.graph.componentOfCell[b.accessCell] !== comp) return false;
      if (!isOperational(b)) return false;
      const def = CATALOG[b.kind];
      if (purpose === Purpose.Leisure && b.kind === 'shop') return false;
      return isOpenAt(def, hour, weekend);
    });
    for (const id of ids) out.push(sim.buildings.get(id)!);
  }
  return out;
}

export function destinationUtility(sim: Simulation, c: Citizen, b: Building, purpose: Purpose, originCell: number, car: boolean): number {
  const def = CATALOG[b.kind];
  const dist = sim.grid.manhattan(originCell, b.accessCell);
  const minPerCell = car ? 0.17 : c.age === AgeGroup.Child ? 1.4 : 1.2;
  const travelMin = dist * minPerCell + (car ? 2 : 0);
  let u = Math.log(def.attractiveness) - 0.09 * travelMin;
  const cap = purpose === Purpose.Health ? def.beds : def.visitors;
  const crowd = b.visitors / Math.max(1, cap);
  if (crowd > 0.85) u -= (crowd - 0.85) * 20;
  if (purpose === Purpose.Leisure && def.category === 'park' && sim.weather.rain > 0) u -= 1.5;
  if (purpose === Purpose.Leisure && def.fee > c.money) u -= 5;
  return u;
}

/** Pick a destination building for a flexible purpose (shopping, meal, leisure, healthcare). */
export function chooseDestination(sim: Simulation, c: Citizen, purpose: Purpose): number {
  const origin = sim.buildings.get(c.location);
  if (!origin || origin.accessCell < 0) return -1;
  const candidates = destinationCandidates(sim, purpose, origin.accessCell);
  if (candidates.length === 0) return -1;
  const car = carAvailable(c, origin.id);
  const utils = candidates.map((b) => destinationUtility(sim, c, b, purpose, origin.accessCell, car));
  const i = logitPick(sim, utils);
  return i >= 0 ? candidates[i].id : -1;
}

export interface ModePlan {
  mode: Mode;
  routeId: number;
  boardStop: number;
  alightStop: number;
  /** Estimated door-to-door minutes for each mode considered (for the inspector). */
  estimates: { car: number; bus: number; walk: number };
}

interface BusOption {
  routeId: number;
  boardStop: number;
  alightStop: number;
  minutes: number;
}

const MAX_WALK_TO_STOP = 8; // cells

/** Best single-route bus option (no transfers) between two road cells. */
export function bestBusOption(sim: Simulation, from: number, to: number): BusOption | null {
  let best: BusOption | null = null;
  for (const r of sim.routes.values()) {
    if (!r.valid || r.suspended > 0 || r.busIds.length === 0) continue;
    let bo = -1;
    let bd = Infinity;
    let ao = -1;
    let ad = Infinity;
    for (let i = 0; i < r.stopIds.length; i++) {
      const s = sim.stops.get(r.stopIds[i]);
      if (!s) continue;
      const d1 = sim.grid.manhattan(from, s.cell);
      if (d1 < bd) {
        bd = d1;
        bo = i;
      }
      const d2 = sim.grid.manhattan(to, s.cell);
      if (d2 < ad) {
        ad = d2;
        ao = i;
      }
    }
    if (bo < 0 || ao < 0 || bo === ao || bd > MAX_WALK_TO_STOP || ad > MAX_WALK_TO_STOP) continue;
    const loopLen = r.path.length - 1;
    const rideCells = (r.stopPathIndex[ao] - r.stopPathIndex[bo] + loopLen) % loopLen;
    const stopsBetween = (ao - bo + r.stopIds.length) % r.stopIds.length;
    const walkMin = ((bd + ad) * 1.2 * CELL_METERS) / WALK_SPEED / 60;
    const headwayMin = r.cycleSeconds / Math.max(1, r.busIds.length) / 60;
    const rideMin = (rideCells * CELL_METERS) / (BUS_CRUISE_SPEED * 0.85) / 60 + stopsBetween * 0.5;
    const minutes = walkMin + headwayMin / 2 + rideMin;
    if (!best || minutes < best.minutes) {
      best = { routeId: r.id, boardStop: r.stopIds[bo], alightStop: r.stopIds[ao], minutes };
    }
  }
  return best;
}

/**
 * Mode choice between car, bus and walking using estimated generalised cost:
 * time (minutes) plus a fare penalty and mode-specific constants. Cars are
 * only available to adults who own one and whose car is parked at the origin.
 */
export function chooseMode(sim: Simulation, c: Citizen, originBuilding: number, from: number, to: number): ModePlan {
  const dist = sim.grid.manhattan(from, to);
  const walkMin = (dist * 1.25 * CELL_METERS) / (WALK_SPEED * (c.age === AgeGroup.Adult ? 1 : 0.85)) / 60;
  const congestion = sim.metrics.live.congestion;
  const carMin = (dist * 1.3 * CELL_METERS) / (11 * (1 - 0.6 * congestion)) / 60 + 1.5;
  const fare = c.age === AgeGroup.Child ? 0 : sim.policy.busFare;
  const bus = bestBusOption(sim, from, to);
  const busOk = bus !== null && c.money >= fare;

  const modes: Mode[] = [Mode.Walk];
  const utils: number[] = [-0.1 * walkMin - (walkMin > 15 ? 0.15 * (walkMin - 15) : 0)];
  if (carAvailable(c, originBuilding)) {
    modes.push(Mode.Car);
    utils.push(0.6 - 0.1 * carMin);
  }
  if (busOk) {
    modes.push(Mode.Bus);
    utils.push(-0.1 * bus!.minutes - 0.12 * fare - 0.2);
  }
  const i = logitPick(sim, utils);
  const mode = modes[Math.max(0, i)];
  return {
    mode,
    routeId: mode === Mode.Bus ? bus!.routeId : -1,
    boardStop: mode === Mode.Bus ? bus!.boardStop : -1,
    alightStop: mode === Mode.Bus ? bus!.alightStop : -1,
    estimates: { car: carAvailable(c, originBuilding) ? carMin : NaN, bus: bus ? bus.minutes : NaN, walk: walkMin },
  };
}
