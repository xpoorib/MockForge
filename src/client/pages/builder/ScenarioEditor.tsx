import { useMemo, useState } from 'react';
import type { Endpoint, Project, ResponseTemplate, Scenario, ScenarioKind } from '../../../shared/schema.js';
import { SCENARIO_KINDS } from '../../../shared/schema.js';
import { renderBody, findUnknownTokens, GENERATORS, type TemplateContext } from '../../../shared/template.js';
import { Rng } from '../../../shared/rng.js';
import { parseSchemaText, validateJsonSchema } from '../../../shared/jsonschema.js';
import { templateToSampleJson } from '../../../shared/validation.js';
import { uid } from '../../../shared/util.js';
import { CodeEditor, formatJson } from '../../components/CodeEditor.js';
import { KeyValueTable } from '../../components/KeyValueTable.js';
import { Card, Field, Toggle } from '../../components/ui.js';
import { BUILTIN_TEMPLATES } from './defaults.js';
import { sampleForParam } from '../../../shared/examples.js';

interface Props {
  scenario: Scenario;
  endpoint: Endpoint;
  project: Project;
  templates: ResponseTemplate[];
  onChange: (next: Scenario) => void;
  onDelete: () => void;
  onSave: () => void;
  onAddTemplate: (tpl: ResponseTemplate) => void;
}

type Rule = { key: string; value: string };

function rulesToList(obj: Record<string, unknown>): Rule[] {
  return Object.entries(obj).map(([key, v]) => ({ key, value: typeof v === 'string' ? v : JSON.stringify(v) }));
}

function listToRules(rules: Rule[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const r of rules) if (r.key.trim()) out[r.key.trim()] = r.value;
  return out;
}

/** Body-match values are typed when they parse as JSON (numbers, booleans) and kept as text otherwise. */
function listToBodyRules(rules: Rule[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const r of rules) {
    if (!r.key.trim()) continue;
    try {
      out[r.key.trim()] = JSON.parse(r.value);
    } catch {
      out[r.key.trim()] = r.value;
    }
  }
  return out;
}

function RuleEditor({ rules, onChange, keyPlaceholder, valuePlaceholder }: { rules: Rule[]; onChange: (r: Rule[]) => void; keyPlaceholder: string; valuePlaceholder: string }) {
  return (
    <div className="space-y-1.5">
      {rules.map((r, i) => (
        <div key={i} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-1.5">
          <input className="input font-mono text-xs" value={r.key} placeholder={keyPlaceholder} onChange={(e) => onChange(rules.map((x, j) => (j === i ? { ...x, key: e.target.value } : x)))} aria-label="Match key" />
          <input className="input font-mono text-xs" value={r.value} placeholder={valuePlaceholder} onChange={(e) => onChange(rules.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} aria-label="Match value" />
          <button className="btn-ghost px-2 text-rose-400" aria-label="Remove rule" onClick={() => onChange(rules.filter((_, j) => j !== i))}>
            ✕
          </button>
        </div>
      ))}
      <button className="btn-ghost text-xs" onClick={() => onChange([...rules, { key: '', value: '' }])}>
        + Add rule
      </button>
    </div>
  );
}

export function ScenarioEditor({ scenario: sc, endpoint, project, templates, onChange, onDelete, onSave, onAddTemplate }: Props) {
  const [preview, setPreview] = useState<string | null>(null);
  const [tplName, setTplName] = useState('');
  const [showTemplates, setShowTemplates] = useState(false);
  const set = (patch: Partial<Scenario>) => onChange({ ...sc, ...patch });
  const isJson = sc.contentType.includes('json');

  const responseSchema = useMemo(() => parseSchemaText(endpoint.responseSchema), [endpoint.responseSchema]);
  const bodyIssues = useMemo(() => {
    if (!isJson || !sc.body.trim()) return [];
    try {
      const sample = JSON.parse(templateToSampleJson(sc.body));
      return responseSchema.schema ? validateJsonSchema(responseSchema.schema, sample) : [];
    } catch {
      return [];
    }
  }, [sc.body, isJson, responseSchema]);
  const unknownTokens = useMemo(() => findUnknownTokens(sc.body), [sc.body]);

  const runPreview = () => {
    const ctx: TemplateContext = {
      rng: new Rng(project.seed),
      now: new Date(),
      counter: 1,
      request: {
        method: endpoint.method,
        path: endpoint.path.replace(/:([A-Za-z0-9_.\-]+)/g, (_m, n: string) => {
          const p = endpoint.pathParams.find((x) => x.name === n);
          return sampleForParam(p?.type ?? 'string', p?.example ?? '');
        }),
        params: Object.fromEntries(endpoint.pathParams.map((p) => [p.name, sampleForParam(p.type, p.example)])),
        query: Object.fromEntries(endpoint.queryParams.map((q) => [q.name, q.example || sampleForParam(q.type, q.example)])),
        headers: {},
        body: endpoint.requestBody.example ? safeParse(endpoint.requestBody.example) : undefined,
      },
    };
    setPreview(renderBody(sc.body, ctx, isJson).body);
  };

  const allTemplates = [...templates.map((t) => ({ ...t, builtin: false })), ...BUILTIN_TEMPLATES.map((t) => ({ id: `builtin-${t.name}`, ...t, builtin: true }))];

  return (
    <div className="flex min-h-0 flex-col gap-4">
      <Card
        title="Scenario"
        actions={
          <button className="btn-ghost text-xs text-rose-400" onClick={onDelete}>
            Delete scenario
          </button>
        }
      >
        <div className="grid gap-3 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_110px_120px]">
          <Field label="Name">
            <input className="input" value={sc.name} maxLength={120} onChange={(e) => set({ name: e.target.value })} />
          </Field>
          <Field label="Kind">
            <select className="select" value={sc.kind} onChange={(e) => set({ kind: e.target.value as ScenarioKind })}>
              {SCENARIO_KINDS.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Status">
            <input type="number" min={100} max={599} className="input font-mono" value={sc.statusCode} onChange={(e) => set({ statusCode: Math.min(599, Math.max(100, Math.round(Number(e.target.value) || 200))) })} />
          </Field>
          <Field label="Delay (ms)">
            <input type="number" min={0} max={60000} className="input" value={sc.delayMs} onChange={(e) => set({ delayMs: Math.min(60000, Math.max(0, Math.round(Number(e.target.value) || 0))) })} />
          </Field>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-5">
          <Toggle checked={sc.enabled} onChange={(v) => set({ enabled: v })} label="Enabled" />
          <Field label="Weight (random mode)" className="w-48">
            <input type="number" min={0} max={100} className="input" value={sc.weight} onChange={(e) => set({ weight: Math.min(100, Math.max(0, Number(e.target.value) || 0)) })} />
          </Field>
          <Field label="Content type" className="w-56">
            <input className="input font-mono text-xs" value={sc.contentType} onChange={(e) => set({ contentType: e.target.value })} />
          </Field>
        </div>
      </Card>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Response headers">
          <KeyValueTable rows={sc.headers} onChange={(headers) => set({ headers })} namePlaceholder="Header" valuePlaceholder="value or {{uuid}}" showRequired={false} emptyText="No extra headers." />
        </Card>
        <Card title="Conditional match" className="">
          <p className="mb-2 text-xs text-ink-500">Only use this scenario when every rule matches. Body keys support dot paths (user.role).</p>
          <div className="space-y-3">
            <div>
              <div className="label">Query</div>
              <RuleEditor rules={rulesToList(sc.match.query)} onChange={(r) => set({ match: { ...sc.match, query: listToRules(r) } })} keyPlaceholder="page" valuePlaceholder="2" />
            </div>
            <div>
              <div className="label">Headers</div>
              <RuleEditor rules={rulesToList(sc.match.headers)} onChange={(r) => set({ match: { ...sc.match, headers: listToRules(r) } })} keyPlaceholder="x-tier" valuePlaceholder="gold" />
            </div>
            <div>
              <div className="label">Body</div>
              <RuleEditor rules={rulesToList(sc.match.body)} onChange={(r) => set({ match: { ...sc.match, body: listToBodyRules(r) } })} keyPlaceholder="password" valuePlaceholder='"wrong" or 42' />
            </div>
          </div>
        </Card>
      </div>

      <Card
        title="Response body"
        className="flex min-h-[380px] flex-col"
        actions={
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="relative">
              <button className="btn-secondary px-2 py-1 text-xs" onClick={() => setShowTemplates((s) => !s)} aria-expanded={showTemplates}>
                Templates ▾
              </button>
              {showTemplates && (
                <div className="absolute right-0 z-20 mt-1 max-h-72 w-64 overflow-auto rounded-md border border-ink-600 bg-ink-850 p-1 shadow-xl scrollbar-thin">
                  {allTemplates.map((t) => (
                    <button
                      key={t.id}
                      className="flex w-full items-center justify-between rounded px-2.5 py-1.5 text-left text-xs text-ink-200 hover:bg-ink-700"
                      onClick={() => {
                        set({ body: t.content, contentType: 'application/json' });
                        setShowTemplates(false);
                      }}
                    >
                      <span>{t.name}</span>
                      <span className="text-[10px] text-ink-500">{t.builtin ? 'built-in' : 'project'}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <GeneratorMenu onInsert={(token) => set({ body: sc.body + token })} />
            <button className="btn-ghost px-2 py-1 text-xs" onClick={() => set({ body: formatJson(sc.body) })} disabled={!isJson}>
              Format
            </button>
            <button className="btn-ghost px-2 py-1 text-xs" onClick={runPreview}>
              Preview
            </button>
          </div>
        }
      >
        <div className="grid min-h-0 flex-1 gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,0.6fr)]">
          <div className="flex min-h-[300px] flex-col">
            <div className="min-h-[300px] flex-1">
              <CodeEditor
                value={sc.body}
                onChange={(v) => set({ body: v })}
                language={isJson ? 'json' : 'plaintext'}
                schema={endpoint.responseSchema}
                onSave={onSave}
                placeholder='{"id": "{{uuid}}"}'
              />
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
              {bodyIssues.length > 0 && <span className="text-amber-300">Schema: {bodyIssues[0].path} {bodyIssues[0].message}{bodyIssues.length > 1 ? ` (+${bodyIssues.length - 1})` : ''}</span>}
              {unknownTokens.length > 0 && <span className="text-amber-300">Unknown token{unknownTokens.length > 1 ? 's' : ''}: {unknownTokens.join(', ')}</span>}
              {bodyIssues.length === 0 && unknownTokens.length === 0 && <span className="text-ink-500">Tokens like {'{{uuid}}'} and {'{{body.name}}'} are filled per request. Ctrl+Enter runs nothing here; use Save.</span>}
            </div>
            <div className="mt-2 flex items-center gap-2">
              <input className="input max-w-xs text-xs" placeholder="Template name" value={tplName} onChange={(e) => setTplName(e.target.value)} aria-label="Template name" />
              <button
                className="btn-secondary text-xs"
                disabled={!tplName.trim() || !sc.body.trim()}
                onClick={() => {
                  onAddTemplate({ id: uid('tpl'), name: tplName.trim().slice(0, 120), content: sc.body });
                  setTplName('');
                }}
              >
                Save as project template
              </button>
            </div>
          </div>
          <div className="flex min-h-[300px] flex-col">
            <div className="label">Preview (sample request)</div>
            <pre className="min-h-0 flex-1 overflow-auto rounded-md border border-ink-700 bg-ink-900 p-3 font-mono text-xs text-ink-200 scrollbar-thin">
              {preview ?? 'Click Preview to render the template with generated data.'}
            </pre>
            <div className="mt-2 text-[11px] text-ink-500">Available tokens: {GENERATORS.slice(0, 8).map((g) => g.token).join(', ')}, …</div>
          </div>
        </div>
      </Card>
    </div>
  );
}

function GeneratorMenu({ onInsert }: { onInsert: (token: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button className="btn-secondary px-2 py-1 text-xs" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        Insert token ▾
      </button>
      {open && (
        <div className="absolute right-0 z-20 mt-1 max-h-80 w-80 overflow-auto rounded-md border border-ink-600 bg-ink-850 p-1 shadow-xl scrollbar-thin">
          {GENERATORS.map((g) => (
            <button
              key={g.token}
              className="flex w-full flex-col rounded px-2.5 py-1.5 text-left hover:bg-ink-700"
              onClick={() => {
                onInsert(g.example);
                setOpen(false);
              }}
            >
              <span className="font-mono text-xs text-sky-300">{g.example}</span>
              <span className="text-[11px] text-ink-500">{g.description}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function safeParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
