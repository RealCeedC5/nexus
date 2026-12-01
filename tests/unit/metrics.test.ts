import { describe, expect, it } from 'vitest';
import { AgeGroup } from '../../src/engine/core/types';
import { computeCoverage } from '../../src/engine/systems/services';
import { computeLive, recordSample, commercialDemand } from '../../src/engine/systems/statistics';
import { emptyTripBucket } from '../../src/engine/metrics/metricsTypes';
import { METRICS, formatMetric } from '../../src/engine/metrics/definitions';
import { isCovered } from '../../src/engine/agents/wellbeing';
import { heatmapField } from '../../src/engine/metrics/heatmaps';
import { build, employ, makeSim, resident, road, smallTown } from './helpers';

describe('city metrics are computed from simulation state', () => {
  it('computes employment and unemployment over adults only', () => {
    const t = smallTown();
    const a = resident(t.sim, t.home2, AgeGroup.Adult);
    const b = resident(t.sim, t.home2, AgeGroup.Adult);
    resident(t.sim, t.home2, AgeGroup.Adult);
    resident(t.sim, t.home2, AgeGroup.Child);
    resident(t.sim, t.home2, AgeGroup.Senior);
    employ(t.sim, a, t.office);
    employ(t.sim, b, t.shop);
    recordSample(t.sim);
    const m = t.sim.metrics.latest!;
    expect(m.population).toBe(5);
    expect(m.employmentRate).toBeCloseTo(2 / 3, 9);
    expect(m.unemploymentRate).toBeCloseTo(1 / 3, 9);
  });

  it('computes healthcare coverage with a road-network BFS from operating hospitals', () => {
    const sim = makeSim(60, 12);
    road(sim, 0, 5, 59, 5);
    const hospital = build(sim, 'hospital', 0, 6);
    const near = build(sim, 'house', 10, 6);
    const far = build(sim, 'house', 50, 6);
    resident(sim, near);
    resident(sim, far);
    // No staff yet -> not operating -> no coverage.
    computeCoverage(sim);
    recordSample(sim);
    expect(sim.metrics.latest!.healthcareCoverage).toBe(0);
    employ(sim, resident(sim, near), hospital);
    computeCoverage(sim);
    expect(isCovered(sim, 'hospital', sim.buildings.get(near)!.accessCell)).toBe(true);
    expect(isCovered(sim, 'hospital', sim.buildings.get(far)!.accessCell)).toBe(false);
    expect(sim.coverage.hospital[sim.grid.idx(10, 5)]).toBe(10);
    recordSample(sim);
    expect(sim.metrics.latest!.healthcareCoverage).toBeCloseTo(2 / 3, 9);
  });

  it('derives average commute and travel-time index from completed trips', () => {
    const t = smallTown();
    resident(t.sim, t.home);
    const bucket = emptyTripBucket(t.sim.tick);
    bucket.count = 3;
    bucket.workCount = 2;
    bucket.workDurTicks = 480; // two 20-minute commutes
    bucket.carCount = 1;
    bucket.carDurSec = 600;
    bucket.carFreeFlowSec = 400;
    t.sim.metrics.currentTrips = bucket;
    recordSample(t.sim);
    const m = t.sim.metrics.latest!;
    expect(m.avgCommute).toBeCloseTo(20, 9);
    expect(m.tti).toBeCloseTo(1.5, 9);
    expect(m.tripsPerHour).toBe(3);
  });

  it('reports zero congestion and utilisation on an empty network', () => {
    const t = smallTown();
    computeLive(t.sim);
    expect(t.sim.metrics.live.congestion).toBe(0);
    expect(t.sim.metrics.live.roadUtilization).toBe(0);
  });

  it('measures commercial demand relative to break-even customers', () => {
    const t = smallTown();
    expect(commercialDemand(t.sim)).toBe(0); // nobody to shop, shop not staffed
    for (let i = 0; i < 30; i++) resident(t.sim, t.home2, AgeGroup.Adult);
    employ(t.sim, resident(t.sim, t.home2, AgeGroup.Adult), t.shop);
    expect(commercialDemand(t.sim)).toBeGreaterThan(0);
  });

  it('documents every metric with a formula and formats values', () => {
    for (const def of Object.values(METRICS)) {
      expect(def.label.length).toBeGreaterThan(2);
      expect(def.formula.length).toBeGreaterThan(20);
    }
    expect(formatMetric(0.1234, 'pct')).toBe('12.3%');
    expect(formatMetric(-25_400, 'money')).toBe('−$25.4k');
    expect(formatMetric(NaN, 'int')).toBe('—');
  });

  it('builds heatmap fields for every mode', () => {
    const t = smallTown();
    for (let i = 0; i < 10; i++) resident(t.sim, t.home2);
    computeCoverage(t.sim);
    for (const kind of ['population', 'traffic', 'happiness', 'pollution', 'coverage'] as const) {
      const f = heatmapField(t.sim, kind, 'park');
      expect(f.values.length).toBe(t.sim.grid.size);
      expect(f.max).toBeGreaterThan(0);
    }
    const pop = heatmapField(t.sim, 'population');
    const home2 = t.sim.buildings.get(t.home2)!;
    expect(pop.values[t.sim.grid.idx(home2.x, home2.y)]).toBeGreaterThan(pop.values[t.sim.grid.idx(22, 2)]);
  });
});
