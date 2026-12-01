import type { Simulation } from '../core/simulation';
import { timeSystem, needsSystem, decisionSystem } from './citizens';
import { tripSystem } from './trips';
import { pathSystem } from './paths';
import { trafficSystem } from './traffic';
import { activitySystem } from './activities';
import { servicesSystem } from './services';
import { economySystem } from './economy';
import { populationSystem } from './population';
import { statisticsSystem, recorderSystem } from './statistics';
import { incidentSystem } from './incidents';

export interface System {
  name: string;
  update(sim: Simulation): void;
}

/**
 * Systems in their fixed execution order. Every tick runs them top to bottom:
 *  1 time  2 needs  3 destinations  4 trips  5 pathfinding  6 traffic
 *  7 activities  8 services  9 economy  10 population  11 statistics
 *  12 metrics recorder  13 events
 * Built lazily (a function, not a module-level array) to stay safe under
 * circular ES-module imports.
 */
export function createSystems(): System[] {
  return [
    timeSystem,
    needsSystem,
    decisionSystem,
    tripSystem,
    pathSystem,
    trafficSystem,
    activitySystem,
    servicesSystem,
    economySystem,
    populationSystem,
    statisticsSystem,
    recorderSystem,
    incidentSystem,
  ];
}
