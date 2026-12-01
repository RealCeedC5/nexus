import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

/* ----------------------------------------------------------------- tooltip */

export function Tooltip({ content, children, side = 'top', delay = 250, className }: { content: ReactNode; children: ReactNode; side?: 'top' | 'bottom' | 'right' | 'left'; delay?: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const show = () => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setOpen(true), delay);
  };
  const hide = () => {
    window.clearTimeout(timer.current);
    setOpen(false);
  };
  useLayoutEffect(() => {
    if (!open || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    const x = side === 'right' ? r.right + 8 : side === 'left' ? r.left - 8 : r.left + r.width / 2;
    const y = side === 'top' ? r.top - 8 : side === 'bottom' ? r.bottom + 8 : r.top + r.height / 2;
    setPos({ x, y });
  }, [open, side]);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const transform =
    side === 'top' ? 'translate(-50%, -100%)' : side === 'bottom' ? 'translate(-50%, 0)' : side === 'right' ? 'translate(0, -50%)' : 'translate(-100%, -50%)';
  return (
    <span ref={ref} className={cx('inline-flex', className)} onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide}>
      {children}
      {open &&
        pos &&
        content &&
        createPortal(
          <div
            role="tooltip"
            className="pointer-events-none fixed z-[100] max-w-[300px] rounded-[3px] border border-char-600 bg-char-800 px-2.5 py-1.5 text-[12px] leading-snug text-char-100 shadow-lg shadow-black/40"
            style={{ left: Math.max(8, Math.min(window.innerWidth - 8, pos.x)), top: pos.y, transform }}
          >
            {content}
          </div>,
          document.body,
        )}
    </span>
  );
}

/* ----------------------------------------------------------------- buttons */

type BtnVariant = 'ghost' | 'subtle' | 'primary' | 'danger' | 'outline';

export function Btn({
  children,
  onClick,
  variant = 'subtle',
  size = 'md',
  disabled,
  active,
  title,
  className,
  type = 'button',
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: BtnVariant;
  size?: 'sm' | 'md';
  disabled?: boolean;
  active?: boolean;
  title?: string;
  className?: string;
  type?: 'button' | 'submit';
}) {
  const base = 'inline-flex items-center justify-center gap-1.5 rounded-[3px] font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed select-none whitespace-nowrap';
  const sizes = { sm: 'h-6 px-2 text-[12px]', md: 'h-7 px-2.5 text-[12.5px]' };
  const variants: Record<BtnVariant, string> = {
    ghost: 'text-char-200 hover:bg-char-750 hover:text-char-50',
    subtle: 'bg-char-750 text-char-100 hover:bg-char-700 border border-char-700',
    outline: 'border border-char-600 text-char-100 hover:bg-char-750',
    primary: 'bg-signal/15 text-signal border border-signal/40 hover:bg-signal/25',
    danger: 'bg-stop/10 text-stop border border-stop/40 hover:bg-stop/20',
  };
  return (
    <button
      type={type}
      title={title}
      disabled={disabled}
      onClick={onClick}
      className={cx(base, sizes[size], variants[variant], active && 'bg-char-700 text-char-50 border-char-500', className)}
    >
      {children}
    </button>
  );
}

export function IconBtn({ icon, label, onClick, active, disabled, shortcut, side = 'bottom', className }: { icon: ReactNode; label: string; onClick?: () => void; active?: boolean; disabled?: boolean; shortcut?: string; side?: 'top' | 'bottom' | 'right' | 'left'; className?: string }) {
  return (
    <Tooltip
      side={side}
      content={
        <span className="flex items-center gap-2">
          {label}
          {shortcut && <Kbd>{shortcut}</Kbd>}
        </span>
      }
    >
      <button
        type="button"
        aria-label={label}
        aria-pressed={active}
        disabled={disabled}
        onClick={onClick}
        className={cx(
          'inline-flex h-8 w-8 items-center justify-center rounded-[3px] text-char-300 transition-colors hover:bg-char-750 hover:text-char-50 disabled:opacity-35',
          active && 'bg-char-700 text-signal hover:bg-char-700 hover:text-signal',
          className,
        )}
      >
        {icon}
      </button>
    </Tooltip>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded-[2px] border border-char-600 bg-char-900 px-1 font-mono text-[10.5px] leading-4 text-char-300">{children}</kbd>;
}

/* ------------------------------------------------------------------ layout */

export function Section({ title, right, children, className }: { title?: ReactNode; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx('border-b border-char-700 px-3 py-2.5 last:border-b-0', className)}>
      {(title || right) && (
        <div className="mb-1.5 flex items-center justify-between gap-2">
          {title && <h3 className="whitespace-nowrap text-[12px] font-semibold text-char-300">{title}</h3>}
          {right}
        </div>
      )}
      {children}
    </section>
  );
}

export type Tone = 'default' | 'good' | 'warn' | 'bad' | 'info' | 'muted';
export const toneText: Record<Tone, string> = {
  default: 'text-char-100',
  good: 'text-go',
  warn: 'text-caution',
  bad: 'text-stop',
  info: 'text-signal',
  muted: 'text-char-400',
};

export function StatRow({ label, value, tip, tone = 'default', sub }: { label: ReactNode; value: ReactNode; tip?: ReactNode; tone?: Tone; sub?: ReactNode }) {
  const inner = (
    <div className="flex w-full items-baseline justify-between gap-3 py-[3px]">
      <span className={cx('text-char-300', !!tip && 'decoration-char-600 underline decoration-dotted underline-offset-[3px]')}>{label}</span>
      <span className={cx('num text-right font-medium', toneText[tone])}>
        {value}
        {sub && <span className="ml-1 text-[11px] font-normal text-char-400">{sub}</span>}
      </span>
    </div>
  );
  return tip ? (
    <Tooltip content={tip} side="left" className="w-full">
      {inner}
    </Tooltip>
  ) : (
    inner
  );
}

export function Meter({ value, max = 100, tone, label, valueLabel }: { value: number; max?: number; tone?: Tone; label?: ReactNode; valueLabel?: ReactNode }) {
  const pct = Math.max(0, Math.min(1, value / max));
  const auto: Tone = tone ?? (pct > 0.66 ? 'good' : pct > 0.33 ? 'warn' : 'bad');
  const bar = { default: 'bg-char-300', good: 'bg-go', warn: 'bg-caution', bad: 'bg-stop', info: 'bg-signal', muted: 'bg-char-500' }[auto];
  return (
    <div className="py-[3px]">
      {(label || valueLabel) && (
        <div className="mb-1 flex items-baseline justify-between text-[12px]">
          <span className="text-char-300">{label}</span>
          <span className="num text-char-100">{valueLabel ?? Math.round(value)}</span>
        </div>
      )}
      <div className="h-[3px] w-full overflow-hidden rounded-full bg-char-700">
        <div className={cx('h-full rounded-full', bar)} style={{ width: `${pct * 100}%` }} />
      </div>
    </div>
  );
}

export function Segmented<T extends string | number>({ value, options, onChange, size = 'sm' }: { value: T; options: Array<{ value: T; label: ReactNode; title?: string }>; onChange: (v: T) => void; size?: 'sm' | 'md' }) {
  return (
    <div className="inline-flex rounded-[3px] border border-char-700 bg-char-900 p-[2px]">
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          title={o.title}
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
          className={cx(
            'whitespace-nowrap rounded-[2px] px-2 font-medium transition-colors',
            size === 'sm' ? 'h-[22px] text-[11.5px]' : 'h-6 text-[12px]',
            o.value === value ? 'bg-char-700 text-char-50' : 'text-char-400 hover:text-char-100',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; hint?: ReactNode }) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-3 py-1">
      <span>
        <span className="text-char-200">{label}</span>
        {hint && <span className="block text-[11.5px] text-char-400">{hint}</span>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cx('relative mt-0.5 h-4 w-7 shrink-0 rounded-full border transition-colors', checked ? 'border-signal/60 bg-signal/30' : 'border-char-600 bg-char-800')}
      >
        <span className={cx('absolute top-[1px] h-3 w-3 rounded-full transition-transform', checked ? 'translate-x-[13px] bg-signal' : 'translate-x-[1px] bg-char-400')} />
      </button>
    </label>
  );
}

export function Badge({ children, tone = 'muted' }: { children: ReactNode; tone?: Tone }) {
  const styles: Record<Tone, string> = {
    default: 'border-char-600 text-char-200',
    good: 'border-go/40 text-go bg-go/10',
    warn: 'border-caution/40 text-caution bg-caution/10',
    bad: 'border-stop/40 text-stop bg-stop/10',
    info: 'border-signal/40 text-signal bg-signal/10',
    muted: 'border-char-600 text-char-300',
  };
  return <span className={cx('inline-flex h-5 items-center rounded-[3px] border px-1.5 text-[11px] font-medium', styles[tone])}>{children}</span>;
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="px-4 py-8 text-center">
      <p className="font-medium text-char-200">{title}</p>
      {children && <div className="mt-1.5 text-[12.5px] leading-relaxed text-char-400">{children}</div>}
    </div>
  );
}

/* ------------------------------------------------------------------ modal */

export function Modal({ title, onClose, children, footer, width = 520 }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; width?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    ref.current?.querySelector<HTMLElement>('input, button, select')?.focus();
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={title} className="flex max-h-[88vh] w-full flex-col rounded-[4px] border border-char-600 bg-char-850 shadow-2xl shadow-black/50" style={{ maxWidth: width }}>
        <div className="flex items-center justify-between border-b border-char-700 px-4 py-2.5">
          <h2 className="text-[14px] font-semibold text-char-50">{title}</h2>
          <button type="button" aria-label="Close" onClick={onClose} className="rounded-[3px] p-1 text-char-400 hover:bg-char-750 hover:text-char-100">
            <X size={16} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">{children}</div>
        {footer && <div className="flex items-center justify-end gap-2 border-t border-char-700 px-4 py-2.5">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <label className="block py-1.5">
      <span className="mb-1 block text-[12px] font-medium text-char-300">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[11.5px] text-char-400">{hint}</span>}
    </label>
  );
}

export const inputCls = 'h-8 w-full rounded-[3px] border border-char-600 bg-char-900 px-2.5 text-[13px] text-char-50 outline-none focus:border-signal/70';
