import {
  Briefcase,
  Bus,
  Eraser,
  Factory,
  Flame,
  GraduationCap,
  Hospital,
  House,
  MousePointer2,
  Route,
  Shield,
  Store,
  Trees,
  Waypoints,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { IconBtn } from '../../components/ui';
import { useUI, type Tool } from '../../stores/uiStore';

export const TOOLS: Array<{ tool: Tool; label: string; icon: ReactNode; key: string; group: number }> = [
  { tool: 'select', label: 'Select & inspect', icon: <MousePointer2 size={17} />, key: 'V', group: 0 },
  { tool: 'road', label: 'Build road', icon: <Route size={17} />, key: 'R', group: 0 },
  { tool: 'bulldoze', label: 'Bulldoze', icon: <Eraser size={17} />, key: 'X', group: 0 },
  { tool: 'residential', label: 'Residential', icon: <House size={17} />, key: '1', group: 1 },
  { tool: 'commercial', label: 'Commercial', icon: <Store size={17} />, key: '2', group: 1 },
  { tool: 'office', label: 'Office', icon: <Briefcase size={17} />, key: '3', group: 1 },
  { tool: 'industrial', label: 'Industrial', icon: <Factory size={17} />, key: '4', group: 1 },
  { tool: 'park', label: 'Park & recreation', icon: <Trees size={17} />, key: '5', group: 2 },
  { tool: 'school', label: 'School', icon: <GraduationCap size={17} />, key: '6', group: 2 },
  { tool: 'hospital', label: 'Hospital', icon: <Hospital size={17} />, key: '7', group: 2 },
  { tool: 'police', label: 'Police station', icon: <Shield size={17} />, key: '8', group: 2 },
  { tool: 'fire', label: 'Fire station', icon: <Flame size={17} />, key: '9', group: 2 },
  { tool: 'transit', label: 'Bus stops & routes', icon: <Bus size={17} />, key: 'T', group: 3 },
  { tool: 'pathDebug', label: 'Pathfinding debugger (A* vs Dijkstra)', icon: <Waypoints size={17} />, key: 'P', group: 4 },
];

export function Toolbar() {
  const tool = useUI((s) => s.tool);
  const setTool = useUI((s) => s.setTool);
  let lastGroup = 0;
  return (
    <nav aria-label="Tools" className="flex w-11 shrink-0 sm:w-12 flex-col items-center gap-0.5 overflow-y-auto border-r border-char-700 bg-char-850 py-2">
      {TOOLS.map((t) => {
        const sep = t.group !== lastGroup;
        lastGroup = t.group;
        return (
          <div key={t.tool} className="flex flex-col items-center">
            {sep && <div className="my-1.5 h-px w-6 bg-char-700" />}
            <IconBtn icon={t.icon} label={t.label} shortcut={t.key} side="right" active={tool === t.tool} onClick={() => setTool(t.tool)} className="h-9 w-9" />
          </div>
        );
      })}
    </nav>
  );
}
