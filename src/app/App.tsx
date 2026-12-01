import { TopBar } from '../features/topbar/TopBar';
import { Toolbar } from '../features/toolbar/Toolbar';
import { Viewport } from '../features/viewport/Viewport';
import { BottomPanel } from '../features/analytics/BottomPanel';
import { Dialogs } from '../features/dialogs/Dialogs';
import { Toasts } from '../components/Toasts';
import { useHotkeys } from '../hooks/useHotkeys';
import { RightPanel } from './RightPanel';

export function App() {
  useHotkeys();
  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-char-900 text-char-100">
      <TopBar />
      <div className="relative flex min-h-0 flex-1">
        <Toolbar />
        <main className="flex min-w-0 flex-1 flex-col">
          <Viewport />
          <BottomPanel />
        </main>
        <RightPanel />
      </div>
      <Dialogs />
      <Toasts />
    </div>
  );
}
