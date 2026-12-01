import { CloudRain, Construction, Biohazard, Ban, Store, Siren, Thermometer, TriangleAlert, Zap } from 'lucide-react';
import type { ReactNode } from 'react';
import { INCIDENT_INFO, INCIDENT_TYPES, TICKS_PER_HOUR, clockInfo, resolveIncident, type IncidentType } from '../../engine';
import { controller } from '../../app/controller';
import { Badge, Btn, Empty, Section, Toggle, Tooltip, cx } from '../../components/ui';
import { useSim } from '../../stores/simStore';
import { useUI } from '../../stores/uiStore';

const ICONS: Record<IncidentType, ReactNode> = {
  accident: <Siren size={15} />,
  closure: <Ban size={15} />,
  construction: <Construction size={15} />,
  outage: <Zap size={15} />,
  rain: <CloudRain size={15} />,
  heatwave: <Thermometer size={15} />,
  outbreak: <Biohazard size={15} />,
  businessClosure: <Store size={15} />,
  transitDisruption: <TriangleAlert size={15} />,
};

const TARGET_HINT = { road: 'click a road', area: 'click an area', building: 'click a business', route: 'random running route', city: 'city-wide' } as const;

export function EventsPanel() {
  const incidents = useSim((s) => s.incidents);
  const log = useSim((s) => s.log);
  const tick = useSim((s) => s.tick);
  const pending = useUI((s) => s.pendingIncident);
  const select = useUI((s) => s.select);
  const sim = controller.sim;
  const active = incidents.filter((i) => i.state === 'active');
  const resolved = incidents.filter((i) => i.state === 'resolved').slice(-8).reverse();
  return (
    <div>
      <Section title="Trigger an event">
        <div className="grid grid-cols-2 gap-1.5">
          {INCIDENT_TYPES.map((t) => {
            const info = INCIDENT_INFO[t];
            return (
              <Tooltip key={t} content={info.summary} side="left" className="w-full">
                <button
                  type="button"
                  onClick={() => controller.startIncident(t)}
                  className={cx(
                    'flex w-full items-start gap-2 rounded-[3px] border px-2 py-1.5 text-left transition-colors',
                    pending === t ? 'border-stop/60 bg-stop/10' : 'border-char-700 bg-char-800 hover:border-char-500 hover:bg-char-750',
                  )}
                >
                  <span className="mt-[1px] text-char-300">{ICONS[t]}</span>
                  <span>
                    <span className="block text-[12.5px] font-medium text-char-100">{info.label}</span>
                    <span className="block text-[11px] text-char-400">{TARGET_HINT[info.target]}</span>
                  </span>
                </button>
              </Tooltip>
            );
          })}
        </div>
        <div className="mt-2">
          <Toggle label="Random events" hint="Hourly probabilities scale with traffic (accidents) and weather." checked={sim.settings.randomEvents} onChange={(v) => { sim.settings.randomEvents = v; controller.publish(true); }} />
        </div>
      </Section>

      <Section title={`Active (${active.length})`}>
        {active.length === 0 ? (
          <p className="text-char-400">No active incidents.</p>
        ) : (
          <ul className="space-y-1.5">
            {active.map((i) => (
              <li key={i.id} className="flex items-start justify-between gap-2 rounded-[3px] border border-char-700 bg-char-800 px-2 py-1.5">
                <button type="button" className="min-w-0 text-left" onClick={() => { select({ kind: 'incident', id: i.id }); if (i.cell >= 0) controller.renderer?.focus(i.cell); }}>
                  <span className="flex items-center gap-1.5 text-[12.5px] font-medium text-char-100">
                    <span className="text-stop">{ICONS[i.type]}</span>
                    {INCIDENT_INFO[i.type].label}
                  </span>
                  <span className="block truncate text-[11.5px] text-char-400">{i.description}</span>
                  <span className="num block text-[11px] text-char-500">
                    {((tick - i.startTick) / TICKS_PER_HOUR).toFixed(1)} h ago{i.endTick >= 0 ? `, ends in ${((i.endTick - tick) / TICKS_PER_HOUR).toFixed(1)} h` : ''}
                  </span>
                </button>
                <Btn size="sm" variant="ghost" onClick={() => resolveIncident(sim, i.id)}>
                  Resolve
                </Btn>
              </li>
            ))}
          </ul>
        )}
      </Section>

      {resolved.length > 0 && (
        <Section title="Recently resolved">
          <ul className="space-y-0.5">
            {resolved.map((i) => (
              <li key={i.id} className="flex justify-between gap-2 text-[12px]">
                <span className="truncate text-char-300">{INCIDENT_INFO[i.type].label}</span>
                <Badge tone="good">resolved</Badge>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section title="Event log">
        {log.length === 0 ? (
          <Empty title="Quiet so far" />
        ) : (
          <ol className="space-y-1">
            {[...log].reverse().map((l, k) => {
              const ci = clockInfo(l.tick);
              return (
                <li key={k} className="flex gap-2 text-[12px] leading-snug">
                  <span className="num shrink-0 text-char-500">
                    D{ci.day} {String(ci.hour).padStart(2, '0')}:{String(ci.minute).padStart(2, '0')}
                  </span>
                  <span className={l.level === 'alert' ? 'text-stop' : l.level === 'warn' ? 'text-caution' : 'text-char-300'}>{l.message}</span>
                </li>
              );
            })}
          </ol>
        )}
      </Section>
    </div>
  );
}
