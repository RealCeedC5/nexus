import { describe, expect, it } from 'vitest';
import { Simulation } from '../../src/engine/core/simulation';
import { generateCity } from '../../src/engine/world/generator';
import { deserialize, serialize } from '../../src/engine/persistence/serialize';
import { parseSave, validateSave } from '../../src/engine/persistence/validate';
import { stateHash } from '../../src/engine/core/stateHash';

function demo(seed = 7) {
  const sim = new Simulation({ seed, width: 48, height: 48, randomEvents: true });
  generateCity(sim, 'demo', 0.5);
  return sim;
}

describe('save / load', () => {
  it('round-trips the complete state through JSON', () => {
    const sim = demo();
    sim.stepMany(900);
    const json = JSON.stringify(serialize(sim, { overlay: 'traffic' }));
    const parsed = parseSave(json);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const copy = deserialize(parsed.save);
    expect(stateHash(copy)).toBe(stateHash(sim));
    expect(copy.citizens.size).toBe(sim.citizens.size);
    expect(copy.vehicles.size).toBe(sim.vehicles.size);
    expect(copy.economy.balance).toBe(sim.economy.balance);
    expect(parsed.save.ui).toEqual({ overlay: 'traffic' });
  });

  it('continues deterministically after loading (identical to an uninterrupted run)', () => {
    const a = demo(11);
    a.stepMany(1600);
    const b = demo(11);
    b.stepMany(800);
    const restored = deserialize(JSON.parse(JSON.stringify(serialize(b))));
    restored.stepMany(800);
    expect(stateHash(restored)).toBe(stateHash(a));
  });

  it('rejects corrupted or foreign files with readable errors', () => {
    expect(parseSave('{not json').ok).toBe(false);
    const foreign = validateSave({ hello: 'world' });
    expect(foreign.ok).toBe(false);
    if (!foreign.ok) expect(foreign.errors.join(' ')).toMatch(/NEXUS|config/);

    const good = JSON.parse(JSON.stringify(serialize(demo())));
    const badGrid = structuredClone(good);
    badGrid.grid.roadType = badGrid.grid.roadType.slice(10);
    const r1 = validateSave(badGrid);
    expect(r1.ok).toBe(false);
    if (!r1.ok) expect(r1.errors.join(' ')).toMatch(/roadType/);

    const dangling = structuredClone(good);
    dangling.citizens[0].homeId = 999_999;
    const r2 = validateSave(dangling);
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.errors.join(' ')).toMatch(/missing building/);

    const overlap = structuredClone(good);
    overlap.buildings[1].x = overlap.buildings[0].x;
    overlap.buildings[1].y = overlap.buildings[0].y;
    overlap.buildings[1].kind = overlap.buildings[0].kind;
    overlap.buildings[1].w = overlap.buildings[0].w;
    overlap.buildings[1].h = overlap.buildings[0].h;
    expect(validateSave(overlap).ok).toBe(false);

    const future = structuredClone(good);
    future.version = 99;
    expect(validateSave(future).ok).toBe(false);
  });
});
