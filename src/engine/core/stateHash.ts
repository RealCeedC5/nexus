import { Fnv1a } from './hash';
import type { Simulation } from './simulation';

/** Fingerprint of the dynamic simulation state. Two runs with equal hashes are (practically) identical. */
export function stateHash(sim: Simulation): string {
  const h = new Fnv1a();
  h.num(sim.tick);
  for (const v of sim.rng.getState()) h.u32(v >>> 0);
  h.num(sim.economy.balance);
  for (const c of sim.citizens.values()) {
    h.u32(c.id).num(c.activity).num(c.location).num(c.money).num(c.happiness).num(c.health).num(c.hunger).num(c.energy);
  }
  for (const v of sim.vehicles.values()) h.u32(v.id).num(v.ri).num(v.pos).num(v.state);
  for (const w of sim.walkers.values()) h.u32(w.id).num(w.i).num(w.pos);
  for (const b of sim.buildings.values()) h.u32(b.id).num(b.revenueToday).num(b.visitors).num(b.workersPresent);
  let p = 0;
  for (let i = 0; i < sim.pollution.length; i += 7) p += sim.pollution[i];
  h.num(p);
  return h.digest();
}
