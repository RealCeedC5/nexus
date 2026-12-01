import { describe, expect, it } from 'vitest';
import { bulldoze, checkBuildingPlacement, placeBuilding, placeRoad } from '../../src/engine/core/edits';
import { ROAD_STREET } from '../../src/engine/core/constants';
import { lCells, rectCells } from '../../src/engine/world/grid';
import { build, makeSim, road } from './helpers';

describe('grid placement', () => {
  it('places a building on empty land and marks every footprint cell', () => {
    const sim = makeSim();
    road(sim, 0, 5, 23, 5);
    const id = build(sim, 'apartment', 3, 6);
    const b = sim.buildings.get(id)!;
    expect(b.w).toBe(2);
    for (const c of [sim.grid.idx(3, 6), sim.grid.idx(4, 6), sim.grid.idx(3, 7), sim.grid.idx(4, 7)]) {
      expect(sim.grid.buildingAt[c]).toBe(id);
    }
    expect(b.accessCell).toBe(sim.grid.idx(3, 5));
  });

  it('rejects placement on cells occupied by another building until it is removed', () => {
    const sim = makeSim();
    build(sim, 'house', 4, 4);
    const check = checkBuildingPlacement(sim, 'apartment', 3, 3);
    expect(check.ok).toBe(false);
    expect(check.reason).toMatch(/bulldoze/i);
    bulldoze(sim, [sim.grid.idx(4, 4)]);
    expect(checkBuildingPlacement(sim, 'apartment', 3, 3).ok).toBe(true);
  });

  it('rejects buildings on roads, on water and outside the map', () => {
    const sim = makeSim();
    road(sim, 0, 2, 10, 2);
    sim.grid.water[sim.grid.idx(10, 10)] = 1;
    expect(checkBuildingPlacement(sim, 'house', 3, 2).reason).toMatch(/road/i);
    expect(checkBuildingPlacement(sim, 'house', 10, 10).reason).toMatch(/water/i);
    expect(checkBuildingPlacement(sim, 'mall', 22, 22).reason).toMatch(/outside/i);
  });

  it('rejects public buildings the city cannot afford', () => {
    const sim = makeSim();
    sim.economy.balance = 1000;
    const r = placeBuilding(sim, 'hospital', 2, 2);
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/funds/i);
    expect(sim.buildings.size).toBe(0);
  });

  it('warns (but allows) buildings without road access', () => {
    const sim = makeSim();
    const check = checkBuildingPlacement(sim, 'house', 10, 10);
    expect(check.ok).toBe(true);
    expect(check.warning).toMatch(/road/i);
  });

  it('refuses roads through buildings and charges for new road cells', () => {
    const sim = makeSim();
    sim.economy.balance = 100_000;
    build(sim, 'house', 5, 5);
    const blocked = placeRoad(sim, lCells(sim.grid, 0, 5, 10, 5), ROAD_STREET);
    expect(blocked.ok).toBe(false);
    expect(blocked.reason).toMatch(/occupied/i);
    const ok = placeRoad(sim, lCells(sim.grid, 0, 7, 9, 7), ROAD_STREET);
    expect(ok.ok).toBe(true);
    expect(ok.cost).toBe(10 * 150);
    expect(sim.economy.balance).toBe(100_000 - 1500);
  });

  it('builds L-shaped drags and rectangles', () => {
    const sim = makeSim();
    const l = lCells(sim.grid, 1, 1, 4, 3);
    expect(l.map((c) => [sim.grid.cx(c), sim.grid.cy(c)])).toEqual([
      [1, 1], [2, 1], [3, 1], [4, 1], [4, 2], [4, 3],
    ]);
    expect(rectCells(sim.grid, 2, 2, 4, 3)).toHaveLength(6);
  });

  it('bulldozes roads and buildings in an area', () => {
    const sim = makeSim();
    road(sim, 0, 3, 10, 3);
    build(sim, 'shop', 2, 4);
    const r = bulldoze(sim, rectCells(sim.grid, 0, 3, 5, 4));
    expect(r.ok).toBe(true);
    expect(r.removedBuildings).toHaveLength(1);
    expect(r.removedRoads).toHaveLength(6);
    expect(sim.grid.isRoad(sim.grid.idx(0, 3))).toBe(false);
    expect(sim.grid.isRoad(sim.grid.idx(6, 3))).toBe(true);
  });
});
