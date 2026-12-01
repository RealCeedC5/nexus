import { describe, expect, it } from 'vitest';
import { Simulation } from '../../src/engine/core/simulation';
import { generateCity } from '../../src/engine/world/generator';
import { stateHash } from '../../src/engine/core/stateHash';

function run(seed: number, ticks: number) {
  const sim = new Simulation({ seed, width: 48, height: 48, randomEvents: true });
  generateCity(sim, 'demo', 0.5);
  sim.stepMany(ticks);
  return sim;
}

describe('deterministic simulation', () => {
  it('produces identical state for the same seed', () => {
    const a = run(2024, 2500);
    const b = run(2024, 2500);
    expect(stateHash(a)).toBe(stateHash(b));
    expect(a.metrics.history).toEqual(b.metrics.history);
    expect(a.counters).toEqual(b.counters);
  });

  it('diverges for different seeds', () => {
    expect(stateHash(run(1, 1500))).not.toBe(stateHash(run(2, 1500)));
  });

  it('generates the same city layout for the same seed', () => {
    const a = new Simulation({ seed: 5, width: 48, height: 48 });
    const b = new Simulation({ seed: 5, width: 48, height: 48 });
    generateCity(a, 'demo');
    generateCity(b, 'demo');
    expect(Array.from(a.grid.roadType)).toEqual(Array.from(b.grid.roadType));
    expect([...a.buildings.values()].map((x) => [x.kind, x.x, x.y])).toEqual([...b.buildings.values()].map((x) => [x.kind, x.x, x.y]));
  });
});
