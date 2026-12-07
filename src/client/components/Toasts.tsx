import { useAppState } from '../state.js';

export function Toasts() {
  const { toasts, dismissToast } = useAppState();
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[70] flex w-80 flex-col gap-2" aria-live="polite">
      {toasts.map((t) => (
        <div
          key={t.id}
          role="status"
          className={`pointer-events-auto flex items-start gap-3 rounded-lg border px-3.5 py-2.5 text-sm shadow-xl shadow-black/40 ${
            t.kind === 'success' ? 'border-emerald-500/40 bg-ink-850 text-emerald-200' : t.kind === 'error' ? 'border-rose-500/40 bg-ink-850 text-rose-200' : 'border-ink-600 bg-ink-850 text-ink-100'
          }`}
        >
          <span className="mt-0.5">{t.kind === 'success' ? '✓' : t.kind === 'error' ? '!' : 'i'}</span>
          <span className="flex-1 break-words">{t.message}</span>
          <button className="text-ink-500 hover:text-ink-200" onClick={() => dismissToast(t.id)} aria-label="Dismiss">
            ✕
          </button>
        </div>
      ))}
    </div>
  );
}
