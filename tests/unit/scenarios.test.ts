import { describe, expect, it } from 'vitest';
import { Simulation } from '../../src/engine/core/simulation';
import { generateCity } from '../../src/engine/world/generator';
import { serialize, deserialize } from '../../src/engine/persistence/serialize';
import { runScenarioSync } from '../../src/engine/scenarios/runner';
import { compareTo, summarise } from '../../src/engine/scenarios/compare';
import { triggerIncident } from '../../src/engine/systems/incidents';
import type { MetricSample } from '../../src/engine/metrics/metricsTypes';

function base() {
  const sim = new Simulation({ seed: 3, width: 48, height: 48, randomEvents: false });
  generateCity(sim, 'demo', 0.5);
  sim.stepMany(400);
  return serialize(sim);
}

describe('scenario experiments', () => {
  it('reruns a scenario identically with the same seed (common random numbers)', () => {
    const save = base();
    const a = runScenarioSync({ scenarioId: 'a', name: 'A', save }, 6, 99);
    const b = runScenarioSync({ scenarioId: 'a', name: 'A', save }, 6, 99);
    expect(a.hash).toBe(b.hash);
    expect(a.values).toEqual(b.values);
    expect(a.series).toHaveLength(6);
  });

  it('shows different outcomes when the city is modified', () => {
    const save = base();
    const modified = deserialize(structuredClone(save));
    // Scenario B: close the busiest-looking avenue cell at the city centre.
    const g = modified.grid;
    const centre = g.idx(Math.floor(g.width / 2) - 3, Math.floor(g.height / 2) - 3);
    let cell = -1;
    for (let d = 0; d < 20 && cell < 0; d++) if (g.isRoad(centre + d)) cell = centre + d;
    triggerIncident(modified, 'closure', { cell });
    const a = runScenarioSync({ scenarioId: 'a', name: 'Baseline', save }, 6, 99);
    const b = runScenarioSync({ scenarioId: 'b', name: 'Closure', save: serialize(modified) }, 6, 99);
    expect(a.hash).not.toBe(b.hash);
  });

  it('computes differences and percentage changes against the baseline', () => {
    const mk = (v: number) => ({ population: v, avgCommute: v / 100, balance: v * 10 }) as unknown as MetricSample;
    const baseVals = summarise([mk(100), mk(100)]);
    const other = summarise([mk(110), mk(130)]);
    const deltas = compareTo(baseVals, other, ['population', 'avgCommute', 'balance']);
    const pop = deltas.find((d) => d.key === 'population')!;
    expect(pop.value).toBe(130); // stock metric: final value
    expect(pop.pct).toBeCloseTo(0.3, 9);
    expect(pop.verdict).toBe(1);
    const commute = deltas.find((d) => d.key === 'avgCommute')!;
    expect(commute.value).toBeCloseTo(1.2, 9); // flow metric: average
    expect(commute.verdict).toBe(-1); // longer commute is worse
  });
});
