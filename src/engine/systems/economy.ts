import { dayOf } from '../core/clock';
import { ROAD_AVENUE, TICKS_PER_DAY, TICKS_PER_HOUR } from '../core/constants';
import { emptyLedger, type Simulation } from '../core/simulation';
import { AgeGroup, EXPENSE_KEYS, INCOME_KEYS, type Building } from '../core/types';
import { CATALOG } from '../world/catalog';
import { layoff } from '../agents/lifecycle';
import type { System } from './index';

export const ROAD_UPKEEP = { street: 12, avenue: 20 } as const;
export const BUS_DAILY_COST = 280;
export const PENSION = 45;
export const WELFARE = 25;

/** City & business accounting: hourly ring of cumulative totals and the nightly close. */
export const economySystem: System = {
  name: 'economy',
  update(sim) {
    if (sim.tick % TICKS_PER_HOUR === 0) {
      const e = sim.economy;
      e.cumRing.push([e.cumIncome, e.cumExpenses]);
      if (e.cumRing.length > 25) e.cumRing.shift();
    }
    if (sim.tick % TICKS_PER_DAY === 0) dailyClose(sim);
  },
};

/** Income / expenses over the last 24 h, from cumulative snapshots. */
export function rolling24h(sim: Simulation): { income: number; expenses: number } {
  const e = sim.economy;
  const first = e.cumRing.length > 0 ? e.cumRing[0] : [0, 0];
  return { income: e.cumIncome - first[0], expenses: e.cumExpenses - first[1] };
}

export function ledgerTotals(l: Record<string, number>): { income: number; expenses: number } {
  let income = 0;
  let expenses = 0;
  for (const k of INCOME_KEYS) income += l[k];
  for (const k of EXPENSE_KEYS) expenses += l[k];
  return { income, expenses };
}

export function closeBusiness(sim: Simulation, b: Building, reason: string, days: number): void {
  if (b.closed) return;
  b.closed = true;
  b.closedUntil = days > 0 ? sim.tick + days * TICKS_PER_DAY : -1;
  const n = layoff(sim, b);
  sim.logEvent('warn', `${CATALOG[b.kind].label} #${b.id} closed (${reason}); ${n} jobs lost`);
}

export function reopenBusiness(sim: Simulation, b: Building): void {
  if (!b.closed) return;
  b.closed = false;
  b.closedUntil = 0;
  b.lossDays = 0;
  b.profitEma = 0;
  sim.logEvent('info', `${CATALOG[b.kind].label} #${b.id} reopened`);
}

export function dailyClose(sim: Simulation): void {
  const p = sim.policy;
  const day = dayOf(sim.tick) - 1;

  // Households: rent (property tax share to the city), pensions, welfare.
  for (const c of sim.citizens.values()) {
    if (c.age !== AgeGroup.Child && c.homeId >= 0) {
      const home = sim.buildings.get(c.homeId);
      if (home) {
        const rent = CATALOG[home.kind].rent;
        c.money -= rent;
        sim.addCity('propertyTax', rent * p.propertyTax);
      }
    }
    if (c.age === AgeGroup.Senior) c.money += PENSION;
    if (c.age === AgeGroup.Adult && c.jobId < 0) {
      c.money += WELFARE;
      sim.addCity('welfare', WELFARE);
    }
    c.unhappyDays = c.happiness < 25 ? c.unhappyDays + 1 : 0;
    c.brokeDays = c.age !== AgeGroup.Child && c.money < 0 ? c.brokeDays + 1 : 0;
  }

  // Buildings: upkeep, business performance, reopening.
  for (const b of sim.buildings.values()) {
    const def = CATALOG[b.kind];
    if (def.public) sim.addCity('services', def.upkeep);
    else if (def.jobs > 0) {
      if (!b.closed) b.expensesToday += def.upkeep;
      const profit = b.revenueToday - b.expensesToday;
      b.profitEma = b.profitEma * 0.6 + profit * 0.4;
      if (!b.closed) {
        b.lossDays = profit < 0 ? b.lossDays + 1 : 0;
        if (b.lossDays >= 7) closeBusiness(sim, b, 'sustained losses', 4);
      } else if (b.closedUntil > 0 && sim.tick >= b.closedUntil) {
        reopenBusiness(sim, b);
      }
    }
    b.revenueYesterday = b.revenueToday;
    b.expensesYesterday = b.expensesToday;
    b.customersYesterday = b.customersToday;
    b.revenueToday = 0;
    b.expensesToday = 0;
    b.customersToday = 0;
  }

  // Infrastructure.
  let streets = 0;
  let avenues = 0;
  for (let c = 0; c < sim.grid.size; c++) {
    const t = sim.grid.roadType[c];
    if (t === ROAD_AVENUE) avenues++;
    else if (t !== 0) streets++;
  }
  sim.addCity('roads', streets * ROAD_UPKEEP.street + avenues * ROAD_UPKEEP.avenue);
  let buses = 0;
  for (const r of sim.routes.values()) buses += r.busIds.length;
  sim.addCity('transit', buses * BUS_DAILY_COST);

  for (const s of sim.stops.values()) {
    s.boardingsYesterday = s.boardingsToday;
    s.waitTicksYesterday = s.waitTicksToday;
    s.boardingsToday = 0;
    s.waitTicksToday = 0;
  }
  for (const r of sim.routes.values()) {
    r.ridersYesterday = r.ridersToday;
    r.ridersToday = 0;
  }

  const e = sim.economy;
  const totals = ledgerTotals(e.today);
  e.history.push({ day, income: totals.income, expenses: totals.expenses, balance: e.balance });
  if (e.history.length > 180) e.history.shift();
  e.yesterday = e.today;
  e.today = emptyLedger();
  e.energyMWhYesterday = e.energyMWhToday;
  e.energyMWhToday = 0;
}
