import { METRICS } from '../metrics/definitions';
import type { MetricKey, MetricSample } from '../metrics/metricsTypes';

export const COMPARISON_METRICS: MetricKey[] = [
  'population',
  'avgCommute',
  'congestion',
  'tti',
  'happiness',
  'employmentRate',
  'pollution',
  'balance',
  'income',
  'expenses',
  'healthcareCoverage',
  'transitRiders',
];

export interface ScenarioSummary {
  scenarioId: string;
  name: string;
  /** Averages over the comparison window (except stock values like population/balance = final). */
  values: Record<MetricKey, number>;
  series: MetricSample[];
  ticks: number;
  hash: string;
}

const STOCK: Set<MetricKey> = new Set(['population', 'balance', 'transitRiders']);

/** Summarise a run: stocks use the final value, flows/rates use the window average. */
export function summarise(series: MetricSample[]): Record<MetricKey, number> {
  const out = {} as Record<MetricKey, number>;
  for (const k of Object.keys(METRICS) as MetricKey[]) {
    if (series.length === 0) {
      out[k] = NaN;
      continue;
    }
    if (STOCK.has(k)) out[k] = series[series.length - 1][k];
    else {
      let s = 0;
      for (const x of series) s += x[k];
      out[k] = s / series.length;
    }
  }
  return out;
}

export interface MetricDelta {
  key: MetricKey;
  base: number;
  value: number;
  diff: number;
  /** Relative change (value − base) / |base|; NaN if base is 0. */
  pct: number;
  /** +1 improvement, −1 worse, 0 neutral/unknown. */
  verdict: -1 | 0 | 1;
}

export function compareTo(base: Record<MetricKey, number>, other: Record<MetricKey, number>, keys = COMPARISON_METRICS): MetricDelta[] {
  return keys.map((key) => {
    const b = base[key];
    const v = other[key];
    const diff = v - b;
    const pct = b !== 0 && Number.isFinite(b) ? diff / Math.abs(b) : NaN;
    const hib = METRICS[key].higherIsBetter;
    let verdict: -1 | 0 | 1 = 0;
    if (hib !== null && Math.abs(diff) > 1e-9 && (Number.isNaN(pct) || Math.abs(pct) > 0.005)) verdict = (diff > 0) === hib ? 1 : -1;
    return { key, base: b, value: v, diff, pct, verdict };
  });
}
