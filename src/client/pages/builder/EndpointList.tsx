import { useMemo, useState } from 'react';
import type { Endpoint, Folder, Project } from '../../../shared/schema.js';
import { MethodBadge } from '../../components/ui.js';
import { uid } from '../../../shared/util.js';

interface Props {
  project: Project;
  selectedId?: string;
  filter: string;
  onFilter: (v: string) => void;
  onSelect: (id: string) => void;
  onNew: () => void;
  onDuplicate: (ep: Endpoint) => void;
  onDelete: (ep: Endpoint) => void;
  onFoldersChange: (folders: Folder[]) => void;
  onMove: (endpointId: string, folderId: string | null) => void;
}

export function EndpointList({ project, selectedId, filter, onFilter, onSelect, onNew, onDuplicate, onDelete, onFoldersChange, onMove }: Props) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const q = filter.trim().toLowerCase();

  const groups = useMemo(() => {
    const matches = (e: Endpoint) => !q || `${e.name} ${e.method} ${e.path}`.toLowerCase().includes(q);
    const folderIds = new Set(project.folders.map((f) => f.id));
    const list: { id: string | null; name: string; endpoints: Endpoint[] }[] = project.folders.map((f) => ({
      id: f.id,
      name: f.name,
      endpoints: project.endpoints.filter((e) => e.folderId === f.id && matches(e)),
    }));
    list.push({ id: null, name: 'Ungrouped', endpoints: project.endpoints.filter((e) => (!e.folderId || !folderIds.has(e.folderId)) && matches(e)) });
    return list;
  }, [project, q]);

  const addFolder = () => {
    const name = window.prompt('Folder name');
    if (!name?.trim()) return;
    onFoldersChange([...project.folders, { id: uid('fld'), name: name.trim().slice(0, 120) }]);
  };

  return (
    <aside className="flex h-full min-h-0 flex-col border-r border-ink-700 bg-ink-900" aria-label="Endpoints">
      <div className="space-y-2 border-b border-ink-700 p-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wide text-ink-400">Endpoints</span>
          <span className="text-[11px] text-ink-500">{project.endpoints.length}</span>
        </div>
        <input className="input text-xs" placeholder="Filter endpoints…" value={filter} onChange={(e) => onFilter(e.target.value)} aria-label="Filter endpoints" />
        <div className="flex gap-1.5">
          <button className="btn-primary flex-1 px-2 py-1 text-xs" onClick={onNew}>
            + Endpoint
          </button>
          <button className="btn-secondary px-2 py-1 text-xs" onClick={addFolder}>
            + Folder
          </button>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-auto py-1 scrollbar-thin">
        {groups.map((g) => {
          const key = g.id ?? '__none';
          const isCollapsed = collapsed[key];
          if (g.id === null && g.endpoints.length === 0 && project.folders.length > 0) return null;
          return (
            <div key={key} className="mb-1">
              <button className="flex w-full items-center gap-1.5 px-3 py-1.5 text-left text-[11px] font-semibold uppercase tracking-wide text-ink-500 hover:text-ink-300" onClick={() => setCollapsed((c) => ({ ...c, [key]: !c[key] }))}>
                <span className="w-3">{isCollapsed ? '▸' : '▾'}</span>
                <span className="flex-1 truncate">{g.name}</span>
                <span className="font-normal normal-case">{g.endpoints.length}</span>
                {g.id && (
                  <span
                    role="button"
                    tabIndex={0}
                    className="ml-1 rounded px-1 text-ink-500 hover:bg-ink-700 hover:text-rose-300"
                    title="Delete folder (endpoints move to Ungrouped)"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (!window.confirm(`Delete folder "${g.name}"? Its endpoints move to Ungrouped.`)) return;
                      onFoldersChange(project.folders.filter((f) => f.id !== g.id));
                      project.endpoints.filter((e2) => e2.folderId === g.id).forEach((e2) => onMove(e2.id, null));
                    }}
                  >
                    ✕
                  </span>
                )}
              </button>
              {!isCollapsed &&
                g.endpoints.map((e) => (
                  <div
                    key={e.id}
                    className={`group mx-2 flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 ${selectedId === e.id ? 'bg-ink-700/70 text-ink-50' : 'text-ink-300 hover:bg-ink-800'}`}
                    onClick={() => onSelect(e.id)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(ev) => ev.key === 'Enter' && onSelect(e.id)}
                  >
                    <MethodBadge method={e.method} className="min-w-[46px] text-[10px]" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-medium">{e.name}</div>
                      <div className="truncate font-mono text-[10px] text-ink-500">{e.path}</div>
                    </div>
                    <div className="hidden gap-0.5 group-hover:flex">
                      <button className="rounded px-1 text-[11px] text-ink-400 hover:bg-ink-600 hover:text-ink-100" title="Duplicate" aria-label="Duplicate endpoint" onClick={(ev) => { ev.stopPropagation(); onDuplicate(e); }}>
                        ⧉
                      </button>
                      <button className="rounded px-1 text-[11px] text-ink-400 hover:bg-ink-600 hover:text-rose-300" title="Delete" aria-label="Delete endpoint" onClick={(ev) => { ev.stopPropagation(); onDelete(e); }}>
                        ✕
                      </button>
                    </div>
                  </div>
                ))}
              {!isCollapsed && g.endpoints.length === 0 && <div className="px-6 py-1 text-[11px] text-ink-600">Empty</div>}
            </div>
          );
        })}
        {project.endpoints.length === 0 && <div className="px-4 py-6 text-center text-xs text-ink-500">No endpoints yet.</div>}
      </div>
    </aside>
  );
}
