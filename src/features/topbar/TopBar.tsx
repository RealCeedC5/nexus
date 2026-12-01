import { useState } from 'react';
import { Download, FilePlus2, FolderOpen, Keyboard, Menu, Pause, Play, Redo2, Save, StepForward, Undo2, Upload } from 'lucide-react';
import { controller, SPEEDS } from '../../app/controller';
import { useSim } from '../../stores/simStore';
import { useUI } from '../../stores/uiStore';
import { Badge, IconBtn, Segmented, Tooltip, cx } from '../../components/ui';
import { fmtInt, fmtMoney } from '../../utils/format';
import { downloadText, pickTextFile, slug } from '../persistence/files';

export function Logo() {
  return (
    <svg width="22" height="22" viewBox="0 0 32 32" aria-hidden>
      <rect width="32" height="32" rx="5" fill="#1e2125" />
      <path d="M8 24V8l16 16V8" fill="none" stroke="#3ccf91" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="24" cy="8" r="2.5" fill="#36c5e0" />
    </svg>
  );
}

export async function importCity(): Promise<void> {
  const ui = useUI.getState();
  const file = await pickTextFile();
  if (!file) return;
  if (!file.text) return ui.toast({ tone: 'error', title: 'File too large', body: 'City files are limited to 60 MB.' });
  const r = controller.loadJson(file.text, null);
  if (r.ok) ui.toast({ tone: 'success', title: 'City imported', body: file.name });
  else ui.toast({ tone: 'error', title: `Could not import ${file.name}`, body: r.errors.slice(0, 3).join('; ') });
}

export function exportCity(): void {
  const save = controller.snapshot();
  save.savedAt = new Date().toISOString();
  downloadText(`${slug(controller.sim.name)}-day${useSim.getState().day}.nexus.json`, JSON.stringify(save));
  useUI.getState().toast({ tone: 'success', title: 'Exported city as JSON' });
}

export async function quickSave(): Promise<void> {
  const ui = useUI.getState();
  const slot = controller.slot;
  if (!slot) return ui.set({ dialog: 'saveAs' });
  try {
    await controller.saveTo(slot);
    ui.toast({ tone: 'success', title: `Saved “${slot}”` });
  } catch (e) {
    ui.toast({ tone: 'error', title: 'Save failed', body: (e as Error).message });
  }
}

function MoreMenu() {
  const [open, setOpen] = useState(false);
  const set = useUI((u) => u.set);
  const items: Array<[string, () => void]> = [
    ['New city', () => set({ dialog: 'new' })],
    ['Save', () => void quickSave()],
    ['Load or import', () => set({ dialog: 'load' })],
    ['Export city as JSON', exportCity],
    ['Undo', () => controller.undo()],
    ['Redo', () => controller.redo()],
    ['Shortcuts and help', () => set({ dialog: 'help' })],
  ];
  return (
    <div className="relative ml-auto sm:hidden">
      <IconBtn icon={<Menu size={17} />} label="Menu" onClick={() => setOpen(!open)} />
      {open && (
        <div className="absolute right-0 top-9 z-50 w-48 rounded-[3px] border border-char-600 bg-char-850 py-1 shadow-xl shadow-black/50" onMouseLeave={() => setOpen(false)}>
          {items.map(([label, fn]) => (
            <button key={label} type="button" className="block w-full px-3 py-2 text-left text-[13px] text-char-100 hover:bg-char-750" onClick={() => { setOpen(false); fn(); }}>
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function TopBar() {
  const s = useSim();
  const set = useUI((u) => u.set);
  const weatherTone = s.weather.rain ? 'Rain' : s.weather.heat ? 'Heatwave' : null;
  return (
    <header className="flex h-11 shrink-0 items-center gap-2 border-b border-char-700 bg-char-850 px-2 sm:gap-3 sm:px-2.5">
      <div className="flex min-w-0 shrink-0 items-center gap-2 pr-1">
        <Logo />
        <span className="hidden text-[15px] font-bold tracking-[0.06em] text-char-50 sm:inline">NEXUS</span>
        <span className="hidden truncate text-[12.5px] text-char-400 md:inline">{s.cityName}</span>
      </div>

      <div className="hidden h-6 w-px bg-char-700 sm:block" />

      <div className="flex shrink-0 items-center gap-2 sm:gap-2.5" aria-live="polite">
        <span className="num whitespace-nowrap rounded-[3px] bg-char-750 px-1.5 py-0.5 text-[11.5px] font-medium text-char-300">Day {s.day}</span>
        <span className="num whitespace-nowrap text-[15px] font-semibold leading-none text-char-50 sm:text-[17px]">
          {s.weekday} <span className="text-char-100">{s.time}</span>
        </span>
        <span className={cx('flex items-center gap-1.5 text-[12px] font-medium', s.running ? 'text-go' : 'text-caution')}>
          <span className={cx('h-1.5 w-1.5 rounded-full', s.running ? 'bg-go' : 'bg-caution')} />
          <span className="hidden sm:inline">{s.running ? 'Running' : 'Paused'}</span>
        </span>
        {weatherTone && <Badge tone="warn">{weatherTone}</Badge>}
      </div>

      <div className="flex items-center gap-1">
        <IconBtn icon={s.running ? <Pause size={16} /> : <Play size={16} />} label={s.running ? 'Pause' : 'Resume'} shortcut="Space" onClick={() => controller.toggleRunning()} />
        <IconBtn icon={<StepForward size={16} />} label="Step one minute (12 ticks)" shortcut="." onClick={() => controller.step(12)} className="hidden sm:inline-flex" />
        <div className="hidden md:block">
          <Segmented value={s.speed} onChange={(v) => controller.setSpeed(v)} options={SPEEDS.map((sp, i) => ({ value: i, label: sp.label, title: sp.title }))} />
        </div>
        <button
          type="button"
          className="num h-7 min-w-10 rounded-[3px] border border-char-700 bg-char-900 px-2 text-[12px] font-medium text-char-100 md:hidden"
          aria-label={`Speed ${SPEEDS[s.speed].label}, tap to change`}
          onClick={() => controller.setSpeed((s.speed + 1) % SPEEDS.length)}
        >
          {SPEEDS[s.speed].label}
        </button>
      </div>

      <div className="ml-auto hidden items-center gap-4 lg:flex">
        <Tooltip content="Residents (citizen agents)">
          <span className="num text-[12.5px] text-char-300">
            <span className="font-semibold text-char-100">{fmtInt(s.population)}</span> residents
          </span>
        </Tooltip>
        <Tooltip content="City treasury">
          <span className={cx('num text-[12.5px] font-semibold', s.balance < 0 ? 'text-stop' : 'text-char-100')}>{fmtMoney(s.balance)}</span>
        </Tooltip>
      </div>

      <MoreMenu />
      <div className="ml-auto hidden items-center gap-0.5 sm:flex lg:ml-2">
        <IconBtn icon={<Undo2 size={16} />} label={s.canUndo ? `Undo: ${s.canUndo}` : 'Nothing to undo'} shortcut="Ctrl Z" disabled={!s.canUndo} onClick={() => controller.undo()} />
        <IconBtn icon={<Redo2 size={16} />} label={s.canRedo ? `Redo: ${s.canRedo}` : 'Nothing to redo'} shortcut="Ctrl ⇧ Z" disabled={!s.canRedo} onClick={() => controller.redo()} />
        <div className="mx-1 h-5 w-px bg-char-700" />
        <IconBtn icon={<FilePlus2 size={16} />} label="New city" onClick={() => set({ dialog: 'new' })} />
        <IconBtn icon={<Save size={16} />} label={s.slot ? `Save to “${s.slot}”` : 'Save…'} shortcut="Ctrl S" onClick={() => void quickSave()} />
        <IconBtn icon={<FolderOpen size={16} />} label="Load or import" onClick={() => set({ dialog: 'load' })} />
        <IconBtn icon={<Download size={16} />} label="Export city as JSON" onClick={exportCity} />
        <IconBtn icon={<Upload size={16} />} label="Import city JSON" onClick={() => void importCity()} />
        <IconBtn icon={<Keyboard size={16} />} label="Shortcuts and help" shortcut="?" onClick={() => set({ dialog: 'help' })} />
      </div>
    </header>
  );
}
