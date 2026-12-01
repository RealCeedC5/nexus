import { ROAD_AVENUE, ROAD_STREET } from '../core/constants';
import { addStop, createRoute, placeBuilding, placeRoad, populate } from '../core/edits';
import type { Simulation } from '../core/simulation';
import { computeCoverage, updateEnergy } from '../systems/services';
import { computeLive, recordSample } from '../systems/statistics';
import type { BuildingKind } from './catalog';

export type CityPreset = 'demo' | 'river' | 'empty';

export const PRESET_LABELS: Record<CityPreset, string> = {
  demo: 'Demo city (populated, 2 bus lines)',
  river: 'River valley (starter roads only)',
  empty: 'Empty flat land',
};

type Template = Array<[BuildingKind, number, number]>;

const ring = (): Template => {
  const t: Template = [];
  for (let x = 0; x < 5; x++) t.push(['house', x, 0], ['house', x, 4]);
  for (let y = 1; y < 4; y++) t.push(['house', 0, y], ['house', 4, y]);
  return t;
};

const TEMPLATES: Record<string, Template> = {
  offices: [['officeTower', 0, 0], ['apartment', 3, 0], ['apartment', 3, 3], ['tower', 0, 3], ['shop', 2, 4]],
  offices2: [['office', 0, 0], ['office', 3, 0], ['tower', 0, 3], ['apartment', 3, 3], ['shop', 2, 4]],
  mall: [['mall', 0, 0], ['market', 3, 0], ['apartment', 0, 3], ['shop', 3, 3], ['shop', 4, 3], ['shop', 3, 4], ['shop', 4, 4]],
  mixed: [['market', 0, 0], ['apartment', 3, 0], ['apartment', 0, 3], ['apartment', 3, 3], ['shop', 2, 4]],
  apartments: [['apartment', 0, 0], ['apartment', 3, 0], ['apartment', 0, 3], ['apartment', 3, 3], ['shop', 2, 0], ['shop', 2, 4]],
  towers: [['tower', 0, 0], ['tower', 3, 0], ['tower', 0, 3], ['apartment', 3, 3], ['shop', 2, 4]],
  houses: ring(),
  housesPark: [['park', 1, 0], ...ring().filter(([, x, y]) => !(y === 0 && (x === 1 || x === 2)))],
  industry: [['factory', 0, 0], ['warehouse', 3, 0], ['warehouse', 3, 3], ['warehouse', 0, 3]],
  warehouses: [['warehouse', 0, 0], ['warehouse', 3, 0], ['warehouse', 0, 3], ['warehouse', 3, 3]],
  school: [['school', 0, 0], ['park', 3, 0], ['house', 0, 3], ['house', 0, 4], ['house', 1, 4], ['house', 2, 4], ['house', 3, 4], ['house', 4, 4], ['house', 4, 3], ['house', 4, 2]],
  hospital: [['hospital', 0, 0], ['park', 3, 0], ['apartment', 0, 3], ['apartment', 3, 3], ['shop', 2, 4]],
  safety: [['police', 0, 0], ['fire', 3, 0], ['apartment', 0, 3], ['apartment', 3, 3], ['shop', 2, 4]],
  recreation: [['recreation', 0, 0], ['park', 3, 0], ['park', 3, 3], ['park', 0, 3]],
  park: [['park', 0, 0], ['park', 3, 0], ['park', 0, 3], ['park', 3, 3], ['shop', 2, 0]],
};

interface Block {
  i: number;
  j: number;
  x: number;
  y: number;
  zone: 'downtown' | 'ring' | 'suburb' | 'eastIndustry' | 'eastHomes' | 'river';
  template?: string;
}

/**
 * Seeded procedural city generation: a river with three bridges, a grid of
 * streets with avenues every third line, zoned blocks filled from templates,
 * and public services spread out with farthest-point sampling.
 */
export function generateCity(sim: Simulation, preset: CityPreset, populateFraction = 0.6): void {
  const g = sim.grid;
  const W = g.width;
  const H = g.height;
  const lines: number[] = [];
  for (let p = 3; p <= Math.min(W, H) - 4; p += 6) lines.push(p);
  const avenueIdx = (i: number) => i % 3 === 2;
  const riverK = Math.max(1, Math.round(lines.length * 0.66) - 1);

  if (preset !== 'empty' && lines.length >= 4) carveRiver(sim, lines[riverK] + 3);

  if (preset === 'river') {
    const midY = lines[Math.floor(lines.length / 2)] ?? Math.floor(H / 2);
    const x1 = lines[Math.floor(lines.length / 3)] ?? Math.floor(W / 3);
    const h: number[] = [];
    for (let x = 2; x < W - 2; x++) h.push(g.idx(x, midY));
    placeRoad(sim, h, ROAD_AVENUE, { free: true });
    const v: number[] = [];
    for (let y = 2; y < H - 2; y++) v.push(g.idx(x1, y));
    placeRoad(sim, v, ROAD_STREET, { free: true });
    sim.economy.balance = 400_000;
  } else if (preset === 'empty') {
    sim.economy.balance = 400_000;
  } else {
    buildDemo(sim, lines, avenueIdx, riverK);
    sim.economy.balance = 250_000;
    sim.settings.maxPopulation = Math.max(sim.settings.maxPopulation, 8000);
    populate(sim, populateFraction);
  }
  sim.ensureGraph();
  computeCoverage(sim);
  updateEnergy(sim);
  computeLive(sim);
  recordSample(sim);
  sim.metrics.history.length = 0;
  sim.metrics.tripBuckets.length = 0;
}

function carveRiver(sim: Simulation, x0: number): void {
  const g = sim.grid;
  let off = 0;
  for (let y = 0; y < g.height; y++) {
    if (y % 4 === 0) off = Math.max(-1, Math.min(1, off + sim.rng.int(-1, 2)));
    for (const x of [x0 + off, x0 + off + 1]) if (g.inBounds(x, y)) g.water[g.idx(x, y)] = 1;
  }
}

function buildDemo(sim: Simulation, lines: number[], avenueIdx: (i: number) => boolean, riverK: number): void {
  const g = sim.grid;
  const rng = sim.rng;
  const first = lines[0];
  const last = lines[lines.length - 1];

  // Roads. Streets crossing water are cut; avenues become bridges.
  for (let i = 0; i < lines.length; i++) {
    const p = lines[i];
    const type = avenueIdx(i) ? ROAD_AVENUE : ROAD_STREET;
    const vert: number[] = [];
    const horiz: number[] = [];
    for (let k = first; k <= last; k++) {
      const vc = g.idx(p, k);
      const hc = g.idx(k, p);
      if (!g.water[vc] || type === ROAD_AVENUE) vert.push(vc);
      if (!g.water[hc] || type === ROAD_AVENUE) horiz.push(hc);
    }
    placeRoad(sim, vert, type, { free: true });
    placeRoad(sim, horiz, type, { free: true });
  }

  // Blocks and zoning.
  const n = lines.length - 1;
  const mid = Math.floor(n / 2);
  const blocks: Block[] = [];
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const x = lines[i] + 1;
      const y = lines[j] + 1;
      let water = false;
      for (let dy = 0; dy < 5; dy++) for (let dx = 0; dx < 5; dx++) if (g.water[g.idx(x + dx, y + dy)]) water = true;
      let zone: Block['zone'];
      if (water) zone = 'river';
      else if (i > riverK) zone = j >= 1 && j <= Math.max(1, Math.floor(n * 0.4)) ? 'eastIndustry' : 'eastHomes';
      else if (Math.abs(i - mid) <= 1 && Math.abs(j - mid) <= 1) zone = 'downtown';
      else if (Math.abs(i - mid) <= 2 && Math.abs(j - mid) <= 2) zone = 'ring';
      else zone = 'suburb';
      blocks.push({ i, j, x, y, zone });
    }
  }

  // Civic buildings: greedy maximum coverage. Each facility goes to the free
  // block that covers the most not-yet-covered residential blocks within the
  // service radius — the classic greedy (1 − 1/e)-approximation for max-coverage.
  const candidates = blocks.filter((b) => b.zone === 'ring' || b.zone === 'suburb' || b.zone === 'eastHomes');
  const demand = blocks.filter((b) => b.zone !== 'river' && b.zone !== 'eastIndustry');
  const blockDist = (a: Block, b: Block) => (Math.abs(a.i - b.i) + Math.abs(a.j - b.j)) * 6;
  const greedyCover = (template: string, count: number, radius: number) => {
    const covered = new Set<Block>();
    for (let k = 0; k < count; k++) {
      let best: Block | null = null;
      let bestGain = -1;
      for (const c of candidates) {
        if (c.template) continue;
        let gain = 0;
        for (const d of demand) if (!covered.has(d) && blockDist(c, d) <= radius) gain++;
        // Tie-break towards the city centre for nicer layouts.
        const score = gain * 100 - (Math.abs(c.i - mid) + Math.abs(c.j - mid));
        if (score > bestGain) {
          bestGain = score;
          best = c;
        }
      }
      if (!best) return;
      best.template = template;
      for (const d of demand) if (blockDist(best, d) <= radius) covered.add(d);
    }
  };
  greedyCover('hospital', 2, 17);
  greedyCover('safety', 2, 12);
  greedyCover('school', Math.max(3, Math.round(n * 0.45)), 13);
  greedyCover('recreation', 1, 10);
  greedyCover('park', Math.max(2, Math.round(n * 0.45)), 6);

  const center = blocks.find((b) => b.i === mid && b.j === mid);
  if (center && !center.template) center.template = 'mall';
  const weighted = (opts: Array<[string, number]>) => opts[rng.weightedIndex(opts.map((o) => o[1]))][0];
  for (const b of blocks) {
    if (b.template) continue;
    switch (b.zone) {
      case 'downtown':
        b.template = weighted([['offices', 0.3], ['offices2', 0.35], ['towers', 0.2], ['mixed', 0.15]]);
        break;
      case 'ring':
        b.template = weighted([['apartments', 0.4], ['towers', 0.25], ['mixed', 0.25], ['offices2', 0.1]]);
        break;
      case 'suburb':
        b.template = weighted([['houses', 0.6], ['apartments', 0.2], ['housesPark', 0.12], ['mixed', 0.08]]);
        break;
      case 'eastIndustry':
        b.template = weighted([['industry', 0.5], ['warehouses', 0.25], ['apartments', 0.25]]);
        break;
      case 'eastHomes':
        b.template = weighted([['houses', 0.5], ['apartments', 0.5]]);
        break;
      case 'river':
        b.template = 'houses';
        break;
    }
  }
  for (const b of blocks) {
    for (const [kind, dx, dy] of TEMPLATES[b.template!]) placeBuilding(sim, kind, b.x + dx, b.y + dy, { free: true });
  }

  // Two bus lines along the central avenues.
  const avenues = lines.filter((_, i) => avenueIdx(i));
  const centerAvenue = avenues[Math.floor((avenues.length - 1) / 2)] ?? lines[mid];
  const fractions = [0.1, 0.3, 0.45, 0.62, 0.78, 0.92];
  const ew: number[] = [];
  const ns: number[] = [];
  for (const f of fractions) {
    const k = Math.round(first + (last - first) * f);
    const a = addStop(sim, g.idx(k, centerAvenue), { free: true, name: `E–W ${ew.length + 1}` });
    if (a.ok) ew.push(a.created![0]);
    const b = addStop(sim, g.idx(centerAvenue, k), { free: true, name: `N–S ${ns.length + 1}` });
    if (b.ok) ns.push(b.created![0]);
  }
  sim.ensureGraph();
  if (ew.length >= 2) createRoute(sim, ew, 3, { free: true, name: 'Line 1 East–West' });
  if (ns.length >= 2) createRoute(sim, ns, 3, { free: true, name: 'Line 2 North–South' });
}
