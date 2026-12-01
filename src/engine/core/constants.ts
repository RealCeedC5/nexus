/**
 * Global simulation constants.
 *
 * The engine uses a FIXED TIMESTEP: every call to `Simulation.step()` advances
 * the world by exactly TICK_SECONDS of simulated time, regardless of how fast
 * the host (browser, worker, test runner) executes ticks. This is what makes the
 * simulation deterministic and independent from the render frame rate.
 */
export const TICK_SECONDS = 5;
export const TICKS_PER_MINUTE = 60 / TICK_SECONDS; // 12
export const TICKS_PER_HOUR = 60 * TICKS_PER_MINUTE; // 720
export const TICKS_PER_DAY = 24 * TICKS_PER_HOUR; // 17_280

/** One grid cell represents a 100 m x 100 m city lot. */
export const CELL_METERS = 100;

/** Road types stored in Grid.roadType. 0 = no road. */
export const ROAD_NONE = 0;
export const ROAD_STREET = 1;
export const ROAD_AVENUE = 2;

/** Free-flow speeds (m/s). Street 40 km/h, avenue 60 km/h. */
export const STREET_SPEED = 40 / 3.6;
export const AVENUE_SPEED = 60 / 3.6;
export const MAX_ROAD_SPEED = AVENUE_SPEED;
export const WALK_SPEED = 1.4;
export const BUS_CRUISE_SPEED = 30 / 3.6;

/** Space a stopped car occupies in a queue (vehicle length + gap), metres. */
export const VEHICLE_SPACING = 7.5;

/**
 * Road capacity calibration. Agent-based transport models (e.g. MATSim) that
 * simulate a sample of the population scale link flow and storage capacities
 * by the same factor. NEXUS uses 0.25: a few thousand agents then load the
 * network the way ~4x as many trips would, producing realistic congestion
 * on a 6 km city without simulating tens of thousands of agents.
 */
export const CAPACITY_SCALE = 0.25;

/** Saturation flow: 0.5 vehicles / second / lane (1800 veh/h/lane). */
export const SATURATION_FLOW = 0.5;
/** Intersections (degree >= 3) pass fewer vehicles because of conflicts/signals. */
export const INTERSECTION_FLOW_FACTOR = 0.62;

/** Directions used to encode directed links: linkId = cell * 4 + dir. */
export const DIR_N = 0;
export const DIR_E = 1;
export const DIR_S = 2;
export const DIR_W = 3;

/** Routing cost snapshots are refreshed every 15 simulated minutes. */
export const COST_EPOCH_TICKS = 15 * TICKS_PER_MINUTE;

/** Max path computations per tick. Count-based (not time-based) to stay deterministic. */
export const PATH_BUDGET_PER_TICK = 160;

export const SAVE_FORMAT = 'nexus-city';
export const SAVE_VERSION = 1;
