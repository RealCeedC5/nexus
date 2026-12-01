import { weekdayOf } from '../core/clock';
import type { Citizen } from '../core/types';
import type { BuildingDef } from '../world/catalog';

/** Weekday businesses work Mon–Fri; 7-day operations rotate staff 5 days out of 7. */
export function isWorkday(c: Citizen, def: BuildingDef, tick: number): boolean {
  const wd = weekdayOf(tick);
  if (!def.weekend) return wd < 5;
  return (wd + c.id) % 7 < 5;
}

export function shiftStart(c: Citizen, def: BuildingDef): number {
  return def.shiftStart + c.shiftJitter;
}

export function shiftEnd(c: Citizen, def: BuildingDef): number {
  return def.shiftEnd + c.shiftJitter;
}

export function isNight(c: Citizen, hour: number): boolean {
  return hour >= c.sleep || hour < c.wake;
}
