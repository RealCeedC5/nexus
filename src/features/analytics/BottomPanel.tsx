import { useMemo, useRef } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip as RTooltip, XAxis, YAxis } from 'recharts';
import { METRICS, type MetricKey, type MetricSample } from '../../engine';
import { controller } from '../../app/controller';
import { Segmented, Tooltip, cx } from '../../components/ui';
import { useSim } from '../../stores/simStore';
import { useUI, type ChartRange, type ChartTab } from '../../stores/uiStore';
import { fmtMetric } from '../../utils/format';

interface Series {
  key: MetricKey;
  color: string;
  right?: boolean;
  area?: boolean;
}

const CHARTS: Record<ChartTab, { label: string; series: Series[] }> = {
  population: { label: 'Population', series: [{ key: 'population', color: '#36c5e0', area: true }, { key: 'residentialDemand', color: '#b4bac3', right: true }] },
  traffic: { label: 'Traffic', series: [{ key: 'congestion', color: '#f0b44c', area: true }, { key: 'roadUtilization', color: '#36c5e0' }, { key: 'avgCommute', color: '#b4bac3', right: true }] },
  happiness: { label: 'Happiness', series: [{ key: 'happiness', color: '#3ccf91', area: true }, { key: 'health', color: '#36c5e0' }] },
  employment: { label: 'Employment', series: [{ key: 'employmentRate', color: '#3ccf91', area: true }, { key: 'unemploymentRate', color: '#ef5b5b' }] },
  finances: { label: 'Finances', series: [{ key: 'balance', color: '#36c5e0', area: true }, { key: 'income', color: '#3ccf91', right: true }, { key: 'expenses', color: '#ef5b5b', right: true }] },
  energy: { label: 'Energy', series: [{ key: 'energyMW', color: '#f0b44c', area: true }] },
  pollution: { label: 'Pollution', series: [{ key: 'pollution', color: '#b48cf2', area: true }] },
};

const RANGE_HOURS: Record<ChartRange, number> = { '24h': 24, '7d': 168, all: Infinity };

function scaled(key: MetricKey, v: number): number {
  return METRICS[key].format === 'pct' ? v * 100 : v;
}

function axisFmt(key: MetricKey) {
  const f = METRICS[key].format;
  return (v: number) => (f === 'pct' ? `${v.toFixed(0)}%` : f === 'money' ? fmtMetric(key, v) : Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(1)}k` : `${+v.toFixed(2)}`);
}

export function BottomPanel() {
  const ui = useUI();
  const historyLen = useSim((s) => s.historyLen);
  const tick = useSim((s) => s.tick);
  const chart = CHARTS[ui.chartTab];
  const dragRef = useRef<{ y: number; h: number } | null>(null);

  const data = useMemo(() => {
    const hist = controller.sim.metrics.history;
    const n = RANGE_HOURS[ui.chartRange];
    const slice: MetricSample[] = Number.isFinite(n) ? hist.slice(-n) : hist;
    return slice.map((s) => {
      const row: Record<string, number | string> = { label: `D${s.day} ${String(s.hour % 24).padStart(2, '0')}:00` };
      for (const se of chart.series) row[se.key] = scaled(se.key, s[se.key]);
      return row;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [historyLen, ui.chartRange, ui.chartTab, controller.sim, tick >> 8]);

  const left = chart.series.filter((s) => !s.right);
  const right = chart.series.filter((s) => s.right);

  const startDrag = (e: React.PointerEvent) => {
    dragRef.current = { y: e.clientY, h: ui.bottomHeight };
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onDrag = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    const h = Math.max(140, Math.min(window.innerHeight * 0.6, dragRef.current.h + (dragRef.current.y - e.clientY)));
    ui.set({ bottomHeight: h });
  };

  return (
    <section aria-label="Charts" className="relative shrink-0 border-t border-char-700 bg-char-850" style={{ height: ui.bottomOpen ? ui.bottomHeight : 34 }}>
      {ui.bottomOpen && (
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label="Resize charts"
          className="absolute -top-1 left-0 right-0 z-10 h-2 cursor-row-resize"
          onPointerDown={startDrag}
          onPointerMove={onDrag}
          onPointerUp={() => (dragRef.current = null)}
        />
      )}
      <div className="flex h-[34px] items-center gap-2 px-2">
        <button type="button" aria-label={ui.bottomOpen ? 'Collapse charts' : 'Expand charts'} onClick={() => ui.set({ bottomOpen: !ui.bottomOpen })} className="rounded-[3px] p-1 text-char-400 hover:bg-char-750 hover:text-char-100">
          {ui.bottomOpen ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
        </button>
        <div className="flex min-w-0 gap-0.5 overflow-x-auto">
          {(Object.keys(CHARTS) as ChartTab[]).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => ui.set({ chartTab: t, bottomOpen: true })}
              className={cx('h-6 shrink-0 rounded-[3px] px-2 text-[12px] font-medium', ui.chartTab === t ? 'bg-char-700 text-char-50' : 'text-char-400 hover:text-char-100')}
            >
              {CHARTS[t].label}
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-3">
          {ui.bottomOpen && (
            <div className="hidden items-center gap-3 md:flex">
              {chart.series.map((s) => (
                <Tooltip key={s.key} content={METRICS[s.key].formula}>
                  <span className="flex items-center gap-1.5 text-[11.5px] text-char-300">
                    <span className="h-[3px] w-3 rounded-full" style={{ background: s.color }} />
                    {METRICS[s.key].label}
                    {s.right && <span className="text-char-500">(right)</span>}
                  </span>
                </Tooltip>
              ))}
            </div>
          )}
          <Segmented value={ui.chartRange} onChange={(v) => ui.set({ chartRange: v })} options={[{ value: '24h', label: '24 h' }, { value: '7d', label: '7 days' }, { value: 'all', label: 'All' }]} />
        </div>
      </div>
      {ui.bottomOpen && (
        <div className="px-1 pb-2" style={{ height: ui.bottomHeight - 38 }}>
          {data.length < 2 ? (
            <div className="flex h-full items-center justify-center text-[12.5px] text-char-400">Metrics are sampled every simulated hour; the chart appears after two samples.</div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={data} margin={{ top: 6, right: right.length ? 4 : 16, bottom: 0, left: 4 }}>
                <defs>
                  {left.map((s) => (
                    <linearGradient key={s.key} id={`g-${s.key}`} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={s.color} stopOpacity={0.28} />
                      <stop offset="100%" stopColor={s.color} stopOpacity={0.02} />
                    </linearGradient>
                  ))}
                </defs>
                <CartesianGrid stroke="#2b2f35" vertical={false} />
                <XAxis dataKey="label" tick={{ fill: '#6c737d', fontSize: 10.5 }} stroke="#383d44" minTickGap={40} />
                <YAxis yAxisId="l" tick={{ fill: '#6c737d', fontSize: 10.5 }} stroke="#383d44" width={56} tickFormatter={axisFmt(left[0].key)} domain={['auto', 'auto']} />
                {right.length > 0 && <YAxis yAxisId="r" orientation="right" tick={{ fill: '#6c737d', fontSize: 10.5 }} stroke="#383d44" width={52} tickFormatter={axisFmt(right[0].key)} domain={['auto', 'auto']} />}
                <RTooltip
                  contentStyle={{ background: '#1e2125', border: '1px solid #383d44', borderRadius: 3, fontSize: 12 }}
                  labelStyle={{ color: '#b4bac3' }}
                  formatter={(v, name) => {
                    const k = name as MetricKey;
                    const raw = METRICS[k].format === 'pct' ? Number(v) / 100 : Number(v);
                    return [fmtMetric(k, raw), METRICS[k].label];
                  }}
                />
                {chart.series.map((s) =>
                  s.area ? (
                    <Area key={s.key} yAxisId={s.right ? 'r' : 'l'} type="monotone" dataKey={s.key} stroke={s.color} fill={`url(#g-${s.key})`} strokeWidth={1.6} isAnimationActive={false} dot={false} />
                  ) : (
                    <Line key={s.key} yAxisId={s.right ? 'r' : 'l'} type="monotone" dataKey={s.key} stroke={s.color} strokeWidth={1.4} dot={false} isAnimationActive={false} />
                  ),
                )}
              </ComposedChart>
            </ResponsiveContainer>
          )}
        </div>
      )}
    </section>
  );
}
