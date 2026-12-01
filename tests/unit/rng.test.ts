import { describe, expect, it } from 'vitest';
import { Rng } from '../../src/engine/core/rng';

describe('seeded RNG (sfc32)', () => {
  it('produces the same sequence for the same seed', () => {
    const a = new Rng(1234);
    const b = new Rng(1234);
    for (let i = 0; i < 1000; i++) expect(a.nextU32()).toBe(b.nextU32());
  });

  it('produces different sequences for different seeds', () => {
    const a = new Rng(1);
    const b = new Rng(2);
    const sa = Array.from({ length: 20 }, () => a.nextU32());
    const sb = Array.from({ length: 20 }, () => b.nextU32());
    expect(sa).not.toEqual(sb);
  });

  it('can save and restore its full state', () => {
    const a = new Rng(99);
    for (let i = 0; i < 37; i++) a.next();
    const state = a.getState();
    const expected = Array.from({ length: 50 }, () => a.next());
    const b = new Rng(0);
    b.setState(state);
    expect(Array.from({ length: 50 }, () => b.next())).toEqual(expected);
  });

  it('keeps values within requested ranges', () => {
    const r = new Rng(7);
    for (let i = 0; i < 5000; i++) {
      const f = r.next();
      expect(f).toBeGreaterThanOrEqual(0);
      expect(f).toBeLessThan(1);
      const n = r.int(3, 9);
      expect(n).toBeGreaterThanOrEqual(3);
      expect(n).toBeLessThan(9);
      expect(Number.isInteger(n)).toBe(true);
    }
  });

  it('samples weighted indices proportionally', () => {
    const r = new Rng(5);
    const counts = [0, 0, 0];
    for (let i = 0; i < 30000; i++) counts[r.weightedIndex([1, 2, 7])]++;
    expect(counts[0] / 30000).toBeCloseTo(0.1, 1);
    expect(counts[1] / 30000).toBeCloseTo(0.2, 1);
    expect(counts[2] / 30000).toBeCloseTo(0.7, 1);
    expect(r.weightedIndex([0, 0])).toBe(-1);
  });

  it('generates approximately normal variates with the requested moments', () => {
    const r = new Rng(11);
    const xs = Array.from({ length: 20000 }, () => r.normal(10, 2));
    const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
    const sd = Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / xs.length);
    expect(mean).toBeCloseTo(10, 1);
    expect(sd).toBeGreaterThan(1.85);
    expect(sd).toBeLessThan(2.15);
  });
});
