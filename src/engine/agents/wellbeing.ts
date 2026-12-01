import { CATALOG } from '../world/catalog';
import type { ServiceKey, Simulation } from '../core/simulation';
import { AgeGroup, type Citizen } from '../core/types';

export const SERVICE_RADIUS: Record<ServiceKey, number> = {
  hospital: CATALOG.hospital.serviceRadius,
  school: CATALOG.school.serviceRadius,
  police: CATALOG.police.serviceRadius,
  fire: CATALOG.fire.serviceRadius,
  park: CATALOG.park.serviceRadius,
  recreation: CATALOG.recreation.serviceRadius,
};

/** Is `cell` within the road-network service radius of an operating service of this type? */
export function isCovered(sim: Simulation, service: ServiceKey, cell: number): boolean {
  return cell >= 0 && sim.coverage[service][cell] <= SERVICE_RADIUS[service];
}

export function homePollution(sim: Simulation, c: Citizen): number {
  const home = sim.buildings.get(c.homeId);
  if (!home) return 0;
  return sim.pollution[sim.grid.idx(home.x + (home.w >> 1), home.y + (home.h >> 1))];
}

export interface HappinessFactors {
  base: number;
  housing: number;
  employment: number;
  services: number;
  environment: number;
  commute: number;
  finances: number;
  needs: number;
  taxes: number;
  total: number;
}

/**
 * Happiness target as a transparent sum of factors. Citizens move towards the
 * target gradually (exponential smoothing in the needs system). The inspector
 * shows this breakdown so every number can be explained.
 */
export function happinessFactors(sim: Simulation, c: Citizen, out?: HappinessFactors): HappinessFactors {
  const home = sim.buildings.get(c.homeId);
  const access = home ? home.accessCell : -1;
  const housing = home ? (CATALOG[home.kind].comfort - 0.5) * 25 - (home.outage > 0 ? 8 : 0) : -25;

  let employment = 0;
  if (c.age === AgeGroup.Adult) employment = c.jobId >= 0 ? 8 : -12;
  else if (c.age === AgeGroup.Child) employment = c.schoolId >= 0 ? 4 : -6;
  else employment = 4;

  let services = 0;
  services += isCovered(sim, 'hospital', access) ? 6 : -3;
  services += isCovered(sim, 'police', access) ? 4 : -2;
  services += isCovered(sim, 'fire', access) ? 2 : -1;
  services += isCovered(sim, 'park', access) || isCovered(sim, 'recreation', access) ? 5 : 0;

  const environment = -Math.min(15, homePollution(sim, c) * 2);
  const commute = -Math.min(12, Math.max(0, (c.lastCommuteMin - 20) * 0.35));

  let finances = 0;
  if (c.age !== AgeGroup.Child) {
    if (c.money < 0) finances = -12;
    else if (c.money < 100) finances = -4;
    else if (c.money > 3000) finances = 4;
  }

  let needs = 0;
  if (c.hunger > 80) needs -= 8;
  if (c.energy < 15) needs -= 5;
  if (c.social < 20) needs -= 6;
  if (c.health < 40) needs -= 8;

  const p = sim.policy;
  const taxes = -(p.incomeTax - 0.08) * 80 - (p.salesTax - 0.07) * 40 - (p.propertyTax - 0.12) * 40;

  const base = 50;
  const total = Math.max(0, Math.min(100, base + housing + employment + services + environment + commute + finances + needs + taxes));
  if (out) {
    out.base = base;
    out.housing = housing;
    out.employment = employment;
    out.services = services;
    out.environment = environment;
    out.commute = commute;
    out.finances = finances;
    out.needs = needs;
    out.taxes = taxes;
    out.total = total;
    return out;
  }
  return { base, housing, employment, services, environment, commute, finances, needs, taxes, total };
}

/** Long-run health level a citizen drifts towards. */
export function healthTarget(sim: Simulation, c: Citizen): number {
  const home = sim.buildings.get(c.homeId);
  const access = home ? home.accessCell : -1;
  let t = c.age === AgeGroup.Senior ? 72 : c.age === AgeGroup.Child ? 90 : 85;
  t -= Math.min(25, homePollution(sim, c) * 2.5);
  t += isCovered(sim, 'hospital', access) ? 5 : -5;
  if (isCovered(sim, 'park', access) || isCovered(sim, 'recreation', access)) t += 4;
  if (c.hunger > 85) t -= 15;
  if (c.energy < 10) t -= 5;
  if (sim.weather.heat > 0) t -= c.age === AgeGroup.Senior ? 14 : 4;
  return Math.max(5, Math.min(100, t));
}

/** 0 = low, 1 = middle, 2 = high — derived from job wage tier and education. */
export function incomeLevel(sim: Simulation, c: Citizen): number {
  if (c.age === AgeGroup.Child) return 0;
  const job = c.jobId >= 0 ? sim.buildings.get(c.jobId) : undefined;
  if (!job) return c.age === AgeGroup.Senior ? 1 : 0;
  return CATALOG[job.kind].jobTier;
}
