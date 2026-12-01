/**
 * Shared engine data types. Everything here is plain data (no methods) so the
 * whole world can be serialized, snapshotted for scenarios, and shipped to a
 * Web Worker without custom marshalling beyond typed-array conversion.
 */
import type { BuildingKind } from '../world/catalog';

export const AgeGroup = { Child: 0, Adult: 1, Senior: 2 } as const;
export type AgeGroup = (typeof AgeGroup)[keyof typeof AgeGroup];
export const AGE_LABELS = ['Child', 'Adult', 'Senior'] as const;

export const Activity = {
  Home: 0,
  Sleeping: 1,
  Traveling: 2,
  Working: 3,
  School: 4,
  Shopping: 5,
  Eating: 6,
  Leisure: 7,
  Hospital: 8,
  WaitingBus: 9,
} as const;
export type Activity = (typeof Activity)[keyof typeof Activity];
export const ACTIVITY_LABELS = [
  'At home',
  'Sleeping',
  'Traveling',
  'Working',
  'At school',
  'Shopping',
  'Eating',
  'Leisure',
  'In hospital',
  'Waiting for bus',
] as const;

export const Purpose = { Home: 0, Work: 1, School: 2, Shop: 3, Eat: 4, Leisure: 5, Health: 6 } as const;
export type Purpose = (typeof Purpose)[keyof typeof Purpose];
export const PURPOSE_LABELS = ['Home', 'Work', 'School', 'Shopping', 'Meal', 'Leisure', 'Healthcare'] as const;

export const Mode = { Car: 0, Bus: 1, Walk: 2 } as const;
export type Mode = (typeof Mode)[keyof typeof Mode];
export const MODE_LABELS = ['Car', 'Bus', 'Walk'] as const;

export const EDUCATION_LABELS = ['None', 'Primary', 'Secondary', 'Tertiary'] as const;
export const INCOME_LABELS = ['Low', 'Middle', 'High'] as const;

export interface Citizen {
  id: number;
  age: AgeGroup;
  education: number; // 0..3
  homeId: number; // building id, -1 = homeless
  jobId: number; // building id, -1 = none
  schoolId: number; // building id, -1 = none
  hasCar: boolean;
  carAt: number; // building id where the car is parked, -1 if none / in use
  money: number;

  // needs, all 0..100
  happiness: number;
  health: number;
  energy: number;
  hunger: number;
  social: number;
  groceries: number;

  activity: Activity;
  location: number; // building id where present, -1 while traveling
  destination: number; // building id of the current/next trip
  purpose: Purpose;
  activityUntil: number; // tick when the current activity ends (0 = open-ended)
  mode: Mode;

  // current trip
  tripStart: number;
  tripFreeFlow: number; // seconds at free-flow speed for the planned route
  tripOriginCell: number;
  tripOriginBuilding: number;
  vehicleId: number; // car vehicle id, -1
  walkerId: number; // pedestrian leg id, -1
  busRoute: number;
  boardStop: number;
  alightStop: number;
  stopArrivalTick: number;

  // schedule traits
  wake: number; // fractional hour
  sleep: number; // fractional hour
  shiftJitter: number; // hours
  sociability: number; // 0..1
  expectedCommuteMin: number;
  lastCommuteMin: number;
  workDoneDay: number;
  schoolDoneDay: number;
  lunchDay: number;

  // epidemiology (SIR)
  infection: 0 | 1 | 2;
  infectedUntil: number;

  unhappyDays: number;
  brokeDays: number;
  failedTrips: number;
  tripsCompleted: number;
  arrivedTick: number;
}

export const VehicleKind = { Car: 0, Bus: 1, Emergency: 2 } as const;
export type VehicleKind = (typeof VehicleKind)[keyof typeof VehicleKind];
export const VEHICLE_LABELS = ['Car', 'Bus', 'Emergency'] as const;

export const VState = { Entering: 0, Moving: 1, Blocked: 2, Dwelling: 3, OnScene: 4, Signal: 5 } as const;
export type VState = (typeof VState)[keyof typeof VState];
export const VSTATE_LABELS = ['Entering road', 'Moving', 'Blocked (congestion)', 'At stop', 'On scene', 'Red light'] as const;

export interface Vehicle {
  id: number;
  kind: VehicleKind;
  citizenId: number;
  /** Sequence of road cells. The vehicle is on link route[ri] -> route[ri + 1]. */
  route: Int32Array;
  ri: number;
  /** Metres travelled along the current link (0..CELL_METERS). */
  pos: number;
  carry: number;
  speed: number;
  state: VState;
  waitTicks: number;
  blockedTicks: number;
  seq: number; // FIFO order key on the current link
  linkEnterTick: number;
  startTick: number;
  freeFlow: number; // seconds
  destBuilding: number;
  destCell: number;
  purpose: Purpose;
  movedTick: number;
  reroutes: number;
  lane: number;
  // render geometry in cell units (current and previous tick, for interpolation)
  x: number;
  y: number;
  px: number;
  py: number;
  angle: number;
  // bus
  routeId: number;
  passengers: number[];
  dwellUntil: number;
  servedIndex: number;
  // emergency
  incidentId: number;
  returning: boolean;
}

export const WalkStage = { ToDest: 0, ToStop: 1, FromStop: 2 } as const;
export type WalkStage = (typeof WalkStage)[keyof typeof WalkStage];

export interface Walker {
  id: number;
  citizenId: number;
  path: Int32Array;
  i: number; // on segment path[i] -> path[i + 1]
  pos: number; // metres along the segment
  speed: number;
  stage: WalkStage;
  destBuilding: number;
  destCell: number;
  purpose: Purpose;
  startTick: number;
  x: number;
  y: number;
  px: number;
  py: number;
}

export interface BusStop {
  id: number;
  cell: number;
  name: string;
  waiting: number[]; // citizen ids (FIFO)
  boardingsToday: number;
  waitTicksToday: number;
  boardingsYesterday: number;
  waitTicksYesterday: number;
}

export interface BusRoute {
  id: number;
  name: string;
  colorIndex: number;
  stopIds: number[];
  /** Closed loop of road cells: path[0] === path[path.length - 1]. */
  path: Int32Array;
  /** Index into `path` for every stop, same order as stopIds. */
  stopPathIndex: number[];
  busTarget: number;
  busIds: number[];
  suspended: number;
  valid: boolean;
  error: string;
  lengthM: number;
  cycleSeconds: number;
  ridersToday: number;
  ridersYesterday: number;
}

export type IncidentType =
  | 'accident'
  | 'construction'
  | 'closure'
  | 'outage'
  | 'rain'
  | 'heatwave'
  | 'outbreak'
  | 'businessClosure'
  | 'transitDisruption';

export interface Incident {
  id: number;
  type: IncidentType;
  startTick: number;
  endTick: number; // -1 = until resolved by a condition / user
  state: 'active' | 'resolved';
  cell: number;
  cells: number[]; // affected road cells
  buildingIds: number[];
  routeId: number;
  radius: number;
  responderId: number;
  responderArrivedTick: number;
  description: string;
  manual: boolean;
  resolvedTick: number;
}

export interface Building {
  id: number;
  kind: BuildingKind;
  x: number;
  y: number;
  w: number;
  h: number;
  accessCell: number; // adjacent road cell, -1 = no road access
  residents: number[];
  employees: number[];
  students: number[];
  visitors: number;
  workersPresent: number;
  closed: boolean;
  closedUntil: number;
  outage: number;
  revenueToday: number;
  expensesToday: number;
  revenueYesterday: number;
  expensesYesterday: number;
  profitEma: number;
  lossDays: number;
  customersToday: number;
  customersYesterday: number;
  energyKw: number;
  builtTick: number;
}

export interface Policy {
  incomeTax: number;
  salesTax: number;
  propertyTax: number;
  businessTax: number;
  busFare: number;
}

export const LEDGER_KEYS = [
  'incomeTax',
  'salesTax',
  'propertyTax',
  'businessTax',
  'fares',
  'fees',
  'roads',
  'services',
  'publicWages',
  'welfare',
  'transit',
  'emergency',
  'construction',
] as const;
export type LedgerKey = (typeof LEDGER_KEYS)[number];
export const INCOME_KEYS: LedgerKey[] = ['incomeTax', 'salesTax', 'propertyTax', 'businessTax', 'fares', 'fees'];
export const EXPENSE_KEYS: LedgerKey[] = [
  'roads',
  'services',
  'publicWages',
  'welfare',
  'transit',
  'emergency',
  'construction',
];
export type Ledger = Record<LedgerKey, number>;

export interface DailyFinance {
  day: number;
  income: number;
  expenses: number;
  balance: number;
}

export interface Economy {
  balance: number;
  today: Ledger;
  yesterday: Ledger;
  /** All-time cumulative income / expenses (monotonic). */
  cumIncome: number;
  cumExpenses: number;
  /** Hourly snapshots of [cumIncome, cumExpenses], newest last (max 25) -> rolling 24 h. */
  cumRing: Array<[number, number]>;
  history: DailyFinance[];
  energyMWhToday: number;
  energyMWhYesterday: number;
}

export interface Settings {
  maxPopulation: number;
  randomEvents: boolean;
  immigration: boolean;
}

export interface LogEntry {
  tick: number;
  level: 'info' | 'warn' | 'alert';
  message: string;
}

export interface TripRecord {
  tick: number;
  duration: number; // ticks
  freeFlow: number; // seconds
  mode: Mode;
  purpose: Purpose;
}

export interface SimConfig {
  seed: number;
  width: number;
  height: number;
  name?: string;
  startHour?: number;
  maxPopulation?: number;
  randomEvents?: boolean;
}

export interface CommandResult {
  ok: boolean;
  reason?: string;
  cost?: number;
  /** Ids created by the command (buildings / stops / routes). */
  created?: number[];
  /** Cells changed by the command. */
  cells?: number[];
}
