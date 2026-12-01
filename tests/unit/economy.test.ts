import { describe, expect, it } from 'vitest';
import { Activity } from '../../src/engine/core/types';
import { TICKS_PER_DAY, TICKS_PER_HOUR } from '../../src/engine/core/constants';
import { tickAtHour } from '../../src/engine/core/clock';
import { setActivity } from '../../src/engine/agents/presence';
import { dailyClose } from '../../src/engine/systems/economy';
import { CATALOG, WAGE_BY_TIER } from '../../src/engine/world/catalog';
import { employ, resident, smallTown } from './helpers';

describe('economy', () => {
  it('pays wages, withholds income tax and credits the city', () => {
    const t = smallTown(1, 9);
    const c = resident(t.sim, t.home);
    employ(t.sim, c, t.office);
    c.location = t.office;
    setActivity(t.sim, c, Activity.Working, tickAtHour(t.sim.tick, 17));
    const money0 = c.money;
    const tax0 = t.sim.economy.today.incomeTax;
    const exp0 = t.sim.buildings.get(t.office)!.expensesToday;
    t.sim.stepMany(TICKS_PER_HOUR);
    const wage = WAGE_BY_TIER[CATALOG.office.jobTier];
    expect(c.money - money0).toBeCloseTo(wage * (1 - t.sim.policy.incomeTax), 6);
    expect(t.sim.economy.today.incomeTax - tax0).toBeCloseTo(wage * t.sim.policy.incomeTax, 6);
    expect(t.sim.buildings.get(t.office)!.expensesToday - exp0).toBeCloseTo(wage, 6);
    expect(t.sim.buildings.get(t.office)!.revenueToday).toBeGreaterThan(0);
  });

  it('charges rent at the nightly close and records property tax', () => {
    const t = smallTown(1, 12);
    const c = resident(t.sim, t.home);
    const money0 = c.money;
    const pt0 = t.sim.economy.today.propertyTax;
    dailyClose(t.sim);
    const rent = CATALOG.house.rent;
    expect(c.money).toBeCloseTo(money0 - rent + 25, 6); // unemployed adult receives welfare
    expect(t.sim.economy.yesterday.propertyTax - pt0).toBeCloseTo(rent * t.sim.policy.propertyTax, 6);
  });

  it('closes a business after 7 consecutive loss-making days and lays off staff', () => {
    const t = smallTown(1, 12);
    const worker = resident(t.sim, t.home);
    employ(t.sim, worker, t.shop);
    const shop = t.sim.buildings.get(t.shop)!;
    for (let d = 0; d < 6; d++) {
      shop.expensesToday = 400;
      dailyClose(t.sim);
      expect(shop.closed).toBe(false);
    }
    shop.expensesToday = 400;
    dailyClose(t.sim);
    expect(shop.closed).toBe(true);
    expect(worker.jobId).toBe(-1);
    expect(shop.employees).toHaveLength(0);
  });

  it('keeps the city ledger consistent with the balance', () => {
    const t = smallTown();
    for (let i = 0; i < 12; i++) employ(t.sim, resident(t.sim, t.home2), i % 2 ? t.office : t.shop);
    const e = t.sim.economy;
    const b0 = e.balance;
    const i0 = e.cumIncome;
    const x0 = e.cumExpenses;
    t.sim.stepMany(TICKS_PER_DAY);
    expect(e.balance - b0).toBeCloseTo(e.cumIncome - i0 - (e.cumExpenses - x0), 4);
    expect(e.history.length).toBe(1);
    expect(e.cumExpenses - x0).toBeGreaterThan(0);
  });
});
