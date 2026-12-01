import { X } from 'lucide-react';
import { useUI } from '../stores/uiStore';
import { cx } from './ui';

export function Toasts() {
  const toasts = useUI((s) => s.toasts);
  const dismiss = useUI((s) => s.dismiss);
  return (
    <div aria-live="polite" className="pointer-events-none fixed bottom-12 right-3 z-40 flex w-[320px] flex-col gap-1.5">
      {toasts.map((t) => (
        <div
          key={t.id}
          role={t.tone === 'error' ? 'alert' : 'status'}
          className={cx(
            'pointer-events-auto flex items-start gap-2 rounded-[3px] border bg-char-850/95 px-3 py-2 shadow-lg shadow-black/40',
            t.tone === 'error' ? 'border-stop/50' : t.tone === 'warn' ? 'border-caution/50' : t.tone === 'success' ? 'border-go/40' : 'border-char-600',
          )}
        >
          <span className={cx('mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full', t.tone === 'error' ? 'bg-stop' : t.tone === 'warn' ? 'bg-caution' : t.tone === 'success' ? 'bg-go' : 'bg-signal')} />
          <div className="min-w-0 flex-1">
            <p className="text-[12.5px] font-medium text-char-50">{t.title}</p>
            {t.body && <p className="mt-0.5 text-[12px] leading-snug text-char-300">{t.body}</p>}
          </div>
          <button type="button" aria-label="Dismiss" onClick={() => dismiss(t.id)} className="text-char-500 hover:text-char-100">
            <X size={13} />
          </button>
        </div>
      ))}
    </div>
  );
}
