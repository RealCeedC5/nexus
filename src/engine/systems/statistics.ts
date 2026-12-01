import { dayOf, hourOf } from '../core/clock';
import { TICKS_PER_HOUR, TICKS_PER_MINUTE } from '../core/constants';
import type { Simulation } from '../core/simulation';
import { AgeGroup, VehicleKind, VState } from '../core/types';
import { CATALOG, WAGE_BY_TIER } from '../world/catalog';
import { isOperational } from '../agents/presence';
import { isCovered } from '../agents/wellbeing';
import { emptyTripBucket, MAX_HISTORY, type MetricSample } from '../metrics/metricsTypes';
import { rolling24h } from './economy';
import type { System } from './index';

/** Live statistics, refreshed every simulated minute. */
export const statisticsSystem: System = {
  name: 'statistics',
  update(sim) {
    if (sim.tick % TICKS_PER_MINUTE === 0) computeLive(sim);
  },
};

/** Hourly metric samples (the time series behind every chart). */
export const recorderSystem: System = {
  name: 'recorder',
  update(sim) {
    if (sim.tick % TICKS_PER_HOUR === 0) recordSample(sim);
  },
};

export function computeLive(sim: Simulation): void {
  const live = sim.metrics.live;
  live.tick = sim.tick;
  live.activityCounts.fill(0);
  for (const c of sim.citizens.values()) live.activityCounts[c.activity]++;
  let moving = 0;
  let blocked = 0;
  let entering = 0;
  let buses = 0;
  let emergency = 0;
  let passengers = 0;
  let slowSum = 0;
  let onRoad = 0;
  const wf = sim.weather.rain > 0 ? 0.75 : 1;
  for (const v of sim.vehicles.values()) {
    if (v.kind === VehicleKind.Emergency) {
      emergency++;
      continue;
    }
    if (v.kind === VehicleKind.Bus) {
      buses++;
      passengers += v.passengers.length;
    }
    if (v.state === VState.Entering) {
      entering++;
      continue;
    }
    if (v.state === VState.Dwelling) continue;
    const link = sim.grid.linkId(v.route[v.ri], v.route[v.ri + 1]);
    const vf = sim.linkVf[link] * wf;
    if (vf > 0 && v.kind === VehicleKind.Car) {
      // Red-light waits are normal operation; capacity blocks and density slow-downs are congestion.
      slowSum += v.state === VState.Signal ? 0 : v.state === VState.Blocked ? 1 : Math.max(0, 1 - v.speed / vf);
      onRoad++;
    }
    if (v.state === VState.Blocked) blocked++;
    else moving++;
  }
  let waiting = 0;
  for (const s of sim.stops.values()) waiting += s.waiting.length;
  let used = 0;
  for (const link of sim.activeLinks) used += sim.linkCount[link];
  live.vehiclesMoving = moving;
  live.vehiclesBlocked = blocked;
  live.vehiclesEntering = entering;
  live.buses = buses;
  live.emergency = emergency;
  live.busPassengers = passengers;
  live.walkers = sim.walkers.size;
  live.waitingAtStops = waiting;
  live.congestion = onRoad > 0 ? slowSum / onRoad : 0;
  live.roadUtilization = sim.totalStorage > 0 ? used / sim.totalStorage : 0;
  const acc = sim.metrics.hourAcc;
  acc.congestionSum += live.congestion;
  acc.utilSum += live.roadUtilization;
  acc.samples++;
}

export interface LaborStats {
  adults: number;
  employed: number;
  jobsTotal: number;
  jobsFilled: number;
  openJobs: number;
}

export function laborStats(sim: Simulation): LaborStats {
  let adults = 0;
  let employed = 0;
  for (const c of sim.citizens.values()) {
    if (c.age !== AgeGroup.Adult) continue;
    adults++;
    if (c.jobId >= 0) employed++;
  }
  let jobsTotal = 0;
  let jobsFilled = 0;
  for (const b of sim.buildings.values()) {
    const def = CATALOG[b.kind];
    if (def.jobs === 0 || b.closed || b.accessCell < 0) continue;
    jobsTotal += def.jobs;
    jobsFilled += Math.min(def.jobs, b.employees.length);
  }
  return { adults, employed, jobsTotal, jobsFilled, openJobs: jobsTotal - jobsFilled };
}

/**
 * Residential demand in [-1, 1]: positive when there are open jobs, citizens
 * are happy and taxes are moderate. Drives immigration.
 */
export function residentialDemand(sim: Simulation, labor = laborStats(sim)): number {
  const unemployed = labor.adults - labor.employed;
  const jobFactor = Math.max(-1, Math.min(1, (labor.openJobs - unemployed) / Math.max(30, labor.adults * 0.08)));
  const happiness = sim.metrics.latest?.happiness ?? 60;
  const happyFactor = (happiness - 50) / 50;
  const p = sim.policy;
  const taxFactor = -(p.incomeTax - 0.08) * 6 - (p.propertyTax - 0.12) * 3;
  return Math.max(-1, Math.min(1, 0.15 + 0.5 * jobFactor + 0.35 * happyFactor + taxFactor));
}

/** Average ticket of a commercial visit (groceries, meals, leisure mix). */
export const AVG_TICKET = 18;

/** Customers per day a commercial building needs to cover wages + upkeep. */
export function breakEvenCustomers(kind: keyof typeof CATALOG): number {
  const def = CATALOG[kind];
  const wages = def.jobs * (def.shiftEnd - def.shiftStart) * WAGE_BY_TIER[def.jobTier];
  return (wages + def.upkeep) / AVG_TICKET;
}

/**
 * Commercial demand: expected daily customer visits (0.8 per adult or senior,
 * calibrated from simulated behaviour) ÷ the visits all operating commercial
 * businesses need to break even. > 1 = shops are profitable and more could
 * open; < 1 = over-supply, losses and eventual closures.
 */
export function commercialDemand(sim: Simulation): number {
  let shoppers = 0;
  for (const c of sim.citizens.values()) if (c.age !== AgeGroup.Child) shoppers++;
  let needed = 0;
  for (const b of sim.buildings.values()) {
    if (CATALOG[b.kind].category !== 'commercial' || !isOperational(b)) continue;
    needed += breakEvenCustomers(b.kind);
  }
  if (needed === 0) return shoppers > 0 ? 2 : 0;
  return Math.min(5, (shoppers * 0.8) / needed);
}

/** Workplace demand: job seekers per open position (capped at 2). */
export function workplaceDemand(labor: LaborStats): number {
  const seekers = labor.adults - labor.employed + labor.adults * 0.05;
  if (labor.openJobs <= 0) return seekers > 0 ? 2 : 0;
  return Math.min(2, seekers / labor.openJobs);
}

export function recordSample(sim: Simulation): void {
  const m = sim.metrics;
  // Close the trip bucket of the hour that just ended.
  m.tripBuckets.push(m.currentTrips);
  if (m.tripBuckets.length > 24) m.tripBuckets.shift();
  m.currentTrips = emptyTripBucket(sim.tick);

  const g = sim.grid;
  let developed = 0;
  for (let c = 0; c < g.size; c++) if (g.roadType[c] !== 0 || g.buildingAt[c] >= 0) developed++;

  let happiness = 0;
  let health = 0;
  let children = 0;
  let enrolled = 0;
  let covered = 0;
  for (const c of sim.citizens.values()) {
    happiness += c.happiness;
    health += c.health;
    if (c.age === AgeGroup.Child) {
      children++;
      if (c.schoolId >= 0) enrolled++;
    }
    const home = sim.buildings.get(c.homeId);
    if (home && isCovered(sim, 'hospital', home.accessCell)) covered++;
  }
  const pop = sim.citizens.size;
  const labor = laborStats(sim);

  let workCount = 0;
  let workDur = 0;
  for (const b of m.tripBuckets) {
    workCount += b.workCount;
    workDur += b.workDurTicks;
  }
  const last = m.tripBuckets[m.tripBuckets.length - 1];
  const tti = last && last.carFreeFlowSec > 0 ? last.carDurSec / last.carFreeFlowSec : 1;

  let pollution = 0;
  if (developed > 0) {
    for (let c = 0; c < g.size; c++) if (g.roadType[c] !== 0 || g.buildingAt[c] >= 0) pollution += sim.pollution[c];
    pollution /= developed;
  }

  let struggling = 0;
  let closed = 0;
  for (const b of sim.buildings.values()) {
    const def = CATALOG[b.kind];
    if (def.public || def.jobs === 0) continue;
    if (b.closed) closed++;
    else if (b.lossDays >= 3) struggling++;
  }
  let riders = 0;
  for (const r of sim.routes.values()) riders += r.ridersToday;

  const acc = m.hourAcc;
  const fin = rolling24h(sim);
  const sample: MetricSample = {
    tick: sim.tick,
    day: dayOf(sim.tick),
    hour: Math.round(hourOf(sim.tick)),
    population: pop,
    density: developed > 0 ? pop / (developed * 0.01) : 0,
    employmentRate: labor.adults > 0 ? labor.employed / labor.adults : 0,
    unemploymentRate: labor.adults > 0 ? 1 - labor.employed / labor.adults : 0,
    happiness: pop > 0 ? happiness / pop : 0,
    health: pop > 0 ? health / pop : 0,
    congestion: acc.samples > 0 ? acc.congestionSum / acc.samples : m.live.congestion,
    tti,
    avgCommute: workCount > 0 ? workDur / workCount / TICKS_PER_MINUTE : 0,
    roadUtilization: acc.samples > 0 ? acc.utilSum / acc.samples : m.live.roadUtilization,
    vehicles: m.live.vehiclesMoving + m.live.vehiclesBlocked,
    walkers: m.live.walkers,
    transitRiders: riders,
    healthcareCoverage: pop > 0 ? covered / pop : 0,
    educationCoverage: children > 0 ? enrolled / children : 1,
    commercialDemand: commercialDemand(sim),
    residentialDemand: residentialDemand(sim, labor),
    workplaceDemand: workplaceDemand(labor),
    income: fin.income,
    expenses: fin.expenses,
    balance: sim.economy.balance,
    pollution,
    energyMW: m.live.energyMW,
    tripsPerHour: last ? last.count : 0,
    businessesStruggling: struggling,
    businessesClosed: closed,
  };
  acc.congestionSum = 0;
  acc.utilSum = 0;
  acc.samples = 0;
  m.history.push(sample);
  if (m.history.length > MAX_HISTORY) m.history.shift();
  m.latest = sample;
}
