/** Hourly aggregate of completed trips (keeps rolling 24 h stats O(24) and saves small). */
export interface TripBucket {
  hourTick: number;
  count: number;
  byMode: [number, number, number];
  workCount: number;
  workDurTicks: number;
  carCount: number;
  carDurSec: number;
  carFreeFlowSec: number;
}

export function emptyTripBucket(hourTick: number): TripBucket {
  return { hourTick, count: 0, byMode: [0, 0, 0], workCount: 0, workDurTicks: 0, carCount: 0, carDurSec: 0, carFreeFlowSec: 0 };
}

/** One hourly sample of city-wide metrics. Every value is computed from simulation state. */
export interface MetricSample {
  tick: number;
  day: number;
  hour: number;
  population: number;
  density: number;
  employmentRate: number;
  unemploymentRate: number;
  happiness: number;
  health: number;
  congestion: number;
  tti: number;
  avgCommute: number;
  roadUtilization: number;
  vehicles: number;
  walkers: number;
  transitRiders: number;
  healthcareCoverage: number;
  educationCoverage: number;
  commercialDemand: number;
  residentialDemand: number;
  workplaceDemand: number;
  income: number;
  expenses: number;
  balance: number;
  pollution: number;
  energyMW: number;
  tripsPerHour: number;
  businessesStruggling: number;
  businessesClosed: number;
}

export type MetricKey = Exclude<keyof MetricSample, 'tick' | 'day' | 'hour'>;

export interface LiveStats {
  tick: number;
  vehiclesMoving: number;
  vehiclesBlocked: number;
  vehiclesEntering: number;
  buses: number;
  emergency: number;
  walkers: number;
  waitingAtStops: number;
  busPassengers: number;
  congestion: number;
  roadUtilization: number;
  energyMW: number;
  activityCounts: number[];
}

export interface MetricsState {
  history: MetricSample[];
  latest: MetricSample | null;
  live: LiveStats;
  /** Last 24 closed hourly buckets (oldest first). */
  tripBuckets: TripBucket[];
  currentTrips: TripBucket;
  hourAcc: { congestionSum: number; utilSum: number; samples: number };
}

export const MAX_HISTORY = 24 * 60;

export function emptyLive(): LiveStats {
  return {
    tick: 0,
    vehiclesMoving: 0,
    vehiclesBlocked: 0,
    vehiclesEntering: 0,
    buses: 0,
    emergency: 0,
    walkers: 0,
    waitingAtStops: 0,
    busPassengers: 0,
    congestion: 0,
    roadUtilization: 0,
    energyMW: 0,
    activityCounts: new Array(10).fill(0),
  };
}

export function createMetricsState(): MetricsState {
  return {
    history: [],
    latest: null,
    live: emptyLive(),
    tripBuckets: [],
    currentTrips: emptyTripBucket(0),
    hourAcc: { congestionSum: 0, utilSum: 0, samples: 0 },
  };
}
