import { useEffect, useRef, type ReactNode } from 'react';
import { HTTP_METHODS_COLORS } from './colors.js';

export function MethodBadge({ method, className = '' }: { method: string; className?: string }) {
  const c = HTTP_METHODS_COLORS[method] ?? 'text-ink-300 bg-ink-700';
  return <span className={`inline-flex min-w-[58px] justify-center rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold ${c} ${className}`}>{method}</span>;
}

export function statusClass(status: number): string {
  if (status === 0) return 'text-rose-400';
  if (status < 300) return 'text-emerald-400';
  if (status < 400) return 'text-sky-400';
  if (status < 500) return 'text-amber-400';
  return 'text-rose-400';
}

export function StatusText({ status }: { status: number }) {
  return <span className={`font-mono font-semibold ${statusClass(status)}`}>{status || 'ERR'}</span>;
}

export function Field({ label, children, hint, className = '' }: { label: string; children: ReactNode; hint?: ReactNode; className?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className="label">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-ink-500">{hint}</span>}
    </label>
  );
}

export function Card({ title, actions, children, className = '' }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`panel ${className}`}>
      {(title || actions) && (
        <header className="flex items-center justify-between gap-3 border-b border-ink-700 px-4 py-2.5">
          <h3 className="text-sm font-semibold text-ink-100">{title}</h3>
          <div className="flex items-center gap-2">{actions}</div>
        </header>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
}

export function EmptyState({ title, body, action }: { title: string; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-ink-700 p-10 text-center">
      <div className="text-base font-semibold text-ink-200">{title}</div>
      {body && <div className="max-w-md text-sm text-ink-400">{body}</div>}
      {action}
    </div>
  );
}

export function Modal({ open, title, onClose, children, footer, width = 'max-w-lg' }: { open: boolean; title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; width?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    ref.current?.querySelector<HTMLElement>('input,textarea,select,button')?.focus();
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 p-4 pt-[10vh] backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={title} className={`panel w-full ${width} shadow-2xl shadow-black/50`}>
        <header className="flex items-center justify-between border-b border-ink-700 px-5 py-3">
          <h2 className="text-base font-semibold">{title}</h2>
          <button className="btn-ghost px-2 py-1" onClick={onClose} aria-label="Close">✕</button>
        </header>
        <div className="max-h-[70vh] overflow-auto p-5 scrollbar-thin">{children}</div>
        {footer && <footer className="flex justify-end gap-2 border-t border-ink-700 px-5 py-3">{footer}</footer>}
      </div>
    </div>
  );
}

export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label?: ReactNode; disabled?: boolean }) {
  return (
    <label className={`inline-flex cursor-pointer select-none items-center gap-2 text-sm text-ink-200 ${disabled ? 'opacity-50' : ''}`}>
      <input type="checkbox" className="peer sr-only" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="relative h-4 w-7 rounded-full bg-ink-600 transition-colors after:absolute after:left-0.5 after:top-0.5 after:h-3 after:w-3 after:rounded-full after:bg-white after:transition-transform peer-checked:bg-accent-strong peer-checked:after:translate-x-3" />
      {label}
    </label>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="kbd">{children}</kbd>;
}

export function Spinner() {
  return <span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-ink-500 border-t-accent" />;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

export function formatTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function copyText(text: string, onDone?: () => void): void {
  void navigator.clipboard?.writeText(text).then(() => onDone?.(), () => {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    onDone?.();
  });
}
