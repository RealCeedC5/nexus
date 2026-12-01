import { create } from 'zustand';
import type { Incident, LiveStats, LogEntry, MetricSample } from '../engine';

export interface PerfStats {
  fps: number;
  tps: number;
  targetTps: number;
  tickMs: number;
  renderMs: number;
  renderedObjects: number;
  pathCalls: number;
  pathAvgMs: number;
  cacheHitRate: number;
  timings: Array<{ name: string; avgMs: number; maxMs: number }>;
  stateHash: string;
}

export interface SimSnapshot {
  version: number;
  cityName: string;
  seed: number;
  slot: string | null;
  tick: number;
  day: number;
  weekday: string;
  time: string;
  hourF: number;
  running: boolean;
  speed: number;
  population: number;
  balance: number;
  live: LiveStats | null;
  latest: MetricSample | null;
  historyLen: number;
  incidents: Incident[];
  log: LogEntry[];
  weather: { rain: number; heat: number };
  perf: PerfStats;
  canUndo: string | null;
  canRedo: string | null;
  worldVersion: number;
}

export const useSim = create<SimSnapshot>(() => ({
  version: 0,
  cityName: '',
  seed: 0,
  slot: null,
  tick: 0,
  day: 1,
  weekday: 'Mon',
  time: '00:00',
  hourF: 0,
  running: false,
  speed: 2,
  population: 0,
  balance: 0,
  live: null,
  latest: null,
  historyLen: 0,
  incidents: [],
  log: [],
  weather: { rain: 0, heat: 0 },
  perf: {
    fps: 0,
    tps: 0,
    targetTps: 0,
    tickMs: 0,
    renderMs: 0,
    renderedObjects: 0,
    pathCalls: 0,
    pathAvgMs: 0,
    cacheHitRate: 0,
    timings: [],
    stateHash: '',
  },
  canUndo: null,
  canRedo: null,
  worldVersion: 0,
}));
