import type { ReactNode } from 'react';
import { useAppState } from '../state.js';

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-ink-50">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-ink-400">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function ProjectPicker({ value, onChange, className = '' }: { value: string | undefined; onChange: (id: string) => void; className?: string }) {
  const { projects } = useAppState();
  return (
    <select className={`select max-w-xs ${className}`} value={value ?? ''} onChange={(e) => onChange(e.target.value)} aria-label="Project">
      <option value="" disabled>
        Select a project…
      </option>
      {projects.map((p) => (
        <option key={p.id} value={p.id}>
          {p.name}
        </option>
      ))}
    </select>
  );
}
