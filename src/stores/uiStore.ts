import { create } from 'zustand';
import type { HeatmapKind, IncidentType, ServiceKey } from '../engine';

export type Tool =
  | 'select'
  | 'road'
  | 'bulldoze'
  | 'residential'
  | 'commercial'
  | 'office'
  | 'industrial'
  | 'park'
  | 'school'
  | 'hospital'
  | 'police'
  | 'fire'
  | 'transit'
  | 'pathDebug';

export type Selection =
  | { kind: 'building'; id: number }
  | { kind: 'road'; cell: number }
  | { kind: 'intersection'; cell: number }
  | { kind: 'citizen'; id: number }
  | { kind: 'vehicle'; id: number }
  | { kind: 'stop'; id: number }
  | { kind: 'route'; id: number }
  | { kind: 'incident'; id: number };

export type Overlay = 'none' | HeatmapKind;
export type RightTab = 'inspect' | 'city' | 'events' | 'scenarios' | 'transit' | 'debug';
export type ChartTab = 'population' | 'traffic' | 'happiness' | 'employment' | 'finances' | 'energy' | 'pollution';
export type ChartRange = '24h' | '7d' | 'all';
export type Dialog = null | 'new' | 'load' | 'saveAs' | 'help';

export interface Toast {
  id: number;
  tone: 'info' | 'success' | 'warn' | 'error';
  title: string;
  body?: string;
}

export interface DebugFlags {
  roadGraph: boolean;
  coords: boolean;
  destinations: boolean;
  states: boolean;
  routes: boolean;
  blockage: boolean;
  pauseOnEvent: boolean;
}

interface UIState {
  tool: Tool;
  variants: Partial<Record<Tool, string>>;
  roadType: 'street' | 'avenue';
  transitMode: 'stop' | 'route';
  routeDraft: number[];
  overlay: Overlay;
  coverageService: ServiceKey;
  showGrid: boolean;
  showVehicles: boolean;
  showPedestrians: boolean;
  showTransit: boolean;
  debugMode: boolean;
  debug: DebugFlags;
  selection: Selection | null;
  rightTab: RightTab;
  rightOpen: boolean;
  bottomOpen: boolean;
  bottomHeight: number;
  chartTab: ChartTab;
  chartRange: ChartRange;
  dialog: Dialog;
  toasts: Toast[];
  pendingIncident: IncidentType | null;
  set: (patch: Partial<UIState>) => void;
  setTool: (tool: Tool) => void;
  setVariant: (tool: Tool, variant: string) => void;
  select: (sel: Selection | null) => void;
  toggleDebug: (flag: keyof DebugFlags) => void;
  toast: (t: Omit<Toast, 'id'>) => void;
  dismiss: (id: number) => void;
}

let toastId = 1;
const narrow = typeof window !== 'undefined' && window.innerWidth < 960;

export const useUI = create<UIState>((set) => ({
  tool: 'select',
  variants: { residential: 'house', commercial: 'shop', office: 'office', industrial: 'factory', park: 'park' },
  roadType: 'street',
  transitMode: 'stop',
  routeDraft: [],
  overlay: 'none',
  coverageService: 'hospital',
  showGrid: false,
  showVehicles: true,
  showPedestrians: true,
  showTransit: true,
  debugMode: false,
  debug: { roadGraph: true, coords: false, destinations: false, states: false, routes: false, blockage: true, pauseOnEvent: false },
  selection: null,
  rightTab: 'city',
  rightOpen: !narrow,
  bottomOpen: !narrow,
  bottomHeight: 230,
  chartTab: 'traffic',
  chartRange: '24h',
  dialog: null,
  toasts: [],
  pendingIncident: null,
  set: (patch) => set(patch),
  setTool: (tool) => set({ tool, pendingIncident: null, routeDraft: [] }),
  setVariant: (tool, variant) => set((s) => ({ variants: { ...s.variants, [tool]: variant } })),
  select: (selection) => set((s) => ({ selection, rightTab: selection ? 'inspect' : s.rightTab, rightOpen: selection ? true : s.rightOpen })),
  toggleDebug: (flag) => set((s) => ({ debug: { ...s.debug, [flag]: !s.debug[flag] } })),
  toast: (t) => {
    const id = toastId++;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { ...t, id }] }));
    setTimeout(() => set((s) => ({ toasts: s.toasts.filter((x) => x.id !== id) })), t.tone === 'error' ? 8000 : 4200);
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((x) => x.id !== id) })),
}));
