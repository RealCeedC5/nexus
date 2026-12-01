import { create } from 'zustand';
import type { SaveFile, ScenarioSummary } from '../../engine';

export interface Scenario {
  id: string;
  name: string;
  save: SaveFile;
  tick: number;
  note: string;
}

interface ScenarioState {
  baseline: Scenario | null;
  scenarios: Scenario[];
  hours: number;
  seed: number;
  running: boolean;
  progress: number[];
  results: ScenarioSummary[] | null;
  chartMetric: string;
  set: (patch: Partial<ScenarioState>) => void;
}

export const useScenarios = create<ScenarioState>((set) => ({
  baseline: null,
  scenarios: [],
  hours: 24,
  seed: 1234,
  running: false,
  progress: [],
  results: null,
  chartMetric: 'congestion',
  set: (patch) => set(patch),
}));
