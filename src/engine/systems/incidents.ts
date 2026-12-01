import { TICKS_PER_DAY, TICKS_PER_HOUR, TICKS_PER_MINUTE } from '../core/constants';
import { onNetworkChanged, routeFree } from '../core/network';
import type { Simulation } from '../core/simulation';
import {
  AgeGroup,
  VehicleKind,
  VState,
  type CommandResult,
  type Incident,
  type IncidentType,
  type Vehicle,
} from '../core/types';
import { CATALOG } from '../world/catalog';
import { isOperational } from '../agents/presence';
import { closeBusiness, reopenBusiness } from './economy';
import { resumeRoute, suspendRoute } from './transit';
import { makeVehicle, removeVehicle } from './vehicles';
import type { System } from './index';

export const INCIDENT_TYPES: IncidentType[] = [
  'accident',
  'closure',
  'construction',
  'outage',
  'rain',
  'heatwave',
  'outbreak',
  'businessClosure',
  'transitDisruption',
];

export type IncidentTarget = 'road' | 'area' | 'building' | 'route' | 'city';

export const INCIDENT_INFO: Record<IncidentType, { label: string; summary: string; target: IncidentTarget; hours: number }> = {
  accident: {
    label: 'Road accident',
    summary: 'Blocks a road cell. Nearest police/fire unit is dispatched; the road reopens 20 min after it arrives. Traffic queues and re-routes.',
    target: 'road',
    hours: 0,
  },
  closure: {
    label: 'Road closure',
    summary: 'Closes a road cell to vehicles until reopened. Every affected vehicle recalculates its route (U-turn if needed).',
    target: 'road',
    hours: 0,
  },
  construction: {
    label: 'Road construction',
    summary: 'Halves lanes, speed and capacity on part of a road segment for 36 h. Costs $8,000.',
    target: 'road',
    hours: 36,
  },
  outage: {
    label: 'Power outage',
    summary: 'Buildings within 6 cells lose power for 4 h: no work output, no services, unhappy residents, energy use drops.',
    target: 'area',
    hours: 4,
  },
  rain: {
    label: 'Heavy rain',
    summary: 'Road speeds −25 %, accident risk ×2.5, parks less attractive, pollution washes out faster. 6 h.',
    target: 'city',
    hours: 6,
  },
  heatwave: {
    label: 'Heatwave',
    summary: 'Cooling raises residential/commercial energy use ~35 %; health targets drop (seniors most); more hospital visits. 48 h.',
    target: 'city',
    hours: 48,
  },
  outbreak: {
    label: 'Disease outbreak',
    summary: 'SIR epidemic: infected citizens transmit to others present in the same building each hour. Hospitals speed recovery.',
    target: 'city',
    hours: 0,
  },
  businessClosure: {
    label: 'Business closure',
    summary: 'A business shuts for 3 days; its staff become unemployed and customers go elsewhere.',
    target: 'building',
    hours: 72,
  },
  transitDisruption: {
    label: 'Transit disruption',
    summary: 'A bus route is suspended for 6 h; waiting and on-board passengers continue on foot or by car.',
    target: 'route',
    hours: 6,
  },
};

export interface IncidentOptions {
  cell?: number;
  buildingId?: number;
  routeId?: number;
  hours?: number;
  manual?: boolean;
}

const CLEARANCE_TICKS = 20 * TICKS_PER_MINUTE;
const NO_RESPONDER_TICKS = 3 * TICKS_PER_HOUR;

export const incidentSystem: System = {
  name: 'events',
  update(sim) {
    for (const inc of sim.incidents.values()) {
      if (inc.state !== 'active') continue;
      if (inc.endTick >= 0 && sim.tick >= inc.endTick) endIncident(sim, inc);
    }
    if (sim.tick % TICKS_PER_HOUR === 0) {
      for (const inc of sim.incidents.values()) if (inc.state === 'active' && inc.type === 'outbreak') spreadOutbreak(sim, inc);
      if (sim.settings.randomEvents) randomEvents(sim);
      for (const [id, inc] of sim.incidents) {
        if (inc.state === 'resolved' && sim.tick - inc.resolvedTick > 2 * TICKS_PER_DAY) sim.incidents.delete(id);
      }
    }
  },
};

function coord(sim: Simulation, cell: number): string {
  return `(${sim.grid.cx(cell)}, ${sim.grid.cy(cell)})`;
}

function fail(reason: string): CommandResult {
  return { ok: false, reason };
}

function activeAt(sim: Simulation, type: IncidentType, cell: number): boolean {
  for (const i of sim.incidents.values()) if (i.state === 'active' && i.type === type && i.cells.includes(cell)) return true;
  return false;
}

function pickBusyRoadCell(sim: Simulation): number {
  const cars: Vehicle[] = [];
  for (const v of sim.vehicles.values()) if (v.kind === VehicleKind.Car && v.state !== VState.Entering) cars.push(v);
  if (cars.length > 0) {
    const v = sim.rng.pick(cars);
    return v.route[v.ri + 1];
  }
  const g = sim.ensureGraph();
  return g.nodeCount > 0 ? g.cellOfNode[sim.rng.int(0, g.nodeCount)] : -1;
}

export function triggerIncident(sim: Simulation, type: IncidentType, opts: IncidentOptions = {}): CommandResult & { incidentId?: number } {
  const g = sim.grid;
  const info = INCIDENT_INFO[type];
  const hours = opts.hours ?? info.hours;
  const inc: Incident = {
    id: sim.nextId.incident,
    type,
    startTick: sim.tick,
    endTick: hours > 0 ? sim.tick + Math.round(hours * TICKS_PER_HOUR) : -1,
    state: 'active',
    cell: -1,
    cells: [],
    buildingIds: [],
    routeId: -1,
    radius: 0,
    responderId: -1,
    responderArrivedTick: -1,
    description: info.label,
    manual: !!opts.manual,
    resolvedTick: -1,
  };

  switch (type) {
    case 'accident':
    case 'closure': {
      const cell = opts.cell ?? pickBusyRoadCell(sim);
      if (cell < 0 || !g.isRoad(cell)) return fail('Pick a road cell');
      if (activeAt(sim, type, cell)) return fail(`There is already an active ${info.label.toLowerCase()} here`);
      inc.cell = cell;
      inc.cells = [cell];
      g.closures[cell]++;
      onNetworkChanged(sim, [cell], false);
      if (type === 'accident') {
        inc.description = `Collision at ${coord(sim, cell)}`;
        dispatchResponder(sim, inc);
      } else {
        inc.description = `Road closed at ${coord(sim, cell)}`;
      }
      break;
    }
    case 'construction': {
      const graph = sim.ensureGraph();
      let cell = opts.cell ?? -1;
      if (cell < 0 && graph.segments.length > 0) {
        const seg = sim.rng.pick(graph.segments);
        cell = seg.cells[seg.cells.length >> 1];
      }
      if (cell < 0 || !g.isRoad(cell)) return fail('Pick a road cell');
      const seg = graph.segmentOfCell[cell];
      const pool = seg >= 0 ? [...graph.segments[seg].cells] : [cell];
      pool.sort((a, b) => g.manhattan(a, cell) - g.manhattan(b, cell) || a - b);
      inc.cells = pool.slice(0, 8);
      inc.cell = cell;
      for (const c of inc.cells) g.restrictions[c]++;
      onNetworkChanged(sim, inc.cells, false);
      sim.addCity('construction', 8000);
      inc.description = `Roadworks near ${coord(sim, cell)} (${inc.cells.length} cells)`;
      break;
    }
    case 'outage': {
      let center = opts.cell ?? -1;
      if (center < 0) {
        const all = [...sim.buildings.values()];
        if (all.length === 0) return fail('No buildings to affect');
        const b = sim.rng.pick(all);
        center = g.idx(b.x, b.y);
      }
      inc.cell = center;
      inc.radius = 6;
      const cx = g.cx(center);
      const cy = g.cy(center);
      for (const b of sim.buildings.values()) {
        const bx = b.x + b.w / 2;
        const by = b.y + b.h / 2;
        if ((bx - cx - 0.5) ** 2 + (by - cy - 0.5) ** 2 <= 36) {
          b.outage++;
          inc.buildingIds.push(b.id);
        }
      }
      sim.coverageDirty = true;
      inc.description = `Blackout around ${coord(sim, center)} — ${inc.buildingIds.length} buildings`;
      break;
    }
    case 'rain':
      sim.weather.rain++;
      inc.description = `Road speeds −25 % for ${hours} h`;
      break;
    case 'heatwave':
      sim.weather.heat++;
      inc.description = `Cooling demand and health risk for ${hours} h`;
      break;
    case 'outbreak': {
      const pool = [...sim.citizens.values()].filter((c) => c.infection === 0);
      if (pool.length === 0) return fail('No susceptible citizens');
      const n = Math.max(3, Math.round(pool.length * 0.02));
      for (let i = 0; i < n && pool.length > 0; i++) {
        const k = sim.rng.int(0, pool.length);
        infect(sim, pool[k]);
        pool.splice(k, 1);
      }
      inc.description = `Outbreak: ${n} initial cases`;
      break;
    }
    case 'businessClosure': {
      let b = opts.buildingId !== undefined ? sim.buildings.get(opts.buildingId) : undefined;
      if (!b) {
        const open = [...sim.buildings.values()].filter((x) => !CATALOG[x.kind].public && CATALOG[x.kind].jobs > 0 && !x.closed);
        if (open.length === 0) return fail('No open business');
        b = sim.rng.pick(open);
      }
      const def = CATALOG[b.kind];
      if (def.public || def.jobs === 0) return fail('Only private businesses can close');
      if (b.closed) return fail('Business is already closed');
      closeBusiness(sim, b, 'incident', 0);
      inc.buildingIds = [b.id];
      inc.cell = g.idx(b.x, b.y);
      inc.description = `${def.label} #${b.id} closed`;
      break;
    }
    case 'transitDisruption': {
      let r = opts.routeId !== undefined ? sim.routes.get(opts.routeId) : undefined;
      if (!r) {
        const valid = [...sim.routes.values()].filter((x) => x.valid && x.suspended === 0);
        if (valid.length === 0) return fail('No running bus route');
        r = sim.rng.pick(valid);
      }
      suspendRoute(sim, r);
      inc.routeId = r.id;
      inc.description = `${r.name} suspended`;
      break;
    }
  }

  sim.nextId.incident++;
  sim.incidents.set(inc.id, inc);
  sim.logEvent('alert', `${info.label}: ${inc.description}`);
  sim.events.emit('incidentStarted', inc);
  return { ok: true, incidentId: inc.id, cells: inc.cells };
}

function infect(sim: Simulation, c: { infection: 0 | 1 | 2; infectedUntil: number; health: number }): void {
  c.infection = 1;
  c.infectedUntil = sim.tick + sim.rng.int(2 * TICKS_PER_DAY, 4 * TICKS_PER_DAY);
  c.health = Math.max(5, c.health - 10);
}

/** SIR transmission: P(infection per hour) = 1 - exp(-β · I/N) among people in the same building. */
function spreadOutbreak(sim: Simulation, inc: Incident): void {
  const infectedAt = new Map<number, number>();
  const presentAt = new Map<number, number>();
  let infected = 0;
  for (const c of sim.citizens.values()) {
    if (c.infection === 1) infected++;
    if (c.location < 0) continue;
    presentAt.set(c.location, (presentAt.get(c.location) ?? 0) + 1);
    if (c.infection === 1) infectedAt.set(c.location, (infectedAt.get(c.location) ?? 0) + 1);
  }
  if (infected === 0) {
    endIncident(sim, inc);
    return;
  }
  const beta = 0.35;
  let newCases = 0;
  for (const c of sim.citizens.values()) {
    if (c.infection !== 0 || c.location < 0) continue;
    const I = infectedAt.get(c.location);
    if (!I) continue;
    const N = presentAt.get(c.location)!;
    const p = 1 - Math.exp((-beta * I) / N) * (c.age === AgeGroup.Senior ? 0.9 : 1);
    if (sim.rng.chance(p)) {
      infect(sim, c);
      newCases++;
    }
  }
  inc.description = `Outbreak: ${infected + newCases} infected`;
}

function dispatchResponder(sim: Simulation, inc: Incident): void {
  let best: { station: number; cells: Int32Array; cost: number } | null = null;
  for (const b of sim.buildings.values()) {
    const cat = CATALOG[b.kind].category;
    if ((cat !== 'police' && cat !== 'fire') || b.accessCell < 0 || !isOperational(b)) continue;
    const res = routeFree(sim, b.accessCell, inc.cell, true);
    if (res.found && (!best || res.cost < best.cost)) best = { station: b.id, cells: res.cells, cost: res.cost };
  }
  if (!best) {
    inc.endTick = sim.tick + NO_RESPONDER_TICKS;
    inc.description += ' — no emergency service can reach it';
    return;
  }
  const route = best.cells.length >= 2 ? best.cells : Int32Array.of(best.cells[0], best.cells[0]);
  const v = makeVehicle(sim, VehicleKind.Emergency, route);
  v.state = VState.Moving;
  v.incidentId = inc.id;
  v.destBuilding = best.station;
  v.destCell = inc.cell;
  sim.vehicles.set(v.id, v);
  sim.emergency.push(v.id);
  inc.responderId = v.id;
  inc.buildingIds = [best.station];
  sim.addCity('emergency', 150);
  if (best.cells.length < 2) onResponderArrived(sim, v);
}

export function onResponderArrived(sim: Simulation, v: Vehicle): void {
  const inc = sim.incidents.get(v.incidentId);
  if (!inc || inc.state !== 'active') return;
  inc.responderArrivedTick = sim.tick;
  inc.endTick = sim.tick + CLEARANCE_TICKS;
}

export function endIncident(sim: Simulation, inc: Incident): void {
  if (inc.state !== 'active') return;
  const g = sim.grid;
  inc.state = 'resolved';
  inc.resolvedTick = sim.tick;
  switch (inc.type) {
    case 'accident':
    case 'closure':
      for (const c of inc.cells) g.closures[c] = Math.max(0, g.closures[c] - 1);
      onNetworkChanged(sim, inc.cells, false);
      if (inc.type === 'accident') sendResponderHome(sim, inc);
      break;
    case 'construction':
      for (const c of inc.cells) g.restrictions[c] = Math.max(0, g.restrictions[c] - 1);
      onNetworkChanged(sim, inc.cells, false);
      break;
    case 'outage':
      for (const id of inc.buildingIds) {
        const b = sim.buildings.get(id);
        if (b) b.outage = Math.max(0, b.outage - 1);
      }
      sim.coverageDirty = true;
      break;
    case 'rain':
      sim.weather.rain = Math.max(0, sim.weather.rain - 1);
      break;
    case 'heatwave':
      sim.weather.heat = Math.max(0, sim.weather.heat - 1);
      break;
    case 'businessClosure': {
      const b = sim.buildings.get(inc.buildingIds[0]);
      if (b) reopenBusiness(sim, b);
      break;
    }
    case 'transitDisruption': {
      const r = sim.routes.get(inc.routeId);
      if (r) resumeRoute(sim, r);
      break;
    }
    case 'outbreak':
      break;
  }
  sim.logEvent('info', `Resolved: ${INCIDENT_INFO[inc.type].label} — ${inc.description}`);
  sim.events.emit('incidentEnded', inc);
}

function sendResponderHome(sim: Simulation, inc: Incident): void {
  const v = sim.vehicles.get(inc.responderId);
  if (!v) return;
  const station = sim.buildings.get(v.destBuilding);
  const here = v.route[v.route.length - 1];
  const res = station && station.accessCell >= 0 ? routeFree(sim, here, station.accessCell) : null;
  if (!res || !res.found || res.cells.length < 2) {
    removeVehicle(sim, v);
    return;
  }
  v.route = res.cells;
  v.ri = 0;
  v.pos = 0;
  v.returning = true;
  v.state = VState.Moving;
}

/** User / API: resolve an incident early (e.g. reopen a closed road). */
export function resolveIncident(sim: Simulation, id: number): boolean {
  const inc = sim.incidents.get(id);
  if (!inc || inc.state !== 'active') return false;
  endIncident(sim, inc);
  return true;
}

function randomEvents(sim: Simulation): void {
  const rng = sim.rng;
  const onRoad = sim.metrics.live.vehiclesMoving + sim.metrics.live.vehiclesBlocked;
  const rain = sim.weather.rain > 0;
  const pAccident = Math.min(0.3, (0.08 * onRoad) / 300) * (rain ? 2.5 : 1);
  if (rng.chance(pAccident)) triggerIncident(sim, 'accident');
  if (rng.chance(0.012) && !rain) triggerIncident(sim, 'rain');
  if (rng.chance(0.002) && sim.weather.heat === 0) triggerIncident(sim, 'heatwave');
  if (rng.chance(0.004)) triggerIncident(sim, 'outage');
  if (rng.chance(0.006)) triggerIncident(sim, 'construction');
  const outbreakActive = [...sim.incidents.values()].some((i) => i.state === 'active' && i.type === 'outbreak');
  if (rng.chance(0.0012) && !outbreakActive) triggerIncident(sim, 'outbreak');
  if (rng.chance(0.004) && sim.routes.size > 0) triggerIncident(sim, 'transitDisruption');
  if (rng.chance(0.002)) triggerIncident(sim, 'businessClosure');
}
