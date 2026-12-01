import type { ServiceKey, Simulation } from '../core/simulation';
import { CATALOG } from '../world/catalog';
import { coverageField } from '../systems/services';

export type HeatmapKind = 'population' | 'traffic' | 'happiness' | 'pollution' | 'coverage';

export interface HeatmapField {
  kind: HeatmapKind;
  values: Float32Array;
  /** Value mapped to the bottom of the colour scale. */
  min: number;
  /** Value mapped to the top of the colour scale. */
  max: number;
  /** For coverage: lower is better (distance). */
  invert: boolean;
  /** Cells with NaN are rendered transparent. */
  label: string;
  unit: string;
}

function boxBlur(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  for (let y = 0; y < h; y++) {
    let acc = 0;
    let n = 0;
    for (let x = -r; x < w + r; x++) {
      if (x + r < w) {
        acc += src[y * w + x + r];
        n++;
      }
      if (x - r - 1 >= 0) {
        acc -= src[y * w + x - r - 1];
        n--;
      }
      if (x >= 0 && x < w) tmp[y * w + x] = acc / Math.max(1, n);
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    let n = 0;
    for (let y = -r; y < h + r; y++) {
      if (y + r < h) {
        acc += tmp[(y + r) * w + x];
        n++;
      }
      if (y - r - 1 >= 0) {
        acc -= tmp[(y - r - 1) * w + x];
        n--;
      }
      if (y >= 0 && y < h) out[y * w + x] = acc / Math.max(1, n);
    }
  }
  return out;
}

/** Residents per cell, smoothed with two box-blur passes (≈ Gaussian kernel density). */
export function populationField(sim: Simulation): HeatmapField {
  const g = sim.grid;
  const v = new Float32Array(g.size);
  for (const b of sim.buildings.values()) {
    if (CATALOG[b.kind].category !== 'residential' || b.residents.length === 0) continue;
    const per = b.residents.length / (b.w * b.h);
    for (let y = b.y; y < b.y + b.h; y++) for (let x = b.x; x < b.x + b.w; x++) v[g.idx(x, y)] = per;
  }
  const blurred = boxBlur(boxBlur(v, g.width, g.height, 2), g.width, g.height, 1);
  let max = 0;
  for (const x of blurred) max = Math.max(max, x);
  return { kind: 'population', values: blurred, min: 0, max: Math.max(1, max), invert: false, label: 'Residents per cell (smoothed)', unit: 'res/cell' };
}

/** Road congestion: max occupancy of each road cell's outgoing links; non-roads transparent. */
export function trafficField(sim: Simulation): HeatmapField {
  const g = sim.grid;
  const v = new Float32Array(g.size).fill(NaN);
  for (let c = 0; c < g.size; c++) {
    if (!g.isRoad(c)) continue;
    let m = 0;
    for (let d = 0; d < 4; d++) {
      const link = c * 4 + d;
      const s = sim.linkStorage[link];
      if (s > 0) m = Math.max(m, sim.linkCount[link] / s);
    }
    v[c] = m;
  }
  return { kind: 'traffic', values: v, min: 0, max: 1, invert: false, label: 'Link occupancy (vehicles ÷ storage)', unit: '' };
}

/** Average happiness of residents, by neighbourhood (resident-weighted smoothing). */
export function happinessField(sim: Simulation): HeatmapField {
  const g = sim.grid;
  const sum = new Float32Array(g.size);
  const cnt = new Float32Array(g.size);
  for (const c of sim.citizens.values()) {
    const b = sim.buildings.get(c.homeId);
    if (!b) continue;
    const cell = g.idx(b.x, b.y);
    sum[cell] += c.happiness;
    cnt[cell] += 1;
  }
  const s = boxBlur(boxBlur(sum, g.width, g.height, 4), g.width, g.height, 2);
  const n = boxBlur(boxBlur(cnt, g.width, g.height, 4), g.width, g.height, 2);
  const v = new Float32Array(g.size);
  const finite: number[] = [];
  for (let i = 0; i < g.size; i++) {
    v[i] = n[i] > 0.01 ? s[i] / n[i] : NaN;
    if (!Number.isNaN(v[i])) finite.push(v[i]);
  }
  // Scale to the observed spread (5th–95th percentile) so neighbourhood differences are visible.
  finite.sort((a, b) => a - b);
  const lo = finite.length ? finite[Math.floor(finite.length * 0.05)] : 0;
  const hi = finite.length ? finite[Math.floor(finite.length * 0.95)] : 100;
  const min = Math.floor(Math.min(lo, hi - 4));
  const max = Math.ceil(Math.max(hi, lo + 4));
  return { kind: 'happiness', values: v, min, max, invert: false, label: 'Average resident happiness by neighbourhood', unit: '/100' };
}

export function pollutionField(sim: Simulation): HeatmapField {
  let max = 0;
  for (const p of sim.pollution) max = Math.max(max, p);
  return { kind: 'pollution', values: Float32Array.from(sim.pollution), min: 0, max: Math.max(4, max), invert: false, label: 'Pollution concentration', unit: '' };
}

export function serviceField(sim: Simulation, key: ServiceKey): HeatmapField {
  const v = coverageField(sim, key);
  return { kind: 'coverage', values: v, min: 0, max: 30, invert: true, label: `Road distance to nearest ${key}`, unit: 'cells' };
}

export function heatmapField(sim: Simulation, kind: HeatmapKind, service: ServiceKey = 'hospital'): HeatmapField {
  switch (kind) {
    case 'population':
      return populationField(sim);
    case 'traffic':
      return trafficField(sim);
    case 'happiness':
      return happinessField(sim);
    case 'pollution':
      return pollutionField(sim);
    case 'coverage':
      return serviceField(sim, service);
  }
}
