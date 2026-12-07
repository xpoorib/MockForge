import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, type ExampleInfo } from '../../api.js';
import { useAppState } from '../../state.js';
import { navigate } from '../../router.js';
import type { Endpoint, Project } from '../../../shared/schema.js';
import { validateProject } from '../../../shared/validation.js';
import { EmptyState, Kbd, Modal, Field, MethodBadge, Spinner } from '../../components/ui.js';
import { SplitPane } from '../../components/SplitPane.js';
import { ProjectPicker } from '../shared.js';
import { EndpointList } from './EndpointList.js';
import { EndpointEditor } from './EndpointEditor.js';
import { ProjectSettings } from './ProjectSettings.js';
import { ensureProjectShape, makeEndpoint, stableJson } from './defaults.js';
import { HTTP_METHODS, type HttpMethod } from '../../../shared/schema.js';
import { buildRequestSpec } from '../../../shared/codegen.js';

type Tab = 'endpoint' | 'project';

export function BuilderPage({ projectId, endpointId }: { projectId?: string; endpointId?: string }) {
  const { activeProjectId, setActiveProjectId, toast, refreshProjects, settings } = useAppState();
  const pid = projectId ?? activeProjectId ?? undefined;
  const [saved, setSaved] = useState<Project | null>(null);
  const [draft, setDraft] = useState<Project | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState<Tab>('endpoint');
  const [newOpen, setNewOpen] = useState(false);
  const [sidebarFilter, setSidebarFilter] = useState('');
  const [examples, setExamples] = useState<ExampleInfo[]>([]);

  const dirty = stableJson(draft) !== stableJson(saved);

  // Load the project whenever the route's project changes.
  useEffect(() => {
    if (!pid) {
      setDraft(null);
      setSaved(null);
      return;
    }
    let cancelled = false;
    setLoadError(null);
    api.projects
      .get(pid)
      .then((p) => {
        if (cancelled) return;
        const shaped = ensureProjectShape(p);
        setSaved(shaped);
        setDraft(shaped);
        setActiveProjectId(pid);
      })
      .catch((err: Error) => !cancelled && setLoadError(err.message));
    return () => {
      cancelled = true;
    };
  }, [pid, setActiveProjectId]);

  useEffect(() => {
    api.examples().then(setExamples).catch(() => undefined);
  }, []);

  const save = useCallback(async () => {
    if (!draft || saving) return;
    setSaving(true);
    try {
      const res = await api.projects.save(draft);
      setSaved(ensureProjectShape(res));
      await refreshProjects();
      toast('Project saved', 'success');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  }, [draft, saving, refreshProjects, toast]);

  // Ctrl/Cmd+S from anywhere on this screen.
  useEffect(() => {
    const onSave = () => void save();
    window.addEventListener('mockforge:save', onSave);
    return () => window.removeEventListener('mockforge:save', onSave);
  }, [save]);

  // Warn before closing the tab with unsaved changes.
  useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);

  const selectedId = endpointId && draft?.endpoints.some((e) => e.id === endpointId) ? endpointId : draft?.endpoints[0]?.id;
  const selected = draft?.endpoints.find((e) => e.id === selectedId) ?? null;

  const selectEndpoint = (id: string) => {
    if (!pid) return;
    setTab('endpoint');
    navigate({ page: 'builder', projectId: pid, endpointId: id });
  };

  const updateProject = useCallback((fn: (p: Project) => Project) => setDraft((d) => (d ? fn(d) : d)), []);

  const updateEndpoint = useCallback(
    (id: string, next: Endpoint) => updateProject((p) => ({ ...p, endpoints: p.endpoints.map((e) => (e.id === id ? next : e)) })),
    [updateProject],
  );

  const createEndpoint = (opts: { folderId: string | null; method: HttpMethod; path: string; name: string }) => {
    if (!draft) return;
    const ep = makeEndpoint({ folderId: opts.folderId, method: opts.method, path: opts.path.startsWith('/') ? opts.path : `/${opts.path}`, name: opts.name || undefined });
    setDraft({ ...draft, endpoints: [...draft.endpoints, ep] });
    setNewOpen(false);
    setTab('endpoint');
    if (pid) navigate({ page: 'builder', projectId: pid, endpointId: ep.id });
    toast('Endpoint created — remember to save', 'info');
  };

  const duplicateEndpoint = (ep: Endpoint) => {
    if (!draft) return;
    const copy = JSON.parse(JSON.stringify(ep)) as Endpoint;
    copy.id = makeEndpoint().id;
    copy.name = `${ep.name} (copy)`;
    copy.scenarios = copy.scenarios.map((s) => ({ ...s, id: makeEndpoint().id }));
    copy.activeScenarioId = copy.scenarios[0]?.id ?? null;
    setDraft({ ...draft, endpoints: [...draft.endpoints, copy] });
    selectEndpoint(copy.id);
  };

  const deleteEndpoint = (ep: Endpoint) => {
    if (!draft || !window.confirm(`Delete endpoint "${ep.name}"? This cannot be undone until you reload without saving.`)) return;
    const idx = draft.endpoints.findIndex((e) => e.id === ep.id);
    const rest = draft.endpoints.filter((e) => e.id !== ep.id);
    setDraft({ ...draft, endpoints: rest });
    const next = rest[Math.min(idx, rest.length - 1)];
    if (next && pid) navigate({ page: 'builder', projectId: pid, endpointId: next.id });
  };

  useEffect(() => {
    const onNew = () => setNewOpen(true);
    window.addEventListener('mockforge:new-endpoint', onNew);
    return () => window.removeEventListener('mockforge:new-endpoint', onNew);
  }, []);

  const issues = useMemo(() => (draft ? validateProject(draft) : []), [draft]);
  const issueCount = issues.filter((i) => i.level === 'error').length;

  const spec = useMemo(() => {
    if (!draft || !selected) return null;
    return buildRequestSpec(draft, selected, settings ? `http://localhost:${settings.mockPort}` : 'http://localhost:4010');
  }, [draft, selected, settings]);

  if (!pid) {
    return (
      <div className="p-8">
        <EmptyState
          title="No project selected"
          body="Pick a project to start designing endpoints, or create one."
          action={
            <div className="flex gap-2">
              <button className="btn-primary" onClick={() => navigate('#/projects')}>
                Choose a project
              </button>
            </div>
          }
        />
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="p-8">
        <EmptyState title="Could not open project" body={loadError} action={<button className="btn-secondary" onClick={() => navigate('#/projects')}>Back to projects</button>} />
      </div>
    );
  }

  if (!draft) {
    return (
      <div className="flex h-full items-center justify-center gap-2 text-sm text-ink-400">
        <Spinner /> Loading project…
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Project toolbar */}
      <div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-ink-700 bg-ink-900 px-4 py-2">
        <ProjectPicker value={pid} onChange={(id) => { setActiveProjectId(id); navigate({ page: 'builder', projectId: id }); }} className="max-w-[220px]" />
        <div className="flex rounded-md border border-ink-700 p-0.5">
          <button className={`rounded px-3 py-1 text-xs ${tab === 'endpoint' ? 'bg-ink-700 text-ink-50' : 'text-ink-400 hover:text-ink-200'}`} onClick={() => setTab('endpoint')}>
            Endpoint
          </button>
          <button className={`rounded px-3 py-1 text-xs ${tab === 'project' ? 'bg-ink-700 text-ink-50' : 'text-ink-400 hover:text-ink-200'}`} onClick={() => setTab('project')}>
            Project settings
          </button>
        </div>
        <div className="flex-1" />
        <span className={`text-xs ${dirty ? 'text-amber-300' : 'text-ink-500'}`}>{dirty ? '● Unsaved changes' : 'All changes saved'}</span>
        {issueCount > 0 && <span className="rounded bg-rose-500/15 px-2 py-0.5 text-xs text-rose-300">{issueCount} error{issueCount > 1 ? 's' : ''}</span>}
        <button className="btn-secondary px-2.5 py-1 text-xs" onClick={() => navigate({ page: 'mock', projectId: pid })}>
          Mock server
        </button>
        <button className="btn-primary px-3 py-1 text-xs" onClick={() => void save()} disabled={!dirty || saving}>
          {saving ? 'Saving…' : 'Save'} <Kbd>Ctrl S</Kbd>
        </button>
      </div>

      <div className="min-h-0 flex-1">
        <SplitPane direction="horizontal" initial={272} min={200} max={480} storageKey="builder-sidebar">
          <EndpointList
            project={draft}
            selectedId={selectedId}
            filter={sidebarFilter}
            onFilter={setSidebarFilter}
            onSelect={selectEndpoint}
            onNew={() => setNewOpen(true)}
            onDuplicate={duplicateEndpoint}
            onDelete={deleteEndpoint}
            onFoldersChange={(folders) => updateProject((p) => ({ ...p, folders }))}
            onMove={(epId, folderId) => updateEndpoint(epId, { ...(draft.endpoints.find((e) => e.id === epId) as Endpoint), folderId })}
          />
          <div className="flex h-full min-h-0 min-w-0 flex-col bg-ink-950">
            {tab === 'project' ? (
              <ProjectSettings project={draft} examples={examples} onChange={updateProject} />
            ) : selected ? (
              <EndpointEditor
                key={selected.id}
                project={draft}
                endpoint={selected}
                spec={spec}
                issues={issues.filter((i) => i.endpointId === selected.id)}
                onChange={(next) => updateEndpoint(selected.id, next)}
                onSave={() => void save()}
                onSend={() => navigate({ page: 'tester', projectId: pid })}
                onAddTemplate={(tpl) => updateProject((p) => ({ ...p, templates: [...p.templates, tpl] }))}
              />
            ) : (
              <EmptyState
                title="This project has no endpoints"
                body="Create an endpoint manually, or import an OpenAPI document to generate them."
                action={
                  <div className="flex gap-2">
                    <button className="btn-primary" onClick={() => setNewOpen(true)}>
                      + New endpoint
                    </button>
                    <button className="btn-secondary" onClick={() => navigate('#/projects')}>
                      Import OpenAPI
                    </button>
                  </div>
                }
              />
            )}
          </div>
        </SplitPane>
      </div>

      <NewEndpointModal open={newOpen} project={draft} onClose={() => setNewOpen(false)} onCreate={createEndpoint} />
    </div>
  );
}

function NewEndpointModal({
  open,
  project,
  onClose,
  onCreate,
}: {
  open: boolean;
  project: Project;
  onClose: () => void;
  onCreate: (o: { folderId: string | null; method: HttpMethod; path: string; name: string }) => void;
}) {
  const [method, setMethod] = useState<HttpMethod>('GET');
  const [path, setPath] = useState('/resources/:id');
  const [name, setName] = useState('');
  const [folderId, setFolderId] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (open) {
      setMethod('GET');
      setPath('/resources/:id');
      setName('');
      setFolderId('');
      setError(null);
    }
  }, [open]);

  const submit = () => {
    if (!path.trim().startsWith('/')) return setError('Path must start with /');
    if (/[?#\s]/.test(path)) return setError('Path must not contain spaces, ? or #');
    const key = `${method} ${path.replace(/:[^/]+/g, ':x').replace(/\/$/, '')}`;
    const clash = project.endpoints.find((e) => `${e.method} ${e.path.replace(/:[^/]+/g, ':x').replace(/\/$/, '')}` === key);
    if (clash) return setError(`Route ${method} ${path} already exists as "${clash.name}"`);
    onCreate({ folderId: folderId || null, method, path: path.trim(), name: name.trim() });
  };

  return (
    <Modal
      open={open}
      title="New endpoint"
      onClose={onClose}
      footer={
        <>
          <button className="btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn-primary" onClick={submit}>
            Create endpoint
          </button>
        </>
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="grid grid-cols-[120px_1fr] gap-3">
          <Field label="Method">
            <select className="select" value={method} onChange={(e) => setMethod(e.target.value as HttpMethod)}>
              {HTTP_METHODS.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </Field>
          <Field label="Path" hint="Use :name for path parameters, e.g. /users/:id">
            <input className="input font-mono" value={path} onChange={(e) => setPath(e.target.value)} autoFocus />
          </Field>
        </div>
        <Field label="Name">
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Get user by id" maxLength={120} />
        </Field>
        <Field label="Folder">
          <select className="select" value={folderId} onChange={(e) => setFolderId(e.target.value)}>
            <option value="">Ungrouped</option>
            {project.folders.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </Field>
        <div className="flex items-center gap-2 text-sm text-ink-400">
          <MethodBadge method={method} /> <span className="font-mono">{path || '/'}</span>
        </div>
        {error && <div className="rounded border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-200">{error}</div>}
      </form>
    </Modal>
  );
}
