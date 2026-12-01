import { dayOf, hourOf, isWeekend, tickAtHour } from '../core/clock';
import { TICKS_PER_HOUR, TICKS_PER_MINUTE } from '../core/constants';
import type { Simulation } from '../core/simulation';
import { Activity, AgeGroup, Purpose, type Citizen } from '../core/types';
import { CATALOG } from '../world/catalog';
import { chooseDestination } from './choice';
import { isOperational, requestTrip, setActivity } from './presence';
import { isNight, isWorkday, shiftEnd, shiftStart } from './schedule';

/**
 * Citizen decision rules — a priority-ordered, needs-driven state machine.
 *
 * Evaluated once per simulated minute per citizen (staggered across 12
 * buckets). Rules, highest priority first:
 *   1. Health emergency        -> hospital
 *   2. Continue current activity until it ends (lunch break during work)
 *   3. Night                   -> go home / sleep
 *   4. Hunger                  -> eat at home or eat out
 *   5. Work / school schedule  -> commute, departure time adapts to experienced commute
 *   6. Low groceries           -> shopping trip
 *   7. Low social need         -> leisure (parks, recreation, commercial)
 *   8. Otherwise               -> return home / stay home
 */
export function decide(sim: Simulation, c: Citizen): void {
  if (c.activity === Activity.Traveling || c.activity === Activity.WaitingBus) return;
  const t = sim.tick;
  if (c.location < 0) return;
  const here = sim.buildings.get(c.location);
  if (!here) return;
  const hour = hourOf(t);
  const day = dayOf(t);
  const weekend = isWeekend(t);
  const rng = sim.rng;

  // 1. Health emergency.
  if (c.health < 30 && c.activity !== Activity.Hospital) {
    if (CATALOG[here.kind].category === 'hospital' && isOperational(here)) {
      setActivity(sim, c, Activity.Hospital, t + TICKS_PER_HOUR);
      return;
    }
    const h = chooseDestination(sim, c, Purpose.Health);
    if (h >= 0 && requestTrip(sim, c, h, Purpose.Health)) return;
  }

  // 2. Ongoing activity.
  if (c.activityUntil > t) {
    if (c.activity === Activity.Working && c.lunchDay !== day && hour >= 11.75 && hour < 13.5 && c.hunger >= 40) {
      c.lunchDay = day;
      if (rng.chance(0.3)) {
        const d = chooseDestination(sim, c, Purpose.Eat);
        if (d >= 0 && d !== c.location && requestTrip(sim, c, d, Purpose.Eat)) return;
      }
      c.hunger = Math.max(0, c.hunger - 45); // packed lunch
    }
    return;
  }

  // Activity finished: bookkeeping.
  if (c.activity === Activity.Working) c.workDoneDay = day;
  else if (c.activity === Activity.School) c.schoolDoneDay = day;
  else if (c.activity === Activity.Hospital && c.health < 70 && isOperational(here)) {
    c.activityUntil = t + TICKS_PER_HOUR;
    return;
  }

  const atHome = c.location === c.homeId;

  // 3. Night.
  if (isNight(c, hour)) {
    if (atHome || c.homeId < 0) {
      if (c.activity !== Activity.Sleeping) setActivity(sim, c, Activity.Sleeping);
      return;
    }
    goHome(sim, c);
    return;
  }
  if (c.activity === Activity.Sleeping) setActivity(sim, c, Activity.Home);

  // 4. Hunger.
  if (c.hunger >= 55) {
    if (atHome && (c.age === AgeGroup.Child || c.groceries >= 10)) {
      if (c.age !== AgeGroup.Child) c.groceries -= 15;
      c.hunger = Math.max(0, c.hunger - 70);
      setActivity(sim, c, Activity.Eating, t + 30 * TICKS_PER_MINUTE);
      return;
    }
    if (c.age !== AgeGroup.Child && c.money > 12) {
      const d = chooseDestination(sim, c, Purpose.Eat);
      if (d >= 0 && d !== c.location && requestTrip(sim, c, d, Purpose.Eat)) return;
    }
  }

  // 5a. Work.
  if (c.age === AgeGroup.Adult && c.jobId >= 0 && c.workDoneDay !== day) {
    const job = sim.buildings.get(c.jobId);
    if (job && isOperational(job)) {
      const def = CATALOG[job.kind];
      if (isWorkday(c, def, t)) {
        const start = shiftStart(c, def);
        const end = shiftEnd(c, def);
        const depart = start - (c.expectedCommuteMin + 10) / 60;
        if (hour >= depart && hour < end - 0.75) {
          if (c.location === c.jobId) {
            setActivity(sim, c, Activity.Working, tickAtHour(t, end));
            return;
          }
          if (requestTrip(sim, c, c.jobId, Purpose.Work)) return;
        }
      }
    }
  }

  // 5b. School.
  if (c.age === AgeGroup.Child && c.schoolId >= 0 && c.schoolDoneDay !== day && !weekend) {
    const school = sim.buildings.get(c.schoolId);
    if (school && isOperational(school)) {
      const def = CATALOG[school.kind];
      const depart = def.shiftStart + 0.25 - (c.expectedCommuteMin + 10) / 60;
      if (hour >= depart && hour < def.shiftEnd - 1) {
        if (c.location === c.schoolId) {
          setActivity(sim, c, Activity.School, tickAtHour(t, def.shiftEnd));
          return;
        }
        if (requestTrip(sim, c, c.schoolId, Purpose.School)) return;
      }
    }
  }

  // 6. Shopping.
  if (c.age !== AgeGroup.Child && c.groceries < 30 && hour >= 8 && hour < 20 && c.money > 30 && rng.chance(0.08)) {
    const d = chooseDestination(sim, c, Purpose.Shop);
    if (d >= 0 && d !== c.location && requestTrip(sim, c, d, Purpose.Shop)) return;
  }

  // 7. Leisure.
  const leisureWindow =
    c.age === AgeGroup.Senior ? hour >= 9 && hour < 19 : weekend ? hour >= 10 && hour < 20 : hour >= 16 && hour < 21;
  if (leisureWindow && c.social < 55 && c.energy > 30) {
    const p = 0.004 + 0.012 * c.sociability;
    if (rng.chance(p)) {
      const d = chooseDestination(sim, c, Purpose.Leisure);
      if (d >= 0 && d !== c.location && requestTrip(sim, c, d, Purpose.Leisure)) return;
    }
  }

  // 8. Home.
  if (!atHome) {
    goHome(sim, c);
    return;
  }
  if (c.activity !== Activity.Home) setActivity(sim, c, Activity.Home);
}

export function goHome(sim: Simulation, c: Citizen): void {
  if (c.homeId < 0 || c.location === c.homeId) {
    setActivity(sim, c, Activity.Home);
    return;
  }
  if (!requestTrip(sim, c, c.homeId, Purpose.Home)) {
    // Stranded (e.g. no road access): idle here and retry in 10 minutes.
    setActivity(sim, c, Activity.Home, sim.tick + 10 * TICKS_PER_MINUTE);
  }
}
