import { useEffect, useMemo, useRef, useState } from 'react';

export interface Command {
  id: string;
  label: string;
  group: string;
  hint?: string;
  run: () => void;
}

interface Props {
  open: boolean;
  onClose: () => void;
  commands: Command[];
}

function score(label: string, query: string): number {
  if (!query) return 1;
  const l = label.toLowerCase();
  const q = query.toLowerCase();
  if (l.includes(q)) return 2 + (l.startsWith(q) ? 1 : 0);
  let i = 0;
  for (const ch of l) if (ch === q[i]) i++;
  return i === q.length ? 1 : 0;
}

export function CommandPalette({ open, onClose, commands }: Props) {
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const results = useMemo(
    () => commands.map((c) => ({ c, s: score(`${c.group}: ${c.label}`, query) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).map((x) => x.c),
    [commands, query],
  );

  useEffect(() => {
    if (open) {
      setQuery('');
      setIndex(0);
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  useEffect(() => setIndex(0), [query]);

  if (!open) return null;

  const runAt = (i: number) => {
    const cmd = results[i];
    if (!cmd) return;
    onClose();
    cmd.run();
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center bg-black/50 p-4 pt-[12vh] backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-label="Command palette" className="panel w-full max-w-xl overflow-hidden shadow-2xl shadow-black/60">
        <input
          ref={inputRef}
          className="w-full border-b border-ink-700 bg-transparent px-4 py-3 text-sm text-ink-100 placeholder:text-ink-500 focus:outline-none"
          placeholder="Type a command…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setIndex((i) => Math.min(results.length - 1, i + 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setIndex((i) => Math.max(0, i - 1));
            } else if (e.key === 'Enter') {
              e.preventDefault();
              runAt(index);
            } else if (e.key === 'Escape') {
              onClose();
            }
          }}
          aria-label="Search commands"
        />
        <ul className="max-h-[50vh] overflow-auto py-1 scrollbar-thin" role="listbox">
          {results.length === 0 && <li className="px-4 py-6 text-center text-sm text-ink-500">No matching commands</li>}
          {results.map((c, i) => (
            <li
              key={c.id}
              role="option"
              aria-selected={i === index}
              className={`flex cursor-pointer items-center gap-3 px-4 py-2 text-sm ${i === index ? 'bg-ink-700/70 text-ink-50' : 'text-ink-300'}`}
              onMouseEnter={() => setIndex(i)}
              onMouseDown={(e) => {
                e.preventDefault();
                runAt(i);
              }}
            >
              <span className="w-24 shrink-0 truncate text-xs text-ink-500">{c.group}</span>
              <span className="flex-1 truncate">{c.label}</span>
              {c.hint && <span className="font-mono text-[10px] text-ink-500">{c.hint}</span>}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
