/**
 * Headless engine benchmark. Measures simulation throughput (ticks per
 * second of wall-clock time) for several city sizes during the morning rush,
 * plus pathfinding statistics. Run with `npm run bench`.
 *
 * Numbers depend on the machine; the README quotes a measured run.
 */
import { Simulation } from '../src/engine/core/simulation';
import { generateCity } from '../src/engine/world/generator';
import { TICKS_PER_HOUR } from '../src/engine/core/constants';
import { hourOf } from '../src/engine/core/clock';

interface Case {
  name: string;
  size: number;
  fill: number;
  maxPop: number;
}

const cases: Case[] = [
  { name: 'small', size: 48, fill: 0.5, maxPop: 3000 },
  { name: 'demo', size: 64, fill: 0.72, maxPop: 8000 },
  { name: 'large', size: 96, fill: 0.75, maxPop: 20000 },
];

const rows: string[] = [];
for (const c of cases) {
  const sim = new Simulation({ seed: 42, width: c.size, height: c.size, maxPopulation: c.maxPop, randomEvents: true });
  const g0 = performance.now();
  generateCity(sim, 'demo', c.fill);
  const genMs = performance.now() - g0;
  sim.settings.immigration = false;
  while (hourOf(sim.tick) < 6.5) sim.step(); // to 06:30, start of the rush
  sim.profiler.pathCalls = 0;
  sim.profiler.pathTimeMs = 0;
  const hits0 = sim.pathCache.hits;
  const miss0 = sim.pathCache.misses;
  const ticks = 3 * TICKS_PER_HOUR; // 06:30 -> 09:30
  let peakVehicles = 0;
  let worst = 0;
  const t0 = performance.now();
  for (let i = 0; i < ticks; i++) {
    const s = performance.now();
    sim.step();
    const d = performance.now() - s;
    if (d > worst) worst = d;
    if (i % 12 === 0) peakVehicles = Math.max(peakVehicles, sim.vehicles.size);
  }
  const ms = performance.now() - t0;
  const hits = sim.pathCache.hits - hits0;
  const misses = sim.pathCache.misses - miss0;
  rows.push(
    `| ${c.name} | ${c.size}×${c.size} | ${sim.population.toLocaleString('en-US')} | ${peakVehicles} | ${(ms / ticks).toFixed(3)} | ${Math.round((ticks / ms) * 1000).toLocaleString('en-US')} | ${worst.toFixed(1)} | ${sim.profiler.pathCalls.toLocaleString('en-US')} | ${(sim.profiler.pathTimeMs / Math.max(1, sim.profiler.pathCalls)).toFixed(3)} | ${((hits / Math.max(1, hits + misses)) * 100).toFixed(0)}% | ${genMs.toFixed(0)} |`,
  );
  console.error(`${c.name}: done`);
}

console.log(`Node ${process.version} · ${process.platform}/${process.arch}\n`);
console.log('| City | Grid | Agents | Peak vehicles | ms / tick | Ticks / s | Worst tick (ms) | A* calls | A* avg (ms) | Path-cache hits | Generation (ms) |');
console.log('|---|---|---|---|---|---|---|---|---|---|---|');
for (const r of rows) console.log(r);
console.log('\nWindow: 06:30–09:30 simulated (morning rush, 2,160 ticks of 5 s).');
