import { useEffect, useRef, useState } from 'react';
import { api, ApiError, downloadText, type ExampleInfo, type OpenApiImportResult, type ProjectSummary } from '../api.js';
import { useAppState } from '../state.js';
import { navigate } from '../router.js';
import { Modal, Field, EmptyState } from '../components/ui.js';
import { PageHeader } from './shared.js';
import type { ProjectFile } from '../../shared/schema.js';

const MAX_IMPORT_BYTES = 5 * 1024 * 1024;

export function Projects() {
  const { projects, refreshProjects, setActiveProjectId, toast } = useAppState();
  const [examples, setExamples] = useState<ExampleInfo[]>([]);
  const [modal, setModal] = useState<null | 'new' | 'openapi' | 'rename' | 'delete'>(null);
  const [target, setTarget] = useState<ProjectSummary | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api.examples().then(setExamples).catch(() => setExamples([]));
    const open = () => setModal('new');
    window.addEventListener('mockforge:new-project', open);
    return () => window.removeEventListener('mockforge:new-project', open);
  }, []);

  const openProject = (id: string) => {
    setActiveProjectId(id);
    navigate({ page: 'builder', projectId: id });
  };

  const duplicate = async (p: ProjectSummary) => {
    try {
      const copy = await api.projects.duplicate(p.id);
      await refreshProjects();
      toast(`Duplicated as "${copy.name}"`, 'success');
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  const exportProject = async (p: ProjectSummary) => {
    try {
      const res = await fetch(`/api/projects/${p.id}/export`);
      if (!res.ok) throw new Error('Export failed');
      downloadText(`${p.name.replace(/[^A-Za-z0-9_-]+/g, '-') || 'project'}.mockforge.json`, await res.text());
      toast('Project exported', 'success');
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  const importFile = async (file: File) => {
    if (file.size > MAX_IMPORT_BYTES) return toast('File is larger than 5 MB', 'error');
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as ProjectFile;
      const created = await api.projects.importFile(parsed);
      await refreshProjects();
      toast(`Imported "${created.name}"`, 'success');
      openProject(created.id);
    } catch (err) {
      toast(err instanceof SyntaxError ? 'File is not valid JSON' : (err as Error).message, 'error');
    }
  };

  return (
    <div className="h-full overflow-auto p-6 scrollbar-thin">
      <PageHeader
        title="Projects"
        subtitle="A project is a set of endpoints, scenarios, auth settings and saved tests. Export it to share or back it up."
        actions={
          <>
            <button className="btn-secondary" onClick={() => setModal('openapi')}>
              Import OpenAPI
            </button>
            <button className="btn-secondary" onClick={() => fileRef.current?.click()}>
              Import file
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              aria-label="Import project file"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void importFile(f);
                e.target.value = '';
              }}
            />
            <button className="btn-primary" onClick={() => setModal('new')}>
              + New project
            </button>
          </>
        }
      />

      {projects.length === 0 ? (
        <EmptyState
          title="Start with a project"
          body="Create one from scratch, import an OpenAPI 3.x document, or open one of the bundled examples below."
          action={<button className="btn-primary" onClick={() => setModal('new')}>+ New project</button>}
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {projects.map((p) => (
            <div key={p.id} className="panel flex flex-col p-4">
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-base font-semibold text-ink-50">{p.name}</div>
                  <div className="mt-0.5 line-clamp-2 min-h-[2.25rem] text-sm text-ink-400">{p.description || 'No description'}</div>
                </div>
              </div>
              <div className="mt-3 flex items-center gap-3 text-xs text-ink-500">
                <span className="rounded bg-ink-800 px-2 py-0.5 text-ink-300">{p.endpointCount} endpoints</span>
                <span>Updated {new Date(p.updatedAt).toLocaleString()}</span>
              </div>
              <div className="mt-4 flex flex-wrap gap-1.5">
                <button className="btn-primary px-3 py-1 text-xs" onClick={() => openProject(p.id)}>
                  Open
                </button>
                <button className="btn-secondary px-3 py-1 text-xs" onClick={() => navigate({ page: 'tester', projectId: p.id })}>
                  Test
                </button>
                <button className="btn-secondary px-3 py-1 text-xs" onClick={() => navigate({ page: 'mock', projectId: p.id })}>
                  Mock
                </button>
                <button className="btn-secondary px-3 py-1 text-xs" onClick={() => navigate({ page: 'docs', projectId: p.id })}>
                  Docs
                </button>
                <button className="btn-ghost px-2 py-1 text-xs" onClick={() => { setTarget(p); setModal('rename'); }}>
                  Rename
                </button>
                <button className="btn-ghost px-2 py-1 text-xs" onClick={() => void duplicate(p)}>
                  Duplicate
                </button>
                <button className="btn-ghost px-2 py-1 text-xs" onClick={() => void exportProject(p)}>
                  Export
                </button>
                <button className="btn-ghost px-2 py-1 text-xs text-rose-400" onClick={() => { setTarget(p); setModal('delete'); }}>
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {examples.length > 0 && (
        <div className="mt-8">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-ink-500">Bundled examples</h2>
          <div className="grid gap-4 md:grid-cols-2">
            {examples.map((ex) => (
              <div key={ex.id} className="panel flex items-center gap-4 p-4">
                <div className="min-w-0 flex-1">
                  <div className="font-medium text-ink-100">{ex.name}</div>
                  <div className="text-sm text-ink-400">{ex.description}</div>
                  <div className="mt-1 text-xs text-ink-500">{ex.endpointCount} endpoints</div>
                </div>
                <button
                  className="btn-secondary text-xs"
                  onClick={async () => {
                    try {
                      const p = await api.projects.create(ex.name, `example:${ex.id}`);
                      await refreshProjects();
                      toast(`Created "${p.name}" from example`, 'success');
                      openProject(p.id);
                    } catch (err) {
                      toast((err as Error).message, 'error');
                    }
                  }}
                >
                  Use example
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <NewProjectModal open={modal === 'new'} examples={examples} onClose={() => setModal(null)} onCreated={(id) => { setModal(null); openProject(id); }} />
      <OpenApiModal open={modal === 'openapi'} onClose={() => setModal(null)} onImported={(id) => { setModal(null); openProject(id); }} />
      <RenameModal open={modal === 'rename'} project={target} onClose={() => setModal(null)} />
      <DeleteModal open={modal === 'delete'} project={target} onClose={() => setModal(null)} />
    </div>
  );
}

function NewProjectModal({ open, examples, onClose, onCreated }: { open: boolean; examples: ExampleInfo[]; onClose: () => void; onCreated: (id: string) => void }) {
  const { refreshProjects, toast } = useAppState();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [template, setTemplate] = useState('blank');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setName('');
      setDescription('');
      setTemplate('blank');
      setError(null);
    }
  }, [open]);

  const submit = async () => {
    if (!name.trim()) return setError('Give your project a name');
    setBusy(true);
    try {
      const p = await api.projects.create(name.trim(), template, description.trim() || undefined);
      await refreshProjects();
      toast(`Created "${p.name}"`, 'success');
      onCreated(p.id);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      title="New project"
      onClose={onClose}
      footer={
        <>
          <button className="btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn-primary" onClick={() => void submit()} disabled={busy}>
            Create project
          </button>
        </>
      }
    >
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <Field label="Name">
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Billing API" maxLength={120} autoFocus />
        </Field>
        <Field label="Description">
          <textarea className="input min-h-[70px]" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What does this API simulate?" />
        </Field>
        <Field label="Starting point">
          <select className="select" value={template} onChange={(e) => setTemplate(e.target.value)}>
            <option value="blank">Blank project</option>
            {examples.map((ex) => (
              <option key={ex.id} value={`example:${ex.id}`}>
                Copy of example: {ex.name}
              </option>
            ))}
          </select>
        </Field>
        {error && <div className="rounded border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-200">{error}</div>}
      </form>
    </Modal>
  );
}

function OpenApiModal({ open, onClose, onImported }: { open: boolean; onClose: () => void; onImported: (id: string) => void }) {
  const { refreshProjects, toast } = useAppState();
  const [content, setContent] = useState('');
  const [fileName, setFileName] = useState('');
  const [name, setName] = useState('');
  const [preview, setPreview] = useState<OpenApiImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setContent('');
      setFileName('');
      setName('');
      setPreview(null);
      setError(null);
    }
  }, [open]);

  const load = async (file: File) => {
    if (file.size > MAX_IMPORT_BYTES) return setError('The specification is larger than 5 MB');
    setFileName(file.name);
    setContent(await file.text());
    setPreview(null);
    setError(null);
  };

  const run = async (save: boolean) => {
    if (!content.trim()) return setError('Choose an OpenAPI file or paste its contents');
    setBusy(true);
    setError(null);
    try {
      const res = await api.openapi.import(content, { name: name.trim() || undefined, save });
      if (save) {
        await refreshProjects();
        toast(`Imported ${res.stats.endpoints} endpoints`, 'success');
        onImported(res.project.id);
      } else {
        setPreview(res);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      title="Import OpenAPI 3.x"
      width="max-w-2xl"
      onClose={onClose}
      footer={
        <>
          <button className="btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn-secondary" disabled={busy} onClick={() => void run(false)}>
            Preview
          </button>
          <button className="btn-primary" disabled={busy} onClick={() => void run(true)}>
            Import as project
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <button className="btn-secondary" onClick={() => fileRef.current?.click()}>
            Choose file (.json / .yaml)
          </button>
          <span className="text-sm text-ink-400">{fileName || 'or paste the document below'}</span>
          <input ref={fileRef} type="file" accept=".json,.yaml,.yml,application/json,text/yaml" className="hidden" aria-label="OpenAPI file" onChange={(e) => e.target.files?.[0] && void load(e.target.files[0])} />
        </div>
        <Field label="Project name (optional)">
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Taken from info.title" />
        </Field>
        <Field label="Specification">
          <textarea className="input min-h-[160px] font-mono text-xs" value={content} onChange={(e) => { setContent(e.target.value); setPreview(null); }} placeholder='{"openapi": "3.0.3", "info": {...}, "paths": {...}}' spellCheck={false} />
        </Field>
        {error && <div className="rounded border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-200">{error}</div>}
        {preview && (
          <div className="rounded-md border border-ink-700 bg-ink-850 p-3 text-sm">
            <div className="font-medium text-ink-100">Preview: {preview.project.name}</div>
            <div className="mt-1 text-ink-400">
              {preview.stats.endpoints} endpoints · {preview.stats.scenarios} scenarios · {preview.stats.folders} folders
            </div>
            {preview.warnings.length > 0 && (
              <ul className="mt-2 list-disc space-y-0.5 pl-5 text-xs text-amber-300">
                {preview.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}

function RenameModal({ open, project, onClose }: { open: boolean; project: ProjectSummary | null; onClose: () => void }) {
  const { refreshProjects, toast } = useAppState();
  const [name, setName] = useState('');
  useEffect(() => {
    if (open && project) setName(project.name);
  }, [open, project]);
  const save = async () => {
    if (!project || !name.trim()) return;
    try {
      const full = await api.projects.get(project.id);
      await api.projects.save({ ...full, name: name.trim() });
      await refreshProjects();
      toast('Project renamed', 'success');
      onClose();
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };
  return (
    <Modal
      open={open}
      title="Rename project"
      onClose={onClose}
      footer={
        <>
          <button className="btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn-primary" onClick={() => void save()}>
            Save
          </button>
        </>
      }
    >
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <Field label="Name">
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoFocus />
        </Field>
      </form>
    </Modal>
  );
}

function DeleteModal({ open, project, onClose }: { open: boolean; project: ProjectSummary | null; onClose: () => void }) {
  const { refreshProjects, toast, activeProjectId, setActiveProjectId, refreshMock } = useAppState();
  const remove = async () => {
    if (!project) return;
    try {
      await api.projects.remove(project.id);
      if (activeProjectId === project.id) setActiveProjectId(null);
      await refreshProjects();
      await refreshMock();
      toast(`Deleted "${project.name}"`, 'success');
      onClose();
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };
  return (
    <Modal
      open={open}
      title="Delete project?"
      onClose={onClose}
      footer={
        <>
          <button className="btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn-danger" onClick={() => void remove()}>
            Delete permanently
          </button>
        </>
      }
    >
      <p className="text-sm text-ink-300">
        <strong className="text-ink-100">{project?.name}</strong> and all of its endpoints, scenarios and saved tests will be removed. Export it first if you may need it again.
      </p>
    </Modal>
  );
}
