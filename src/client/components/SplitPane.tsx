import { Children, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

interface SplitProps {
  direction: 'horizontal' | 'vertical';
  initial: number;
  min?: number;
  max?: number;
  storageKey?: string;
  first?: ReactNode;
  second?: ReactNode;
  children?: ReactNode;
  className?: string;
}

/**
 * Two panes separated by a draggable handle. `initial` is the size (px) of the first pane.
 * The size is remembered per storageKey so layouts survive reloads.
 */
export function SplitPane({ direction, initial, min = 160, max = 2000, storageKey, children, className = '', ...rest }: SplitProps) {
  const kids = Children.toArray(children);
  const first = rest.first ?? kids[0];
  const second = rest.second ?? kids[1];
  const [size, setSize] = useState<number>(() => {
    const saved = storageKey ? Number(localStorage.getItem(`mockforge.split.${storageKey}`)) : NaN;
    return Number.isFinite(saved) && saved > 0 ? saved : initial;
  });
  const containerRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const horizontal = direction === 'horizontal';

  const onMove = useCallback(
    (e: MouseEvent) => {
      if (!dragging.current || !containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      const raw = horizontal ? e.clientX - rect.left : e.clientY - rect.top;
      const total = horizontal ? rect.width : rect.height;
      const next = Math.max(min, Math.min(Math.min(max, total - min - 6), raw));
      setSize(Math.round(next));
    },
    [horizontal, min, max],
  );

  useEffect(() => {
    const up = () => {
      if (!dragging.current) return;
      dragging.current = false;
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', up);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', up);
    };
  }, [onMove]);

  useEffect(() => {
    if (storageKey) localStorage.setItem(`mockforge.split.${storageKey}`, String(size));
  }, [size, storageKey]);

  return (
    <div ref={containerRef} className={`flex h-full min-h-0 min-w-0 ${horizontal ? 'flex-row' : 'flex-col'} ${className}`}>
      <div className="min-h-0 min-w-0 overflow-hidden" style={horizontal ? { width: size, flex: 'none' } : { height: size, flex: 'none' }}>
        {first}
      </div>
      <div
        role="separator"
        aria-orientation={horizontal ? 'vertical' : 'horizontal'}
        tabIndex={0}
        className={`group relative shrink-0 bg-ink-800 transition-colors hover:bg-accent/40 focus:bg-accent/60 focus:outline-none ${horizontal ? 'w-1.5 cursor-col-resize' : 'h-1.5 cursor-row-resize'}`}
        onMouseDown={(e) => {
          e.preventDefault();
          dragging.current = true;
          document.body.style.cursor = horizontal ? 'col-resize' : 'row-resize';
          document.body.style.userSelect = 'none';
        }}
        onKeyDown={(e) => {
          const step = e.shiftKey ? 50 : 10;
          const dec = horizontal ? 'ArrowLeft' : 'ArrowUp';
          const inc = horizontal ? 'ArrowRight' : 'ArrowDown';
          if (e.key === dec) setSize((s) => Math.max(min, s - step));
          if (e.key === inc) setSize((s) => Math.min(max, s + step));
        }}
      />
      <div className="min-h-0 min-w-0 flex-1 overflow-hidden">{second}</div>
    </div>
  );
}
