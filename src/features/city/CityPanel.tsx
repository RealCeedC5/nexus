import {
  ACTIVITY_LABELS,
  CATALOG,
  EXPENSE_KEYS,
  INCOME_KEYS,
  METRICS,
  ledgerTotals,
  rolling24h,
  setPolicy,
  type LedgerKey,
  type MetricKey,
} from '../../engine';
import { controller } from '../../app/controller';
import { Btn, Meter, Section, StatRow, Toggle, inputCls, type Tone } from '../../components/ui';
import { useSim } from '../../stores/simStore';
import { fmtInt, fmtMetric, fmtMoney, fmtPct } from '../../utils/format';

const LEDGER_LABELS: Record<LedgerKey, string> = {
  incomeTax: 'Income tax',
  salesTax: 'Sales tax',
  propertyTax: 'Property tax',
  businessTax: 'Business tax',
  fares: 'Bus fares',
  fees: 'Facility fees',
  roads: 'Road upkeep',
  services: 'Public building upkeep',
  publicWages: 'Public-sector wages',
  welfare: 'Unemployment welfare',
  transit: 'Bus operations',
  emergency: 'Emergency dispatches',
  construction: 'Construction',
};

function M({ k, value, tone }: { k: MetricKey; value: number; tone?: Tone }) {
  const def = METRICS[k];
  return <StatRow label={def.label} value={fmtMetric(k, value)} tip={def.formula} tone={tone} />;
}

function toneFor(v: number, good: number, bad: number, higherIsBetter = true): Tone {
  if (!Number.isFinite(v)) return 'muted';
  if (higherIsBetter) return v >= good ? 'good' : v <= bad ? 'bad' : 'warn';
  return v <= good ? 'good' : v >= bad ? 'bad' : 'warn';
}

function DemandBar({ label, value, center = 0, tip }: { label: string; value: number; center?: number; tip: string }) {
  // value in [-1, 1] (residential) or ratio around 1 (commercial/workplace) mapped to [-1, 1]
  const v = center === 1 ? Math.max(-1, Math.min(1, value - 1)) : Math.max(-1, Math.min(1, value));
  const pct = Math.abs(v) * 50;
  return (
    <StatRow
      label={label}
      tip={tip}
      value={
        <span className="flex items-center gap-2">
          <span className="relative inline-block h-[6px] w-24 rounded-full bg-char-700">
            <span className="absolute left-1/2 top-[-2px] h-[10px] w-px bg-char-500" />
            <span className={v >= 0 ? 'absolute left-1/2 h-full rounded-r-full bg-go' : 'absolute right-1/2 h-full rounded-l-full bg-stop'} style={{ width: `${pct}%` }} />
          </span>
          <span className="w-10 text-right">{value.toFixed(2)}</span>
        </span>
      }
    />
  );
}

export function CityPanel() {
  useSim((s) => s.version);
  const sim = controller.sim;
  const m = sim.metrics.latest;
  const live = sim.metrics.live;
  const e = sim.economy;
  const fin = rolling24h(sim);
  const today = ledgerTotals(e.today);
  const modes = [0, 0, 0];
  for (const b of sim.metrics.tripBuckets) for (let i = 0; i < 3; i++) modes[i] += b.byMode[i];
  const trips = modes[0] + modes[1] + modes[2];
  const p = sim.policy;
  const set = (patch: Parameters<typeof setPolicy>[1]) => {
    setPolicy(sim, patch);
    controller.publish(true);
  };
  let housing = 0;
  let jobs = 0;
  for (const b of sim.buildings.values()) {
    housing += CATALOG[b.kind].residents;
    jobs += CATALOG[b.kind].jobs;
  }
  return (
    <div>
      <Section title="People">
        {m ? (
          <>
            <M k="population" value={sim.population} />
            <M k="density" value={m.density} />
            <M k="employmentRate" value={m.employmentRate} tone={toneFor(m.employmentRate, 0.92, 0.8)} />
            <M k="unemploymentRate" value={m.unemploymentRate} tone={toneFor(m.unemploymentRate, 0.08, 0.2, false)} />
            <M k="happiness" value={m.happiness} tone={toneFor(m.happiness, 60, 40)} />
            <M k="health" value={m.health} tone={toneFor(m.health, 70, 50)} />
            <M k="healthcareCoverage" value={m.healthcareCoverage} tone={toneFor(m.healthcareCoverage, 0.85, 0.5)} />
            <M k="educationCoverage" value={m.educationCoverage} tone={toneFor(m.educationCoverage, 0.95, 0.7)} />
            <StatRow label="Housing / jobs" value={`${fmtInt(housing)} / ${fmtInt(jobs)}`} tip="Total residential capacity and total jobs across all buildings." />
          </>
        ) : (
          <p className="text-char-400">The first hourly sample is recorded at the next full hour.</p>
        )}
      </Section>

      <Section title="Mobility">
        <StatRow label="Congestion now" value={fmtPct(live.congestion, 1)} tip={METRICS.congestion.formula} tone={toneFor(live.congestion, 0.2, 0.45, false)} />
        {m && <M k="tti" value={m.tti} tone={toneFor(m.tti, 1.2, 1.6, false)} />}
        {m && <M k="avgCommute" value={m.avgCommute} tone={toneFor(m.avgCommute, 15, 30, false)} />}
        <StatRow label="Road utilisation now" value={fmtPct(live.roadUtilization, 1)} tip={METRICS.roadUtilization.formula} />
        <StatRow label="On the road" value={`${live.vehiclesMoving + live.vehiclesBlocked} cars & buses`} sub={`${live.vehiclesBlocked} queued`} />
        <StatRow label="Walking / waiting" value={`${fmtInt(live.walkers)} / ${fmtInt(live.waitingAtStops)}`} />
        {trips > 0 && (
          <StatRow
            label="Mode share (24 h)"
            tip="Share of completed trips by mode over the last 24 simulated hours. Mode choice is a multinomial logit over car, bus and walking times."
            value={`car ${fmtPct(modes[0] / trips)}, bus ${fmtPct(modes[1] / trips)}, walk ${fmtPct(modes[2] / trips)}`}
          />
        )}
      </Section>

      <Section title="Demand">
        {m && (
          <>
            <DemandBar label="Residential" value={m.residentialDemand} tip={METRICS.residentialDemand.formula} />
            <DemandBar label="Commercial" value={m.commercialDemand} center={1} tip={METRICS.commercialDemand.formula} />
            <DemandBar label="Workplaces" value={m.workplaceDemand} center={1} tip={METRICS.workplaceDemand.formula} />
            <M k="businessesStruggling" value={m.businessesStruggling} tone={m.businessesStruggling > 0 ? 'warn' : 'good'} />
            <M k="businessesClosed" value={m.businessesClosed} tone={m.businessesClosed > 0 ? 'bad' : 'good'} />
          </>
        )}
      </Section>

      <Section title="Budget">
        <StatRow label="Treasury" value={fmtMoney(e.balance)} tone={e.balance < 0 ? 'bad' : 'default'} tip={METRICS.balance.formula} />
        <StatRow label="Income, last 24 h" value={fmtMoney(fin.income)} tip={METRICS.income.formula} />
        <StatRow label="Expenses, last 24 h" value={fmtMoney(fin.expenses)} tip={METRICS.expenses.formula} />
        <StatRow label="Net, last 24 h" value={fmtMoney(fin.income - fin.expenses)} tone={fin.income - fin.expenses >= 0 ? 'good' : 'bad'} />
        <details className="mt-1.5">
          <summary className="cursor-pointer text-[12px] text-char-400 hover:text-char-200">Ledger today (income {fmtMoney(today.income)}, expenses {fmtMoney(today.expenses)})</summary>
          <div className="mt-1">
            {INCOME_KEYS.map((k) => (
              <StatRow key={k} label={LEDGER_LABELS[k]} value={fmtMoney(e.today[k])} tone="good" sub={`yday ${fmtMoney(e.yesterday[k])}`} />
            ))}
            {EXPENSE_KEYS.map((k) => (
              <StatRow key={k} label={LEDGER_LABELS[k]} value={fmtMoney(-e.today[k])} tone="bad" sub={`yday ${fmtMoney(-e.yesterday[k])}`} />
            ))}
          </div>
        </details>
      </Section>

      <Section title="Environment & energy">
        {m && <M k="pollution" value={m.pollution} tone={toneFor(m.pollution, 0.3, 1.5, false)} />}
        <StatRow label="Energy demand now" value={`${live.energyMW.toFixed(2)} MW`} tip={METRICS.energyMW.formula} />
        <StatRow label="Energy used yesterday" value={`${e.energyMWhYesterday.toFixed(1)} MWh`} sub={`today ${e.energyMWhToday.toFixed(1)}`} />
      </Section>

      <Section title="What people are doing">
        {live.activityCounts.map((n, i) =>
          n > 0 ? <Meter key={i} label={ACTIVITY_LABELS[i]} value={n} max={Math.max(1, sim.population)} valueLabel={fmtInt(n)} tone="info" /> : null,
        )}
      </Section>

      <Section title="Policy">
        <Slider label="Income tax" value={p.incomeTax} min={0} max={0.3} step={0.01} fmt={(v) => fmtPct(v)} onChange={(v) => set({ incomeTax: v })} />
        <Slider label="Sales tax" value={p.salesTax} min={0} max={0.2} step={0.01} fmt={(v) => fmtPct(v)} onChange={(v) => set({ salesTax: v })} />
        <Slider label="Property tax (share of rent)" value={p.propertyTax} min={0} max={0.3} step={0.01} fmt={(v) => fmtPct(v)} onChange={(v) => set({ propertyTax: v })} />
        <Slider label="Business tax (of revenue)" value={p.businessTax} min={0} max={0.3} step={0.01} fmt={(v) => fmtPct(v)} onChange={(v) => set({ businessTax: v })} />
        <Slider label="Bus fare" value={p.busFare} min={0} max={10} step={0.5} fmt={(v) => `$${v.toFixed(2)}`} onChange={(v) => set({ busFare: v })} />
        <p className="mt-1 text-[11.5px] leading-snug text-char-500">Taxes above the defaults (8 % / 7 % / 12 %) lower happiness and residential demand; fares enter the bus mode-choice utility.</p>
      </Section>

      <Section title="Population controls">
        <Toggle label="Immigration" hint="New residents move into vacant homes when residential demand is positive." checked={sim.settings.immigration} onChange={(v) => { sim.settings.immigration = v; controller.publish(true); }} />
        <Toggle label="Random events" hint="Accidents, weather, outages and more, sampled every hour from the seeded RNG." checked={sim.settings.randomEvents} onChange={(v) => { sim.settings.randomEvents = v; controller.publish(true); }} />
        <label className="flex items-center justify-between gap-3 py-1.5">
          <span className="text-char-200">Population limit</span>
          <input
            type="number"
            min={0}
            max={30000}
            step={500}
            className={`${inputCls} num w-28 text-right`}
            value={sim.settings.maxPopulation}
            onChange={(ev) => {
              sim.settings.maxPopulation = Math.max(0, Math.min(30000, Number(ev.target.value) || 0));
              controller.publish(true);
            }}
          />
        </label>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          <Btn size="sm" variant="outline" onClick={() => controller.populateNow(0.5)}>
            Fill homes to 50 %
          </Btn>
          <Btn size="sm" variant="outline" onClick={() => controller.populateNow(0.85)}>
            Fill homes to 85 %
          </Btn>
        </div>
      </Section>
    </div>
  );
}

function Slider({ label, value, min, max, step, fmt, onChange }: { label: string; value: number; min: number; max: number; step: number; fmt: (v: number) => string; onChange: (v: number) => void }) {
  return (
    <label className="block py-1">
      <span className="flex justify-between text-[12px]">
        <span className="text-char-300">{label}</span>
        <span className="num text-char-100">{fmt(value)}</span>
      </span>
      <input type="range" className="mt-0.5 w-full" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} aria-label={label} />
    </label>
  );
}
