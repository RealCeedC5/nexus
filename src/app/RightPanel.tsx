import { PanelRightClose, PanelRightOpen } from 'lucide-react';
import { CityPanel } from '../features/city/CityPanel';
import { DebugPanel } from '../features/debug/DebugPanel';
import { EventsPanel } from '../features/events/EventsPanel';
import { InspectorPanel } from '../features/inspector/InspectorPanel';
import { ScenarioPanel } from '../features/scenarios/ScenarioPanel';
import { TransitPanel } from '../features/transit/TransitPanel';
import { cx } from '../components/ui';
import { useSim } from '../stores/simStore';
import { useUI, type RightTab } from '../stores/uiStore';

const TABS: Array<{ id: RightTab; label: string }> = [
  { id: 'inspect', label: 'Inspect' },
  { id: 'city', label: 'City' },
  { id: 'events', label: 'Events' },
  { id: 'scenarios', label: 'Scenarios' },
  { id: 'transit', label: 'Transit' },
  { id: 'debug', label: 'Debug' },
];

export function RightPanel() {
  const tab = useUI((s) => s.rightTab);
  const open = useUI((s) => s.rightOpen);
  const set = useUI((s) => s.set);
  const activeIncidents = useSim((s) => s.incidents.filter((i) => i.state === 'active').length);
  const selection = useUI((s) => s.selection);
  const scrollKey = tab === 'inspect' && selection ? `inspect-${selection.kind}-${'id' in selection ? selection.id : selection.cell}` : tab;
  if (!open) {
    return (
      <div className="flex w-9 shrink-0 flex-col items-center border-l border-char-700 bg-char-850 py-2">
        <button type="button" aria-label="Open side panel" onClick={() => set({ rightOpen: true })} className="rounded-[3px] p-1.5 text-char-400 hover:bg-char-750 hover:text-char-100">
          <PanelRightOpen size={16} />
        </button>
      </div>
    );
  }
  return (
    <aside className="flex w-[368px] max-w-full shrink-0 flex-col border-l border-char-700 bg-char-850 max-[960px]:absolute max-[960px]:bottom-0 max-[960px]:right-0 max-[960px]:top-11 max-[960px]:z-30 max-[960px]:shadow-2xl">
      <div className="flex h-9 shrink-0 items-center border-b border-char-700 pl-1 pr-1">
        <div role="tablist" className="flex min-w-0 flex-1 overflow-x-auto">
          {TABS.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={tab === t.id}
              type="button"
              onClick={() => set({ rightTab: t.id })}
              className={cx(
                'relative h-9 shrink-0 px-2 text-[12.5px] font-medium transition-colors',
                tab === t.id ? 'text-char-50' : 'text-char-400 hover:text-char-100',
              )}
            >
              {t.label}
              {t.id === 'events' && activeIncidents > 0 && <span className="num ml-1 rounded-[2px] bg-stop/20 px-1 text-[10.5px] text-stop">{activeIncidents}</span>}
              {tab === t.id && <span className="absolute inset-x-2 bottom-0 h-[2px] rounded-full bg-signal" />}
            </button>
          ))}
        </div>
        <button type="button" aria-label="Collapse side panel" onClick={() => set({ rightOpen: false })} className="rounded-[3px] p-1.5 text-char-400 hover:bg-char-750 hover:text-char-100">
          <PanelRightClose size={15} />
        </button>
      </div>
      <div key={scrollKey} className="min-h-0 flex-1 overflow-y-auto" role="tabpanel">
        {tab === 'inspect' && <InspectorPanel />}
        {tab === 'city' && <CityPanel />}
        {tab === 'events' && <EventsPanel />}
        {tab === 'scenarios' && <ScenarioPanel />}
        {tab === 'transit' && <TransitPanel />}
        {tab === 'debug' && <DebugPanel />}
      </div>
    </aside>
  );
}
