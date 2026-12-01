import { describe, expect, it } from 'vitest';
import { PathFinder } from '../../src/engine/pathfinding/astar';
import { MinHeap } from '../../src/engine/pathfinding/binaryHeap';
import { PathCache } from '../../src/engine/pathfinding/pathCache';
import { Rng } from '../../src/engine/core/rng';
import { Grid } from '../../src/engine/world/grid';
import { buildRoadGraph } from '../../src/engine/world/roadGraph';
import { carCost, routeCar } from '../../src/engine/core/network';
import { CELL_METERS, MAX_ROAD_SPEED } from '../../src/engine/core/constants';
import { makeSim, road } from './helpers';

const unit = () => 1;

function randomGrid(seed: number, w = 30, h = 30, density = 0.62): Grid {
  const rng = new Rng(seed);
  const g = new Grid(w, h);
  for (let c = 0; c < g.size; c++) if (rng.chance(density)) g.roadType[c] = 1;
  return g;
}

describe('A* pathfinding', () => {
  it('finds a straight path and reconstructs it from start to goal', () => {
    const sim = makeSim(12, 12);
    road(sim, 1, 1, 10, 1);
    const pf = new PathFinder();
    const r = pf.find(sim.graph, { from: sim.grid.idx(1, 1), to: sim.grid.idx(10, 1), cost: unit, heuristicScale: 1 });
    expect(r.found).toBe(true);
    expect(r.cells.length).toBe(10);
    expect(r.cells[0]).toBe(sim.grid.idx(1, 1));
    expect(r.cells[9]).toBe(sim.grid.idx(10, 1));
    expect(r.cost).toBe(9);
  });

  it('returns found = false for unreachable goals and handles start === goal', () => {
    const sim = makeSim(12, 12);
    road(sim, 0, 0, 3, 0);
    road(sim, 6, 6, 9, 6);
    const pf = new PathFinder();
    expect(pf.find(sim.graph, { from: sim.grid.idx(0, 0), to: sim.grid.idx(9, 6), cost: unit, heuristicScale: 1 }).found).toBe(false);
    const same = pf.find(sim.graph, { from: sim.grid.idx(1, 0), to: sim.grid.idx(1, 0), cost: unit, heuristicScale: 1 });
    expect(same.found).toBe(true);
    expect(Array.from(same.cells)).toEqual([sim.grid.idx(1, 0)]);
    expect(pf.find(sim.graph, { from: sim.grid.idx(5, 5), to: sim.grid.idx(1, 0), cost: unit, heuristicScale: 1 }).found).toBe(false);
  });

  it('produces valid paths: consecutive cells are adjacent road cells', () => {
    const g = randomGrid(3);
    const graph = buildRoadGraph(g, 1);
    const pf = new PathFinder();
    const rng = new Rng(9);
    let checked = 0;
    for (let i = 0; i < 200 && checked < 40; i++) {
      const a = graph.cellOfNode[rng.int(0, graph.nodeCount)];
      const b = graph.cellOfNode[rng.int(0, graph.nodeCount)];
      const r = pf.find(graph, { from: a, to: b, cost: unit, heuristicScale: 1 });
      if (!r.found) continue;
      checked++;
      expect(r.cells[0]).toBe(a);
      expect(r.cells[r.cells.length - 1]).toBe(b);
      for (let k = 1; k < r.cells.length; k++) {
        expect(g.manhattan(r.cells[k - 1], r.cells[k])).toBe(1);
        expect(g.roadType[r.cells[k]]).not.toBe(0);
      }
      expect(r.cost).toBe(r.cells.length - 1);
    }
    expect(checked).toBeGreaterThan(20);
  });

  it('is optimal: matches Dijkstra on random weighted graphs and expands no more nodes', () => {
    for (let seed = 1; seed <= 4; seed++) {
      const g = randomGrid(seed);
      const graph = buildRoadGraph(g, 1);
      const rng = new Rng(seed * 31);
      const weights = new Float64Array(g.size * 4);
      for (let i = 0; i < weights.length; i++) weights[i] = 1 + rng.next() * 4; // every edge costs >= 1
      const cost = (_f: number, _t: number, link: number) => weights[link];
      const astar = new PathFinder();
      const dijkstra = new PathFinder();
      for (let k = 0; k < 60; k++) {
        const a = graph.cellOfNode[rng.int(0, graph.nodeCount)];
        const b = graph.cellOfNode[rng.int(0, graph.nodeCount)];
        const ra = astar.find(graph, { from: a, to: b, cost, heuristicScale: 1 });
        const rd = dijkstra.find(graph, { from: a, to: b, cost, heuristicScale: 0 });
        expect(ra.found).toBe(rd.found);
        if (!ra.found) continue;
        expect(ra.cost).toBeCloseTo(rd.cost, 9);
        expect(ra.expanded).toBeLessThanOrEqual(rd.expanded);
      }
    }
  });

  it('records explored nodes and frontier for the debug view', () => {
    const sim = makeSim(12, 12);
    road(sim, 0, 5, 11, 5);
    road(sim, 5, 0, 5, 11);
    const r = new PathFinder().find(sim.graph, { from: sim.grid.idx(0, 5), to: sim.grid.idx(11, 5), cost: unit, heuristicScale: 1, trace: true });
    expect(r.explored!.length).toBe(r.expanded);
    expect(r.explored![0]).toBe(sim.grid.idx(0, 5));
    expect(r.frontier).toBeDefined();
  });

  it('avoids closed road cells when routing cars', () => {
    const sim = makeSim(12, 12);
    road(sim, 0, 2, 10, 2);
    road(sim, 0, 6, 10, 6);
    road(sim, 0, 2, 0, 6);
    road(sim, 10, 2, 10, 6);
    const from = sim.grid.idx(0, 2);
    const to = sim.grid.idx(10, 2);
    const direct = routeCar(sim, from, to)!;
    expect(direct.length).toBe(11);
    sim.grid.closures[sim.grid.idx(5, 2)] = 1;
    sim.routingVersion++;
    const detour = routeCar(sim, from, to)!;
    expect(detour).not.toBeNull();
    expect(Array.from(detour)).not.toContain(sim.grid.idx(5, 2));
    expect(detour.length).toBe(11 + 8);
    const cost = carCost(sim);
    expect(cost(sim.grid.idx(4, 2), sim.grid.idx(5, 2), sim.grid.linkId(sim.grid.idx(4, 2), sim.grid.idx(5, 2)))).toBe(Infinity);
  });

  it('uses an admissible heuristic for car routing (never above any real edge cost)', () => {
    const sim = makeSim(10, 10);
    road(sim, 0, 0, 9, 0, true);
    const link = sim.grid.linkId(sim.grid.idx(0, 0), sim.grid.idx(1, 0));
    expect(sim.linkCost[link]).toBeGreaterThanOrEqual(CELL_METERS / MAX_ROAD_SPEED - 1e-9);
  });
});

describe('binary heap', () => {
  it('pops in non-decreasing priority order', () => {
    const h = new MinHeap(4);
    const rng = new Rng(1);
    const prios: number[] = [];
    for (let i = 0; i < 500; i++) {
      const p = rng.next() * 100;
      prios.push(p);
      h.push(i, p);
    }
    let last = -Infinity;
    for (let i = 0; i < 500; i++) {
      expect(h.peekPriority()).toBeGreaterThanOrEqual(last);
      last = h.peekPriority();
      h.pop();
    }
    expect(h.pop()).toBe(-1);
  });
});

describe('path cache', () => {
  it('memoises routes and clears on routing version changes', () => {
    const cache = new PathCache(2);
    cache.sync(1);
    cache.set(0, 1, 2, 100, Int32Array.of(1, 2));
    expect(cache.get(0, 1, 2, 100)).toEqual(Int32Array.of(1, 2));
    cache.set(0, 3, 4, 100, null);
    cache.set(0, 5, 6, 100, null); // capacity 2: evicts the least recently used entry (1 -> 2)
    expect(cache.get(0, 1, 2, 100)).toBeUndefined();
    expect(cache.get(0, 3, 4, 100)).toBeNull(); // negative results are cached too
    cache.sync(2);
    expect(cache.get(0, 3, 4, 100)).toBeUndefined();
    expect(cache.hits).toBe(2);
  });
});
