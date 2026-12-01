/**
 * Public API of the NEXUS simulation engine. The engine has no dependency on
 * React, PixiJS or the DOM.
 */
export * from './core/constants';
export * from './core/types';
export * from './core/clock';
export { Simulation, SERVICE_KEYS, type ServiceKey } from './core/simulation';
export * from './core/edits';
export { stateHash } from './core/stateHash';
export { routeCar, routeWalk, carCost, walkCost, CAR_HEURISTIC, WALK_HEURISTIC, onNetworkChanged } from './core/network';
export * from './world/catalog';
export { Grid, lCells, rectCells, findAccessCell } from './world/grid';
export { buildRoadGraph, degreeOfCell, type RoadGraph, type RoadSegment } from './world/roadGraph';
export { generateCity, PRESET_LABELS, type CityPreset } from './world/generator';
export { PathFinder, type PathResult, type PathQuery } from './pathfinding/astar';
export { serialize, deserialize, toJSON, type SaveFile } from './persistence/serialize';
export { validateSave, parseSave, type ValidationResult } from './persistence/validate';
export { METRICS, formatMetric, type MetricDef } from './metrics/definitions';
export type { MetricSample, MetricKey, LiveStats } from './metrics/metricsTypes';
export { heatmapField, type HeatmapKind, type HeatmapField } from './metrics/heatmaps';
export { triggerIncident, resolveIncident, INCIDENT_INFO, INCIDENT_TYPES, type IncidentOptions } from './systems/incidents';
export { happinessFactors, healthTarget, incomeLevel, isCovered, SERVICE_RADIUS, type HappinessFactors } from './agents/wellbeing';
export { bestBusOption } from './agents/choice';
export { linkSpeed } from './systems/traffic';
export { rolling24h, ledgerTotals } from './systems/economy';
export { COMPARISON_METRICS, compareTo, summarise, type ScenarioSummary, type MetricDelta } from './scenarios/compare';
export { runScenario, runScenarioSync, type ScenarioJob } from './scenarios/runner';
