import { describe, expect, it } from 'vitest';
import { Activity, AgeGroup, Mode, Purpose } from '../../src/engine/core/types';
import { decide } from '../../src/engine/agents/behavior';
import { chooseDestination, chooseMode } from '../../src/engine/agents/choice';
import { hourOf } from '../../src/engine/core/clock';
import { TICKS_PER_HOUR } from '../../src/engine/core/constants';
import { build, employ, resident, road, smallTown } from './helpers';

const runUntilHour = (sim: ReturnType<typeof smallTown>['sim'], hour: number) => {
  while (hourOf(sim.tick) < hour || hourOf(sim.tick) > hour + 1) sim.step();
};

describe('citizen agents — state transitions', () => {
  it('wakes up, commutes and starts working during its shift', () => {
    const t = smallTown();
    const c = resident(t.sim, t.home);
    employ(t.sim, c, t.office);
    expect(c.activity).toBe(Activity.Sleeping);
    runUntilHour(t.sim, 10);
    expect(c.location).toBe(t.office);
    expect(c.activity).toBe(Activity.Working);
    expect(c.tripsCompleted).toBeGreaterThanOrEqual(1);
    expect(c.lastCommuteMin).toBeGreaterThan(0);
  });

  it('leaves work after the shift and goes back home at night', () => {
    const t = smallTown();
    const c = resident(t.sim, t.home);
    employ(t.sim, c, t.office);
    runUntilHour(t.sim, 18.5);
    expect(c.location).not.toBe(t.office);
    runUntilHour(t.sim, 23.95);
    expect(c.location).toBe(t.home);
    expect(c.activity).toBe(Activity.Sleeping);
  });

  it('children attend school on weekdays', () => {
    const t = smallTown();
    const kid = resident(t.sim, t.home2, AgeGroup.Child);
    kid.schoolId = t.school;
    t.sim.buildings.get(t.school)!.students.push(kid.id);
    employ(t.sim, resident(t.sim, t.home2), t.school); // a school without teachers does not operate
    runUntilHour(t.sim, 11);
    expect(kid.location).toBe(t.school);
    expect(kid.activity).toBe(Activity.School);
  });

  it('eats at home when hungry and groceries are available', () => {
    const t = smallTown(1, 8);
    const c = resident(t.sim, t.home);
    c.hunger = 80;
    c.groceries = 50;
    c.activity = Activity.Home;
    decide(t.sim, c);
    expect(c.activity).toBe(Activity.Eating);
    expect(c.hunger).toBeLessThan(20);
    expect(c.groceries).toBe(35);
  });

  it('seeks hospital care when health is critical', () => {
    const t = smallTown(1, 10);
    employ(t.sim, resident(t.sim, t.home2), t.hospital); // hospitals need staff to operate
    const c = resident(t.sim, t.home);
    c.activity = Activity.Home;
    c.health = 20;
    decide(t.sim, c);
    expect(c.activity).toBe(Activity.Traveling);
    expect(c.destination).toBe(t.hospital);
    expect(c.purpose).toBe(Purpose.Health);
  });

  it('keeps building occupancy counters consistent with agent activities', () => {
    const t = smallTown();
    const cs = [];
    for (let i = 0; i < 30; i++) {
      const c = resident(t.sim, i % 2 ? t.home2 : t.home2);
      if (c.age === AgeGroup.Adult) employ(t.sim, c, i % 3 === 0 ? t.shop : t.office);
      cs.push(c);
    }
    for (let h = 0; h < 30; h++) {
      t.sim.stepMany(TICKS_PER_HOUR);
      for (const b of t.sim.buildings.values()) {
        let workers = 0;
        let visitors = 0;
        for (const c of t.sim.citizens.values()) {
          if (c.location !== b.id) continue;
          if (c.activity === Activity.Working) workers++;
          if ([Activity.School, Activity.Shopping, Activity.Eating, Activity.Leisure, Activity.Hospital].includes(c.activity as never)) visitors++;
        }
        expect(b.workersPresent).toBe(workers);
        expect(b.visitors).toBe(visitors);
      }
    }
  });
});

describe('destination & mode choice', () => {
  it('chooses an open, reachable commercial building for shopping', () => {
    const t = smallTown(1, 10);
    const c = resident(t.sim, t.home);
    employ(t.sim, resident(t.sim, t.home2), t.shop); // shop needs staff to operate
    for (let i = 0; i < 50; i++) expect(chooseDestination(t.sim, c, Purpose.Shop)).toBe(t.shop);
  });

  it('never chooses destinations on a disconnected road network', () => {
    const t = smallTown(1, 10);
    road(t.sim, 21, 20, 23, 20); // isolated road
    const isolated = build(t.sim, 'mall', 21, 21);
    employ(t.sim, resident(t.sim, t.home2), isolated);
    employ(t.sim, resident(t.sim, t.home2), t.shop);
    const c = resident(t.sim, t.home);
    for (let i = 0; i < 100; i++) expect(chooseDestination(t.sim, c, Purpose.Shop)).not.toBe(isolated);
  });

  it('respects opening hours', () => {
    const t = smallTown(1, 23);
    employ(t.sim, resident(t.sim, t.home2), t.shop);
    const c = resident(t.sim, t.home);
    expect(chooseDestination(t.sim, c, Purpose.Shop)).toBe(-1);
  });

  it('only offers the car to adults whose car is parked at the origin', () => {
    const t = smallTown(1, 8);
    const c = resident(t.sim, t.home);
    const office = t.sim.buildings.get(t.office)!;
    const home = t.sim.buildings.get(t.home)!;
    c.hasCar = false;
    c.carAt = -1;
    for (let i = 0; i < 100; i++) expect(chooseMode(t.sim, c, home.id, home.accessCell, office.accessCell).mode).not.toBe(Mode.Car);
    c.hasCar = true;
    c.carAt = t.office; // car left at work
    for (let i = 0; i < 100; i++) expect(chooseMode(t.sim, c, home.id, home.accessCell, office.accessCell).mode).not.toBe(Mode.Car);
    c.carAt = home.id;
    const modes = new Set<number>();
    for (let i = 0; i < 200; i++) modes.add(chooseMode(t.sim, c, home.id, home.accessCell, office.accessCell).mode);
    expect(modes.has(Mode.Car)).toBe(true);
    const kid = resident(t.sim, t.home, AgeGroup.Child);
    kid.hasCar = true;
    kid.carAt = home.id;
    for (let i = 0; i < 100; i++) expect(chooseMode(t.sim, kid, home.id, home.accessCell, office.accessCell).mode).not.toBe(Mode.Car);
  });
});
