import { SAVE_FORMAT, SAVE_VERSION } from '../core/constants';
import { Simulation, SERVICE_KEYS, type ServiceKey } from '../core/simulation';
import type {
  Building,
  BusRoute,
  BusStop,
  Citizen,
  Economy,
  Incident,
  LogEntry,
  Policy,
  Settings,
  Vehicle,
  Walker,
} from '../core/types';
import type { RngState } from '../core/rng';
import type { MetricsState } from '../metrics/metricsTypes';
import type { PathRequest } from '../systems/queues';
import { enterLinkForRestore } from './restore';

type Plain<T> = { [K in keyof T]: T[K] extends Int32Array ? number[] : T[K] };

export interface SaveFile {
  format: typeof SAVE_FORMAT;
  version: number;
  name: string;
  savedAt?: string;
  config: { seed: number; width: number; height: number };
  tick: number;
  rng: RngState;
  nextId: Simulation['nextId'];
  seqCounter: number;
  settings: Settings;
  policy: Policy;
  weather: { rain: number; heat: number };
  economy: Economy;
  grid: { roadType: number[]; water: number[]; closures: number[]; restrictions: number[] };
  pollution: number[];
  coverage: Record<ServiceKey, number[]>;
  coverageDirty: boolean;
  transitDirty: boolean;
  links: Array<[link: number, tt: number, cost: number]>;
  nodeCaps: Array<[cell: number, tick: number, left: number]>;
  buildings: Building[];
  citizens: Citizen[];
  vehicles: Array<Plain<Vehicle>>;
  entering: number[];
  emergency: number[];
  walkers: Array<Plain<Walker>>;
  stops: BusStop[];
  routes: Array<Plain<BusRoute>>;
  incidents: Incident[];
  pathRequests: PathRequest[];
  rerouteRequests: number[];
  metrics: MetricsState;
  log: LogEntry[];
  counters: Simulation['counters'];
  /** Opaque UI settings stored alongside the city (overlays, speed, camera...). */
  ui?: Record<string, unknown>;
}

const arr = (a: ArrayLike<number>) => Array.from(a);
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** Serialize the complete simulation state to a JSON-safe object. */
export function serialize(sim: Simulation, ui?: Record<string, unknown>): SaveFile {
  const g = sim.grid;
  const links: SaveFile['links'] = [];
  for (let link = 0; link < sim.linkTT.length; link++) {
    if (sim.linkStorage[link] === 0) continue;
    links.push([link, sim.linkTT[link], sim.linkCost[link]]);
  }
  const nodeCaps: SaveFile['nodeCaps'] = [];
  for (let c = 0; c < g.size; c++) if (sim.nodeCapTick[c] >= 0) nodeCaps.push([c, sim.nodeCapTick[c], sim.nodeCapLeft[c]]);
  const coverage = {} as Record<ServiceKey, number[]>;
  for (const k of SERVICE_KEYS) coverage[k] = arr(sim.coverage[k]);

  return {
    format: SAVE_FORMAT,
    version: SAVE_VERSION,
    name: sim.name,
    config: { seed: sim.seed, width: g.width, height: g.height },
    tick: sim.tick,
    rng: sim.rng.getState(),
    nextId: { ...sim.nextId },
    seqCounter: sim.seqCounter,
    settings: { ...sim.settings },
    policy: { ...sim.policy },
    weather: { ...sim.weather },
    economy: clone(sim.economy),
    grid: { roadType: arr(g.roadType), water: arr(g.water), closures: arr(g.closures), restrictions: arr(g.restrictions) },
    pollution: arr(sim.pollution),
    coverage,
    coverageDirty: sim.coverageDirty,
    transitDirty: sim.transitDirty,
    links,
    nodeCaps,
    buildings: clone([...sim.buildings.values()]),
    citizens: clone([...sim.citizens.values()]),
    vehicles: [...sim.vehicles.values()].map((v) => ({ ...v, route: arr(v.route), passengers: [...v.passengers] })),
    entering: [...sim.entering],
    emergency: [...sim.emergency],
    walkers: [...sim.walkers.values()].map((w) => ({ ...w, path: arr(w.path) })),
    stops: clone([...sim.stops.values()]),
    routes: [...sim.routes.values()].map((r) => ({ ...clone({ ...r, path: [] as number[] }), path: arr(r.path) })),
    incidents: clone([...sim.incidents.values()]),
    pathRequests: clone(sim.pathRequests),
    rerouteRequests: [...sim.rerouteRequests],
    metrics: clone(sim.metrics),
    log: clone(sim.log.slice(-200)),
    counters: { ...sim.counters },
    ui,
  };
}

/** Rebuild a Simulation from a (validated) save. Derived caches are rebuilt. */
export function deserialize(save: SaveFile): Simulation {
  const sim = new Simulation({ seed: save.config.seed, width: save.config.width, height: save.config.height, name: save.name });
  const g = sim.grid;
  sim.tick = save.tick;
  sim.rng.setState(save.rng);
  Object.assign(sim.nextId, save.nextId);
  sim.seqCounter = save.seqCounter;
  sim.settings = { ...sim.settings, ...save.settings };
  sim.policy = { ...sim.policy, ...save.policy };
  sim.weather = { ...save.weather };
  sim.economy = clone(save.economy);
  g.roadType.set(save.grid.roadType);
  g.water.set(save.grid.water);
  g.closures.set(save.grid.closures);
  g.restrictions.set(save.grid.restrictions);
  sim.pollution.set(save.pollution);

  for (const b of save.buildings) {
    const copy = clone(b);
    sim.buildings.set(copy.id, copy);
    for (let y = copy.y; y < copy.y + copy.h; y++) for (let x = copy.x; x < copy.x + copy.w; x++) g.buildingAt[g.idx(x, y)] = copy.id;
  }
  for (const s of save.stops) {
    const copy = clone(s);
    sim.stops.set(copy.id, copy);
    g.stopAt[copy.cell] = copy.id;
  }
  // Road graph & link properties, then restore observed travel times.
  sim.graphDirty = true;
  sim.ensureGraph();
  for (const [link, tt, cost] of save.links) {
    sim.linkTT[link] = tt;
    sim.linkCost[link] = cost;
  }
  for (const [cell, tick, left] of save.nodeCaps) {
    sim.nodeCapTick[cell] = tick;
    sim.nodeCapLeft[cell] = left;
  }
  for (const k of SERVICE_KEYS) if (save.coverage?.[k]) sim.coverage[k].set(save.coverage[k]);
  sim.coverageDirty = save.coverageDirty ?? true;

  for (const r of save.routes) sim.routes.set(r.id, { ...clone(r), path: Int32Array.from(r.path) });
  for (const c of save.citizens) sim.addCitizenToIndex(clone(c));
  for (const v of save.vehicles) {
    sim.vehicles.set(v.id, { ...clone(v), route: Int32Array.from(v.route) } as Vehicle);
  }
  // Rebuild link queues in FIFO (seq) order so traffic resumes identically.
  const onLinks = [...sim.vehicles.values()].filter((v) => v.kind !== 2 && v.state !== 0).sort((a, b) => a.seq - b.seq);
  for (const v of onLinks) enterLinkForRestore(sim, v);
  sim.entering = [...save.entering];
  sim.emergency = [...save.emergency];
  for (const w of save.walkers) sim.walkers.set(w.id, { ...clone(w), path: Int32Array.from(w.path) } as Walker);
  for (const i of save.incidents) sim.incidents.set(i.id, clone(i));
  sim.pathRequests = clone(save.pathRequests ?? []);
  sim.rerouteRequests = new Set(save.rerouteRequests ?? []);
  sim.metrics = clone(save.metrics);
  sim.log = clone(save.log ?? []);
  Object.assign(sim.counters, save.counters ?? {});
  sim.transitDirty = save.transitDirty ?? false;
  sim.spatialDirty = true;
  return sim;
}

/** JSON string <-> Simulation helpers. */
export function toJSON(sim: Simulation, ui?: Record<string, unknown>, pretty = false): string {
  return JSON.stringify(serialize(sim, ui), null, pretty ? 1 : 0);
}
