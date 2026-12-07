import type { KeyValue } from '../../shared/schema.js';
import { uid } from '../../shared/util.js';

interface Props {
  rows: KeyValue[];
  onChange: (rows: KeyValue[]) => void;
  namePlaceholder?: string;
  valuePlaceholder?: string;
  showRequired?: boolean;
  showDescription?: boolean;
  emptyText?: string;
}

export function KeyValueTable({ rows, onChange, namePlaceholder = 'Name', valuePlaceholder = 'Value', showRequired = true, showDescription = false, emptyText = 'No entries yet' }: Props) {
  const update = (id: string, patch: Partial<KeyValue>) => onChange(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  return (
    <div className="space-y-1.5">
      {rows.length === 0 && <div className="rounded border border-dashed border-ink-700 px-3 py-2 text-xs text-ink-500">{emptyText}</div>}
      {rows.map((r) => (
        <div key={r.id} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto_auto] items-center gap-1.5">
          <input className="input font-mono text-xs" placeholder={namePlaceholder} value={r.name} onChange={(e) => update(r.id, { name: e.target.value })} aria-label="Name" />
          <input className="input font-mono text-xs" placeholder={valuePlaceholder} value={r.value} onChange={(e) => update(r.id, { value: e.target.value })} aria-label="Value" />
          {showRequired ? (
            <label className="flex items-center gap-1 whitespace-nowrap text-xs text-ink-400" title="Required">
              <input type="checkbox" checked={r.required} onChange={(e) => update(r.id, { required: e.target.checked })} /> req
            </label>
          ) : (
            <span />
          )}
          <button className="btn-ghost px-2 py-1 text-rose-400" title="Remove" aria-label="Remove row" onClick={() => onChange(rows.filter((x) => x.id !== r.id))}>
            ✕
          </button>
          {showDescription && (
            <input className="input col-span-4 text-xs" placeholder="Description" value={r.description} onChange={(e) => update(r.id, { description: e.target.value })} />
          )}
        </div>
      ))}
      <button className="btn-ghost text-xs" onClick={() => onChange([...rows, { id: uid('kv'), name: '', value: '', required: false, description: '' }])}>
        + Add row
      </button>
    </div>
  );
}
