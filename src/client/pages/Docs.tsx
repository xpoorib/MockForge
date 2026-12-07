import { useEffect, useMemo, useState } from 'react';
import { api, downloadText } from '../api.js';
import { useAppState } from '../state.js';
import { navigate } from '../router.js';
import type { Project } from '../../shared/schema.js';
import { buildDocModel, docsToMarkdown, type DocEndpoint } from '../../shared/docs.js';
import { buildRequestSpec, generateSnippet } from '../../shared/codegen.js';
import { validateProject } from '../../shared/validation.js';
import { ensureProjectShape } from './builder/defaults.js';
import { Card, EmptyState, MethodBadge, copyText } from '../components/ui.js';
import { PageHeader, ProjectPicker } from './shared.js';
import { CodeEditor } from '../components/CodeEditor.js';

export function DocsPage({ projectId }: { projectId?: string }) {
  const { activeProjectId, toast, settings } = useAppState();
  const pid = projectId ?? activeProjectId ?? undefined;
  const [project, setProject] = useState<Project | null>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!pid) return setProject(null);
    api.projects
      .get(pid)
      .then((p) => {
        setProject(ensureProjectShape(p));
        setError(null);
      })
      .catch((e: Error) => setError(e.message));
  }, [pid]);

  const model = useMemo(() => (project ? buildDocModel(project) : null), [project]);
  const issues = useMemo(() => (project ? validateProject(project).filter((i) => i.level === 'error') : []), [project]);
  const baseUrl = `http://localhost:${settings?.mockPort ?? 4010}`;

  if (!pid) {
    return (
      <div className="p-8">
        <EmptyState title="Choose a project" body="API documentation is generated from a project's endpoints." action={<button className="btn-primary" onClick={() => navigate('#/projects')}>Go to projects</button>} />
      </div>
    );
  }
  if (error) return <div className="p-8"><EmptyState title="Could not load project" body={error} /></div>;
  if (!project || !model) return <div className="p-8 text-sm text-ink-400">Loading…</div>;

  const endpointById = new Map(project.endpoints.map((e) => [e.id, e]));
  const totalEndpoints = model.groups.reduce((n, g) => n + g.endpoints.length, 0);
  const expandAll = (value: boolean) => {
    const next: Record<string, boolean> = {};
    for (const g of model.groups) for (const e of g.endpoints) next[e.id] = value;
    setOpen(next);
  };

  return (
    <div className="h-full overflow-auto p-6 scrollbar-thin">
      <PageHeader
        title={model.title}
        subtitle={model.description || `${totalEndpoints} endpoints documented`}
        actions={
          <>
            <ProjectPicker value={pid} onChange={(id) => navigate({ page: 'docs', projectId: id })} />
            <button className="btn-secondary text-xs" onClick={() => expandAll(true)}>Expand all</button>
            <button className="btn-secondary text-xs" onClick={() => expandAll(false)}>Collapse</button>
            <button
              className="btn-secondary text-xs"
              onClick={() => downloadText(`${slug(project.name)}.md`, docsToMarkdown(model), 'text/markdown')}
            >
              Download Markdown
            </button>
            <button
              className="btn-primary text-xs"
              onClick={async () => {
                try {
                  const res = await fetch(`/api/projects/${pid}/openapi`);
                  if (!res.ok) throw new Error('Export failed');
                  downloadText(`${slug(project.name)}.openapi.json`, await res.text());
                } catch (e) {
                  toast((e as Error).message, 'error');
                }
              }}
            >
              Download OpenAPI
            </button>
          </>
        }
      />

      {issues.length > 0 && (
        <div className="mb-4 rounded-md border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {issues.length} configuration error(s) — the mock may answer some requests unexpectedly. Open the endpoint's Validation tab to fix them.
        </div>
      )}

      <div className="mb-6 grid gap-4 md:grid-cols-3">
        <Card title="Base URL">
          <code className="font-mono text-sm text-sky-300">{baseUrl}</code>
          <p className="mt-1 text-xs text-ink-500">Start the mock server to serve these routes.</p>
        </Card>
        <Card title="Authentication">
          {model.auth.enabled ? (
            <div className="text-sm text-ink-300">
              <div className="font-medium capitalize">{model.auth.scheme}</div>
              <div className="text-xs text-ink-500">{model.auth.scheme === 'bearer' ? 'Authorization: Bearer <token>' : model.auth.scheme === 'basic' ? 'Authorization: Basic <base64>' : `${model.auth.headerName} (${model.auth.scheme === 'apiKey' ? model.auth.location : 'header'})`}</div>
            </div>
          ) : (
            <div className="text-sm text-ink-400">Not enforced</div>
          )}
        </Card>
        <Card title="Endpoints">
          <div className="text-2xl font-semibold text-ink-50">{totalEndpoints}</div>
          <div className="text-xs text-ink-500">in {model.groups.length} group(s)</div>
        </Card>
      </div>

      {totalEndpoints === 0 && <EmptyState title="Nothing to document yet" body="Add endpoints in the Endpoints screen." />}

      {model.groups.map((g) => (
        <section key={g.name} className="mb-8">
          <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-ink-500">{g.name}</h2>
          <div className="space-y-2">
            {g.endpoints.map((d) => {
              const ep = endpointById.get(d.id);
              const isOpen = !!open[d.id];
              return (
                <div key={d.id} className="panel overflow-hidden">
                  <button className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-ink-800/60" onClick={() => setOpen((o) => ({ ...o, [d.id]: !o[d.id] }))} aria-expanded={isOpen}>
                    <MethodBadge method={d.method} />
                    <code className="font-mono text-sm text-ink-100">{d.path}</code>
                    <span className="flex-1 truncate text-sm text-ink-400">{d.name}</span>
                    {d.auth && <span className="rounded bg-violet-500/15 px-2 py-0.5 text-[11px] text-violet-300">auth</span>}
                    <span className="text-ink-500">{isOpen ? '▾' : '▸'}</span>
                  </button>
                  {isOpen && ep && <EndpointDoc endpointDoc={d} spec={buildRequestSpec(project, ep, baseUrl)} />}
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

function EndpointDoc({ endpointDoc: d, spec }: { endpointDoc: DocEndpoint; spec: ReturnType<typeof buildRequestSpec> }) {
  const params = [...d.pathParams, ...d.queryParams];
  return (
    <div className="space-y-4 border-t border-ink-700 px-4 py-4">
      {d.description && <p className="whitespace-pre-line text-sm text-ink-300">{d.description}</p>}
      {params.length > 0 && (
        <div>
          <div className="label">Parameters</div>
          <table className="w-full text-sm">
            <thead className="text-left text-[11px] uppercase text-ink-500">
              <tr>
                <th className="py-1 pr-3">Name</th>
                <th className="py-1 pr-3">In</th>
                <th className="py-1 pr-3">Type</th>
                <th className="py-1 pr-3">Required</th>
                <th className="py-1">Description</th>
              </tr>
            </thead>
            <tbody>
              {d.pathParams.map((p) => (
                <tr key={`p-${p.name}`} className="border-t border-ink-800">
                  <td className="py-1.5 pr-3 font-mono text-xs text-sky-300">{p.name}</td>
                  <td className="py-1.5 pr-3 text-xs text-ink-400">path</td>
                  <td className="py-1.5 pr-3 text-xs text-ink-400">{p.type}</td>
                  <td className="py-1.5 pr-3 text-xs text-amber-300">yes</td>
                  <td className="py-1.5 text-xs text-ink-400">{p.description}</td>
                </tr>
              ))}
              {d.queryParams.map((p) => (
                <tr key={`q-${p.name}`} className="border-t border-ink-800">
                  <td className="py-1.5 pr-3 font-mono text-xs text-sky-300">{p.name}</td>
                  <td className="py-1.5 pr-3 text-xs text-ink-400">query</td>
                  <td className="py-1.5 pr-3 text-xs text-ink-400">{p.type}</td>
                  <td className="py-1.5 pr-3 text-xs text-ink-400">{p.required ? 'yes' : 'no'}</td>
                  <td className="py-1.5 text-xs text-ink-400">{p.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {d.headers.length > 0 && (
        <div className="text-sm text-ink-400">
          <span className="label mr-2">Headers</span>
          {d.headers.map((h) => (
            <span key={h.name} className="mr-3 font-mono text-xs text-ink-300">
              {h.name}
              {h.required ? '*' : ''}
            </span>
          ))}
        </div>
      )}
      {d.requestExample && (
        <div>
          <div className="mb-1 flex items-center justify-between">
            <span className="label mb-0">Request body · {d.requestContentType}</span>
            <button className="btn-ghost text-xs" onClick={() => copyText(d.requestExample)}>Copy</button>
          </div>
          <div className="h-44">
            <CodeEditor value={d.requestExample} readOnly />
          </div>
        </div>
      )}
      <div>
        <div className="label">Responses</div>
        <div className="space-y-2">
          {d.responses.map((r, i) => (
            <div key={i} className="rounded-md border border-ink-700 bg-ink-850">
              <div className="flex items-center gap-2 px-3 py-2 text-sm">
                <span className={`font-mono font-semibold ${r.statusCode < 300 ? 'text-emerald-300' : r.statusCode < 500 ? 'text-amber-300' : 'text-rose-300'}`}>{r.statusCode}</span>
                <span className="text-ink-300">{r.name}</span>
                <span className="ml-auto text-[11px] text-ink-500">{r.kind}</span>
              </div>
              {r.example && (
                <div className="h-36 border-t border-ink-700">
                  <CodeEditor value={r.example} readOnly />
                </div>
              )}
            </div>
          ))}
          {d.responses.length === 0 && <div className="text-sm text-ink-500">No enabled scenarios.</div>}
        </div>
      </div>
      <div>
        <div className="label">Example request · cURL</div>
        <pre className="overflow-auto rounded-md bg-ink-900 p-3 font-mono text-xs text-ink-300 scrollbar-thin">{generateSnippet('curl', spec)}</pre>
      </div>
    </div>
  );
}

function slug(name: string): string {
  return name.replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'api';
}
