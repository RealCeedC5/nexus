import { hourOf, isWeekend, tickAtHour } from '../core/clock';
import { TICKS_PER_HOUR, TICKS_PER_MINUTE } from '../core/constants';
import type { Simulation } from '../core/simulation';
import { Activity, AgeGroup, Mode, Purpose, WalkStage, type Citizen } from '../core/types';
import { CATALOG, isOpenAt } from '../world/catalog';
import { isOperational, purchase, setActivity } from '../agents/presence';
import { isNight, shiftEnd } from '../agents/schedule';
import type { System } from './index';

export const PRICES = { groceries: 28, meal: 12, leisure: 16 } as const;

/** Arrivals become activities: work shifts, purchases, leisure, treatment. */
export const activitySystem: System = {
  name: 'activities',
  update(sim) {
    if (sim.arrivals.length === 0) return;
    const arrivals = sim.arrivals;
    sim.arrivals = [];
    for (const a of arrivals) {
      const c = sim.citizens.get(a.citizenId);
      if (c) arrive(sim, c, a.building, a.cell, a.mode);
    }
  },
};

function recordTrip(sim: Simulation, c: Citizen, mode: Mode): void {
  const duration = sim.tick - c.tripStart;
  const b = sim.metrics.currentTrips;
  b.count++;
  b.byMode[mode]++;
  if (c.purpose === Purpose.Work) {
    b.workCount++;
    b.workDurTicks += duration;
  }
  if (mode === Mode.Car && c.tripFreeFlow >= 120) {
    b.carCount++;
    b.carDurSec += duration * 5;
    b.carFreeFlowSec += c.tripFreeFlow;
  }
  sim.counters.tripsCompleted++;
  c.tripsCompleted++;
  if (c.purpose === Purpose.Work || c.purpose === Purpose.School) {
    c.lastCommuteMin = duration / TICKS_PER_MINUTE;
    c.expectedCommuteMin = c.expectedCommuteMin * 0.7 + c.lastCommuteMin * 0.3;
  }
}

export function arrive(sim: Simulation, c: Citizen, buildingId: number, cell: number, mode: Mode): void {
  recordTrip(sim, c, mode);
  c.vehicleId = -1;
  c.walkerId = -1;
  c.busRoute = -1;
  const b = sim.buildings.get(buildingId);
  if (!b) {
    // Destination was demolished while travelling: head home on foot.
    const home = sim.buildings.get(c.homeId);
    if (home && home.accessCell >= 0 && home.id !== buildingId) {
      c.destination = home.id;
      c.purpose = Purpose.Home;
      c.mode = Mode.Walk;
      c.tripStart = sim.tick;
      c.activity = Activity.Traveling;
      sim.pathRequests.push({ citizenId: c.id, mode: Mode.Walk, from: cell, to: home.accessCell, destBuilding: home.id, purpose: Purpose.Home, stage: WalkStage.ToDest });
    }
    return;
  }
  c.location = b.id;
  c.activity = Activity.Home;
  c.activityUntil = 0;
  if (mode === Mode.Car && c.hasCar) c.carAt = b.id;
  startActivity(sim, c);
}

function startActivity(sim: Simulation, c: Citizen): void {
  const b = sim.buildings.get(c.location)!;
  const def = CATALOG[b.kind];
  const t = sim.tick;
  const hour = hourOf(t);
  const rng = sim.rng;
  const open = isOpenAt(def, hour, isWeekend(t)) && isOperational(b);
  switch (c.purpose) {
    case Purpose.Home:
      setActivity(sim, c, isNight(c, hour) ? Activity.Sleeping : Activity.Home);
      return;
    case Purpose.Work: {
      if (b.id === c.jobId && isOperational(b)) {
        const end = tickAtHour(t, shiftEnd(c, def));
        if (end > t) {
          setActivity(sim, c, Activity.Working, end);
          return;
        }
      }
      setActivity(sim, c, Activity.Home);
      return;
    }
    case Purpose.School:
      if (b.id === c.schoolId && isOperational(b)) {
        setActivity(sim, c, Activity.School, tickAtHour(t, def.shiftEnd));
        return;
      }
      setActivity(sim, c, Activity.Home);
      return;
    case Purpose.Shop:
      if (open && purchase(sim, c, b, PRICES.groceries)) {
        c.groceries = Math.min(100, c.groceries + 60);
        setActivity(sim, c, Activity.Shopping, t + rng.int(25, 45) * TICKS_PER_MINUTE);
        return;
      }
      break;
    case Purpose.Eat:
      if (open && purchase(sim, c, b, PRICES.meal)) {
        c.hunger = 0;
        setActivity(sim, c, Activity.Eating, t + rng.int(25, 40) * TICKS_PER_MINUTE);
        return;
      }
      break;
    case Purpose.Leisure: {
      if (!open) break;
      let ok = true;
      if (def.category === 'commercial') ok = purchase(sim, c, b, PRICES.leisure);
      else if (def.fee > 0 && c.age !== AgeGroup.Child) {
        if (c.money >= def.fee) {
          c.money -= def.fee;
          sim.addCity('fees', def.fee);
        } else ok = false;
      }
      if (ok) {
        c.social = Math.min(100, c.social + 25);
        c.happiness = Math.min(100, c.happiness + 2);
        setActivity(sim, c, Activity.Leisure, t + rng.int(60, 120) * TICKS_PER_MINUTE);
        return;
      }
      break;
    }
    case Purpose.Health:
      if (def.category === 'hospital' && isOperational(b)) {
        setActivity(sim, c, Activity.Hospital, t + TICKS_PER_HOUR);
        return;
      }
      break;
  }
  // Could not do what they came for (closed, unaffordable...): decide again next minute.
  setActivity(sim, c, Activity.Home);
}
