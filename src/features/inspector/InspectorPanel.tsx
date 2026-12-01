import type { ReactNode } from 'react';
import { Crosshair } from 'lucide-react';
import {
  ACTIVITY_LABELS,
  AGE_LABELS,
  CATALOG,
  CELL_METERS,
  EDUCATION_LABELS,
  INCIDENT_INFO,
  INCOME_LABELS,
  MODE_LABELS,
  PURPOSE_LABELS,
  ROAD_AVENUE,
  ROAD_STREET,
  SERVICE_RADIUS,
  TICKS_PER_HOUR,
  TICKS_PER_MINUTE,
  TICK_SECONDS,
  VEHICLE_LABELS,
  VSTATE_LABELS,
  VehicleKind,
  WAGE_BY_TIER,
  clockInfo,
  degreeOfCell,
  happinessFactors,
  incomeLevel,
  isCovered,
  linkSpeed,
  resolveIncident,
  setRouteBuses,
  triggerIncident,
  type Building,
  type ServiceKey,
  type Simulation,
} from '../../engine';
import { controller } from '../../app/controller';
import { Badge, Btn, Empty, Meter, Section, StatRow, cx, type Tone } from '../../components/ui';
import { useSim } from '../../stores/simStore';
import { useUI, type Selection } from '../../stores/uiStore';
import { fmtInt, fmtMoney, fmtPct, fmtSigned } from '../../utils/format';
import { nodeCapacityPerTick } from '../../engine/core/network';

function EntityLink({ sel, children }: { sel: Selection; children: ReactNode }) {
  const select = useUI((s) => s.select);
  return (
    <button type="button" onClick={() => select(sel)} className="text-signal underline-offset-2 hover:underline">
      {children}
    </button>
  );
}

function Header({ title, subtitle, badges, focusCell }: { title: ReactNode; subtitle?: ReactNode; badges?: ReactNode; focusCell?: number }) {
  return (
    <div className="border-b border-char-700 px-3 py-2.5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="text-[15px] font-semibold text-char-50">{title}</h2>
          {subtitle && <p className="num mt-0.5 text-[12px] text-char-400">{subtitle}</p>}
        </div>
        {focusCell !== undefined && focusCell >= 0 && (
          <button type="button" aria-label="Centre on map" title="Centre on map" onClick={() => controller.renderer?.focus(focusCell)} className="rounded-[3px] p-1 text-char-400 hover:bg-char-750 hover:text-char-100">
            <Crosshair size={15} />
          </button>
        )}
      </div>
      {badges && <div className="mt-2 flex flex-wrap gap-1">{badges}</div>}
    </div>
  );
}

const ago = (sim: Simulation, tick: number) => {
  const min = (sim.tick - tick) / TICKS_PER_MINUTE;
  return min < 60 ? `${Math.round(min)} min ago` : `${(min / 60).toFixed(1)} h ago`;
};

export function InspectorPanel() {
  const sel = useUI((s) => s.selection);
  useSim((s) => s.version);
  const sim = controller.sim;
  if (!sel)
    return (
      <Empty title="Nothing selected">
        Pick the select tool (V) and click a building, road, intersection, car, bus or pedestrian. Vehicles show their route; citizens show their home, job and current trip.
      </Empty>
    );
  switch (sel.kind) {
    case 'building':
      return <BuildingView sim={sim} id={sel.id} />;
    case 'road':
      return <RoadView sim={sim} cell={sel.cell} />;
    case 'intersection':
      return <IntersectionView sim={sim} cell={sel.cell} />;
    case 'citizen':
      return <CitizenView sim={sim} id={sel.id} />;
    case 'vehicle':
      return <VehicleView sim={sim} id={sel.id} />;
    case 'stop':
      return <StopView sim={sim} id={sel.id} />;
    case 'route':
      return <RouteView sim={sim} id={sel.id} />;
    case 'incident':
      return <IncidentView sim={sim} id={sel.id} />;
  }
}

/* --------------------------------------------------------------- building */

function statusBadges(b: Building) {
  const def = CATALOG[b.kind];
  const out: ReactNode[] = [];
  if (b.accessCell < 0) out.push(<Badge key="a" tone="warn">No road access</Badge>);
  if (b.closed) out.push(<Badge key="c" tone="bad">Closed</Badge>);
  if (b.outage > 0) out.push(<Badge key="o" tone="bad">Power outage</Badge>);
  if (def.jobs > 0 && def.category !== 'park' && b.employees.length === 0 && !b.closed) out.push(<Badge key="s" tone="warn">No staff</Badge>);
  if (out.length === 0) out.push(<Badge key="ok" tone="good">Operating</Badge>);
  if (b.lossDays >= 3 && !b.closed) out.push(<Badge key="l" tone="warn">Losing money for {b.lossDays} days</Badge>);
  return out;
}

const SERVICES: Array<[ServiceKey, string]> = [
  ['hospital', 'Hospital'],
  ['school', 'School'],
  ['police', 'Police'],
  ['fire', 'Fire'],
  ['park', 'Park'],
];

function BuildingView({ sim, id }: { sim: Simulation; id: number }) {
  const b = sim.buildings.get(id);
  if (!b) return <Empty title="Building no longer exists" />;
  const def = CATALOG[b.kind];
  const residents = b.residents.map((r) => sim.citizens.get(r)).filter((c) => !!c);
  const avgHappy = residents.length ? residents.reduce((a, c) => a + c!.happiness, 0) / residents.length : NaN;
  const adults = residents.filter((c) => c!.age === 1);
  const pollution = sim.pollution[sim.grid.idx(b.x + (b.w >> 1), b.y + (b.h >> 1))];
  const profit = b.revenueYesterday - b.expensesYesterday;
  return (
    <div>
      <Header title={def.label} subtitle={`#${b.id}, ${b.w}×${b.h} at (${b.x}, ${b.y}), built ${clockInfo(b.builtTick).label}`} badges={statusBadges(b)} focusCell={sim.grid.idx(b.x, b.y)} />
      {def.residents > 0 && (
        <Section title="Housing">
          <Meter label="Occupancy" value={b.residents.length} max={def.residents} valueLabel={`${b.residents.length} / ${def.residents}`} tone="info" />
          <StatRow label="Rent" value={`$${def.rent}/day per adult`} />
          <StatRow label="Comfort" value={fmtPct(def.comfort)} tip="Housing quality; adds (comfort − 0.5) × 25 to residents' happiness target." />
          <StatRow label="Avg. happiness" value={Number.isFinite(avgHappy) ? avgHappy.toFixed(1) : '—'} tone={avgHappy >= 60 ? 'good' : avgHappy >= 40 ? 'warn' : 'bad'} />
          <StatRow label="Adults employed" value={adults.length ? fmtPct(adults.filter((c) => c!.jobId >= 0).length / adults.length) : '—'} />
          <StatRow label="Pollution here" value={pollution.toFixed(2)} tone={pollution > 3 ? 'bad' : pollution > 1 ? 'warn' : 'default'} />
        </Section>
      )}
      {def.residents > 0 && (
        <Section title="Access to services" right={<span className="text-[11px] text-char-500">road distance</span>}>
          {SERVICES.map(([key, label]) => {
            const d = b.accessCell >= 0 ? sim.coverage[key][b.accessCell] : 65535;
            const ok = isCovered(sim, key, b.accessCell);
            return (
              <StatRow
                key={key}
                label={label}
                value={d === 65535 ? 'unreachable' : `${d} cells`}
                sub={`/ ${SERVICE_RADIUS[key]}`}
                tone={ok ? 'good' : 'bad'}
                tip={`Covered when an operating ${label.toLowerCase()} is within ${SERVICE_RADIUS[key]} road cells (multi-source BFS over the road graph).`}
              />
            );
          })}
        </Section>
      )}
      {def.jobs > 0 && (
        <Section title="Workforce">
          <Meter label="Staff hired" value={b.employees.length} max={def.jobs} valueLabel={`${b.employees.length} / ${def.jobs}`} tone="info" />
          <StatRow label="At work now" value={fmtInt(b.workersPresent)} />
          <StatRow label="Wage" value={`$${WAGE_BY_TIER[def.jobTier]}/h`} sub={`tier ${def.jobTier}`} />
          <StatRow label="Shift" value={`${def.shiftStart}:00–${def.shiftEnd}:00`} sub={def.weekend ? '7 days' : 'Mon–Fri'} />
          {def.minEducation > 0 && <StatRow label="Requires" value={EDUCATION_LABELS[def.minEducation]} sub="education" />}
        </Section>
      )}
      {!def.public && def.jobs > 0 && (
        <Section title="Business performance">
          <StatRow label="Revenue today" value={fmtMoney(b.revenueToday)} />
          <StatRow label="Costs today" value={fmtMoney(b.expensesToday)} sub="wages" />
          <StatRow label="Profit yesterday" value={fmtMoney(profit)} tone={profit >= 0 ? 'good' : 'bad'} tip="Revenue − (wages + daily upkeep). Seven consecutive loss days close the business." />
          {def.category === 'commercial' && (
            <>
              <StatRow label="Customers today" value={fmtInt(b.customersToday)} sub={`yesterday ${b.customersYesterday}`} />
              <StatRow label="In store now" value={`${b.visitors} / ${def.visitors}`} />
            </>
          )}
        </Section>
      )}
      {(def.students > 0 || def.beds > 0 || (def.visitors > 0 && def.public)) && (
        <Section title="Service">
          {def.students > 0 && <Meter label="Pupils enrolled" value={b.students.length} max={def.students} valueLabel={`${b.students.length} / ${def.students}`} tone="info" />}
          {def.beds > 0 && <Meter label="Patients / beds" value={b.visitors} max={def.beds} valueLabel={`${b.visitors} / ${def.beds}`} tone={b.visitors > def.beds ? 'bad' : 'info'} />}
          {def.visitors > 0 && !def.beds && <StatRow label="Visitors now" value={`${b.visitors} / ${def.visitors}`} />}
          {def.serviceRadius > 0 && <StatRow label="Service radius" value={`${def.serviceRadius} road cells`} />}
          {def.public && <StatRow label="Upkeep" value={`$${def.upkeep}/day`} sub="+ staff wages" />}
        </Section>
      )}
      <Section title="Energy & environment">
        <StatRow label="Power draw" value={`${b.energyKw.toFixed(1)} kW`} />
        {def.pollution !== 0 && <StatRow label={def.pollution > 0 ? 'Pollution emitted' : 'Pollution absorbed'} value={`${Math.abs(def.pollution)} units/h`} tone={def.pollution > 0 ? 'warn' : 'good'} />}
      </Section>
      <Section>
        <div className="flex flex-wrap gap-1.5">
          {!def.public && def.jobs > 0 && !b.closed && (
            <Btn size="sm" variant="outline" onClick={() => triggerIncident(sim, 'businessClosure', { buildingId: b.id, manual: true })}>
              Close business (event)
            </Btn>
          )}
          <Btn size="sm" variant="outline" onClick={() => triggerIncident(sim, 'outage', { cell: sim.grid.idx(b.x, b.y), manual: true })}>
            Power outage here
          </Btn>
          <Btn size="sm" variant="danger" onClick={() => controller.demolish([sim.grid.idx(b.x, b.y)])}>
            Demolish
          </Btn>
        </div>
      </Section>
    </div>
  );
}

/* ------------------------------------------------------------------- road */

const DIR_NAMES = ['north', 'east', 'south', 'west'];

function linkRows(sim: Simulation, cell: number) {
  const rows = [];
  for (let d = 0; d < 4; d++) {
    const link = cell * 4 + d;
    if (sim.linkStorage[link] === 0) continue;
    const free = CELL_METERS / sim.linkVf[link];
    rows.push({
      dir: DIR_NAMES[d],
      count: sim.linkCount[link],
      storage: sim.linkStorage[link],
      speed: linkSpeed(sim, link) * 3.6,
      vf: sim.linkVf[link] * 3.6,
      delay: sim.linkTT[link] / free,
      flow: sim.linkExitsLastHour[link],
      flowNow: sim.linkExits[link],
    });
  }
  return rows;
}

function activeIncidentAt(sim: Simulation, cell: number, types: string[]) {
  return [...sim.incidents.values()].find((i) => i.state === 'active' && types.includes(i.type) && i.cells.includes(cell));
}

function RoadActions({ sim, cell }: { sim: Simulation; cell: number }) {
  const closure = activeIncidentAt(sim, cell, ['closure']);
  const accident = activeIncidentAt(sim, cell, ['accident']);
  const works = activeIncidentAt(sim, cell, ['construction']);
  const fire = (type: 'closure' | 'accident' | 'construction') => {
    const r = triggerIncident(sim, type, { cell, manual: true });
    if (!r.ok) useUI.getState().toast({ tone: 'error', title: 'Not possible', body: r.reason });
    controller.publish(true);
  };
  return (
    <Section title="Actions">
      <div className="flex flex-wrap gap-1.5">
        {closure ? (
          <Btn size="sm" variant="primary" onClick={() => resolveIncident(sim, closure.id)}>
            Reopen road
          </Btn>
        ) : (
          <Btn size="sm" variant="danger" onClick={() => fire('closure')}>
            Close road
          </Btn>
        )}
        {accident ? (
          <Btn size="sm" variant="outline" onClick={() => useUI.getState().select({ kind: 'incident', id: accident.id })}>
            View accident
          </Btn>
        ) : (
          <Btn size="sm" variant="outline" onClick={() => fire('accident')}>
            Simulate accident
          </Btn>
        )}
        {!works && (
          <Btn size="sm" variant="outline" onClick={() => fire('construction')}>
            Start roadworks
          </Btn>
        )}
      </div>
    </Section>
  );
}

function DirectionTable({ sim, cell }: { sim: Simulation; cell: number }) {
  const rows = linkRows(sim, cell);
  return (
    <Section title="Traffic by direction" right={<span className="text-[11px] text-char-500">outgoing links</span>}>
      <table className="num w-full text-[12px]">
        <thead>
          <tr className="text-left text-char-400">
            <th className="py-1 font-medium">To</th>
            <th className="py-1 text-right font-medium">Veh.</th>
            <th className="py-1 text-right font-medium">Speed</th>
            <th className="py-1 text-right font-medium">Delay</th>
            <th className="py-1 text-right font-medium">Flow/h</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const occ = r.count / r.storage;
            const tone: Tone = occ >= 0.9 || r.delay > 2 ? 'bad' : occ >= 0.5 || r.delay > 1.3 ? 'warn' : 'good';
            return (
              <tr key={r.dir} className="border-t border-char-750">
                <td className="py-1 text-char-200">{r.dir}</td>
                <td className={cx('py-1 text-right', tone === 'bad' ? 'text-stop' : tone === 'warn' ? 'text-caution' : 'text-char-100')}>
                  {r.count}/{r.storage}
                </td>
                <td className="py-1 text-right text-char-100">{r.speed.toFixed(0)}<span className="text-char-500">/{r.vf.toFixed(0)}</span></td>
                <td className="py-1 text-right text-char-100">{r.delay.toFixed(2)}×</td>
                <td className="py-1 text-right text-char-100">{r.flow || r.flowNow}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="mt-1.5 text-[11.5px] leading-snug text-char-500">Speed in km/h (Greenshields, current density / free flow). Delay = observed travel time ÷ free-flow time. Storage is lanes × 100 m ÷ 7.5 m × capacity calibration 0.25.</p>
    </Section>
  );
}

function RoadView({ sim, cell }: { sim: Simulation; cell: number }) {
  const g = sim.grid;
  if (!g.isRoad(cell)) return <Empty title="Road no longer exists" />;
  const graph = sim.ensureGraph();
  const segId = graph.segmentOfCell[cell];
  const seg = segId >= 0 ? graph.segments[segId] : null;
  let vehicles = 0;
  let storage = 0;
  for (const c of seg?.cells ?? [cell])
    for (let d = 0; d < 4; d++) {
      vehicles += sim.linkCount[c * 4 + d];
      storage += sim.linkStorage[c * 4 + d];
    }
  const type = g.water[cell] ? 'Bridge' : g.roadType[cell] === ROAD_AVENUE ? 'Avenue' : 'Street';
  const badges = [];
  if (g.closures[cell]) badges.push(<Badge key="c" tone="bad">Closed</Badge>);
  if (g.restrictions[cell]) badges.push(<Badge key="r" tone="warn">Roadworks</Badge>);
  if (!badges.length) badges.push(<Badge key="o" tone="good">Open</Badge>);
  const upgrade = () => {
    if (!seg) return;
    controller.buildRoad(seg.cells, ROAD_AVENUE);
  };
  return (
    <div>
      <Header title={`${type} segment`} subtitle={`cell (${g.cx(cell)}, ${g.cy(cell)}), ${seg ? `${seg.cells.length} cells, ${(seg.lengthM / 1000).toFixed(1)} km` : 'single cell'}`} badges={badges} focusCell={cell} />
      <Section title="Segment">
        <StatRow label="Road type" value={type} sub={g.roadType[cell] === ROAD_AVENUE ? '2 lanes, 60 km/h' : '1 lane, 40 km/h'} />
        <StatRow label="Vehicles on segment" value={`${vehicles} / ${storage}`} tip="Vehicles on all links of the segment ÷ total storage capacity." tone={storage && vehicles / storage > 0.6 ? 'bad' : 'default'} />
        <StatRow label="Ends at" value={seg ? `${seg.ends.length} intersection${seg.ends.length === 1 ? '' : 's'}` : '—'} />
        <StatRow label="Component" value={`#${graph.componentOfCell[cell]}`} sub={`${graph.componentSizes[graph.componentOfCell[cell]]} cells`} tip="Connected component of the road graph (union–find). Buildings on different components cannot reach each other." />
      </Section>
      <DirectionTable sim={sim} cell={cell} />
      <RoadActions sim={sim} cell={cell} />
      {seg && g.roadType[cell] === ROAD_STREET && (
        <Section>
          <Btn size="sm" variant="outline" onClick={upgrade}>
            Upgrade segment to avenue
          </Btn>
        </Section>
      )}
    </div>
  );
}

function IntersectionView({ sim, cell }: { sim: Simulation; cell: number }) {
  const g = sim.grid;
  if (!g.isRoad(cell)) return <Empty title="Intersection no longer exists" />;
  const deg = degreeOfCell(sim.ensureGraph(), cell);
  const capH = nodeCapacityPerTick(sim, cell) * TICKS_PER_HOUR;
  let queued = 0;
  let blockedHeads = 0;
  let throughput = 0;
  for (let d = 0; d < 4; d++) {
    const nb = g.neighbor(cell, d);
    if (nb < 0 || !g.isRoad(nb)) continue;
    const incoming = nb * 4 + ((d + 2) % 4);
    queued += sim.linkCount[incoming];
    const q = sim.linkQueue[incoming];
    const head = q && q.length ? sim.vehicles.get(q[0]) : undefined;
    if (head && head.state === 2) blockedHeads++;
    throughput += sim.linkExitsLastHour[cell * 4 + d];
  }
  return (
    <div>
      <Header title={`${deg}-way intersection`} subtitle={`cell (${g.cx(cell)}, ${g.cy(cell)})`} badges={g.closures[cell] ? <Badge tone="bad">Closed</Badge> : <Badge tone="good">Open</Badge>} focusCell={cell} />
      <Section title="Node">
        <StatRow label="Capacity" value={`${Math.round(capH)} veh/h`} tip="Token bucket: 0.5 veh/s/lane × 0.62 conflict factor for intersections × capacity calibration 0.25. Vehicles wait at the stop line when no token is available." />
        <StatRow label="Throughput last hour" value={`${throughput} veh`} tone={throughput > capH * 0.85 ? 'warn' : 'default'} />
        <StatRow label="Queued on approaches" value={fmtInt(queued)} />
        <StatRow label="Approaches blocked" value={`${blockedHeads}`} tone={blockedHeads > 1 ? 'bad' : blockedHeads ? 'warn' : 'good'} tip="Approach links whose first vehicle is waiting (next link full, closed, or no capacity token)." />
      </Section>
      <DirectionTable sim={sim} cell={cell} />
      <RoadActions sim={sim} cell={cell} />
    </div>
  );
}

/* ---------------------------------------------------------------- citizen */

function CitizenView({ sim, id }: { sim: Simulation; id: number }) {
  const c = sim.citizens.get(id);
  if (!c) return <Empty title="This citizen has left the city" />;
  const f = happinessFactors(sim, c);
  const home = sim.buildings.get(c.homeId);
  const job = sim.buildings.get(c.jobId);
  const school = sim.buildings.get(c.schoolId);
  const here = sim.buildings.get(c.location);
  const dest = sim.buildings.get(c.destination);
  const traveling = c.activity === 2 || c.activity === 9;
  const factorRows: Array<[string, number]> = [
    ['Housing', f.housing],
    ['Job / school', f.employment],
    ['Services', f.services],
    ['Pollution', f.environment],
    ['Commute', f.commute],
    ['Finances', f.finances],
    ['Unmet needs', f.needs],
    ['Taxes', f.taxes],
  ];
  return (
    <div>
      <Header
        title={`Citizen #${c.id}`}
        subtitle={`${AGE_LABELS[c.age]}, ${EDUCATION_LABELS[c.education].toLowerCase()} education, ${INCOME_LABELS[incomeLevel(sim, c)].toLowerCase()} income`}
        badges={
          <>
            <Badge tone="info">{ACTIVITY_LABELS[c.activity]}</Badge>
            {c.infection === 1 && <Badge tone="bad">Infected</Badge>}
            {c.age === 1 && c.jobId < 0 && <Badge tone="warn">Unemployed</Badge>}
          </>
        }
        focusCell={here ? here.accessCell : -1}
      />
      <Section title="Now">
        {traveling ? (
          <>
            <StatRow label="Heading to" value={dest ? <EntityLink sel={{ kind: 'building', id: dest.id }}>{CATALOG[dest.kind].label} #{dest.id}</EntityLink> : '—'} />
            <StatRow label="Purpose" value={PURPOSE_LABELS[c.purpose]} />
            <StatRow label="Mode" value={MODE_LABELS[c.mode]} sub={c.busRoute >= 0 ? sim.routes.get(c.busRoute)?.name : undefined} />
            <StatRow label="Trip time" value={`${((sim.tick - c.tripStart) / TICKS_PER_MINUTE).toFixed(1)} min`} sub={c.tripFreeFlow ? `free-flow ${(c.tripFreeFlow / 60).toFixed(1)}` : undefined} />
            {c.vehicleId >= 0 && <StatRow label="Vehicle" value={<EntityLink sel={{ kind: 'vehicle', id: c.vehicleId }}>#{c.vehicleId}</EntityLink>} />}
          </>
        ) : (
          <>
            <StatRow label="At" value={here ? <EntityLink sel={{ kind: 'building', id: here.id }}>{CATALOG[here.kind].label} #{here.id}</EntityLink> : '—'} />
            <StatRow label="Until" value={c.activityUntil > sim.tick ? clockInfo(c.activityUntil).label.split(', ')[1] ?? '' : 'open-ended'} />
          </>
        )}
      </Section>
      <Section title="Needs">
        <Meter label="Happiness" value={c.happiness} valueLabel={`${c.happiness.toFixed(0)} → ${f.total.toFixed(0)}`} />
        <Meter label="Health" value={c.health} />
        <Meter label="Energy" value={c.energy} />
        <Meter label="Satiety" value={100 - c.hunger} />
        <Meter label="Social" value={c.social} />
        {c.age !== 0 && <Meter label="Groceries" value={c.groceries} tone="info" />}
      </Section>
      <Section title="Happiness target" right={<span className="num text-[12px] font-semibold text-char-100">{f.total.toFixed(1)}</span>}>
        <StatRow label="Base" value="50.0" tone="muted" />
        {factorRows.map(([label, v]) => (
          <StatRow key={label} label={label} value={fmtSigned(v)} tone={v > 0.05 ? 'good' : v < -0.05 ? 'bad' : 'muted'} />
        ))}
        <p className="mt-1 text-[11.5px] text-char-500">Happiness moves 8 % per hour toward this target.</p>
      </Section>
      <Section title="Life">
        <StatRow label="Home" value={home ? <EntityLink sel={{ kind: 'building', id: home.id }}>{CATALOG[home.kind].label} #{home.id}</EntityLink> : 'Homeless'} tone={home ? 'default' : 'bad'} />
        {c.age === 1 && <StatRow label="Job" value={job ? <EntityLink sel={{ kind: 'building', id: job.id }}>{CATALOG[job.kind].label} #{job.id}</EntityLink> : 'Looking for work'} />}
        {c.age === 0 && <StatRow label="School" value={school ? <EntityLink sel={{ kind: 'building', id: school.id }}>School #{school.id}</EntityLink> : 'Not enrolled'} />}
        <StatRow label="Money" value={fmtMoney(c.money)} tone={c.money < 0 ? 'bad' : 'default'} />
        <StatRow label="Car" value={c.hasCar ? (c.carAt >= 0 ? `parked at #${c.carAt}` : 'in use') : 'none'} />
        <StatRow label="Last commute" value={c.lastCommuteMin ? `${c.lastCommuteMin.toFixed(1)} min` : '—'} sub={`expects ${c.expectedCommuteMin.toFixed(0)}`} tip="Departure time = shift start − expected commute − 10 min. Expectation is an exponential moving average of experienced commutes." />
        <StatRow label="Schedule" value={`wakes ${c.wake.toFixed(1)}h, sleeps ${c.sleep.toFixed(1)}h`} />
        <StatRow label="Trips" value={`${c.tripsCompleted} done`} sub={c.failedTrips ? `${c.failedTrips} failed` : undefined} />
      </Section>
    </div>
  );
}

/* ---------------------------------------------------------------- vehicle */

function VehicleView({ sim, id }: { sim: Simulation; id: number }) {
  const v = sim.vehicles.get(id);
  if (!v) return <Empty title="Vehicle has finished its trip">It reached its destination and parked.</Empty>;
  const onRoad = v.state !== 0 && v.ri + 1 < v.route.length;
  const link = onRoad ? sim.grid.linkId(v.route[v.ri], v.route[v.ri + 1]) : -1;
  const remainingCells = Math.max(0, v.route.length - 1 - v.ri);
  const remainingM = remainingCells * CELL_METERS - (onRoad ? v.pos : 0);
  const citizen = sim.citizens.get(v.citizenId);
  const route = sim.routes.get(v.routeId);
  const inc = sim.incidents.get(v.incidentId);
  const stateTone: Tone = v.state === 2 ? 'bad' : v.state === 1 ? 'good' : 'warn';
  return (
    <div>
      <Header
        title={`${VEHICLE_LABELS[v.kind]} #${v.id}`}
        subtitle={v.kind === VehicleKind.Bus ? route?.name : v.kind === VehicleKind.Emergency ? (v.returning ? 'Returning to station' : 'Responding') : `${PURPOSE_LABELS[v.purpose]} trip`}
        badges={<Badge tone={stateTone}>{VSTATE_LABELS[v.state]}</Badge>}
        focusCell={v.route[Math.min(v.ri + 1, v.route.length - 1)]}
      />
      <Section title="Motion">
        <StatRow label="Speed" value={`${(v.speed * 3.6).toFixed(0)} km/h`} sub={link >= 0 ? `free ${(sim.linkVf[link] * 3.6).toFixed(0)}` : undefined} />
        {link >= 0 && <StatRow label="Link occupancy" value={`${sim.linkCount[link]} / ${sim.linkStorage[link]}`} />}
        <StatRow label="Position" value={`link ${v.ri + 1} of ${v.route.length - 1}`} sub={`${v.pos.toFixed(0)} m`} />
        <StatRow label="Waiting so far" value={`${((v.waitTicks * TICK_SECONDS) / 60).toFixed(1)} min`} tone={v.waitTicks > 60 ? 'warn' : 'default'} />
        {v.kind === VehicleKind.Car && <StatRow label="Re-routes" value={String(v.reroutes)} tip="A* re-plans when the route hits a closure or the car is stuck for 3 minutes (max 3 congestion re-routes)." />}
      </Section>
      {v.kind === VehicleKind.Car && (
        <Section title="Trip">
          <StatRow label="Driver" value={citizen ? <EntityLink sel={{ kind: 'citizen', id: citizen.id }}>Citizen #{citizen.id}</EntityLink> : '—'} />
          <StatRow label="Destination" value={<EntityLink sel={{ kind: 'building', id: v.destBuilding }}>#{v.destBuilding}</EntityLink>} />
          <StatRow label="Elapsed" value={`${((sim.tick - v.startTick) / TICKS_PER_MINUTE).toFixed(1)} min`} />
          <StatRow label="Remaining" value={`${(remainingM / 1000).toFixed(2)} km`} sub={`${remainingCells} links`} />
          <StatRow label="Free-flow route time" value={`${(v.freeFlow / 60).toFixed(1)} min`} />
        </Section>
      )}
      {v.kind === VehicleKind.Bus && route && (
        <Section title="Bus">
          <StatRow label="Route" value={<EntityLink sel={{ kind: 'route', id: route.id }}>{route.name}</EntityLink>} />
          <Meter label="Passengers" value={v.passengers.length} max={40} valueLabel={`${v.passengers.length} / 40`} tone="info" />
        </Section>
      )}
      {v.kind === VehicleKind.Emergency && inc && (
        <Section title="Incident">
          <StatRow label="Responding to" value={<EntityLink sel={{ kind: 'incident', id: inc.id }}>{INCIDENT_INFO[inc.type].label}</EntityLink>} />
        </Section>
      )}
    </div>
  );
}

/* ----------------------------------------------------------- stop / route */

function StopView({ sim, id }: { sim: Simulation; id: number }) {
  const s = sim.stops.get(id);
  if (!s) return <Empty title="Stop removed" />;
  const routes = [...sim.routes.values()].filter((r) => r.stopIds.includes(id));
  const avgWait = (b: number, w: number) => (b > 0 ? `${((w / b) * TICK_SECONDS / 60).toFixed(1)} min` : '—');
  return (
    <div>
      <Header title={s.name} subtitle={`Bus stop at (${sim.grid.cx(s.cell)}, ${sim.grid.cy(s.cell)})`} focusCell={s.cell} />
      <Section title="Ridership">
        <StatRow label="Waiting now" value={String(s.waiting.length)} />
        <StatRow label="Boardings today" value={String(s.boardingsToday)} sub={`yesterday ${s.boardingsYesterday}`} />
        <StatRow label="Avg. wait today" value={avgWait(s.boardingsToday, s.waitTicksToday)} sub={`yesterday ${avgWait(s.boardingsYesterday, s.waitTicksYesterday)}`} />
      </Section>
      <Section title="Routes">
        {routes.length === 0 ? <p className="text-char-400">No route serves this stop yet.</p> : routes.map((r) => <StatRow key={r.id} label={<EntityLink sel={{ kind: 'route', id: r.id }}>{r.name}</EntityLink>} value={`${r.busIds.length} buses`} />)}
      </Section>
      <Section>
        <Btn size="sm" variant="danger" onClick={() => controller.demolishStop(id)}>
          Remove stop
        </Btn>
      </Section>
    </div>
  );
}

export function RouteView({ sim, id }: { sim: Simulation; id: number }) {
  const r = sim.routes.get(id);
  if (!r) return <Empty title="Route removed" />;
  let onboard = 0;
  for (const b of r.busIds) onboard += sim.vehicles.get(b)?.passengers.length ?? 0;
  const headway = r.busIds.length ? r.cycleSeconds / r.busIds.length / 60 : NaN;
  return (
    <div>
      <Header
        title={r.name}
        subtitle={`${r.stopIds.length} stops, ${(r.lengthM / 1000).toFixed(1)} km loop`}
        badges={r.suspended ? <Badge tone="bad">Suspended</Badge> : r.valid ? <Badge tone="good">Running</Badge> : <Badge tone="bad">Invalid</Badge>}
      />
      {!r.valid && <p className="px-3 py-2 text-[12.5px] text-stop">{r.error}</p>}
      <Section title="Service">
        <StatRow label="Buses" value={`${r.busIds.length}`} sub={`target ${r.busTarget}`} />
        <StatRow label="Cycle time" value={`${(r.cycleSeconds / 60).toFixed(0)} min`} tip="Loop length ÷ 30 km/h + 40 s per stop." />
        <StatRow label="Headway" value={Number.isFinite(headway) ? `${headway.toFixed(1)} min` : '—'} tip="Cycle time ÷ buses. Expected wait ≈ headway / 2 enters mode choice." />
        <StatRow label="On board now" value={String(onboard)} />
        <StatRow label="Riders today" value={String(r.ridersToday)} sub={`yesterday ${r.ridersYesterday}`} />
        <div className="mt-2 flex items-center gap-1.5">
          <Btn size="sm" variant="outline" disabled={r.busTarget <= 1} onClick={() => setRouteBuses(sim, id, r.busTarget - 1)}>
            − Bus
          </Btn>
          <Btn size="sm" variant="outline" disabled={r.busTarget >= 8} onClick={() => {
            const res = setRouteBuses(sim, id, r.busTarget + 1);
            if (!res.ok) useUI.getState().toast({ tone: 'error', title: 'Not possible', body: res.reason });
          }}>
            + Bus ($12k)
          </Btn>
          <Btn size="sm" variant="danger" onClick={() => controller.deleteRoute(id)}>
            Delete route
          </Btn>
        </div>
      </Section>
      <Section title="Stops">
        {r.stopIds.map((sid, i) => {
          const s = sim.stops.get(sid);
          return <StatRow key={sid} label={<EntityLink sel={{ kind: 'stop', id: sid }}>{i + 1}. {s?.name}</EntityLink>} value={`${s?.waiting.length ?? 0} waiting`} />;
        })}
      </Section>
    </div>
  );
}

function IncidentView({ sim, id }: { sim: Simulation; id: number }) {
  const inc = sim.incidents.get(id);
  if (!inc) return <Empty title="Incident archived" />;
  const info = INCIDENT_INFO[inc.type];
  const responder = sim.vehicles.get(inc.responderId);
  return (
    <div>
      <Header title={info.label} subtitle={inc.description} badges={inc.state === 'active' ? <Badge tone="bad">Active</Badge> : <Badge tone="good">Resolved</Badge>} focusCell={inc.cell} />
      <Section title="Timeline">
        <StatRow label="Started" value={ago(sim, inc.startTick)} />
        <StatRow label="Ends" value={inc.state === 'resolved' ? `resolved ${ago(sim, inc.resolvedTick)}` : inc.endTick < 0 ? (inc.type === 'accident' ? 'after clearance' : 'when resolved') : `in ${((inc.endTick - sim.tick) / TICKS_PER_HOUR).toFixed(1)} h`} />
        {inc.type === 'accident' && (
          <StatRow
            label="Emergency response"
            value={inc.responderArrivedTick >= 0 ? `on scene ${ago(sim, inc.responderArrivedTick)}` : responder ? 'en route' : 'no unit available'}
            tone={inc.responderArrivedTick >= 0 ? 'good' : responder ? 'warn' : 'bad'}
          />
        )}
        {inc.cells.length > 0 && <StatRow label="Road cells affected" value={String(inc.cells.length)} />}
        {inc.buildingIds.length > 0 && inc.type === 'outage' && <StatRow label="Buildings affected" value={String(inc.buildingIds.length)} />}
      </Section>
      <Section>
        <p className="mb-2 text-[12px] leading-snug text-char-400">{info.summary}</p>
        {inc.state === 'active' && (
          <Btn size="sm" variant="primary" onClick={() => resolveIncident(sim, inc.id)}>
            Resolve now
          </Btn>
        )}
      </Section>
    </div>
  );
}
