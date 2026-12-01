import { useState } from 'react';
import { controller, usePathDebug } from '../../app/controller';
import { Btn, Section, StatRow, Toggle, cx, inputCls } from '../../components/ui';
import { useSim } from '../../stores/simStore';
import { useUI, type DebugFlags } from '../../stores/uiStore';
import { fmtInt, fmtPct } from '../../utils/format';

const FLAGS: Array<[keyof DebugFlags, string, string]> = [
  ['roadGraph', 'Road graph', 'Nodes (intersections cyan, dead ends amber) and edges of the CSR graph used by A*.'],
  ['coords', 'Grid coordinates', 'x,y labels every 4 cells (zoom in).'],
  ['destinations', 'Agent destinations', 'Line from every car to its destination.'],
  ['routes', 'Vehicle routes', 'Remaining A* route of every car.'],
  ['states', 'Agent states', 'Colour cars by state: green moving, red blocked by congestion, amber red light / other.'],
  ['blockage', 'Blockage', 'Links whose storage is full (queue spill-back) in red.'],
  ['pauseOnEvent', 'Pause on event', 'Pause the simulation whenever an incident starts.'],
];

export function DebugPanel() {
  const ui = useUI();
  const perf = useSim((s) => s.perf);
  const live = useSim((s) => s.live);
  const population = useSim((s) => s.population);
  const tick = useSim((s) => s.tick);
  const seed = useSim((s) => s.seed);
  const pd = usePathDebug();
  const [agentId, setAgentId] = useState('');
  const maxTiming = Math.max(0.001, ...perf.timings.map((t) => t.avgMs));
  const sim = controller.sim;
  const c = sim.counters;
  return (
    <div>
      <Section title="Developer mode">
        <Toggle label="Show developer overlays" checked={ui.debugMode} onChange={(v) => ui.set({ debugMode: v })} />
        {ui.debugMode && (
          <div className="mt-1 border-t border-char-750 pt-1">
            {FLAGS.map(([k, label, hint]) => (
              <Toggle key={k} label={label} hint={hint} checked={ui.debug[k]} onChange={() => ui.toggleDebug(k)} />
            ))}
          </div>
        )}
      </Section>

      <Section title="Performance">
        <StatRow label="Frames per second" value={perf.fps.toFixed(0)} tone={perf.fps >= 50 ? 'good' : perf.fps >= 30 ? 'warn' : 'bad'} />
        <StatRow label="Simulation ticks / s" value={perf.tps.toFixed(0)} sub={Number.isFinite(perf.targetTps) ? `target ${perf.targetTps}` : 'max'} tone={Number.isFinite(perf.targetTps) && perf.tps < perf.targetTps * 0.9 && useSim.getState().running ? 'warn' : 'default'} tip="Fixed timestep: 1 tick = 5 simulated seconds. The loop runs whole ticks within an 11 ms budget per frame and drops backlog instead of spiralling." />
        <StatRow label="Avg. tick time" value={`${perf.tickMs.toFixed(3)} ms`} />
        <StatRow label="Avg. render time" value={`${perf.renderMs.toFixed(2)} ms`} />
        <StatRow label="Agents" value={fmtInt(population)} />
        <StatRow label="Vehicles" value={fmtInt(live ? live.vehiclesMoving + live.vehiclesBlocked + live.vehiclesEntering : 0)} sub={live ? `${live.buses} buses` : undefined} />
        <StatRow label="Pedestrians" value={fmtInt(live?.walkers ?? 0)} />
        <StatRow label="Pathfinding calls" value={fmtInt(perf.pathCalls)} />
        <StatRow label="Avg. A* time" value={`${(perf.pathAvgMs * 1000).toFixed(1)} µs`} />
        <StatRow label="Path-cache hit rate" value={fmtPct(perf.cacheHitRate)} tip="LRU cache keyed by (mode, from, to); cleared whenever the routing version changes, so it never alters results." />
        <StatRow label="Rendered objects" value={fmtInt(perf.renderedObjects)} tip="Visible agent sprites (after viewport culling) + building shapes + layers." />
      </Section>

      <Section title="System timings" right={<span className="text-[11px] text-char-500">EMA ms / tick</span>}>
        {perf.timings.length === 0 && <p className="text-[12px] text-char-400">Resume the simulation to collect per-system timings.</p>}
        {perf.timings.map((t) => (
          <div key={t.name} className="flex items-center gap-2 py-[2px] text-[12px]">
            <span className="w-24 shrink-0 text-char-300">{t.name}</span>
            <span className="h-[5px] flex-1 overflow-hidden rounded-full bg-char-750">
              <span className="block h-full rounded-full bg-signal/70" style={{ width: `${(t.avgMs / maxTiming) * 100}%` }} />
            </span>
            <span className="num w-14 shrink-0 text-right text-char-200">{t.avgMs.toFixed(3)}</span>
          </div>
        ))}
      </Section>

      <Section title="Determinism">
        <StatRow label="Seed" value={String(seed)} />
        <StatRow label="Tick" value={tick.toLocaleString()} />
        <StatRow label="State hash" value={<span className="font-mono text-[11.5px]">{perf.stateHash}</span>} tip="FNV-1a over citizens, vehicles, pedestrians, buildings, money and RNG state. Same seed + same actions = same hash." />
      </Section>

      <Section title="Pathfinding debugger" right={pd.debug && <Btn size="sm" variant="ghost" onClick={() => controller.clearPathDebug()}>Clear</Btn>}>
        {!pd.debug || pd.debug.to < 0 ? (
          <div className="space-y-1.5 text-[12px] text-char-400">
            <p>{pd.debug ? 'Start set — click the goal road cell.' : 'Pick the pathfinding tool (P) and click two road cells.'}</p>
            {ui.tool !== 'pathDebug' && (
              <Btn size="sm" variant="outline" onClick={() => ui.setTool('pathDebug')}>
                Use pathfinding tool
              </Btn>
            )}
          </div>
        ) : (
          <table className="num w-full text-[12px]">
            <thead>
              <tr className="text-left text-char-400">
                <th className="py-1 font-medium" />
                <th className="py-1 text-right font-medium">A*</th>
                <th className="py-1 text-right font-medium">Dijkstra</th>
              </tr>
            </thead>
            <tbody>
              {(
                [
                  ['Path found', pd.debug.astar.found ? 'yes' : 'no', pd.debug.dijkstra.found ? 'yes' : 'no'],
                  ['Cost (s)', pd.debug.astar.cost.toFixed(1), pd.debug.dijkstra.cost.toFixed(1)],
                  ['Path length', `${pd.debug.astar.cells.length} cells`, `${pd.debug.dijkstra.cells.length} cells`],
                  ['Nodes expanded', fmtInt(pd.debug.astar.expanded), fmtInt(pd.debug.dijkstra.expanded)],
                  ['Heap pushes', fmtInt(pd.debug.astar.pushed), fmtInt(pd.debug.dijkstra.pushed)],
                  ['Time', `${(pd.debug.astarMs * 1000).toFixed(0)} µs`, `${(pd.debug.dijkstraMs * 1000).toFixed(0)} µs`],
                ] as const
              ).map(([k, a, d]) => (
                <tr key={k} className="border-t border-char-750">
                  <td className="py-1 text-char-300">{k}</td>
                  <td className="py-1 text-right text-char-100">{a}</td>
                  <td className="py-1 text-right text-char-100">{d}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {pd.debug && pd.debug.to >= 0 && pd.debug.dijkstra.expanded > 0 && (
          <p className="mt-1.5 text-[11.5px] leading-snug text-char-500">
            A* expanded {fmtPct(pd.debug.astar.expanded / pd.debug.dijkstra.expanded)} of Dijkstra’s nodes with an admissible Manhattan heuristic (distance ÷ max speed), so both costs are equal.
          </p>
        )}
      </Section>

      <Section title="Inspect any agent">
        <div className="flex gap-1.5">
          <input className={cx(inputCls, 'num h-7')} placeholder="id" value={agentId} onChange={(e) => setAgentId(e.target.value.replace(/\D/g, ''))} aria-label="Agent id" />
          <Btn size="sm" variant="outline" onClick={() => sim.citizens.has(Number(agentId)) ? ui.select({ kind: 'citizen', id: Number(agentId) }) : ui.toast({ tone: 'error', title: `No citizen #${agentId}` })}>
            Citizen
          </Btn>
          <Btn size="sm" variant="outline" onClick={() => sim.vehicles.has(Number(agentId)) ? ui.select({ kind: 'vehicle', id: Number(agentId) }) : ui.toast({ tone: 'error', title: `No active vehicle #${agentId}` })}>
            Vehicle
          </Btn>
        </div>
        <Btn size="sm" variant="ghost" className="mt-1.5" onClick={() => {
          const ids = [...sim.citizens.keys()];
          if (ids.length) ui.select({ kind: 'citizen', id: ids[Math.floor(Math.random() * ids.length)] });
        }}>
          Random citizen
        </Btn>
      </Section>

      <Section title="Counters">
        <StatRow label="Trips started / completed" value={`${fmtInt(c.tripsStarted)} / ${fmtInt(c.tripsCompleted)}`} />
        <StatRow label="Trips failed / aborted" value={`${fmtInt(c.tripsFailed)} / ${fmtInt(c.tripsAborted)}`} />
        <StatRow label="Dynamic re-routes" value={fmtInt(c.reroutes)} />
        <StatRow label="Path failures" value={fmtInt(c.pathFailures)} />
        <StatRow label="Moved in / left" value={`${fmtInt(c.arrivalsImmigrated)} / ${fmtInt(c.departuresEmigrated)}`} />
      </Section>
    </div>
  );
}
