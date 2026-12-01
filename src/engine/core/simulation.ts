import { CATALOG, CATEGORIES, type BuildingCategory } from '../world/catalog';
import { Grid } from '../world/grid';
import { buildRoadGraph, type RoadGraph } from '../world/roadGraph';
import { SpatialIndex } from '../world/spatialIndex';
import { PathFinder } from '../pathfinding/astar';
import { PathCache } from '../pathfinding/pathCache';
import { EventBus } from './eventBus';
import { Profiler } from './profiler';
import { Rng } from './rng';
import { TICKS_PER_HOUR } from './constants';
import {
  LEDGER_KEYS,
  type Building,
  type BusRoute,
  type BusStop,
  type Citizen,
  type Economy,
  type Incident,
  type Ledger,
  type LedgerKey,
  type LogEntry,
  type Policy,
  type Settings,
  type SimConfig,
  type TripRecord,
  type Vehicle,
  type Walker,
  INCOME_KEYS,
} from './types';
import { refreshAllLinks } from './network';
import type { MetricsState } from '../metrics/metricsTypes';
import { createMetricsState } from '../metrics/metricsTypes';
import { createSystems, type System } from '../systems';
import type { PathRequest, Arrival } from '../systems/queues';

export interface SimEvents extends Record<string, unknown> {
  log: LogEntry;
  incidentStarted: Incident;
  incidentEnded: Incident;
  networkChanged: { cells: number[] };
  buildingsChanged: { ids: number[] };
  tripCompleted: TripRecord & { citizenId: number };
}

export type ServiceKey = 'hospital' | 'school' | 'police' | 'fire' | 'park' | 'recreation';
export const SERVICE_KEYS: ServiceKey[] = ['hospital', 'school', 'police', 'fire', 'park', 'recreation'];

export const CATEGORY_INDEX: Record<BuildingCategory, number> = Object.fromEntries(
  CATEGORIES.map((c, i) => [c, i]),
) as Record<BuildingCategory, number>;

export const BUCKETS = 12;
const INCOME_SET = new Set<LedgerKey>(INCOME_KEYS);

export function emptyLedger(): Ledger {
  return Object.fromEntries(LEDGER_KEYS.map((k) => [k, 0])) as Ledger;
}

export function defaultPolicy(): Policy {
  return { incomeTax: 0.08, salesTax: 0.07, propertyTax: 0.12, businessTax: 0.06, busFare: 2 };
}

/**
 * The simulation world + the ordered list of systems that evolve it.
 *
 * State lives in plain data structures on this object; behaviour lives in
 * stateless system modules (src/engine/systems). The class has no dependency
 * on React, PixiJS or the DOM, so it runs unchanged in the browser main thread,
 * a Web Worker (scenario comparisons) and Node (tests, benchmarks).
 */
export class Simulation {
  name: string;
  readonly seed: number;
  tick = 0;
  readonly rng: Rng;
  readonly events = new EventBus<SimEvents>();
  readonly profiler = new Profiler();
  readonly grid: Grid;

  readonly buildings = new Map<number, Building>();
  readonly citizens = new Map<number, Citizen>();
  readonly buckets: Citizen[][] = Array.from({ length: BUCKETS }, () => []);
  readonly vehicles = new Map<number, Vehicle>();
  /** Vehicle ids waiting to enter their first link, FIFO. */
  entering: number[] = [];
  /** Emergency vehicle ids (they bypass link queues). */
  emergency: number[] = [];
  readonly walkers = new Map<number, Walker>();
  readonly stops = new Map<number, BusStop>();
  readonly routes = new Map<number, BusRoute>();
  readonly incidents = new Map<number, Incident>();

  economy: Economy;
  policy: Policy;
  settings: Settings;
  readonly pollution: Float32Array;
  weather = { rain: 0, heat: 0 };

  nextId = { building: 1, citizen: 1, vehicle: 1, walker: 1, stop: 1, route: 1, incident: 1 };
  seqCounter = 0;

  // ---- traffic link state, indexed by linkId = cell * 4 + dir ----
  readonly linkCount: Uint16Array;
  readonly linkQueue: Array<number[] | undefined>;
  readonly linkVf: Float32Array;
  readonly linkStorage: Uint16Array;
  readonly linkLanes: Uint8Array;
  readonly linkTT: Float32Array; // observed travel time EMA (s)
  readonly linkCost: Float32Array; // routing cost snapshot (s)
  readonly linkExits: Uint16Array; // vehicles that left the link this hour
  readonly linkExitsLastHour: Uint16Array;
  readonly activeLinks = new Set<number>();
  readonly nodeCapTick: Int32Array;
  readonly nodeCapLeft: Float32Array;
  totalStorage = 0;

  // ---- derived caches (rebuilt from state; never serialized) ----
  graph: RoadGraph;
  graphDirty = true;
  graphVersion = 0;
  routingVersion = 0;
  readonly pathfinder = new PathFinder();
  readonly pathCache = new PathCache(6000);
  readonly spatial: SpatialIndex;
  spatialDirty = true;
  readonly coverage: Record<ServiceKey, Uint16Array>;
  coverageDirty = true;
  transitDirty = true;

  // ---- inter-system queues ----
  tripRequests: number[] = [];
  pathRequests: PathRequest[] = [];
  rerouteRequests = new Set<number>();
  arrivals: Arrival[] = [];

  metrics: MetricsState;
  log: LogEntry[] = [];
  readonly systems: System[];

  counters = {
    tripsStarted: 0,
    tripsCompleted: 0,
    tripsFailed: 0,
    tripsAborted: 0,
    reroutes: 0,
    pathCalls: 0,
    pathFailures: 0,
    arrivalsImmigrated: 0,
    departuresEmigrated: 0,
  };

  constructor(config: SimConfig) {
    this.name = config.name ?? 'Untitled city';
    this.seed = config.seed >>> 0;
    this.rng = new Rng(this.seed);
    this.grid = new Grid(config.width, config.height);
    const links = this.grid.size * 4;
    this.linkCount = new Uint16Array(links);
    this.linkQueue = new Array(links);
    this.linkVf = new Float32Array(links);
    this.linkStorage = new Uint16Array(links);
    this.linkLanes = new Uint8Array(links);
    this.linkTT = new Float32Array(links);
    this.linkCost = new Float32Array(links);
    this.linkExits = new Uint16Array(links);
    this.linkExitsLastHour = new Uint16Array(links);
    this.nodeCapTick = new Int32Array(this.grid.size).fill(-1);
    this.nodeCapLeft = new Float32Array(this.grid.size);
    this.pollution = new Float32Array(this.grid.size);
    this.spatial = new SpatialIndex(config.width, config.height, CATEGORIES.length, 8);
    this.coverage = {
      hospital: new Uint16Array(this.grid.size).fill(65535),
      school: new Uint16Array(this.grid.size).fill(65535),
      police: new Uint16Array(this.grid.size).fill(65535),
      fire: new Uint16Array(this.grid.size).fill(65535),
      park: new Uint16Array(this.grid.size).fill(65535),
      recreation: new Uint16Array(this.grid.size).fill(65535),
    };
    this.economy = {
      balance: 300_000,
      today: emptyLedger(),
      yesterday: emptyLedger(),
      cumIncome: 0,
      cumExpenses: 0,
      cumRing: [],
      history: [],
      energyMWhToday: 0,
      energyMWhYesterday: 0,
    };
    this.policy = defaultPolicy();
    this.settings = {
      maxPopulation: config.maxPopulation ?? 4000,
      randomEvents: config.randomEvents ?? true,
      immigration: true,
    };
    this.metrics = createMetricsState();
    this.tick = Math.round((config.startHour ?? 5.5) * TICKS_PER_HOUR);
    this.graph = buildRoadGraph(this.grid, 0);
    this.systems = createSystems();
  }

  /** Advance the world by exactly one fixed timestep. */
  step(): void {
    const p = this.profiler;
    const t0 = p.now();
    this.ensureGraph();
    for (const sys of this.systems) {
      const s = p.now();
      sys.update(this);
      p.record(sys.name, p.now() - s);
    }
    p.recordTick(p.now() - t0);
  }

  stepMany(n: number): void {
    for (let i = 0; i < n; i++) this.step();
  }

  /** Rebuild the road graph if roads changed since the last build. */
  ensureGraph(): RoadGraph {
    if (this.graphDirty) {
      this.graph = buildRoadGraph(this.grid, ++this.graphVersion);
      refreshAllLinks(this);
      this.graphDirty = false;
      this.routingVersion++;
    }
    return this.graph;
  }

  ensureSpatial(): void {
    if (!this.spatialDirty) return;
    this.spatial.clear();
    for (const b of this.buildings.values()) {
      const def = CATALOG[b.kind];
      this.spatial.insert(CATEGORY_INDEX[def.category], b.id, b.x + (b.w >> 1), b.y + (b.h >> 1));
    }
    this.spatialDirty = false;
  }

  // ---------------------------------------------------------------- finance
  /** Credit (income keys) or debit (expense keys) the city budget. */
  addCity(key: LedgerKey, amount: number): void {
    if (amount === 0) return;
    this.economy.today[key] += amount;
    if (INCOME_SET.has(key)) {
      this.economy.balance += amount;
      this.economy.cumIncome += amount;
    } else {
      this.economy.balance -= amount;
      this.economy.cumExpenses += amount;
    }
  }

  // ---------------------------------------------------------------- logging
  logEvent(level: LogEntry['level'], message: string): void {
    const entry = { tick: this.tick, level, message };
    this.log.push(entry);
    if (this.log.length > 300) this.log.splice(0, this.log.length - 300);
    this.events.emit('log', entry);
  }

  // ---------------------------------------------------------------- citizens
  addCitizenToIndex(c: Citizen): void {
    this.citizens.set(c.id, c);
    this.buckets[c.id % BUCKETS].push(c);
  }

  removeCitizenFromIndex(c: Citizen): void {
    this.citizens.delete(c.id);
    const b = this.buckets[c.id % BUCKETS];
    const i = b.indexOf(c);
    if (i >= 0) b.splice(i, 1);
  }

  get population(): number {
    return this.citizens.size;
  }
}
