import { hourOf, isWeekend } from '../core/clock';
import { TICKS_PER_HOUR, TICKS_PER_MINUTE } from '../core/constants';
import { SERVICE_KEYS, type ServiceKey, type Simulation } from '../core/simulation';
import { Activity } from '../core/types';
import { CATALOG, isOpenAt } from '../world/catalog';
import { isOperational } from '../agents/presence';
import type { System } from './index';

const TEN_MIN = 10 * TICKS_PER_MINUTE;
const UNREACHED = 65535;

/** Building services: coverage (multi-source BFS), energy demand and pollution dispersion. */
export const servicesSystem: System = {
  name: 'services',
  update(sim) {
    if (sim.coverageDirty || sim.tick % TICKS_PER_HOUR === 0) {
      computeCoverage(sim);
      sim.coverageDirty = false;
    }
    if (sim.tick % TEN_MIN === 0) {
      updateEnergy(sim);
      updatePollution(sim);
    }
  },
};

/**
 * Service coverage = road-network distance (in cells) from every road cell to
 * the nearest operating service of each type. Computed with one multi-source
 * breadth-first search per service type: O(V + E) regardless of the number of
 * service buildings.
 */
export function computeCoverage(sim: Simulation): void {
  const g = sim.ensureGraph();
  const queue = new Int32Array(Math.max(1, g.nodeCount));
  for (const key of SERVICE_KEYS) {
    const dist = sim.coverage[key];
    dist.fill(UNREACHED);
    let head = 0;
    let tail = 0;
    for (const b of sim.buildings.values()) {
      if (CATALOG[b.kind].category !== (key as string) || b.accessCell < 0 || !isOperational(b)) continue;
      const n = g.nodeOfCell[b.accessCell];
      if (n < 0 || dist[b.accessCell] === 0) continue;
      dist[b.accessCell] = 0;
      queue[tail++] = n;
    }
    while (head < tail) {
      const u = queue[head++];
      const du = dist[g.cellOfNode[u]];
      for (let e = g.offsets[u]; e < g.offsets[u + 1]; e++) {
        const v = g.targets[e];
        const vc = g.cellOfNode[v];
        if (dist[vc] === UNREACHED) {
          dist[vc] = du + 1;
          queue[tail++] = v;
        }
      }
    }
  }
}

/** Distance field for a service over ALL cells (for heatmaps): road distance + 1 for lots next to a road. */
export function coverageField(sim: Simulation, key: ServiceKey): Float32Array {
  const g = sim.grid;
  const out = new Float32Array(g.size).fill(Infinity);
  const d = sim.coverage[key];
  for (let c = 0; c < g.size; c++) {
    if (g.isRoad(c)) {
      out[c] = d[c] === UNREACHED ? Infinity : d[c];
      continue;
    }
    let best = Infinity;
    for (let dir = 0; dir < 4; dir++) {
      const nb = g.neighbor(c, dir);
      if (nb >= 0 && g.isRoad(nb) && d[nb] !== UNREACHED) best = Math.min(best, d[nb] + 1);
    }
    out[c] = best;
  }
  return out;
}

/** Energy demand model (kW per building), integrated into MWh per day. */
export function updateEnergy(sim: Simulation): void {
  const hour = hourOf(sim.tick);
  const weekend = isWeekend(sim.tick);
  const heat = sim.weather.heat > 0;
  const athome = new Map<number, number>();
  for (const c of sim.citizens.values()) {
    if (c.location >= 0 && c.location === c.homeId && c.activity !== Activity.Traveling) {
      athome.set(c.location, (athome.get(c.location) ?? 0) + 1);
    }
  }
  const resFactor = hour >= 18 && hour < 23 ? 1.5 : hour < 6 ? 0.6 : 0.8;
  let total = 0;
  for (const b of sim.buildings.values()) {
    const def = CATALOG[b.kind];
    let kw = 0;
    if (b.outage > 0) kw = 0;
    else if (def.category === 'residential') kw = (athome.get(b.id) ?? 0) * 0.9 * resFactor * (heat ? 1.35 : 1) + 2;
    else if (def.category === 'hospital' || def.category === 'police' || def.category === 'fire') kw = def.energyKw;
    else if (def.category === 'park') kw = hour < 6 || hour >= 19 ? def.energyKw : 0.5;
    else {
      const open = isOpenAt(def, hour, weekend) && isOperational(b);
      if (open) {
        const activity = Math.min(1, (b.workersPresent + b.visitors * 0.3) / Math.max(1, def.jobs || def.visitors));
        kw = def.energyKw * (0.4 + 0.6 * activity);
      } else kw = def.energyKw * 0.1;
      if (heat && (def.category === 'commercial' || def.category === 'office')) kw *= 1.3;
    }
    b.energyKw = kw;
    total += kw;
  }
  sim.metrics.live.energyMW = total / 1000;
  sim.economy.energyMWhToday += (total / 1000) * (10 / 60);
}

const scratch = new Map<number, Float32Array>();

/**
 * Pollution field: decay + emissions + diffusion. Diffusion is an explicit
 * Euler step of the heat equation with a 5-point Laplacian stencil
 * (stable for D <= 0.25) and no-flux boundaries.
 */
export function updatePollution(sim: Simulation): void {
  const g = sim.grid;
  const P = sim.pollution;
  const decay = sim.weather.rain > 0 ? 0.93 : 0.975;
  for (let i = 0; i < P.length; i++) P[i] *= decay;
  const hour = hourOf(sim.tick);
  const weekend = isWeekend(sim.tick);
  for (const b of sim.buildings.values()) {
    const def = CATALOG[b.kind];
    if (def.pollution === 0) continue;
    if (def.pollution > 0) {
      const active = isOperational(b) && isOpenAt(def, hour, weekend);
      const level = active ? 0.3 + 0.7 * Math.min(1, b.workersPresent / Math.max(1, def.jobs)) : 0.1;
      const e = (def.pollution * level) / 6 / (def.w * def.h);
      for (let y = b.y; y < b.y + def.h; y++) for (let x = b.x; x < b.x + def.w; x++) P[g.idx(x, y)] += e;
    } else {
      // Green space absorbs pollution over its footprint and a 1-cell ring.
      const absorb = Math.min(0.5, -def.pollution * 0.04);
      for (let y = b.y - 1; y <= b.y + def.h; y++)
        for (let x = b.x - 1; x <= b.x + def.w; x++) if (g.inBounds(x, y)) P[g.idx(x, y)] *= 1 - absorb;
    }
  }
  for (const link of sim.activeLinks) P[(link / 4) | 0] += sim.linkCount[link] * 0.02;

  let tmp = scratch.get(P.length);
  if (!tmp) {
    tmp = new Float32Array(P.length);
    scratch.set(P.length, tmp);
  }
  const W = g.width;
  const H = g.height;
  const D = 0.15;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const p = P[i];
      const n = y > 0 ? P[i - W] : p;
      const s = y < H - 1 ? P[i + W] : p;
      const w = x > 0 ? P[i - 1] : p;
      const e = x < W - 1 ? P[i + 1] : p;
      tmp[i] = Math.max(0, p + D * (n + s + w + e - 4 * p));
    }
  }
  P.set(tmp);
}
