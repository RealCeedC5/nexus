import { hourOf } from '../core/clock';
import type { Simulation } from '../core/simulation';
import { Activity, AgeGroup, Mode, Purpose, type Citizen } from '../core/types';

/** Create a citizen living in `homeId`, with traits sampled from the seeded RNG. */
export function createCitizen(sim: Simulation, homeId: number, forcedAge?: AgeGroup): Citizen {
  const rng = sim.rng;
  const r = rng.next();
  const age: AgeGroup = forcedAge ?? (r < 0.2 ? AgeGroup.Child : r < 0.86 ? AgeGroup.Adult : AgeGroup.Senior);
  const education =
    age === AgeGroup.Child
      ? 1
      : rng.weightedIndex(age === AgeGroup.Adult ? [0.1, 0.3, 0.4, 0.2] : [0.25, 0.35, 0.3, 0.1]);
  const carP = age === AgeGroup.Adult ? [0.35, 0.55, 0.72, 0.85][education] : age === AgeGroup.Senior ? 0.5 : 0;
  const hasCar = rng.chance(carP);
  const money =
    age === AgeGroup.Child ? 0 : age === AgeGroup.Senior ? 800 + rng.next() * 1500 : 300 + education * 300 + rng.next() * 600;
  const wake =
    age === AgeGroup.Senior ? rng.normal(6.4, 0.4, 5, 8.5) : age === AgeGroup.Child ? rng.normal(6.8, 0.25, 6, 7.5) : rng.normal(6.4, 0.45, 5, 8.5);
  const sleep = age === AgeGroup.Child ? rng.normal(21.2, 0.4, 20, 22.5) : rng.normal(22.7, 0.5, 21.2, 23.9);
  const id = sim.nextId.citizen++;
  const night = (h: number) => h >= sleep || h < wake;
  const c: Citizen = {
    id,
    age,
    education,
    homeId,
    jobId: -1,
    schoolId: -1,
    hasCar,
    carAt: hasCar ? homeId : -1,
    money,
    happiness: 60,
    health: rng.normal(80, 6, 50, 98),
    energy: rng.range(65, 95),
    hunger: rng.range(10, 40),
    social: rng.range(50, 85),
    groceries: rng.range(40, 85),
    activity: night(hourOf(sim.tick)) ? Activity.Sleeping : Activity.Home,
    location: homeId,
    destination: -1,
    purpose: Purpose.Home,
    activityUntil: 0,
    mode: Mode.Walk,
    tripStart: 0,
    tripFreeFlow: 0,
    tripOriginCell: -1,
    tripOriginBuilding: -1,
    vehicleId: -1,
    walkerId: -1,
    busRoute: -1,
    boardStop: -1,
    alightStop: -1,
    stopArrivalTick: 0,
    wake,
    sleep,
    shiftJitter: rng.normal(0, 0.2, -0.4, 0.4),
    sociability: rng.next(),
    expectedCommuteMin: 12,
    lastCommuteMin: 0,
    workDoneDay: 0,
    schoolDoneDay: 0,
    lunchDay: 0,
    infection: 0,
    infectedUntil: 0,
    unhappyDays: 0,
    brokeDays: 0,
    failedTrips: 0,
    tripsCompleted: 0,
    arrivedTick: sim.tick,
  };
  return c;
}
