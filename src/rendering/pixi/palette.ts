import type { BuildingCategory } from '../../engine';

/** World pixels per grid cell. */
export const CELL = 16;

export const COLORS = {
  background: 0x121417,
  land: 0x1a1c1f,
  landAlt: 0x1c1e22,
  grid: 0x24272c,
  water: 0x132028,
  shore: 0x1b2f3a,
  street: 0x2f3339,
  avenue: 0x393e45,
  laneMark: 0x5f6670,
  bridgeRail: 0x6a747f,
  closed: 0xef5b5b,
  restricted: 0xf0b44c,
  signal: 0x36c5e0,
  go: 0x3ccf91,
  caution: 0xf0b44c,
  stop: 0xef5b5b,
  car: 0xd2d7de,
  pedestrian: 0x9aa4af,
  emergencyA: 0xef5b5b,
  emergencyB: 0x5b8cff,
  glyph: 0xe3e6ea,
  shade: 0x0a0b0d,
};

/**
 * Land-use colours follow urban-planning map conventions (APA LBCS):
 * residential = yellow, commercial = red, industrial = purple,
 * institutional = blue, parks = green — muted for a dark basemap so that
 * saturated colours remain free for data.
 */
export const LANDUSE: Record<BuildingCategory, { fill: number; edge: number; roof: number }> = {
  residential: { fill: 0x4f4833, edge: 0x6f6545, roof: 0x5f573c },
  commercial: { fill: 0x553532, edge: 0x7a4a44, roof: 0x66403b },
  office: { fill: 0x4d3747, edge: 0x6e5065, roof: 0x5d4356 },
  industrial: { fill: 0x3d3751, edge: 0x5a5175, roof: 0x4a4362 },
  school: { fill: 0x30405a, edge: 0x48608a, roof: 0x3a4d6d },
  hospital: { fill: 0x354561, edge: 0x50688f, roof: 0x3f5274 },
  police: { fill: 0x2e3c55, edge: 0x465b80, roof: 0x384967 },
  fire: { fill: 0x3a3a55, edge: 0x58587f, roof: 0x454566 },
  park: { fill: 0x233a2a, edge: 0x31523b, roof: 0x2a4633 },
  recreation: { fill: 0x274232, edge: 0x385e47, roof: 0x2f4f3c },
};

export const ROUTE_COLORS = [0x36c5e0, 0xf0b44c, 0xb48cf2, 0x3ccf91, 0xf27fa5, 0x7fb1f2];

export function lerpColor(a: number, b: number, t: number): number {
  const ar = (a >> 16) & 255;
  const ag = (a >> 8) & 255;
  const ab = a & 255;
  const r = Math.round(ar + (((b >> 16) & 255) - ar) * t);
  const g = Math.round(ag + (((b >> 8) & 255) - ag) * t);
  const bl = Math.round(ab + ((b & 255) - ab) * t);
  return (r << 16) | (g << 8) | bl;
}

/** Free-flow -> slow -> stopped colour ramp. */
export function congestionColor(v: number): number {
  const x = Math.max(0, Math.min(1, v));
  return x < 0.5 ? lerpColor(COLORS.go, COLORS.caution, x / 0.5) : lerpColor(COLORS.caution, COLORS.stop, (x - 0.5) / 0.5);
}

export function hex(c: number): string {
  return `#${c.toString(16).padStart(6, '0')}`;
}
