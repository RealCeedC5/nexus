import { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { PRESET_LABELS, type CityPreset } from '../../engine';
import { controller } from '../../app/controller';
import { Btn, Field, Kbd, Modal, inputCls } from '../../components/ui';
import { useUI } from '../../stores/uiStore';
import { deleteSave, listSaves, persistent, type SaveMeta } from '../persistence/storage';
import { importCity } from '../topbar/TopBar';
import { fmtInt, fmtMoney } from '../../utils/format';

export function Dialogs() {
  const dialog = useUI((s) => s.dialog);
  const close = () => useUI.getState().set({ dialog: null });
  if (dialog === 'new') return <NewCityDialog onClose={close} />;
  if (dialog === 'load') return <LoadDialog onClose={close} />;
  if (dialog === 'saveAs') return <SaveAsDialog onClose={close} />;
  if (dialog === 'help') return <HelpDialog onClose={close} />;
  return null;
}

function NewCityDialog({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState('New Harbor');
  const [preset, setPreset] = useState<CityPreset>('demo');
  const [size, setSize] = useState(64);
  const [seed, setSeed] = useState(() => Math.floor(Math.random() * 1e6));
  const [maxPop, setMaxPop] = useState(8000);
  const [fill, setFill] = useState(0.72);
  const create = () => {
    controller.newCity({ preset, seed, size, maxPopulation: maxPop, name: name.trim() || 'Untitled city', fill });
    onClose();
  };
  return (
    <Modal
      title="New city"
      onClose={onClose}
      footer={
        <>
          <Btn variant="ghost" onClick={onClose}>
            Cancel
          </Btn>
          <Btn variant="primary" onClick={create}>
            Create city
          </Btn>
        </>
      }
    >
      <Field label="Name">
        <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="Starting point">
        <select className={inputCls} value={preset} onChange={(e) => setPreset(e.target.value as CityPreset)}>
          {(Object.keys(PRESET_LABELS) as CityPreset[]).map((p) => (
            <option key={p} value={p}>
              {PRESET_LABELS[p]}
            </option>
          ))}
        </select>
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Map size" hint={`${(size / 10).toFixed(1)} × ${(size / 10).toFixed(1)} km`}>
          <select className={inputCls} value={size} onChange={(e) => setSize(Number(e.target.value))}>
            {[48, 64, 80, 96].map((s) => (
              <option key={s} value={s}>
                {s} × {s} cells
              </option>
            ))}
          </select>
        </Field>
        <Field label="Random seed" hint="Same seed + same actions = same city.">
          <div className="flex gap-1.5">
            <input className={`${inputCls} num`} type="number" value={seed} onChange={(e) => setSeed(Number(e.target.value) || 0)} />
            <Btn variant="outline" onClick={() => setSeed(Math.floor(Math.random() * 1e6))}>
              New
            </Btn>
          </div>
        </Field>
        <Field label="Population limit" hint="Agents; measured ~0.75 ms/tick at 11k on a 2-core VM.">
          <input className={`${inputCls} num`} type="number" min={100} max={30000} step={500} value={maxPop} onChange={(e) => setMaxPop(Number(e.target.value) || 0)} />
        </Field>
        {preset === 'demo' && (
          <Field label={`Initial occupancy ${Math.round(fill * 100)} %`}>
            <input type="range" className="mt-2 w-full" min={0} max={0.9} step={0.05} value={fill} onChange={(e) => setFill(Number(e.target.value))} />
          </Field>
        )}
      </div>
    </Modal>
  );
}

function LoadDialog({ onClose }: { onClose: () => void }) {
  const [saves, setSaves] = useState<SaveMeta[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const toast = useUI((s) => s.toast);
  const refresh = () => listSaves().then(setSaves).catch((e: Error) => setError(e.message));
  useEffect(() => {
    refresh();
  }, []);
  const load = async (name: string) => {
    const r = await controller.loadSlot(name);
    if (r.ok) {
      toast({ tone: 'success', title: `Loaded “${name}”` });
      onClose();
    } else setError(`“${name}” could not be loaded: ${r.errors.slice(0, 3).join('; ')}`);
  };
  return (
    <Modal
      title="Load city"
      onClose={onClose}
      width={600}
      footer={
        <>
          <span className="mr-auto text-[11.5px] text-char-500">{persistent ? 'Saved in this browser (IndexedDB).' : 'Browser storage unavailable — saves last until reload. Use Export to keep a file.'}</span>
          <Btn variant="outline" onClick={() => { onClose(); void importCity(); }}>
            Import JSON…
          </Btn>
          <Btn variant="ghost" onClick={onClose}>
            Close
          </Btn>
        </>
      }
    >
      {error && <p className="mb-2 rounded-[3px] border border-stop/40 bg-stop/10 px-2.5 py-1.5 text-[12.5px] text-stop">{error}</p>}
      {!saves ? (
        <p className="text-char-400">Reading saves…</p>
      ) : saves.length === 0 ? (
        <p className="py-6 text-center text-char-400">No saved cities yet. Use Save (Ctrl S) to store the current city in this browser.</p>
      ) : (
        <table className="num w-full text-[12.5px]">
          <thead>
            <tr className="text-left text-char-400">
              <th className="py-1.5 font-medium">Save</th>
              <th className="py-1.5 font-medium">Day</th>
              <th className="py-1.5 text-right font-medium">Residents</th>
              <th className="py-1.5 text-right font-medium">Treasury</th>
              <th className="py-1.5 text-right font-medium">Saved</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {saves.map((s) => (
              <tr key={s.name} className="border-t border-char-700 hover:bg-char-800">
                <td className="py-1.5">
                  <button type="button" className="text-left font-medium text-signal hover:underline" onClick={() => void load(s.name)}>
                    {s.name}
                  </button>
                  <span className="block text-[11px] text-char-500">
                    {s.cityName}, {(s.bytes / 1024 / 1024).toFixed(1)} MB
                  </span>
                </td>
                <td className="py-1.5 text-char-200">{s.day}</td>
                <td className="py-1.5 text-right text-char-200">{fmtInt(s.population)}</td>
                <td className="py-1.5 text-right text-char-200">{fmtMoney(s.balance)}</td>
                <td className="py-1.5 text-right text-char-400">{new Date(s.savedAt).toLocaleString()}</td>
                <td className="py-1.5 pl-2 text-right">
                  <button type="button" aria-label={`Delete ${s.name}`} className="rounded-[3px] p-1 text-char-500 hover:bg-char-750 hover:text-stop" onClick={() => void deleteSave(s.name).then(refresh)}>
                    <Trash2 size={14} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Modal>
  );
}

function SaveAsDialog({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState(controller.slot ?? controller.sim.name);
  const [busy, setBusy] = useState(false);
  const toast = useUI((s) => s.toast);
  const save = async () => {
    const n = name.trim();
    if (!n) return;
    setBusy(true);
    try {
      await controller.saveTo(n);
      toast({ tone: 'success', title: `Saved “${n}”`, body: persistent ? undefined : 'Browser storage is unavailable; the save lasts until reload.' });
      onClose();
    } catch (e) {
      toast({ tone: 'error', title: 'Save failed', body: (e as Error).message });
      setBusy(false);
    }
  };
  return (
    <Modal
      title="Save city as"
      onClose={onClose}
      width={420}
      footer={
        <>
          <Btn variant="ghost" onClick={onClose}>
            Cancel
          </Btn>
          <Btn variant="primary" disabled={busy || !name.trim()} onClick={() => void save()}>
            Save
          </Btn>
        </>
      }
    >
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <Field label="Save name" hint="Saving under an existing name replaces it.">
          <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
      </form>
    </Modal>
  );
}

const SHORTCUTS: Array<[string, string]> = [
  ['Space', 'Pause / resume'],
  ['.', 'Step one simulated minute'],
  ['[  ]', 'Slower / faster'],
  ['V R X', 'Select, road, bulldoze'],
  ['1 – 9', 'Building tools'],
  ['T', 'Bus stops and routes'],
  ['P', 'Pathfinding debugger'],
  ['G', 'Toggle grid'],
  ['H', 'Cycle heatmaps'],
  ['F', 'Fit city to screen'],
  ['+ / −', 'Zoom'],
  ['Arrows', 'Pan'],
  ['Ctrl Z / Ctrl ⇧ Z', 'Undo / redo'],
  ['Ctrl S', 'Save'],
  ['Esc', 'Cancel tool / clear selection'],
  ['Enter', 'Finish bus route'],
];

function HelpDialog({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="NEXUS — quick guide" onClose={onClose} width={640}>
      <div className="grid gap-5 sm:grid-cols-2">
        <div className="space-y-2 text-[12.5px] leading-relaxed text-char-300">
          <p>
            NEXUS is an agent-based city: every resident has a home, a schedule and needs, chooses destinations and travel modes, and drives along A* routes through a road network with real queues.
          </p>
          <p>
            Try this: switch the overlay to <span className="text-char-100">Traffic</span> during the 07:00–09:00 rush, click a congested road and choose <span className="text-char-100">Close road</span>. Watch cars U-turn and re-route, then compare commute times in the chart below.
          </p>
          <p>
            For a fair experiment, open <span className="text-char-100">Scenarios</span>, capture a baseline, build a new bridge, save it as scenario B and run the comparison. Both runs use the same random seed.
          </p>
        </div>
        <dl className="text-[12.5px]">
          {SHORTCUTS.map(([k, v]) => (
            <div key={k} className="flex items-center justify-between gap-3 border-b border-char-750 py-1">
              <dt className="text-char-300">{v}</dt>
              <dd>
                <Kbd>{k}</Kbd>
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </Modal>
  );
}
