import { CATALOG, INCIDENT_INFO, ROAD_COST, type BuildingKind } from '../../engine';
import { BUILD_TOOLS, controller, usePathDebug } from '../../app/controller';
import { Btn, Segmented } from '../../components/ui';
import { useUI } from '../../stores/uiStore';
import { TOOLS } from './Toolbar';

const HINTS: Partial<Record<string, string>> = {
  select: 'Click a building, road, intersection, vehicle or pedestrian to inspect it. Drag to pan, scroll to zoom.',
  road: 'Drag to draw a straight or L-shaped road. Hold Shift to bend vertically first. Bridges over water cost 4×.',
  bulldoze: 'Drag a rectangle to demolish roads and buildings. Vehicles on removed roads return to their origin.',
  transit: '',
  pathDebug: 'Click two road cells. Shows explored nodes, frontier, final path and cost for A* and Dijkstra.',
};

function money(n: number) {
  return n > 0 ? `$${n.toLocaleString('en-US')}` : 'free';
}

export function ToolOptions() {
  const ui = useUI();
  const pd = usePathDebug();
  const tool = TOOLS.find((t) => t.tool === ui.tool)!;

  if (ui.pendingIncident) {
    const info = INCIDENT_INFO[ui.pendingIncident];
    return (
      <div className="pointer-events-auto absolute left-3 top-3 z-10 max-w-[360px] rounded-[3px] border border-stop/50 bg-char-850/95 px-3 py-2 shadow-lg shadow-black/30">
        <p className="font-semibold text-char-50">Place: {info.label}</p>
        <p className="mt-0.5 text-[12px] text-char-300">
          {info.target === 'road' ? 'Click a road cell.' : info.target === 'building' ? 'Click a business building.' : 'Click the centre of the affected area.'} Press Esc to cancel.
        </p>
        <div className="mt-2">
          <Btn size="sm" variant="ghost" onClick={() => ui.set({ pendingIncident: null })}>
            Cancel
          </Btn>
        </div>
      </div>
    );
  }

  if (ui.tool === 'select') {
    return (
      <div className="pointer-events-none absolute left-3 top-3 z-10 hidden max-w-[280px] rounded-[3px] border border-char-700 bg-char-850/90 px-2.5 py-1.5 text-[12px] text-char-300 sm:block">
        Click anything to inspect it. Drag to pan, scroll to zoom. Tools on the left, <span className="text-char-100">?</span> for shortcuts.
      </div>
    );
  }

  const kinds = BUILD_TOOLS[ui.tool];
  const variant = (ui.variants[ui.tool] ?? kinds?.[0]) as BuildingKind | undefined;
  const def = variant ? CATALOG[variant] : null;

  return (
    <div className="pointer-events-auto absolute left-2 top-2 z-10 w-[300px] max-w-[calc(100%-130px)] rounded-[3px] sm:left-3 sm:top-3 sm:max-w-[calc(100%-24px)] border border-char-700 bg-char-850/95 px-3 py-2 shadow-lg shadow-black/30 backdrop-blur-sm">
      <div className="flex items-center justify-between gap-2">
        <p className="font-semibold text-char-50">{tool.label}</p>
        <span className="font-mono text-[10.5px] text-char-500">{tool.key}</span>
      </div>
      {kinds && kinds.length > 1 && (
        <div className="mt-2">
          <Segmented value={variant!} onChange={(v) => ui.setVariant(ui.tool, v)} options={kinds.map((k) => ({ value: k, label: CATALOG[k].label }))} />
        </div>
      )}
      {def && (
        <div className="mt-2 space-y-0.5 text-[12px] text-char-300">
          <p className="text-char-200">{def.description}</p>
          <p className="num text-char-400">
            {def.w}×{def.h} cells
            {def.residents > 0 && `, ${def.residents} residents, $${def.rent}/day rent`}
            {def.jobs > 0 && `, ${def.jobs} jobs`}
            {def.students > 0 && `, ${def.students} pupils`}
            {def.beds > 0 && `, ${def.beds} beds`}
            {def.serviceRadius > 0 && `, radius ${def.serviceRadius}`}
            {`, ${money(def.cost)}`}
            {def.public && def.upkeep > 0 && ` + $${def.upkeep}/day`}
          </p>
        </div>
      )}
      {ui.tool === 'road' && (
        <div className="mt-2 flex items-center gap-2">
          <Segmented
            value={ui.roadType}
            onChange={(v) => ui.set({ roadType: v })}
            options={[
              { value: 'street', label: `Street $${ROAD_COST.street}` },
              { value: 'avenue', label: `Avenue $${ROAD_COST.avenue}` },
            ]}
          />
        </div>
      )}
      {ui.tool === 'transit' && (
        <div className="mt-2 space-y-2 text-[12px] text-char-300">
          <Segmented
            value={ui.transitMode}
            onChange={(v) => ui.set({ transitMode: v, routeDraft: [] })}
            options={[
              { value: 'stop', label: 'Place stops' },
              { value: 'route', label: 'Draw route' },
            ]}
          />
          {ui.transitMode === 'stop' ? (
            <p>Click a road cell to place a stop ($1,000). Click an existing stop to inspect it.</p>
          ) : (
            <>
              <p>Click stops in visiting order; buses loop back to the first stop. Click the first stop again or press Enter to finish (2 buses, $24,000).</p>
              <div className="flex items-center gap-2">
                <span className="num text-char-200">{ui.routeDraft.length} stops selected</span>
                <Btn size="sm" variant="primary" disabled={ui.routeDraft.length < 2} onClick={() => controller.finishRoute()}>
                  Create route
                </Btn>
                {ui.routeDraft.length > 0 && (
                  <Btn size="sm" variant="ghost" onClick={() => ui.set({ routeDraft: [] })}>
                    Clear
                  </Btn>
                )}
              </div>
            </>
          )}
        </div>
      )}
      {ui.tool === 'pathDebug' && (
        <div className="mt-2 flex items-center gap-2">
          <Segmented
            value={pd.debug?.mode ?? 'car'}
            onChange={(m) => {
              if (pd.debug && pd.debug.to >= 0) controller.runPathDebug(pd.debug.from, pd.debug.to, m);
            }}
            options={[
              { value: 'car', label: 'Car costs' },
              { value: 'walk', label: 'Walking' },
            ]}
          />
          <Segmented value={pd.show} onChange={(v) => usePathDebug.setState({ show: v })} options={[{ value: 'astar', label: 'A*' }, { value: 'dijkstra', label: 'Dijkstra' }]} />
        </div>
      )}
      {HINTS[ui.tool] && <p className="mt-2 text-[12px] leading-snug text-char-400">{HINTS[ui.tool]}</p>}
    </div>
  );
}
