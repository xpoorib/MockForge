import { useState } from 'react';
import type { Project, ProjectAuth, ResponseTemplate, Folder } from '../../../shared/schema.js';
import { AUTH_SCHEMES } from '../../../shared/schema.js';
import { uid } from '../../../shared/util.js';
import { CodeEditor, formatJson, isValidJson } from '../../components/CodeEditor.js';
import { Card, Field, Toggle } from '../../components/ui.js';
import type { ExampleInfo } from '../../api.js';
import { useAppState } from '../../state.js';
import { validateProject } from '../../../shared/validation.js';

interface Props {
  project: Project;
  examples: ExampleInfo[];
  onChange: (fn: (p: Project) => Project) => void;
}

const SCHEME_LABELS: Record<ProjectAuth['scheme'], string> = {
  bearer: 'Bearer token (Authorization: Bearer …)',
  apiKey: 'API key (header or query)',
  basic: 'Basic (Authorization: Basic …)',
  customHeader: 'Custom header',
};

export function ProjectSettings({ project, onChange }: Props) {
  const { toast } = useAppState();
  const set = (patch: Partial<Project>) => onChange((p) => ({ ...p, ...patch }));
  const setAuth = (patch: Partial<ProjectAuth>) => onChange((p) => ({ ...p, auth: { ...p.auth, ...patch } }));
  const [editingTpl, setEditingTpl] = useState<ResponseTemplate | null>(null);
  const issues = validateProject(project).filter((i) => !i.endpointId);

  return (
    <div className="h-full overflow-auto p-4 scrollbar-thin">
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Project">
          <div className="space-y-3">
            <Field label="Name">
              <input className="input" value={project.name} maxLength={120} onChange={(e) => set({ name: e.target.value })} />
            </Field>
            <Field label="Description">
              <textarea className="input min-h-[70px]" value={project.description} onChange={(e) => set({ description: e.target.value })} />
            </Field>
            <Field label="Random seed (optional)" hint="Set a number to make generated data and random scenario picks reproducible. Leave empty for fresh randomness.">
              <div className="flex gap-2">
                <input
                  type="number"
                  min={0}
                  className="input"
                  value={project.seed ?? ''}
                  placeholder="none"
                  onChange={(e) => set({ seed: e.target.value === '' ? null : Math.max(0, Math.round(Number(e.target.value))) })}
                />
                <button className="btn-ghost text-xs" onClick={() => set({ seed: Math.floor(Math.random() * 1_000_000) })}>
                  Random
                </button>
              </div>
            </Field>
            {issues.length > 0 && (
              <ul className="space-y-1 text-xs">
                {issues.map((i, idx) => (
                  <li key={idx} className={i.level === 'error' ? 'text-rose-300' : 'text-amber-300'}>
                    {i.message}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Card>

        <Card title="Folders">
          <FolderEditor folders={project.folders} onChange={(folders: Folder[]) => set({ folders })} />
        </Card>

        <Card
          title="Authentication simulation"
          className="xl:col-span-2"
          actions={<Toggle checked={project.auth.enabled} onChange={(v) => setAuth({ enabled: v })} label={project.auth.enabled ? 'On' : 'Off'} />}
        >
          <div className="grid gap-4 xl:grid-cols-2">
            <div className="space-y-3">
              <Field label="Scheme">
                <select className="select" value={project.auth.scheme} onChange={(e) => setAuth({ scheme: e.target.value as ProjectAuth['scheme'] })} disabled={!project.auth.enabled}>
                  {AUTH_SCHEMES.map((s) => (
                    <option key={s} value={s}>
                      {SCHEME_LABELS[s]}
                    </option>
                  ))}
                </select>
              </Field>
              {(project.auth.scheme === 'apiKey' || project.auth.scheme === 'customHeader') && (
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Header / parameter name">
                    <input className="input font-mono text-xs" value={project.auth.headerName} onChange={(e) => setAuth({ headerName: e.target.value })} disabled={!project.auth.enabled} />
                  </Field>
                  {project.auth.scheme === 'apiKey' && (
                    <Field label="Location">
                      <select className="select" value={project.auth.apiKeyLocation} onChange={(e) => setAuth({ apiKeyLocation: e.target.value as 'header' | 'query' })} disabled={!project.auth.enabled}>
                        <option value="header">Header</option>
                        <option value="query">Query string</option>
                      </select>
                    </Field>
                  )}
                </div>
              )}
              <p className="text-xs text-ink-500">
                Endpoints marked “Require authentication” reject missing credentials with 401, and credentials listed under “invalid” with 403. Everything else is 401.
              </p>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <Field label="Valid test credentials" hint={project.auth.scheme === 'basic' ? 'One per line as user:password' : 'One per line'}>
                <textarea
                  className="input min-h-[110px] font-mono text-xs"
                  value={project.auth.validCredentials.join('\n')}
                  onChange={(e) => setAuth({ validCredentials: splitLines(e.target.value) })}
                  placeholder={project.auth.scheme === 'basic' ? 'alice:s3cret' : 'my-test-token'}
                  spellCheck={false}
                />
              </Field>
              <Field label="Invalid (revoked) credentials" hint="Rejected with 403">
                <textarea className="input min-h-[110px] font-mono text-xs" value={project.auth.invalidCredentials.join('\n')} onChange={(e) => setAuth({ invalidCredentials: splitLines(e.target.value) })} spellCheck={false} />
              </Field>
            </div>
          </div>
        </Card>

        <Card title={`Response templates (${project.templates.length})`} className="xl:col-span-2" actions={
          <button
            className="btn-secondary text-xs"
            onClick={() => {
              const tpl = { id: uid('tpl'), name: `Template ${project.templates.length + 1}`, content: '{\n  "id": "{{uuid}}"\n}' };
              set({ templates: [...project.templates, tpl] });
              setEditingTpl(tpl);
            }}
          >
            + Template
          </button>
        }>
          {project.templates.length === 0 && <p className="text-sm text-ink-500">Reusable response bodies. Save any scenario body as a template from the Responses tab.</p>}
          <div className="grid gap-3 xl:grid-cols-2">
            {project.templates.map((t) => (
              <div key={t.id} className="rounded-md border border-ink-700 bg-ink-850 p-3">
                <div className="flex items-center gap-2">
                  <input
                    className="input text-sm"
                    value={t.name}
                    onChange={(e) => set({ templates: project.templates.map((x) => (x.id === t.id ? { ...x, name: e.target.value } : x)) })}
                    aria-label="Template name"
                  />
                  <button className="btn-ghost text-xs text-rose-400" onClick={() => set({ templates: project.templates.filter((x) => x.id !== t.id) })}>
                    Delete
                  </button>
                </div>
                <pre className="mt-2 max-h-28 overflow-hidden whitespace-pre-wrap font-mono text-[11px] text-ink-400">{t.content.slice(0, 300)}</pre>
                <div className="mt-2 flex gap-2">
                  <button className="btn-ghost text-xs" onClick={() => setEditingTpl(t)}>
                    Edit body
                  </button>
                  <button
                    className="btn-ghost text-xs"
                    onClick={async () => {
                      await navigator.clipboard?.writeText(t.content);
                      toast('Template copied to clipboard', 'success');
                    }}
                  >
                    Copy
                  </button>
                </div>
              </div>
            ))}
          </div>
        </Card>

        {editingTpl && (
          <Card title={`Edit template: ${editingTpl.name}`} className="xl:col-span-2" actions={<button className="btn-ghost text-xs" onClick={() => setEditingTpl(null)}>Close</button>}>
            <div className="mb-2 flex gap-2">
              <button className="btn-ghost text-xs" disabled={!isValidJson(editingTpl.content)} onClick={() => updateTpl(editingTpl, formatJson(editingTpl.content))}>
                Format
              </button>
            </div>
            <div className="h-64">
              <CodeEditor
                value={editingTpl.content}
                onChange={(v) => {
                  const next = { ...editingTpl, content: v };
                  setEditingTpl(next);
                  set({ templates: project.templates.map((x) => (x.id === next.id ? next : x)) });
                }}
              />
            </div>
          </Card>
        )}
      </div>
    </div>
  );

  function updateTpl(tpl: ResponseTemplate, content: string) {
    const next = { ...tpl, content };
    setEditingTpl(next);
    set({ templates: project.templates.map((x) => (x.id === tpl.id ? next : x)) });
  }
}

function splitLines(text: string): string[] {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 200);
}

function FolderEditor({ folders, onChange }: { folders: Folder[]; onChange: (f: Folder[]) => void }) {
  const [name, setName] = useState('');
  return (
    <div className="space-y-2">
      {folders.length === 0 && <p className="text-sm text-ink-500">No folders. Endpoints without a folder appear under “Ungrouped”.</p>}
      {folders.map((f) => (
        <div key={f.id} className="flex items-center gap-2">
          <input className="input text-sm" value={f.name} onChange={(e) => onChange(folders.map((x) => (x.id === f.id ? { ...x, name: e.target.value } : x)))} aria-label="Folder name" />
          <button className="btn-ghost text-xs text-rose-400" onClick={() => onChange(folders.filter((x) => x.id !== f.id))}>
            Remove
          </button>
        </div>
      ))}
      <form
        className="flex gap-2 pt-1"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          onChange([...folders, { id: uid('fld'), name: name.trim().slice(0, 120) }]);
          setName('');
        }}
      >
        <input className="input text-sm" placeholder="New folder name" value={name} onChange={(e) => setName(e.target.value)} />
        <button className="btn-secondary text-xs" type="submit">
          Add
        </button>
      </form>
    </div>
  );
}
