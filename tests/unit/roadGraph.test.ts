import { describe, expect, it } from 'vitest';
import { buildRoadGraph, degreeOfCell, sameComponent } from '../../src/engine/world/roadGraph';
import { UnionFind } from '../../src/engine/world/unionFind';
import { makeSim, road } from './helpers';

describe('road connectivity & graph generation', () => {
  it('builds a CSR graph whose edges connect 4-adjacent road cells in both directions', () => {
    const sim = makeSim(12, 12);
    road(sim, 1, 5, 9, 5); // horizontal, 9 cells
    road(sim, 5, 1, 5, 9); // vertical, 9 cells, shares (5,5)
    const g = buildRoadGraph(sim.grid, 1);
    expect(g.nodeCount).toBe(17);
    // 16 undirected adjacencies -> 32 directed edges
    expect(g.edgeCount).toBe(32);
    for (let n = 0; n < g.nodeCount; n++) {
      for (let e = g.offsets[n]; e < g.offsets[n + 1]; e++) {
        const from = g.cellOfNode[n];
        const to = g.cellOfNode[g.targets[e]];
        expect(sim.grid.manhattan(from, to)).toBe(1);
        expect(g.edgeLink[e]).toBe(sim.grid.linkId(from, to));
      }
    }
  });

  it('classifies intersections and dead ends', () => {
    const sim = makeSim(12, 12);
    road(sim, 1, 5, 9, 5);
    road(sim, 5, 1, 5, 9);
    const g = buildRoadGraph(sim.grid, 1);
    expect(g.intersections).toEqual([sim.grid.idx(5, 5)]);
    expect(degreeOfCell(g, sim.grid.idx(5, 5))).toBe(4);
    expect(g.deadEnds).toHaveLength(4);
    expect(g.segments).toHaveLength(4);
    for (const s of g.segments) {
      expect(s.cells).toHaveLength(4);
      expect(s.ends).toEqual([sim.grid.idx(5, 5)]);
    }
  });

  it('detects disconnected road networks as separate components', () => {
    const sim = makeSim(16, 16);
    road(sim, 0, 2, 6, 2);
    road(sim, 9, 10, 15, 10);
    const g = buildRoadGraph(sim.grid, 1);
    expect(g.componentSizes).toEqual([7, 7]);
    expect(sameComponent(g, sim.grid.idx(0, 2), sim.grid.idx(6, 2))).toBe(true);
    expect(sameComponent(g, sim.grid.idx(0, 2), sim.grid.idx(9, 10))).toBe(false);
    road(sim, 6, 2, 9, 10); // connect them with an L
    expect(sim.graph.componentSizes).toHaveLength(1);
  });

  it('rebuilds lazily when roads change', () => {
    const sim = makeSim(10, 10);
    road(sim, 0, 0, 5, 0);
    const v1 = sim.graph.version;
    road(sim, 5, 0, 5, 5);
    expect(sim.graph.version).toBeGreaterThan(v1);
    expect(sim.graph.nodeCount).toBe(11);
  });
});

describe('union-find', () => {
  it('merges sets and answers connectivity queries', () => {
    const uf = new UnionFind(10);
    uf.union(1, 2);
    uf.union(3, 4);
    uf.union(2, 4);
    expect(uf.connected(1, 3)).toBe(true);
    expect(uf.connected(1, 5)).toBe(false);
    expect(uf.sizeOf(4)).toBe(4);
    expect(uf.union(1, 3)).toBe(false);
  });
});
