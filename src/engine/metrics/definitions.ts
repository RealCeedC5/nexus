import type { MetricKey } from './metricsTypes';

export type MetricFormat = 'int' | 'pct' | 'money' | 'float1' | 'float2' | 'min' | 'ratio' | 'mw';

export interface MetricDef {
  label: string;
  unit: string;
  format: MetricFormat;
  /** How the metric is computed — shown in tooltips. */
  formula: string;
  /** Is a higher value better (for scenario deltas colouring)? */
  higherIsBetter: boolean | null;
}

export const METRICS: Record<MetricKey, MetricDef> = {
  population: { label: 'Population', unit: '', format: 'int', formula: 'Number of citizen agents currently living in the city.', higherIsBetter: true },
  density: { label: 'Population density', unit: '/km²', format: 'int', formula: 'Population ÷ developed land area. Developed = road + building cells, each cell 100 m × 100 m = 0.01 km².', higherIsBetter: null },
  employmentRate: { label: 'Employment rate', unit: '', format: 'pct', formula: 'Adults with a job ÷ all adult citizens (children and seniors excluded).', higherIsBetter: true },
  unemploymentRate: { label: 'Unemployment', unit: '', format: 'pct', formula: '1 − employment rate. Unemployed adults receive $25/day welfare paid by the city.', higherIsBetter: false },
  happiness: { label: 'Avg. happiness', unit: '/100', format: 'float1', formula: 'Mean happiness. Each citizen moves 8 %/h towards a target = 50 + housing comfort + employment + service coverage − pollution − long commute + finances − unmet needs − tax burden (see citizen inspector for the breakdown).', higherIsBetter: true },
  health: { label: 'Avg. health', unit: '/100', format: 'float1', formula: 'Mean health. Drifts towards a target based on age, pollution at home, hospital & park access, hunger and heat; hospitals treat patients.', higherIsBetter: true },
  congestion: { label: 'Congestion', unit: '', format: 'pct', formula: 'Mean over cars on the road of their congestion delay: 1 if blocked by a full link or intersection capacity, 1 − speed ÷ free-flow speed while moving, 0 while waiting at a red light (normal signal delay). Sampled every simulated minute, averaged over the hour. 0 % = free flow, 100 % = gridlock.', higherIsBetter: false },
  tti: { label: 'Travel time index', unit: '×', format: 'float2', formula: 'Σ actual car trip time ÷ Σ free-flow time of the same routes, for car trips completed in the last hour (1.00 = no delay).', higherIsBetter: false },
  avgCommute: { label: 'Avg. commute', unit: 'min', format: 'min', formula: 'Mean door-to-door duration of trips to work completed in the last 24 h (all modes).', higherIsBetter: false },
  roadUtilization: { label: 'Road utilisation', unit: '', format: 'pct', formula: 'Vehicles on links ÷ total link storage capacity (lanes × 100 m ÷ 7.5 m per vehicle), averaged over the hour.', higherIsBetter: null },
  vehicles: { label: 'Vehicles on road', unit: '', format: 'int', formula: 'Cars and buses currently on road links at the sample time.', higherIsBetter: null },
  walkers: { label: 'Pedestrians', unit: '', format: 'int', formula: 'Citizens currently walking along sidewalks.', higherIsBetter: null },
  transitRiders: { label: 'Transit riders today', unit: '', format: 'int', formula: 'Bus boardings since midnight across all routes.', higherIsBetter: true },
  healthcareCoverage: { label: 'Healthcare coverage', unit: '', format: 'pct', formula: 'Share of citizens whose home is within 20 road cells of an operating (powered, staffed) hospital. Distances come from a multi-source BFS over the road graph.', higherIsBetter: true },
  educationCoverage: { label: 'Education coverage', unit: '', format: 'pct', formula: 'Children enrolled in a school with free seats ÷ all children.', higherIsBetter: true },
  commercialDemand: { label: 'Commercial demand', unit: '×', format: 'float2', formula: 'Expected daily customer visits (0.8 per adult or senior) ÷ visits needed for every operating shop, market and commercial centre to cover wages + upkeep at an $18 average ticket. > 1 = under-served (new shops would thrive); < 1 = over-supply (losses, closures).', higherIsBetter: null },
  residentialDemand: { label: 'Residential demand', unit: '', format: 'float2', formula: '0.15 + 0.5 × job availability + 0.35 × (happiness − 50)/50 − tax burden, clamped to [−1, 1]. Positive demand attracts immigrants into vacant homes.', higherIsBetter: null },
  workplaceDemand: { label: 'Workplace demand', unit: '×', format: 'float2', formula: 'Job seekers (unemployed + 5 % churn) ÷ open positions. > 1 means more workers than jobs.', higherIsBetter: null },
  income: { label: 'City income (24 h)', unit: '', format: 'money', formula: 'Income tax + sales tax + property tax share of rent + business tax + fares + fees over the last 24 simulated hours.', higherIsBetter: true },
  expenses: { label: 'City expenses (24 h)', unit: '', format: 'money', formula: 'Road upkeep + public building upkeep + public-sector wages + welfare + bus operations + emergency dispatches + construction over the last 24 h.', higherIsBetter: false },
  balance: { label: 'Budget balance', unit: '', format: 'money', formula: 'City treasury. Every credit and debit is recorded in a per-category ledger.', higherIsBetter: true },
  pollution: { label: 'Pollution index', unit: '', format: 'float2', formula: 'Mean pollution concentration over developed cells. Sources: industry (by activity), vehicles on links; sinks: decay, parks; spread by a diffusion (Laplacian) step every 10 min.', higherIsBetter: false },
  energyMW: { label: 'Energy demand', unit: 'MW', format: 'mw', formula: 'Σ building power: residents at home × 0.9 kW × time-of-day factor, businesses scale with staff/customers when open, public services constant; heatwaves add cooling load.', higherIsBetter: false },
  tripsPerHour: { label: 'Trips per hour', unit: '', format: 'int', formula: 'Trips completed during the last hour (all modes).', higherIsBetter: null },
  businessesStruggling: { label: 'Struggling businesses', unit: '', format: 'int', formula: 'Private businesses with 3+ consecutive loss-making days (revenue < wages + upkeep). 7 days → closure.', higherIsBetter: false },
  businessesClosed: { label: 'Closed businesses', unit: '', format: 'int', formula: 'Businesses currently closed (bankruptcy or events).', higherIsBetter: false },
};

export function formatMetric(value: number, format: MetricFormat): string {
  if (!Number.isFinite(value)) return '—';
  switch (format) {
    case 'int':
      return Math.round(value).toLocaleString('en-US');
    case 'pct':
      return `${(value * 100).toFixed(1)}%`;
    case 'money': {
      const sign = value < 0 ? '−' : '';
      const v = Math.abs(value);
      if (v >= 1e6) return `${sign}$${(v / 1e6).toFixed(2)}M`;
      if (v >= 1e4) return `${sign}$${(v / 1e3).toFixed(1)}k`;
      return `${sign}$${Math.round(v).toLocaleString('en-US')}`;
    }
    case 'float1':
      return value.toFixed(1);
    case 'float2':
      return value.toFixed(2);
    case 'min':
      return `${value.toFixed(1)} min`;
    case 'ratio':
      return `${value.toFixed(2)}×`;
    case 'mw':
      return `${value.toFixed(2)} MW`;
  }
}
