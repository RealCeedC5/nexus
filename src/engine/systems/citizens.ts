import { BUCKETS, type Simulation } from '../core/simulation';
import { Activity, AgeGroup, type Citizen } from '../core/types';
import { CATALOG, WAGE_BY_TIER } from '../world/catalog';
import { decide } from '../agents/behavior';
import { isOperational } from '../agents/presence';
import { happinessFactors, healthTarget, homePollution, type HappinessFactors } from '../agents/wellbeing';
import type { System } from './index';

export const timeSystem: System = {
  name: 'time',
  update(sim) {
    sim.tick++;
  },
};

const factors: HappinessFactors = {
  base: 0,
  housing: 0,
  employment: 0,
  services: 0,
  environment: 0,
  commute: 0,
  finances: 0,
  needs: 0,
  taxes: 0,
  total: 0,
};

const clamp = (v: number) => (v < 0 ? 0 : v > 100 ? 100 : v);

/**
 * Needs update — once per simulated minute per citizen, staggered: citizen i
 * is updated on ticks where tick % 12 === i % 12. All rates below are per hour.
 */
export const needsSystem: System = {
  name: 'needs',
  update(sim) {
    const bucket = sim.buckets[sim.tick % BUCKETS];
    for (let i = 0; i < bucket.length; i++) updateNeeds(sim, bucket[i]);
  },
};

export function updateNeeds(sim: Simulation, c: Citizen): void {
  const act = c.activity;
  const sleeping = act === Activity.Sleeping;
  c.hunger = clamp(c.hunger + (sleeping ? 1.5 : c.age === AgeGroup.Child ? 4 : 4.5) / 60);
  const de = sleeping ? 11 : act === Activity.Working ? -6 : act === Activity.Home ? -2 : -3.5;
  c.energy = clamp(c.energy + de / 60);
  const ds = act === Activity.Leisure ? 20 : act === Activity.Working || act === Activity.School ? 0.5 : -2.5;
  c.social = clamp(c.social + ds / 60);
  if (c.age === AgeGroup.Child && (act === Activity.School || c.location === c.homeId) && c.hunger > 60) c.hunger = 10;

  if (act === Activity.Working) accrueWork(sim, c);

  // Health drifts towards a target set by age, pollution, services, nutrition.
  c.health += ((healthTarget(sim, c) - c.health) * 0.03) / 60;
  if (act === Activity.Hospital) {
    const h = sim.buildings.get(c.location);
    if (h && isOperational(h)) {
      const staffing = Math.min(1, h.employees.length / Math.max(1, CATALOG[h.kind].jobs * 0.5));
      const beds = h.visitors <= CATALOG[h.kind].beds ? 1 : 0.3;
      c.health += (6 * staffing * beds) / 60;
      if (c.infection === 1) c.infectedUntil -= 12;
    }
  }
  if (c.infection === 1) {
    c.health -= 1.2 / 60;
    if (sim.tick >= c.infectedUntil) c.infection = 2;
  }
  if (c.hunger > 90) c.health -= 2 / 60;
  // Random acute illness (more likely with pollution, age, heat).
  const p = 0.00002 * (1 + homePollution(sim, c) * 0.4) * (c.age === AgeGroup.Senior ? 2.5 : 1) * (sim.weather.heat > 0 ? 2 : 1);
  if (sim.rng.chance(p)) c.health -= 25;
  c.health = Math.max(3, Math.min(100, c.health));

  const target = happinessFactors(sim, c, factors).total;
  c.happiness = clamp(c.happiness + ((target - c.happiness) * 0.08) / 60);
}

/** Wages, income tax, and per-worker output for offices/industry (per worker-minute). */
function accrueWork(sim: Simulation, c: Citizen): void {
  const b = sim.buildings.get(c.location);
  if (!b || b.id !== c.jobId || !isOperational(b)) return;
  const def = CATALOG[b.kind];
  const wage = WAGE_BY_TIER[def.jobTier] / 60;
  const tax = wage * sim.policy.incomeTax;
  c.money += wage - tax;
  sim.addCity('incomeTax', tax);
  if (def.public) sim.addCity('publicWages', wage);
  else b.expensesToday += wage;
  if (def.revenuePerWorkerHour > 0) {
    const rev = def.revenuePerWorkerHour / 60;
    const btax = rev * sim.policy.businessTax;
    b.revenueToday += rev - btax;
    sim.addCity('businessTax', btax);
  }
}

export const decisionSystem: System = {
  name: 'destinations',
  update(sim) {
    const bucket = sim.buckets[sim.tick % BUCKETS];
    for (let i = 0; i < bucket.length; i++) decide(sim, bucket[i]);
  },
};
