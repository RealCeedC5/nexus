import { useState } from 'react';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip as RTooltip, XAxis, YAxis } from 'recharts';
import { COMPARISON_METRICS, METRICS, TICKS_PER_HOUR, compareTo, type MetricKey } from '../../engine';
import { controller } from '../../app/controller';
import { Badge, Btn, Section, cx, inputCls } from '../../components/ui';
import { useSim } from '../../stores/simStore';
import { useUI } from '../../stores/uiStore';
import { fmtMetric } from '../../utils/format';
import { runScenarios, type ScenarioRun } from './scenarioClient';
import { useScenarios, type Scenario } from './scenarioStore';

const LETTERS = 'ABCDEFGH';
const LINE_COLORS = ['#b4bac3', '#36c5e0', '#f0b44c', '#3ccf91', '#b48cf2', '#ef5b5b'];

let current: ScenarioRun | null = null;

export function ScenarioPanel() {
  const st = useScenarios();
  const tick = useSim((s) => s.tick);
  const toast = useUI((s) => s.toast);
  const [name, setName] = useState('New road');

  const capture = () => {
    controller.setRunning(false);
    const save = controller.snapshot();
    const base: Scenario = { id: 'A', name: 'Baseline (no changes)', save, tick: save.tick, note: '' };
    st.set({ baseline: base, scenarios: [base], results: null, progress: [] });
    toast({ tone: 'success', title: 'Baseline captured', body: 'The simulation is paused. Modify the city, then save it as a scenario.' });
  };

  const saveVariant = () => {
    if (!st.baseline) return;
    if (st.scenarios.length >= LETTERS.length) return toast({ tone: 'error', title: 'Scenario limit reached', body: 'Remove a scenario first.' });
    const save = controller.snapshot();
    const letter = LETTERS[st.scenarios.length];
    const s: Scenario = { id: letter, name: name.trim() || 'Variant', save, tick: save.tick, note: '' };
    st.set({ scenarios: [...st.scenarios, s], results: null });
    toast({ tone: 'success', title: `Saved scenario ${letter}`, body: 'Reset to the baseline to prepare another variant, or run the comparison.' });
  };

  const reset = () => {
    if (!st.baseline) return;
    controller.loadSave(structuredClone(st.baseline.save), null);
    controller.setRunning(false);
    toast({ tone: 'info', title: 'Reset to baseline snapshot' });
  };

  const run = () => {
    if (st.scenarios.length < 2) return;
    st.set({ running: true, progress: st.scenarios.map(() => 0), results: null });
    const jobs = st.scenarios.map((s) => ({ scenarioId: s.id, name: s.name, save: s.save }));
    current = runScenarios(jobs, st.hours, st.seed, (i, p) => {
      const prog = [...useScenarios.getState().progress];
      prog[i] = p;
      useScenarios.getState().set({ progress: prog });
    });
    current.promise
      .then((results) => {
        useScenarios.getState().set({ results, running: false });
        toast({ tone: 'success', title: 'Comparison finished', body: `${results.length} scenarios × ${st.hours} simulated hours` });
      })
      .catch((e: Error) => {
        useScenarios.getState().set({ running: false });
        toast({ tone: 'error', title: 'Comparison failed', body: e.message });
      });
  };

  const cancel = () => {
    current?.cancel();
    st.set({ running: false });
  };

  const results = st.results;
  const base = results?.[0];
  const totalProgress = st.progress.length ? st.progress.reduce((a, b) => a + b, 0) / st.progress.length : 0;

  return (
    <div>
      <Section title="How it works">
        <ol className="list-decimal space-y-0.5 pl-4 text-[12px] leading-snug text-char-300">
          <li>Capture a baseline snapshot (pauses the city).</li>
          <li>Change the city — a bridge, a bus line, a tax.</li>
          <li>Save it as scenario B. Reset and build C if you like.</li>
          <li>Run: every scenario is simulated headlessly from its snapshot with the same random seed.</li>
        </ol>
      </Section>

      <Section title="Snapshot">
        {st.baseline ? (
          <div className="space-y-2">
            <p className="text-[12px] text-char-300">
              Baseline at tick <span className="num text-char-100">{st.baseline.tick.toLocaleString()}</span>
              {tick !== st.baseline.tick && <span className="text-char-500"> (city is now {((tick - st.baseline.tick) / TICKS_PER_HOUR).toFixed(1)} h later)</span>}
            </p>
            <div className="flex flex-wrap gap-1.5">
              <Btn size="sm" variant="outline" onClick={reset}>
                Reset to baseline
              </Btn>
              <Btn size="sm" variant="ghost" onClick={capture}>
                Re-capture
              </Btn>
            </div>
            <div className="flex items-center gap-1.5">
              <input className={cx(inputCls, 'h-7')} value={name} onChange={(e) => setName(e.target.value)} aria-label="Scenario name" />
              <Btn size="sm" variant="primary" onClick={saveVariant}>
                Save as scenario
              </Btn>
            </div>
          </div>
        ) : (
          <Btn variant="primary" onClick={capture}>
            Capture baseline
          </Btn>
        )}
      </Section>

      {st.scenarios.length > 0 && (
        <Section title="Scenarios">
          <ul className="space-y-1">
            {st.scenarios.map((s, i) => (
              <li key={s.id} className="flex items-center justify-between gap-2 rounded-[3px] border border-char-700 bg-char-800 px-2 py-1">
                <span className="min-w-0">
                  <span className="flex items-center gap-1.5 truncate text-[12.5px] text-char-100">
                    <span className="num rounded-[2px] bg-char-700 px-1 text-[11px] font-semibold text-char-200">{s.id}</span>
                    {s.name}
                  </span>
                  {st.baseline && s.tick !== st.baseline.tick && <span className="text-[11px] text-caution">starts {((s.tick - st.baseline.tick) / TICKS_PER_HOUR).toFixed(1)} h after baseline</span>}
                  {st.running && <span className="num block text-[11px] text-char-400">{Math.round((st.progress[i] ?? 0) * 100)}%</span>}
                </span>
                <span className="flex shrink-0 gap-1">
                  <Btn size="sm" variant="ghost" onClick={() => controller.loadSave(structuredClone(s.save), null)} title="Load into the live view">
                    Open
                  </Btn>
                  {i > 0 && (
                    <Btn size="sm" variant="ghost" onClick={() => st.set({ scenarios: st.scenarios.filter((x) => x.id !== s.id), results: null })}>
                      Remove
                    </Btn>
                  )}
                </span>
              </li>
            ))}
          </ul>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-[12px]">
            <label className="flex items-center gap-1.5 text-char-300">
              Run
              <select className={cx(inputCls, 'h-7 w-auto')} value={st.hours} onChange={(e) => st.set({ hours: Number(e.target.value) })}>
                {[6, 12, 24, 48, 72].map((h) => (
                  <option key={h} value={h}>
                    {h} h
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-1.5 text-char-300">
              seed
              <input className={cx(inputCls, 'num h-7 w-20')} type="number" value={st.seed} onChange={(e) => st.set({ seed: Number(e.target.value) || 0 })} />
            </label>
            {st.running ? (
              <Btn size="sm" variant="danger" onClick={cancel}>
                Cancel ({Math.round(totalProgress * 100)}%)
              </Btn>
            ) : (
              <Btn size="sm" variant="primary" disabled={st.scenarios.length < 2} onClick={run}>
                Run comparison
              </Btn>
            )}
          </div>
          {st.scenarios.length < 2 && <p className="mt-1.5 text-[11.5px] text-char-500">Save at least one variant to compare against the baseline.</p>}
        </Section>
      )}

      {results && base && (
        <>
          <Section title="Results" right={<span className="text-[11px] text-char-500">vs A, {st.hours} h</span>}>
            <div className="overflow-x-auto">
              <table className="num w-full text-[12px]">
                <thead>
                  <tr className="text-left text-char-400">
                    <th className="py-1 font-medium">Metric</th>
                    {results.map((r) => (
                      <th key={r.scenarioId} className="py-1 text-right font-medium">
                        {r.scenarioId}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {COMPARISON_METRICS.map((k) => (
                    <tr key={k} className="border-t border-char-750 align-top">
                      <td className="py-1 pr-2 text-char-300">{METRICS[k].label}</td>
                      {results.map((r, i) => {
                        const d = i === 0 ? null : compareTo(base.values, r.values, [k])[0];
                        return (
                          <td key={r.scenarioId} className="py-1 text-right">
                            <span className="block text-char-100">{fmtMetric(k, r.values[k])}</span>
                            {d && (
                              <span className={cx('block text-[11px]', d.verdict > 0 ? 'text-go' : d.verdict < 0 ? 'text-stop' : 'text-char-500')}>
                                {Number.isFinite(d.pct) ? `${d.pct > 0 ? '+' : ''}${(d.pct * 100).toFixed(1)}%` : '—'}
                              </span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-1.5 text-[11.5px] leading-snug text-char-500">Population, balance and riders are end-of-run values; other rows are averages over the hourly samples. Green = better for the city, red = worse.</p>
            <div className="mt-1.5 flex flex-wrap gap-1">
              {results.map((r) => (
                <Badge key={r.scenarioId}>
                  {r.scenarioId}: hash {r.hash}
                </Badge>
              ))}
            </div>
          </Section>
          <Section
            title="Over time"
            right={
              <select className={cx(inputCls, 'h-7 w-auto text-[12px]')} value={st.chartMetric} onChange={(e) => st.set({ chartMetric: e.target.value })}>
                {COMPARISON_METRICS.map((k) => (
                  <option key={k} value={k}>
                    {METRICS[k].label}
                  </option>
                ))}
              </select>
            }
          >
            <ComparisonChart metric={st.chartMetric as MetricKey} />
          </Section>
        </>
      )}
    </div>
  );
}

function ComparisonChart({ metric }: { metric: MetricKey }) {
  const results = useScenarios((s) => s.results)!;
  const len = Math.max(...results.map((r) => r.series.length));
  const data = Array.from({ length: len }, (_, i) => {
    const row: Record<string, number | string> = { h: `+${i + 1}h` };
    for (const r of results) {
      const v = r.series[i]?.[metric];
      if (v !== undefined) row[r.scenarioId] = METRICS[metric].format === 'pct' ? v * 100 : v;
    }
    return row;
  });
  return (
    <div className="h-48">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 4, right: 6, bottom: 0, left: -12 }}>
          <CartesianGrid stroke="#2b2f35" vertical={false} />
          <XAxis dataKey="h" tick={{ fill: '#6c737d', fontSize: 10 }} stroke="#383d44" interval="preserveStartEnd" />
          <YAxis tick={{ fill: '#6c737d', fontSize: 10 }} stroke="#383d44" width={48} domain={['auto', 'auto']} />
          <RTooltip contentStyle={{ background: '#1e2125', border: '1px solid #383d44', fontSize: 12 }} labelStyle={{ color: '#b4bac3' }} />
          <Legend wrapperStyle={{ fontSize: 11 }} />
          {results.map((r, i) => (
            <Line key={r.scenarioId} type="monotone" dataKey={r.scenarioId} stroke={LINE_COLORS[i % LINE_COLORS.length]} dot={false} strokeWidth={i === 0 ? 2 : 1.5} isAnimationActive={false} />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
