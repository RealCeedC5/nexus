import { sameComponent } from '../world/roadGraph';
import { CATALOG } from '../world/catalog';
import type { Simulation } from '../core/simulation';
import { Activity, AgeGroup, type Building, type Citizen, type Purpose } from '../core/types';

/** Keep building occupancy counters in sync with citizen activities. */
export function presenceDelta(sim: Simulation, c: Citizen, sign: 1 | -1): void {
  if (c.location < 0) return;
  const b = sim.buildings.get(c.location);
  if (!b) return;
  switch (c.activity) {
    case Activity.Working:
      b.workersPresent = Math.max(0, b.workersPresent + sign);
      break;
    case Activity.School:
    case Activity.Shopping:
    case Activity.Eating:
    case Activity.Leisure:
    case Activity.Hospital:
      b.visitors = Math.max(0, b.visitors + sign);
      break;
    default:
      break;
  }
}

export function setActivity(sim: Simulation, c: Citizen, activity: Activity, until = 0): void {
  presenceDelta(sim, c, -1);
  c.activity = activity;
  c.activityUntil = until;
  presenceDelta(sim, c, 1);
}

/** Business / service can operate: not closed, powered, connected and (if it employs people) staffed. */
export function isOperational(b: Building): boolean {
  if (b.closed || b.outage > 0 || b.accessCell < 0) return false;
  const def = CATALOG[b.kind];
  if (def.jobs > 0 && def.category !== 'park' && b.employees.length === 0) return false;
  return true;
}

/**
 * Ask the trip system to move a citizen from its current building to `destId`.
 * Fails (returns false) when either end has no road access or they are on
 * disconnected road networks — citizens never "teleport".
 */
export function requestTrip(sim: Simulation, c: Citizen, destId: number, purpose: Purpose): boolean {
  if (c.location < 0 || c.activity === Activity.Traveling) return false;
  const origin = sim.buildings.get(c.location);
  const dest = sim.buildings.get(destId);
  if (
    !origin ||
    !dest ||
    origin.accessCell < 0 ||
    dest.accessCell < 0 ||
    !sameComponent(sim.graph, origin.accessCell, dest.accessCell)
  ) {
    c.failedTrips++;
    sim.counters.tripsFailed++;
    return false;
  }
  presenceDelta(sim, c, -1);
  c.activity = Activity.Traveling;
  c.activityUntil = 0;
  c.destination = destId;
  c.purpose = purpose;
  c.tripOriginBuilding = origin.id;
  c.tripOriginCell = origin.accessCell;
  sim.tripRequests.push(c.id);
  return true;
}

/** Citizen pays for goods/services at a business. Price includes sales tax. */
export function purchase(sim: Simulation, c: Citizen, b: Building, price: number): boolean {
  if (c.age === AgeGroup.Child) price = 0;
  if (price > 0 && c.money < price) return false;
  if (price > 0) {
    const tax = price * sim.policy.salesTax;
    c.money -= price;
    b.revenueToday += price - tax;
    sim.addCity('salesTax', tax);
  }
  b.customersToday++;
  return true;
}
