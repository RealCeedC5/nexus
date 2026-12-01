import { hourOf } from '../core/clock';
import { TICKS_PER_DAY, TICKS_PER_HOUR } from '../core/constants';
import type { Simulation } from '../core/simulation';
import { Activity, AgeGroup } from '../core/types';
import { CATALOG } from '../world/catalog';
import { assignSchool, findJob, immigrate, removeCitizen, vacancies } from '../agents/lifecycle';
import { residentialDemand } from './statistics';
import type { System } from './index';

/** Migration and labour market. */
export const populationSystem: System = {
  name: 'population',
  update(sim) {
    const t = sim.tick;
    if (t % TICKS_PER_HOUR === 0) {
      const h = hourOf(t);
      if (sim.settings.immigration && h >= 6 && h < 22) immigrationStep(sim);
      laborMarket(sim, 250);
      relocateHomeless(sim);
    }
    if (t % TICKS_PER_DAY === 3 * TICKS_PER_HOUR) emigrationStep(sim);
  },
};

function immigrationStep(sim: Simulation): void {
  const room = sim.settings.maxPopulation - sim.population;
  if (room <= 0) return;
  const demand = residentialDemand(sim);
  if (demand <= 0) return;
  const vac = vacancies(sim);
  if (vac.total === 0) return;
  const n = Math.min(room, vac.total, 40, Math.floor(vac.total * 0.03 * demand + sim.rng.next()));
  let arrived = 0;
  for (let i = 0; i < n; i++) if (immigrate(sim, vac)) arrived++;
  if (arrived >= 10) sim.logEvent('info', `${arrived} new residents moved in`);
}

export function laborMarket(sim: Simulation, limit: number): number {
  let tries = 0;
  let hired = 0;
  for (const c of sim.citizens.values()) {
    if (tries >= limit) break;
    if (c.age === AgeGroup.Child && c.schoolId < 0) {
      assignSchool(sim, c);
      continue;
    }
    if (c.age !== AgeGroup.Adult || c.jobId >= 0 || c.homeId < 0) continue;
    tries++;
    if (findJob(sim, c)) hired++;
  }
  return hired;
}

function relocateHomeless(sim: Simulation): void {
  let vac: ReturnType<typeof vacancies> | null = null;
  for (const c of sim.citizens.values()) {
    if (c.homeId >= 0) continue;
    vac ??= vacancies(sim);
    if (vac.list.length === 0) return;
    const i = sim.rng.weightedIndex(vac.weights);
    const home = vac.list[i];
    c.homeId = home.id;
    home.residents.push(c.id);
    if (home.residents.length >= CATALOG[home.kind].residents) {
      vac.list.splice(i, 1);
      vac.weights.splice(i, 1);
    }
  }
}

/** Nightly: persistently unhappy, broke or homeless residents leave the city. */
function emigrationStep(sim: Simulation): void {
  const leaving = [];
  for (const c of sim.citizens.values()) {
    if (c.activity === Activity.Traveling || c.activity === Activity.WaitingBus) continue;
    if (c.unhappyDays >= 3 || c.brokeDays >= 4 || c.homeId < 0) leaving.push(c);
  }
  for (const c of leaving) removeCitizen(sim, c, 'emigrated');
  if (leaving.length > 0) sim.logEvent(leaving.length >= 20 ? 'warn' : 'info', `${leaving.length} residents left the city (unhappy, broke or homeless)`);
}
