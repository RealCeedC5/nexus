import { useEffect, useRef, useState } from 'react';
import { Bus, Car, Footprints, Grid3x3, Maximize2, Minus, Plus } from 'lucide-react';
import { controller, useHeatmapMeta, useHover } from '../../app/controller';
import { CATALOG, INCIDENT_INFO, ROAD_AVENUE, SERVICE_KEYS, degreeOfCell, type ServiceKey } from '../../engine';
import { IconBtn, Segmented, cx } from '../../components/ui';
import { useSim } from '../../stores/simStore';
import { useUI, type Overlay } from '../../stores/uiStore';
import { ToolOptions } from '../toolbar/ToolOptions';
import { rampCss } from '../../rendering/overlays/heatmapOverlay';
import { fmtInt } from '../../utils/format';

const OVERLAYS: Array<{ value: Overlay; label: string; title: string }> = [
  { value: 'none', label: 'Map', title: 'Plain land-use map' },
  { value: 'traffic', label: 'Traffic', title: 'Congestion per road direction' },
  { value: 'population', label: 'Density', title: 'Population density' },
  { value: 'happiness', label: 'Happiness', title: 'Average happiness by neighbourhood' },
  { value: 'pollution', label: 'Pollution', title: 'Pollution concentration' },
  { value: 'coverage', label: 'Services', title: 'Road distance to the nearest service' },
];

const SERVICE_LABEL: Record<ServiceKey, string> = {
  hospital: 'Hospitals',
  school: 'Schools',
  police: 'Police',
  fire: 'Fire',
  park: 'Parks',
  recreation: 'Recreation',
};

export function Viewport() {
  const host = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!host.current) return;
    let cancelled = false;
    controller.mount(host.current).catch((e: Error) => {
      if (!cancelled) setError(e.message || 'WebGL could not be initialised');
    });
    return () => {
      cancelled = true;
      controller.unmount();
    };
  }, []);
  return (
    <div className="relative min-h-0 flex-1 overflow-hidden bg-char-950" data-testid="viewport">
      <div ref={host} className="absolute inset-0" />
      {error && (
        <div className="absolute inset-0 flex items-center justify-center p-6">
          <div className="max-w-md rounded-[4px] border border-stop/40 bg-char-850 p-4">
            <p className="font-semibold text-char-50">The map renderer could not start</p>
            <p className="mt-1 text-[12.5px] text-char-300">NEXUS draws the city with WebGL. Enable hardware acceleration or try another browser. Details: {error}</p>
          </div>
        </div>
      )}
      <ToolOptions />
      <OverlayControls />
      <Legend />
      <HoverCard />
    </div>
  );
}

function OverlayControls() {
  const ui = useUI();
  return (
    <div className="pointer-events-auto absolute right-2 top-2 z-10 flex flex-col items-end gap-1.5 sm:right-3 sm:top-3">
      <div className="hidden rounded-[3px] border border-char-700 bg-char-850/95 p-1 shadow-lg shadow-black/30 lg:block">
        <Segmented value={ui.overlay} onChange={(v) => ui.set({ overlay: v })} options={OVERLAYS.map((o) => ({ value: o.value, label: o.label, title: o.title }))} />
      </div>
      <select
        aria-label="Map overlay"
        className="h-8 rounded-[3px] border border-char-700 bg-char-850 px-2 text-[12.5px] text-char-100 lg:hidden"
        value={ui.overlay}
        onChange={(e) => ui.set({ overlay: e.target.value as Overlay })}
      >
        {OVERLAYS.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      {ui.overlay === 'coverage' && (
        <div className="rounded-[3px] border border-char-700 bg-char-850/95 p-1">
          <Segmented value={ui.coverageService} onChange={(v) => ui.set({ coverageService: v })} options={SERVICE_KEYS.map((k) => ({ value: k, label: SERVICE_LABEL[k] }))} />
        </div>
      )}
      <div className="flex gap-0.5 rounded-[3px] border border-char-700 bg-char-850/95 p-0.5">
        <span className="hidden gap-0.5 sm:flex">
          <IconBtn icon={<Grid3x3 size={15} />} label="Grid" shortcut="G" active={ui.showGrid} onClick={() => ui.set({ showGrid: !ui.showGrid })} />
          <IconBtn icon={<Car size={15} />} label="Vehicles" active={ui.showVehicles} onClick={() => ui.set({ showVehicles: !ui.showVehicles })} />
          <IconBtn icon={<Footprints size={15} />} label="Pedestrians" active={ui.showPedestrians} onClick={() => ui.set({ showPedestrians: !ui.showPedestrians })} />
          <IconBtn icon={<Bus size={15} />} label="Bus routes" active={ui.showTransit} onClick={() => ui.set({ showTransit: !ui.showTransit })} />
          <span className="mx-0.5 w-px bg-char-700" />
        </span>
        <IconBtn icon={<Minus size={15} />} label="Zoom out" shortcut="−" onClick={() => controller.renderer?.zoomBy(1 / 1.25)} />
        <IconBtn icon={<Plus size={15} />} label="Zoom in" shortcut="+" onClick={() => controller.renderer?.zoomBy(1.25)} />
        <IconBtn icon={<Maximize2 size={15} />} label="Fit city" shortcut="F" onClick={() => controller.renderer?.fit()} />
      </div>
    </div>
  );
}

function Legend() {
  const overlay = useUI((s) => s.overlay);
  const field = useHeatmapMeta((s) => s.field);
  if (overlay === 'none') return <LandUseLegend />;
  if (!field) return null;
  const scale =
    field.kind === 'traffic'
      ? ['free flow', 'slow', 'gridlock']
      : field.kind === 'happiness'
        ? [`${field.min} (unhappier)`, `${Math.round((field.min + field.max) / 2)}`, `${field.max} (happier)`]
        : field.kind === 'coverage'
          ? ['next door', `${Math.round(field.max / 2)} cells`, `${field.max}+ / none`]
          : ['low', '', `${field.max.toFixed(field.max < 10 ? 1 : 0)} ${field.unit}`];
  const gradient = field.kind === 'traffic' ? 'linear-gradient(90deg, #3ccf91, #f0b44c, #ef5b5b)' : rampCss(field as never);
  return (
    <div className="pointer-events-none absolute bottom-3 left-3 z-10 w-[240px] max-w-[calc(100%-24px)] rounded-[3px] border border-char-700 bg-char-850/95 px-3 py-2 shadow-lg shadow-black/30">
      <p className="text-[12px] font-medium text-char-100">{field.label}</p>
      <div className="mt-1.5 h-2 rounded-[2px]" style={{ background: gradient }} />
      <div className="mt-1 flex justify-between text-[11px] text-char-400">
        {scale.map((s, i) => (
          <span key={i}>{s}</span>
        ))}
      </div>
    </div>
  );
}

const LAND_USE = [
  ['Residential', 'bg-land-res'],
  ['Commercial', 'bg-land-com'],
  ['Office', 'bg-land-off'],
  ['Industrial', 'bg-land-ind'],
  ['Civic', 'bg-land-civ'],
  ['Parks', 'bg-land-park'],
] as const;

function LandUseLegend() {
  return (
    <div className="pointer-events-none absolute bottom-3 left-3 z-10 hidden rounded-[3px] border border-char-700 bg-char-850/90 px-3 py-2 sm:block">
      <div className="grid grid-cols-3 gap-x-3 gap-y-1">
        {LAND_USE.map(([label, color]) => (
          <span key={label} className="flex items-center gap-1.5 text-[11.5px] text-char-300">
            <span className={cx('h-2.5 w-2.5 rounded-[1px]', color)} />
            {label}
          </span>
        ))}
      </div>
    </div>
  );
}

function HoverCard() {
  const hover = useHover((s) => s.hover);
  useSim((s) => s.version);
  const tool = useUI((s) => s.tool);
  const pending = useUI((s) => s.pendingIncident);
  if (!hover || hover.cell < 0) return null;
  const sim = controller.sim;
  const g = sim.grid;
  const c = hover.cell;
  const lines: Array<[string, string, string?]> = [];
  const bid = g.buildingAt[c];
  if (bid >= 0) {
    const b = sim.buildings.get(bid);
    if (b) {
      const def = CATALOG[b.kind];
      lines.push([def.label, `#${b.id}`]);
      if (def.residents) lines.push(['Residents', `${b.residents.length} / ${def.residents}`]);
      if (def.jobs) lines.push(['Staff', `${b.employees.length} / ${def.jobs}`]);
      if (def.visitors || def.students) lines.push(['Present', fmtInt(b.visitors + b.workersPresent)]);
      if (b.accessCell < 0) lines.push(['Status', 'No road access', 'warn']);
      else if (b.closed) lines.push(['Status', 'Closed', 'bad']);
      else if (b.outage) lines.push(['Status', 'Power outage', 'bad']);
    }
  } else if (g.isRoad(c)) {
    const deg = degreeOfCell(sim.ensureGraph(), c);
    lines.push([g.water[c] ? 'Bridge' : g.roadType[c] === ROAD_AVENUE ? 'Avenue' : 'Street', deg >= 3 ? `${deg}-way intersection` : deg === 1 ? 'dead end' : '']);
    let vehicles = 0;
    for (let d = 0; d < 4; d++) vehicles += sim.linkCount[c * 4 + d];
    lines.push(['Vehicles on links', String(vehicles)]);
    if (g.closures[c]) lines.push(['Status', 'Closed', 'bad']);
    if (g.restrictions[c]) lines.push(['Status', 'Roadworks', 'warn']);
    if (g.stopAt[c] >= 0) {
      const s = sim.stops.get(g.stopAt[c]);
      if (s) lines.push([s.name, `${s.waiting.length} waiting`]);
    }
  } else {
    lines.push([g.water[c] ? 'Water' : 'Empty land', '']);
  }
  const placing = pending ? INCIDENT_INFO[pending].label : null;
  const preview = controller.preview;
  return (
    <div
      className="pointer-events-none absolute z-20 min-w-[170px] rounded-[3px] border border-char-600 bg-char-850/95 px-2.5 py-1.5 text-[12px] shadow-lg shadow-black/40"
      style={{ left: Math.min(hover.sx + 16, window.innerWidth - 240), top: hover.sy + 16 }}
    >
      <div className="mb-1 flex justify-between gap-3 font-mono text-[10.5px] text-char-500">
        <span>
          x {g.cx(c)} y {g.cy(c)}
        </span>
        <span>cell {c}</span>
      </div>
      {lines.map(([k, v, tone], i) => (
        <div key={i} className="flex justify-between gap-3">
          <span className={i === 0 ? 'font-medium text-char-100' : 'text-char-400'}>{k}</span>
          <span className={cx('num', tone === 'bad' ? 'text-stop' : tone === 'warn' ? 'text-caution' : 'text-char-200')}>{v}</span>
        </div>
      ))}
      {placing && <p className="mt-1 border-t border-char-700 pt-1 text-stop">Click to place {placing.toLowerCase()}</p>}
      {preview && tool !== 'select' && (
        <div className="mt-1 border-t border-char-700 pt-1">
          <div className="flex justify-between gap-3">
            <span className="text-char-200">{preview.label}</span>
            {preview.cost > 0 && <span className="num text-char-300">${preview.cost.toLocaleString('en-US')}</span>}
          </div>
          {!preview.ok && <p className="text-stop">{preview.reason}</p>}
          {preview.ok && preview.kind === 'footprint' && preview.warning && <p className="text-caution">{preview.warning}</p>}
        </div>
      )}
    </div>
  );
}
