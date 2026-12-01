import type { Simulation } from '../core/simulation';
import type { Vehicle } from '../core/types';
import { weightOf } from '../systems/vehicles';

/** Put a deserialized vehicle back into its link queue without touching its state. */
export function enterLinkForRestore(sim: Simulation, v: Vehicle): void {
  if (v.ri + 1 >= v.route.length) return;
  const link = sim.grid.linkId(v.route[v.ri], v.route[v.ri + 1]);
  let q = sim.linkQueue[link];
  if (!q) q = sim.linkQueue[link] = [];
  q.push(v.id);
  sim.linkCount[link] += weightOf(v);
  sim.activeLinks.add(link);
}
