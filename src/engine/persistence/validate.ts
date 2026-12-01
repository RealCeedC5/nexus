import { SAVE_FORMAT, SAVE_VERSION } from '../core/constants';
import { isBuildingKind, CATALOG } from '../world/catalog';
import type { SaveFile } from './serialize';

export type ValidationResult = { ok: true; save: SaveFile } | { ok: false; errors: string[] };

const INCIDENT_TYPES = new Set(['accident', 'construction', 'closure', 'outage', 'rain', 'heatwave', 'outbreak', 'businessClosure', 'transitDisruption']);

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * Structural + referential validation of an imported/loaded save. Never throws:
 * corrupted input yields a list of human-readable errors instead.
 */
export function validateSave(data: unknown): ValidationResult {
  const errors: string[] = [];
  const err = (m: string) => {
    if (errors.length < 25) errors.push(m);
  };
  try {
    if (!isObj(data)) return { ok: false, errors: ['File is not a JSON object'] };
    if (data.format !== SAVE_FORMAT) err(`Not a NEXUS city file (format = ${String(data.format)})`);
    if (!isInt(data.version) || data.version < 1 || data.version > SAVE_VERSION) err(`Unsupported save version ${String(data.version)}`);
    const cfg = data.config;
    if (!isObj(cfg) || !isInt(cfg.width) || !isInt(cfg.height) || !isNum(cfg.seed)) {
      err('Missing or invalid config (width/height/seed)');
      return { ok: false, errors };
    }
    const W = cfg.width;
    const H = cfg.height;
    if (W < 16 || H < 16 || W > 192 || H > 192) err(`Map size ${W}x${H} is out of range (16–192)`);
    const size = W * H;
    if (!isInt(data.tick) || data.tick < 0) err('Invalid tick');
    if (!Array.isArray(data.rng) || data.rng.length !== 4 || !data.rng.every(isInt)) err('Invalid RNG state');

    const grid = data.grid;
    if (!isObj(grid)) err('Missing grid');
    else {
      for (const k of ['roadType', 'water', 'closures', 'restrictions']) {
        const a = grid[k];
        if (!Array.isArray(a) || a.length !== size) err(`grid.${k} must have ${size} entries`);
        else if (!a.every((v) => isInt(v) && v >= 0 && v < 256)) err(`grid.${k} contains invalid values`);
      }
      const rt = grid.roadType;
      if (Array.isArray(rt) && rt.some((v) => v > 2)) err('grid.roadType has unknown road types');
    }
    if (!Array.isArray(data.pollution) || data.pollution.length !== size || !data.pollution.every(isNum)) err('Invalid pollution field');

    const buildingIds = new Set<number>();
    const occupied = new Uint8Array(size);
    if (!Array.isArray(data.buildings)) err('Missing buildings');
    else
      for (const b of data.buildings as unknown[]) {
        if (!isObj(b) || !isInt(b.id) || !isBuildingKind(b.kind) || !isInt(b.x) || !isInt(b.y)) {
          err('Malformed building entry');
          continue;
        }
        const def = CATALOG[b.kind];
        if (b.w !== def.w || b.h !== def.h) err(`Building ${b.id} has the wrong footprint`);
        const bx: number = b.x;
        const by: number = b.y;
        if (bx < 0 || by < 0 || bx + def.w > W || by + def.h > H) err(`Building ${b.id} is outside the map`);
        else
          for (let y = by; y < by + def.h; y++)
            for (let x = bx; x < bx + def.w; x++) {
              const c = y * W + x;
              if (occupied[c]) err(`Building ${b.id} overlaps another building`);
              occupied[c] = 1;
            }
        if (buildingIds.has(b.id)) err(`Duplicate building id ${b.id}`);
        buildingIds.add(b.id);
        for (const k of ['residents', 'employees', 'students']) if (!Array.isArray(b[k])) err(`Building ${b.id}: ${k} must be an array`);
      }

    const refOk = (v: unknown) => v === -1 || (isInt(v) && buildingIds.has(v));
    const citizenIds = new Set<number>();
    if (!Array.isArray(data.citizens)) err('Missing citizens');
    else
      for (const c of data.citizens as unknown[]) {
        if (!isObj(c) || !isInt(c.id)) {
          err('Malformed citizen entry');
          continue;
        }
        if (citizenIds.has(c.id)) err(`Duplicate citizen id ${c.id}`);
        citizenIds.add(c.id);
        if (!refOk(c.homeId) || !refOk(c.jobId) || !refOk(c.schoolId)) err(`Citizen ${c.id} references a missing building`);
        if (!(c.location === -1 || refOk(c.location))) err(`Citizen ${c.id} is located in a missing building`);
        for (const k of ['money', 'happiness', 'health', 'energy', 'hunger']) if (!isNum(c[k])) err(`Citizen ${c.id}: ${k} is not a number`);
      }

    const cellOk = (v: unknown) => isInt(v) && v >= 0 && v < size;
    if (!Array.isArray(data.vehicles)) err('Missing vehicles');
    else
      for (const v of data.vehicles as unknown[]) {
        if (!isObj(v) || !isInt(v.id) || !Array.isArray(v.route) || !v.route.every(cellOk)) {
          err('Malformed vehicle entry');
          continue;
        }
        if (!isInt(v.ri) || v.ri < 0 || v.ri >= Math.max(1, v.route.length)) err(`Vehicle ${v.id} has an invalid route index`);
      }
    if (!Array.isArray(data.walkers)) err('Missing walkers');
    else for (const w of data.walkers as unknown[]) if (!isObj(w) || !Array.isArray(w.path) || !w.path.every(cellOk)) err('Malformed pedestrian entry');

    const stopIds = new Set<number>();
    if (!Array.isArray(data.stops)) err('Missing stops');
    else
      for (const s of data.stops as unknown[]) {
        if (!isObj(s) || !isInt(s.id) || !cellOk(s.cell)) err('Malformed bus stop');
        else stopIds.add(s.id);
      }
    if (!Array.isArray(data.routes)) err('Missing routes');
    else
      for (const r of data.routes as unknown[]) {
        if (!isObj(r) || !Array.isArray(r.stopIds) || !Array.isArray(r.path)) err('Malformed bus route');
        else if (!r.stopIds.every((id) => stopIds.has(id as number))) err(`Route ${String(r.name)} references a missing stop`);
      }
    if (!Array.isArray(data.incidents)) err('Missing incidents');
    else for (const i of data.incidents as unknown[]) if (!isObj(i) || !INCIDENT_TYPES.has(i.type as string)) err('Unknown incident type');
    if (!isObj(data.economy) || !isNum(data.economy.balance)) err('Invalid economy');
    if (!isObj(data.metrics) || !Array.isArray(data.metrics.history)) err('Invalid metrics history');
    if (!isObj(data.policy) || !isNum(data.policy.incomeTax)) err('Invalid policy');
    if (!isObj(data.nextId)) err('Invalid id counters');
  } catch (e) {
    err(`Validation crashed: ${(e as Error).message}`);
  }
  return errors.length ? { ok: false, errors } : { ok: true, save: data as unknown as SaveFile };
}

/** Parse JSON text safely and validate it. */
export function parseSave(text: string): ValidationResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (e) {
    return { ok: false, errors: [`Not valid JSON: ${(e as Error).message}`] };
  }
  return validateSave(data);
}
