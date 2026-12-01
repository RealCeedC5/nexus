import { TICKS_PER_HOUR } from '../core/constants';
import { stateHash } from '../core/stateHash';
import { deserialize, type SaveFile } from '../persistence/serialize';
import type { MetricSample } from '../metrics/metricsTypes';
import { summarise, type ScenarioSummary } from './compare';

export interface ScenarioJob {
  scenarioId: string;
  name: string;
  save: SaveFile;
}

/**
 * Run one scenario headlessly. Every scenario is re-seeded with the SAME seed
 * ("common random numbers", a standard variance-reduction technique for
 * simulation experiments) so differences come from the city change, not luck.
 */
export function* runScenario(job: ScenarioJob, hours: number, seed: number, chunkTicks = 720): Generator<number, ScenarioSummary> {
  const sim = deserialize(job.save);
  sim.rng.reseed(seed);
  const total = Math.round(hours * TICKS_PER_HOUR);
  const series: MetricSample[] = [];
  const startLen = sim.metrics.history.length;
  let done = 0;
  while (done < total) {
    const n = Math.min(chunkTicks, total - done);
    sim.stepMany(n);
    done += n;
    yield done / total;
  }
  for (let i = startLen; i < sim.metrics.history.length; i++) series.push(sim.metrics.history[i]);
  // History is capped; if it rolled over, take the tail matching the run length.
  const expected = Math.floor(total / TICKS_PER_HOUR);
  const tail = sim.metrics.history.slice(-expected);
  const used = series.length >= expected ? series : tail;
  return { scenarioId: job.scenarioId, name: job.name, values: summarise(used), series: used, ticks: total, hash: stateHash(sim) };
}

/** Run to completion synchronously (tests, workers). */
export function runScenarioSync(job: ScenarioJob, hours: number, seed: number, onProgress?: (p: number) => void): ScenarioSummary {
  const it = runScenario(job, hours, seed);
  for (;;) {
    const r = it.next();
    if (r.done) return r.value;
    onProgress?.(r.value);
  }
}
