import type { Param, ParamType } from '../../shared/schema.js';
import { PARAM_TYPES } from '../../shared/schema.js';
import { uid } from '../../shared/util.js';

interface Props {
  rows: Param[];
  onChange: (rows: Param[]) => void;
  fixedRequired?: boolean;
  emptyText?: string;
}

export function ParamTable({ rows, onChange, fixedRequired = false, emptyText = 'None' }: Props) {
  const update = (id: string, patch: Partial<Param>) => onChange(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  return (
    <div className="space-y-1.5">
      {rows.length === 0 && <div className="rounded border border-dashed border-ink-700 px-3 py-2 text-xs text-ink-500">{emptyText}</div>}
      {rows.length > 0 && (
        <div className="grid grid-cols-[minmax(0,1.1fr)_96px_minmax(0,1fr)_auto_auto] gap-1.5 px-0.5 text-[10px] uppercase tracking-wide text-ink-500">
          <span>Name</span>
          <span>Type</span>
          <span>Example</span>
          <span>Req</span>
          <span />
        </div>
      )}
      {rows.map((r) => (
        <div key={r.id} className="grid grid-cols-[minmax(0,1.1fr)_96px_minmax(0,1fr)_auto_auto] items-center gap-1.5">
          <input className="input font-mono text-xs" value={r.name} placeholder="name" onChange={(e) => update(r.id, { name: e.target.value })} aria-label="Parameter name" />
          <select className="select text-xs" value={r.type} onChange={(e) => update(r.id, { type: e.target.value as ParamType })} aria-label="Parameter type">
            {PARAM_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
          <input className="input font-mono text-xs" value={r.example} placeholder="example" onChange={(e) => update(r.id, { example: e.target.value })} aria-label="Example" />
          <input type="checkbox" className="mx-1" checked={fixedRequired || r.required} disabled={fixedRequired} onChange={(e) => update(r.id, { required: e.target.checked })} aria-label="Required" />
          <button className="btn-ghost px-2 py-1 text-rose-400" aria-label="Remove parameter" onClick={() => onChange(rows.filter((x) => x.id !== r.id))}>
            ✕
          </button>
        </div>
      ))}
      <button className="btn-ghost text-xs" onClick={() => onChange([...rows, { id: uid('prm'), name: '', type: 'string', required: fixedRequired, example: '', description: '' }])}>
        + Add parameter
      </button>
    </div>
  );
}
