import { TICKS_PER_MINUTE } from '../core/constants';
import type { Simulation } from '../core/simulation';
import { Activity, Mode, WalkStage, type Citizen } from '../core/types';
import { chooseMode } from '../agents/choice';
import { setActivity } from '../agents/presence';
import type { System } from './index';

/**
 * Trip creation: turns destination decisions into concrete trips. Runs mode
 * choice (car / bus / walk) and queues a path request for the path system.
 */
export const tripSystem: System = {
  name: 'trips',
  update(sim) {
    if (sim.tripRequests.length === 0) return;
    const requests = sim.tripRequests;
    sim.tripRequests = [];
    for (const id of requests) {
      const c = sim.citizens.get(id);
      if (!c || c.activity !== Activity.Traveling) continue;
      const origin = sim.buildings.get(c.tripOriginBuilding);
      const dest = sim.buildings.get(c.destination);
      if (!origin || !dest || dest.accessCell < 0 || origin.accessCell < 0) {
        failTrip(sim, c);
        continue;
      }
      const plan = chooseMode(sim, c, origin.id, origin.accessCell, dest.accessCell);
      c.mode = plan.mode;
      c.location = -1;
      c.tripStart = sim.tick;
      c.tripFreeFlow = 0;
      sim.counters.tripsStarted++;
      if (plan.mode === Mode.Car) {
        c.carAt = -1;
        sim.pathRequests.push({
          citizenId: c.id,
          mode: Mode.Car,
          from: origin.accessCell,
          to: dest.accessCell,
          destBuilding: dest.id,
          purpose: c.purpose,
          stage: WalkStage.ToDest,
        });
      } else if (plan.mode === Mode.Bus) {
        c.busRoute = plan.routeId;
        c.boardStop = plan.boardStop;
        c.alightStop = plan.alightStop;
        const stop = sim.stops.get(plan.boardStop)!;
        sim.pathRequests.push({
          citizenId: c.id,
          mode: Mode.Walk,
          from: origin.accessCell,
          to: stop.cell,
          destBuilding: dest.id,
          purpose: c.purpose,
          stage: WalkStage.ToStop,
        });
      } else {
        sim.pathRequests.push({
          citizenId: c.id,
          mode: Mode.Walk,
          from: origin.accessCell,
          to: dest.accessCell,
          destBuilding: dest.id,
          purpose: c.purpose,
          stage: WalkStage.ToDest,
        });
      }
    }
  },
};

/** Trip could not be routed: the citizen stays where it started and retries later. */
export function failTrip(sim: Simulation, c: Citizen): void {
  sim.counters.tripsFailed++;
  c.failedTrips++;
  const origin = sim.buildings.get(c.tripOriginBuilding);
  if (c.carAt === -1 && c.hasCar && origin) c.carAt = origin.id;
  c.location = origin ? origin.id : c.homeId;
  c.activity = Activity.Home;
  c.busRoute = -1;
  setActivity(sim, c, Activity.Home, sim.tick + 10 * TICKS_PER_MINUTE);
}
