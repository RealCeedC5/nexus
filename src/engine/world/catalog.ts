/**
 * Building catalog: every placeable building and its simulation properties.
 * The renderer owns colours; the engine only owns behaviour-relevant numbers.
 */
export type BuildingKind =
  | 'house'
  | 'apartment'
  | 'tower'
  | 'shop'
  | 'market'
  | 'mall'
  | 'office'
  | 'officeTower'
  | 'factory'
  | 'warehouse'
  | 'school'
  | 'hospital'
  | 'police'
  | 'fire'
  | 'park'
  | 'recreation';

export type BuildingCategory =
  | 'residential'
  | 'commercial'
  | 'office'
  | 'industrial'
  | 'school'
  | 'hospital'
  | 'police'
  | 'fire'
  | 'park'
  | 'recreation';

export const CATEGORIES: BuildingCategory[] = [
  'residential',
  'commercial',
  'office',
  'industrial',
  'school',
  'hospital',
  'police',
  'fire',
  'park',
  'recreation',
];

export interface BuildingDef {
  kind: BuildingKind;
  category: BuildingCategory;
  label: string;
  description: string;
  w: number;
  h: number;
  /** One-off construction cost paid by the city (0 for privately developed zones). */
  cost: number;
  /** Daily fixed cost: paid by the city for public buildings, by the business otherwise. */
  upkeep: number;
  residents: number;
  rent: number; // per adult resident per day
  comfort: number; // 0..1
  jobs: number;
  jobTier: 0 | 1 | 2;
  minEducation: number;
  visitors: number; // simultaneous customers / patients / park users
  students: number;
  beds: number;
  serviceRadius: number; // road-network cells
  /** Customer opening hours [open, close). */
  openHour: number;
  closeHour: number;
  weekend: boolean;
  /** Staff shift [start, end). */
  shiftStart: number;
  shiftEnd: number;
  revenuePerWorkerHour: number; // offices / industry output
  energyKw: number;
  pollution: number; // emission units per hour (negative = absorbs)
  attractiveness: number;
  public: boolean;
  fee: number; // entry fee (recreation)
}

const base = {
  cost: 0,
  upkeep: 0,
  residents: 0,
  rent: 0,
  comfort: 0,
  jobs: 0,
  jobTier: 0 as const,
  minEducation: 0,
  visitors: 0,
  students: 0,
  beds: 0,
  serviceRadius: 0,
  openHour: 0,
  closeHour: 24,
  weekend: true,
  shiftStart: 9,
  shiftEnd: 17,
  revenuePerWorkerHour: 0,
  energyKw: 0,
  pollution: 0,
  attractiveness: 1,
  public: false,
  fee: 0,
};

export const CATALOG: Record<BuildingKind, BuildingDef> = {
  house: {
    ...base,
    kind: 'house',
    category: 'residential',
    label: 'Small homes',
    description: 'Low-density detached housing. Highest comfort, highest rent per person.',
    w: 1,
    h: 1,
    residents: 4,
    rent: 34,
    comfort: 0.85,
    energyKw: 1,
  },
  apartment: {
    ...base,
    kind: 'apartment',
    category: 'residential',
    label: 'Apartments',
    description: 'Mid-density apartment block.',
    w: 2,
    h: 2,
    residents: 44,
    rent: 24,
    comfort: 0.65,
    energyKw: 1,
  },
  tower: {
    ...base,
    kind: 'tower',
    category: 'residential',
    label: 'High-density',
    description: 'Residential tower. Cheap per person, lower comfort.',
    w: 2,
    h: 2,
    residents: 100,
    rent: 18,
    comfort: 0.5,
    energyKw: 1,
  },
  shop: {
    ...base,
    kind: 'shop',
    category: 'commercial',
    label: 'Small shop',
    description: 'Corner store and café. Sells groceries and meals.',
    w: 1,
    h: 1,
    upkeep: 60,
    jobs: 5,
    jobTier: 0,
    visitors: 14,
    openHour: 8,
    closeHour: 21,
    shiftStart: 9,
    shiftEnd: 17,
    energyKw: 18,
    pollution: 0.05,
    attractiveness: 1,
  },
  market: {
    ...base,
    kind: 'market',
    category: 'commercial',
    label: 'Market',
    description: 'Neighbourhood market hall.',
    w: 2,
    h: 2,
    upkeep: 180,
    jobs: 16,
    jobTier: 0,
    visitors: 60,
    openHour: 8,
    closeHour: 21,
    shiftStart: 8.5,
    shiftEnd: 17,
    energyKw: 45,
    pollution: 0.15,
    attractiveness: 1.5,
  },
  mall: {
    ...base,
    kind: 'mall',
    category: 'commercial',
    label: 'Commercial centre',
    description: 'Large retail centre with restaurants.',
    w: 3,
    h: 3,
    upkeep: 700,
    jobs: 30,
    jobTier: 0,
    visitors: 220,
    openHour: 9,
    closeHour: 21,
    shiftStart: 10,
    shiftEnd: 19,
    energyKw: 160,
    pollution: 0.4,
    attractiveness: 2.2,
  },
  office: {
    ...base,
    kind: 'office',
    category: 'office',
    label: 'Office',
    description: 'Mid-rise office building.',
    w: 2,
    h: 2,
    upkeep: 450,
    jobs: 110,
    jobTier: 1,
    minEducation: 1,
    openHour: 8,
    closeHour: 18,
    weekend: false,
    shiftStart: 8.5,
    shiftEnd: 17.5,
    revenuePerWorkerHour: 26,
    energyKw: 90,
    pollution: 0.1,
  },
  officeTower: {
    ...base,
    kind: 'officeTower',
    category: 'office',
    label: 'Office tower',
    description: 'High-rise headquarters. Needs an educated workforce.',
    w: 3,
    h: 3,
    upkeep: 1400,
    jobs: 300,
    jobTier: 2,
    minEducation: 2,
    openHour: 8,
    closeHour: 19,
    weekend: false,
    shiftStart: 8.5,
    shiftEnd: 17.5,
    revenuePerWorkerHour: 40,
    energyKw: 260,
    pollution: 0.2,
  },
  factory: {
    ...base,
    kind: 'factory',
    category: 'industrial',
    label: 'Factory',
    description: 'Manufacturing plant. Many low-skill jobs, heavy pollution.',
    w: 3,
    h: 3,
    upkeep: 900,
    jobs: 130,
    jobTier: 0,
    openHour: 6,
    closeHour: 18,
    weekend: false,
    shiftStart: 7,
    shiftEnd: 15.5,
    revenuePerWorkerHour: 18,
    energyKw: 420,
    pollution: 12,
  },
  warehouse: {
    ...base,
    kind: 'warehouse',
    category: 'industrial',
    label: 'Warehouse',
    description: 'Logistics depot.',
    w: 2,
    h: 2,
    upkeep: 220,
    jobs: 36,
    jobTier: 0,
    openHour: 6,
    closeHour: 20,
    weekend: false,
    shiftStart: 7,
    shiftEnd: 15,
    revenuePerWorkerHour: 15,
    energyKw: 70,
    pollution: 3,
  },
  school: {
    ...base,
    kind: 'school',
    category: 'school',
    label: 'School',
    description: 'Primary & secondary school.',
    w: 3,
    h: 3,
    cost: 40_000,
    upkeep: 900,
    jobs: 18,
    jobTier: 1,
    minEducation: 2,
    students: 320,
    serviceRadius: 16,
    openHour: 7.5,
    closeHour: 15.5,
    weekend: false,
    shiftStart: 7.5,
    shiftEnd: 15.5,
    energyKw: 60,
    public: true,
  },
  hospital: {
    ...base,
    kind: 'hospital',
    category: 'hospital',
    label: 'Hospital',
    description: 'General hospital. Treats sick citizens within its service radius.',
    w: 3,
    h: 3,
    cost: 90_000,
    upkeep: 2400,
    jobs: 40,
    jobTier: 2,
    minEducation: 2,
    beds: 70,
    visitors: 70,
    serviceRadius: 20,
    openHour: 0,
    closeHour: 24,
    shiftStart: 7,
    shiftEnd: 15.5,
    energyKw: 240,
    public: true,
  },
  police: {
    ...base,
    kind: 'police',
    category: 'police',
    label: 'Police station',
    description: 'Improves safety; responds to road accidents.',
    w: 2,
    h: 2,
    cost: 25_000,
    upkeep: 700,
    jobs: 16,
    jobTier: 1,
    minEducation: 1,
    serviceRadius: 15,
    shiftStart: 8,
    shiftEnd: 18,
    energyKw: 25,
    public: true,
  },
  fire: {
    ...base,
    kind: 'fire',
    category: 'fire',
    label: 'Fire station',
    description: 'Emergency response; clears accidents faster.',
    w: 2,
    h: 2,
    cost: 25_000,
    upkeep: 650,
    jobs: 14,
    jobTier: 1,
    minEducation: 1,
    serviceRadius: 15,
    shiftStart: 8,
    shiftEnd: 18,
    energyKw: 25,
    public: true,
  },
  park: {
    ...base,
    kind: 'park',
    category: 'park',
    label: 'Park',
    description: 'Green space. Leisure destination, absorbs pollution.',
    w: 2,
    h: 2,
    cost: 4_000,
    upkeep: 120,
    visitors: 90,
    serviceRadius: 8,
    openHour: 6,
    closeHour: 22,
    energyKw: 3,
    pollution: -4,
    attractiveness: 1.2,
    public: true,
  },
  recreation: {
    ...base,
    kind: 'recreation',
    category: 'recreation',
    label: 'Recreation centre',
    description: 'Sports & recreation facility (entry fee).',
    w: 3,
    h: 3,
    cost: 22_000,
    upkeep: 450,
    jobs: 12,
    jobTier: 0,
    visitors: 240,
    serviceRadius: 12,
    openHour: 8,
    closeHour: 22,
    shiftStart: 9,
    shiftEnd: 17,
    energyKw: 80,
    pollution: -2,
    attractiveness: 2,
    public: true,
    fee: 6,
  },
};

export const BUILDING_KINDS = Object.keys(CATALOG) as BuildingKind[];

/** Hourly wage by job tier. */
export const WAGE_BY_TIER = [11, 17, 27] as const;

export function isBuildingKind(v: unknown): v is BuildingKind {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(CATALOG, v);
}

/** Is the building open to customers at fractional hour `h`? */
export function isOpenAt(def: BuildingDef, hour: number, weekend: boolean): boolean {
  if (weekend && !def.weekend) return false;
  return hour >= def.openHour && hour < def.closeHour;
}

export const ROAD_COST = { street: 150, avenue: 320 } as const;
