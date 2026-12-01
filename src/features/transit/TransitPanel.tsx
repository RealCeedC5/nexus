import { Bus } from 'lucide-react';
import { CATALOG, TICK_SECONDS } from '../../engine';
import { controller } from '../../app/controller';
import { Badge, Btn, Empty, Section, StatRow } from '../../components/ui';
import { useSim } from '../../stores/simStore';
import { useUI } from '../../stores/uiStore';
import { ROUTE_COLORS, hex } from '../../rendering/pixi/palette';
import { fmtPct } from '../../utils/format';

export function TransitPanel() {
  useSim((s) => s.version);
  const ui = useUI();
  const sim = controller.sim;
  const routes = [...sim.routes.values()];
  let buses = 0;
  let riders = 0;
  for (const r of routes) {
    buses += r.busIds.length;
    riders += r.ridersToday;
  }
  let boardings = 0;
  let wait = 0;
  for (const s of sim.stops.values()) {
    boardings += s.boardingsToday + s.boardingsYesterday;
    wait += s.waitTicksToday + s.waitTicksYesterday;
  }
  // Coverage: residents whose home is within 8 cells of a stop on a running route.
  const served = new Set<number>();
  for (const r of routes) if (r.valid && r.suspended === 0) for (const id of r.stopIds) served.add(id);
  let covered = 0;
  let residents = 0;
  for (const b of sim.buildings.values()) {
    if (CATALOG[b.kind].category !== 'residential' || b.accessCell < 0) continue;
    residents += b.residents.length;
    for (const id of served) {
      const s = sim.stops.get(id);
      if (s && sim.grid.manhattan(s.cell, b.accessCell) <= 8) {
        covered += b.residents.length;
        break;
      }
    }
  }
  return (
    <div>
      <Section title="Network">
        <StatRow label="Routes / buses" value={`${routes.length} / ${buses}`} />
        <StatRow label="Stops" value={String(sim.stops.size)} />
        <StatRow label="Riders today" value={String(riders)} />
        <StatRow label="Avg. wait (today + yesterday)" value={boardings ? `${((wait / boardings) * TICK_SECONDS / 60).toFixed(1)} min` : '—'} tip="Time from arriving at the stop to boarding, averaged over all boardings." />
        <StatRow label="Route coverage" value={residents ? fmtPct(covered / residents) : '—'} tip="Residents living within 8 cells (the maximum walk to a stop in mode choice) of a stop on a running route." />
        <div className="mt-2 flex gap-1.5">
          <Btn size="sm" variant="primary" onClick={() => { ui.setTool('transit'); ui.set({ transitMode: 'stop' }); }}>
            <Bus size={14} /> Place stops
          </Btn>
          <Btn size="sm" variant="outline" onClick={() => { ui.setTool('transit'); ui.set({ transitMode: 'route' }); }}>
            Draw a route
          </Btn>
        </div>
      </Section>
      <Section title="Routes">
        {routes.length === 0 ? (
          <Empty title="No bus routes">Place at least two stops on roads, switch to “Draw route”, and click them in order.</Empty>
        ) : (
          <ul className="space-y-1.5">
            {routes.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  onClick={() => ui.select({ kind: 'route', id: r.id })}
                  className="w-full rounded-[3px] border border-char-700 bg-char-800 px-2 py-1.5 text-left hover:border-char-500"
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 font-medium text-char-100">
                      <span className="h-2.5 w-2.5 rounded-full" style={{ background: hex(ROUTE_COLORS[r.colorIndex % ROUTE_COLORS.length]) }} />
                      {r.name}
                    </span>
                    {r.suspended ? <Badge tone="bad">suspended</Badge> : r.valid ? <Badge tone="good">running</Badge> : <Badge tone="bad">invalid</Badge>}
                  </span>
                  <span className="num mt-0.5 block text-[11.5px] text-char-400">
                    {r.stopIds.length} stops, {r.busIds.length} buses, {(r.lengthM / 1000).toFixed(1)} km, {r.ridersToday} riders today
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}
