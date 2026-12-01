import { useEffect } from 'react';
import { controller, SPEEDS } from '../app/controller';
import { useUI, type Overlay, type Tool } from '../stores/uiStore';
import { quickSave } from '../features/topbar/TopBar';

const TOOL_KEYS: Record<string, Tool> = {
  v: 'select',
  r: 'road',
  x: 'bulldoze',
  '1': 'residential',
  '2': 'commercial',
  '3': 'office',
  '4': 'industrial',
  '5': 'park',
  '6': 'school',
  '7': 'hospital',
  '8': 'police',
  '9': 'fire',
  t: 'transit',
  p: 'pathDebug',
};

const OVERLAY_CYCLE: Overlay[] = ['none', 'traffic', 'population', 'happiness', 'pollution', 'coverage'];

export function useHotkeys(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) return;
      const ui = useUI.getState();
      if (ui.dialog) return;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (mod && k === 'z') {
        e.preventDefault();
        if (e.shiftKey) controller.redo();
        else controller.undo();
        return;
      }
      if (mod && k === 'y') {
        e.preventDefault();
        controller.redo();
        return;
      }
      if (mod && k === 's') {
        e.preventDefault();
        void quickSave();
        return;
      }
      if (mod || e.altKey) return;
      if (e.key === ' ') {
        e.preventDefault();
        controller.toggleRunning();
      } else if (e.key === '.') controller.step(12);
      else if (e.key === '[') controller.setSpeed(controller.speed - 1);
      else if (e.key === ']') controller.setSpeed(Math.min(SPEEDS.length - 1, controller.speed + 1));
      else if (e.key === 'Escape') {
        if (ui.pendingIncident) ui.set({ pendingIncident: null });
        else if (ui.routeDraft.length) ui.set({ routeDraft: [] });
        else if (ui.tool !== 'select') ui.setTool('select');
        else ui.select(null);
      } else if (e.key === 'Enter' && ui.tool === 'transit' && ui.routeDraft.length >= 2) controller.finishRoute();
      else if (k === 'g') ui.set({ showGrid: !ui.showGrid });
      else if (k === 'h') ui.set({ overlay: OVERLAY_CYCLE[(OVERLAY_CYCLE.indexOf(ui.overlay) + 1) % OVERLAY_CYCLE.length] });
      else if (k === 'f') controller.renderer?.fit();
      else if (e.key === '+' || e.key === '=') controller.renderer?.zoomBy(1.25);
      else if (e.key === '-' || e.key === '_') controller.renderer?.zoomBy(0.8);
      else if (e.key === 'ArrowLeft') controller.renderer?.panBy(60, 0);
      else if (e.key === 'ArrowRight') controller.renderer?.panBy(-60, 0);
      else if (e.key === 'ArrowUp') controller.renderer?.panBy(0, 60);
      else if (e.key === 'ArrowDown') controller.renderer?.panBy(0, -60);
      else if (e.key === '?') ui.set({ dialog: 'help' });
      else if (TOOL_KEYS[k]) ui.setTool(TOOL_KEYS[k]);
      else return;
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
