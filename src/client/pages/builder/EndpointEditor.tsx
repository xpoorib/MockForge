import { useState } from 'react';
import type { Endpoint, HttpMethod, Project, ResponseTemplate, Scenario } from '../../../shared/schema.js';
import { HTTP_METHODS } from '../../../shared/schema.js';
import type { ValidationIssue } from '../../../shared/validation.js';
import { pathParamNames, normalizePath } from '../../../shared/validation.js';
import { inferSchema } from '../../../shared/examples.js';
import { uid } from '../../../shared/util.js';
import type { RequestSpec } from '../../../shared/codegen.js';
import { CodeEditor, formatJson, isValidJson } from '../../components/CodeEditor.js';
import { KeyValueTable } from '../../components/KeyValueTable.js';
import { ParamTable } from '../../components/ParamTable.js';
import { SnippetPanel } from '../../components/SnippetPanel.js';
import { Card, Field, Kbd, MethodBadge, Toggle } from '../../components/ui.js';
import { makeScenario, type PresetKey } from './defaults.js';
import { ScenarioEditor } from './ScenarioEditor.js';

type Section = 'request' | 'responses' | 'behavior' | 'schema' | 'code' | 'validation';

const SECTIONS: { id: Section; label: string }[] = [
  { id: 'request', label: 'Request' },
  { id: 'responses', label: 'Responses' },
  { id: 'behavior', label: 'Behavior & network' },
  { id: 'schema', label: 'Schema' },
  { id: 'code', label: 'Code' },
  { id: 'validation', label: 'Validation' },
];

interface Props {
  project: Project;
  endpoint: Endpoint;
  spec: RequestSpec | null;
  issues: ValidationIssue[];
  onChange: (next: Endpoint) => void;
  onSave: () => void;
  onSend: () => void;
  onAddTemplate: (tpl: ResponseTemplate) => void;
}

export function EndpointEditor({ project, endpoint: ep, spec, issues, onChange, onSave, onSend, onAddTemplate }: Props) {
  const [section, setSection] = useState<Section>('responses');
  const [selectedScenarioId, setSelectedScenarioId] = useState<string | null>(ep.activeScenarioId ?? ep.scenarios[0]?.id ?? null);
  const errors = issues.filter((i) => i.level === 'error').length;
  const set = (patch: Partial<Endpoint>) => onChange({ ...ep, ...patch });

  const syncPathParams = () => {
    const names = pathParamNames(ep.path);
    const existing = new Set(ep.pathParams.map((p) => p.name));
    const added = names.filter((n) => !existing.has(n)).map((name) => ({ id: uid('prm'), name, type: 'string' as const, required: true, example: '', description: '' }));
    set({ pathParams: [...ep.pathParams.filter((p) => names.includes(p.name)).map((p) => ({ ...p, required: true })), ...added] });
  };

  const selectedScenario = ep.scenarios.find((s) => s.id === selectedScenarioId) ?? null;
  const updateScenario = (id: string, next: Scenario) => set({ scenarios: ep.scenarios.map((s) => (s.id === id ? next : s)) });

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="shrink-0 space-y-3 border-b border-ink-700 bg-ink-900 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            className="select w-28 font-mono text-xs font-semibold"
            value={ep.method}
            onChange={(e) => set({ method: e.target.value as HttpMethod })}
            aria-label="HTTP method"
          >
            {HTTP_METHODS.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
          <input
            className="input min-w-[200px] flex-[2] font-mono"
            value={ep.path}
            onChange={(e) => set({ path: e.target.value })}
            onBlur={() => set({ path: normalizePath(ep.path) })}
            aria-label="URL path"
            placeholder="/resource/:id"
          />
          <button className="btn-secondary text-xs" title="Create path parameters for every :name segment" onClick={syncPathParams}>
            Sync path params
          </button>
          <button className="btn-secondary text-xs" onClick={onSend} title="Open the Request Tester">
            Test →
          </button>
          <button className="btn-primary text-xs" onClick={onSave}>
            Save <Kbd>Ctrl S</Kbd>
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input className="input max-w-md flex-1" value={ep.name} onChange={(e) => set({ name: e.target.value })} aria-label="Endpoint name" maxLength={120} />
          <MethodBadge method={ep.method} />
          <span className="font-mono text-xs text-ink-500">{ep.path}</span>
          {errors > 0 && <span className="rounded bg-rose-500/15 px-2 py-0.5 text-xs text-rose-300">{errors} error(s)</span>}
        </div>
      </div>

      <div className="flex shrink-0 gap-1 overflow-x-auto border-b border-ink-700 px-3" role="tablist">
        {SECTIONS.map((s) => (
          <button key={s.id} role="tab" aria-selected={section === s.id} className={`tab ${section === s.id ? 'tab-active' : ''}`} onClick={() => setSection(s.id)}>
            {s.label}
            {s.id === 'validation' && issues.length > 0 && <span className="ml-1.5 rounded bg-ink-700 px-1.5 text-[10px] text-ink-300">{issues.length}</span>}
          </button>
        ))}
      </div>

      <div className="min-h-0 flex-1 overflow-auto p-4 scrollbar-thin">
        {section === 'request' && (
          <div className="grid gap-4 xl:grid-cols-2">
            <Card title="Description" className="xl:col-span-2">
              <textarea className="input min-h-[60px]" value={ep.description} onChange={(e) => set({ description: e.target.value })} placeholder="Explain what this endpoint does — shown in API docs." />
            </Card>
            <Card title="Path parameters">
              <ParamTable rows={ep.pathParams} onChange={(pathParams) => set({ pathParams })} fixedRequired emptyText="No path parameters. Use :name in the path and click “Sync path params”." />
            </Card>
            <Card title="Query parameters">
              <ParamTable rows={ep.queryParams} onChange={(queryParams) => set({ queryParams })} emptyText="No query parameters." />
              <p className="mt-2 text-xs text-ink-500">Required query parameters that are missing trigger the validation scenario (or a 400 response).</p>
            </Card>
            <Card title="Request headers">
              <KeyValueTable rows={ep.requestHeaders} onChange={(requestHeaders) => set({ requestHeaders })} namePlaceholder="X-Request-Id" emptyText="No required headers." />
            </Card>
            <Card title="Authentication">
              <Toggle checked={ep.authRequired} onChange={(v) => set({ authRequired: v })} label="Require authentication for this endpoint" disabled={false} />
              <p className="mt-2 text-xs text-ink-500">
                {project.auth.enabled
                  ? `Uses the project scheme: ${project.auth.scheme}. Configure credentials in Project settings.`
                  : 'Project authentication is disabled. Enable it in Project settings to enforce this.'}
              </p>
            </Card>
            <Card title="Request body" className="xl:col-span-2" actions={
              <div className="flex items-center gap-2">
                <input className="input w-44 text-xs" value={ep.requestBody.contentType} onChange={(e) => set({ requestBody: { ...ep.requestBody, contentType: e.target.value } })} aria-label="Request content type" />
                <button className="btn-ghost text-xs" onClick={() => set({ requestBody: { ...ep.requestBody, example: formatJson(ep.requestBody.example) } })}>
                  Format
                </button>
              </div>
            }>
              <div className="h-56">
                <CodeEditor value={ep.requestBody.example} onChange={(v) => set({ requestBody: { ...ep.requestBody, example: v } })} placeholder="Example request body (JSON)" onSave={onSave} />
              </div>
              <p className="mt-2 text-xs text-ink-500">The example is used for documentation and code samples. Validation rules live in the Schema tab.</p>
            </Card>
          </div>
        )}

        {section === 'responses' && (
          <div className="grid min-h-[560px] gap-4 xl:grid-cols-[260px_minmax(0,1fr)]">
            <Card
              title="Scenarios"
              className="flex flex-col"
              actions={
                <ScenarioAdder
                  onAdd={(key) => {
                    const sc = makeScenario(key);
                    set({ scenarios: [...ep.scenarios, sc], activeScenarioId: ep.activeScenarioId ?? sc.id });
                    setSelectedScenarioId(sc.id);
                  }}
                />
              }
            >
              <div className="mb-3 space-y-2 text-xs">
                <div className="flex items-center gap-2">
                  <span className="label mb-0">Selection</span>
                  <select className="select py-1 text-xs" value={ep.selectionMode} onChange={(e) => set({ selectionMode: e.target.value as Endpoint['selectionMode'] })} aria-label="Selection mode">
                    <option value="deterministic">Deterministic (default)</option>
                    <option value="random">Random (weighted)</option>
                  </select>
                </div>
                <p className="text-ink-500">
                  {ep.selectionMode === 'deterministic'
                    ? 'The ★ scenario answers unless a conditional match applies. Send X-MockForge-Scenario: <name> to force one.'
                    : 'Each request picks a scenario by weight. Weight 0 disables a scenario for random picks.'}
                </p>
              </div>
              <ul className="min-h-0 flex-1 space-y-1 overflow-auto scrollbar-thin">
                {ep.scenarios.length === 0 && <li className="text-xs text-ink-500">No scenarios. Add one above.</li>}
                {ep.scenarios.map((s) => {
                  const isActive = ep.activeScenarioId === s.id;
                  return (
                    <li
                      key={s.id}
                      className={`cursor-pointer rounded-md border px-2.5 py-2 ${selectedScenarioId === s.id ? 'border-accent/60 bg-ink-800' : 'border-ink-700 hover:border-ink-500'} ${s.enabled ? '' : 'opacity-50'}`}
                      onClick={() => setSelectedScenarioId(s.id)}
                    >
                      <div className="flex items-center gap-2">
                        <button
                          className={`text-sm ${isActive ? 'text-amber-300' : 'text-ink-600 hover:text-amber-300'}`}
                          title={isActive ? 'Default scenario' : 'Make default'}
                          aria-label={isActive ? 'Default scenario' : 'Make default scenario'}
                          onClick={(e) => {
                            e.stopPropagation();
                            set({ activeScenarioId: s.id });
                          }}
                        >
                          ★
                        </button>
                        <span className="min-w-0 flex-1 truncate text-xs font-medium text-ink-100">{s.name}</span>
                        <span className="font-mono text-[11px] text-ink-400">{s.statusCode}</span>
                      </div>
                      <div className="mt-1 flex items-center gap-2 pl-5 text-[10px] text-ink-500">
                        <span>{s.kind}</span>
                        {ep.selectionMode === 'random' && <span>weight {s.weight}</span>}
                        {(Object.keys(s.match.query).length || Object.keys(s.match.headers).length || Object.keys(s.match.body).length) > 0 && <span className="text-violet-300">conditional</span>}
                        {!s.enabled && <span>disabled</span>}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </Card>

            <div className="min-w-0">
              {selectedScenario ? (
                <ScenarioEditor
                  key={selectedScenario.id}
                  scenario={selectedScenario}
                  endpoint={ep}
                  project={project}
                  onChange={(next) => updateScenario(selectedScenario.id, next)}
                  onDelete={() => {
                    if (!window.confirm(`Delete scenario "${selectedScenario.name}"?`)) return;
                    const rest = ep.scenarios.filter((s) => s.id !== selectedScenario.id);
                    set({ scenarios: rest, activeScenarioId: ep.activeScenarioId === selectedScenario.id ? rest[0]?.id ?? null : ep.activeScenarioId });
                    setSelectedScenarioId(rest[0]?.id ?? null);
                  }}
                  onSave={onSave}
                  templates={project.templates}
                  onAddTemplate={onAddTemplate}
                />
              ) : (
                <Card title="No scenario selected">
                  <p className="text-sm text-ink-400">Pick a scenario on the left, or add a preset such as “Not found (404)”.</p>
                </Card>
              )}
            </div>
          </div>
        )}

        {section === 'behavior' && <BehaviorPanel endpoint={ep} onChange={set} />}

        {section === 'schema' && (
          <div className="grid gap-4 xl:grid-cols-2">
            <Card
              title="Request body schema (JSON Schema)"
              actions={
                <button
                  className="btn-ghost text-xs"
                  onClick={() => {
                    if (!isValidJson(ep.requestBody.example)) return;
                    set({ requestBody: { ...ep.requestBody, schema: JSON.stringify(inferSchema(JSON.parse(ep.requestBody.example)), null, 2) } });
                  }}
                >
                  Infer from example
                </button>
              }
            >
              <div className="h-72">
                <CodeEditor value={ep.requestBody.schema} onChange={(v) => set({ requestBody: { ...ep.requestBody, schema: v } })} placeholder='{"type": "object", "required": ["name"]}' />
              </div>
              <p className="mt-2 text-xs text-ink-500">Incoming requests that fail this schema receive the Validation scenario (or a 400 with details).</p>
            </Card>
            <Card title="Response schema (JSON Schema)">
              <div className="h-72">
                <CodeEditor value={ep.responseSchema} onChange={(v) => set({ responseSchema: v })} placeholder='{"type": "object", "properties": {...}}' />
              </div>
              <p className="mt-2 text-xs text-ink-500">Success and custom response bodies are checked against this schema and mismatches are flagged in the editor.</p>
            </Card>
          </div>
        )}

        {section === 'code' && (
          <Card title="Generated client code" className="h-[calc(100vh-260px)] min-h-[420px]">
            <div className="h-[calc(100%-0px)] min-h-[360px]">
              <SnippetPanel spec={spec} />
            </div>
          </Card>
        )}

        {section === 'validation' && (
          <Card title="Configuration checks">
            {issues.length === 0 ? (
              <div className="text-sm text-emerald-300">✓ No problems found for this endpoint.</div>
            ) : (
              <ul className="space-y-2">
                {issues.map((i, idx) => (
                  <li key={idx} className={`flex items-start gap-2 rounded-md border px-3 py-2 text-sm ${i.level === 'error' ? 'border-rose-500/40 bg-rose-500/10 text-rose-200' : 'border-amber-500/40 bg-amber-500/10 text-amber-200'}`}>
                    <span className="font-semibold">{i.level === 'error' ? 'Error' : 'Warning'}</span>
                    <span>{i.message}</span>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-4 text-xs text-ink-500">Checks run live as you edit. Errors block nothing, but a mock with errors may return surprising responses.</p>
          </Card>
        )}
      </div>
    </div>
  );
}

function ScenarioAdder({ onAdd }: { onAdd: (key: PresetKey) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button className="btn-secondary px-2 py-1 text-xs" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        + Scenario
      </button>
      {open && (
        <div className="absolute right-0 z-20 mt-1 w-56 rounded-md border border-ink-600 bg-ink-850 p-1 shadow-xl">
          {(Object.keys(presetLabels()) as PresetKey[]).map((k) => (
            <button
              key={k}
              className="block w-full rounded px-2.5 py-1.5 text-left text-xs text-ink-200 hover:bg-ink-700"
              onClick={() => {
                onAdd(k);
                setOpen(false);
              }}
            >
              {presetLabels()[k]}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function presetLabels(): Record<PresetKey, string> {
  return {
    success: 'Successful response (200)',
    created: 'Created (201)',
    noContent: 'No content (204)',
    unauthorized: 'Unauthorized (401)',
    notFound: 'Not found (404)',
    validation: 'Validation failure (422)',
    serverError: 'Server error (500)',
    rateLimited: 'Rate limited (429)',
    custom: 'Custom response',
  };
}

function BehaviorPanel({ endpoint: ep, onChange }: { endpoint: Endpoint; onChange: (p: Partial<Endpoint>) => void }) {
  const net = ep.network;
  const setNet = (patch: Partial<Endpoint['network']>) => onChange({ network: { ...net, ...patch } });
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <Card title="Artificial latency">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Base delay (ms)">
            <input type="number" min={0} max={60000} className="input" value={net.delayMs} onChange={(e) => setNet({ delayMs: clampInt(e.target.value, 0, 60000) })} />
          </Field>
          <Field label="Jitter (ms)" hint="Random 0…jitter added per request">
            <input type="number" min={0} max={60000} className="input" value={net.jitterMs} onChange={(e) => setNet({ jitterMs: clampInt(e.target.value, 0, 60000) })} />
          </Field>
        </div>
        <p className="mt-3 text-xs text-ink-500">Scenario delays are added on top of this value.</p>
      </Card>

      <Card title="Failures & timeouts">
        <div className="grid grid-cols-2 gap-3">
          <Field label={`Failure rate: ${Math.round(net.failureRate * 100)}%`}>
            <input type="range" min={0} max={100} value={Math.round(net.failureRate * 100)} onChange={(e) => setNet({ failureRate: Number(e.target.value) / 100 })} className="w-full accent-sky-400" />
          </Field>
          <Field label="Failure mode">
            <select className="select" value={net.failureMode} onChange={(e) => setNet({ failureMode: e.target.value as 'reset' | 'timeout' })}>
              <option value="reset">Connection reset</option>
              <option value="timeout">Hang, then drop (timeout)</option>
            </select>
          </Field>
          <Field label="Timeout before drop (ms)">
            <input type="number" min={100} max={120000} className="input" value={net.timeoutMs} disabled={net.failureMode !== 'timeout'} onChange={(e) => setNet({ timeoutMs: clampInt(e.target.value, 100, 120000) })} />
          </Field>
        </div>
        <p className="mt-3 text-xs text-ink-500">Connection resets make the client see a network error. Timeouts hold the request open, then close it.</p>
      </Card>

      <Card title="Rate limiting" actions={<Toggle checked={!!net.rateLimit} onChange={(v) => setNet({ rateLimit: v ? { limit: 5, windowMs: 60000 } : null })} />}>
        {net.rateLimit ? (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Requests allowed">
              <input type="number" min={1} className="input" value={net.rateLimit.limit} onChange={(e) => setNet({ rateLimit: { ...net.rateLimit!, limit: clampInt(e.target.value, 1, 100000) } })} />
            </Field>
            <Field label="Per window (ms)">
              <input type="number" min={100} className="input" value={net.rateLimit.windowMs} onChange={(e) => setNet({ rateLimit: { ...net.rateLimit!, windowMs: clampInt(e.target.value, 100, 3600000) } })} />
            </Field>
          </div>
        ) : (
          <p className="text-sm text-ink-400">Off. Turn on to return 429 with Retry-After once the window is full.</p>
        )}
      </Card>

      <Card title="Scenario selection tip">
        <ul className="list-disc space-y-1 pl-5 text-sm text-ink-400">
          <li>Send <code className="font-mono text-ink-200">X-MockForge-Scenario: 404</code> to force a scenario by name or id.</li>
          <li>Conditional scenarios match on query, header or body values and beat the default.</li>
          <li>Random mode uses the project seed when one is set, so runs are reproducible.</li>
        </ul>
      </Card>
    </div>
  );
}

function clampInt(v: string, min: number, max: number): number {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

