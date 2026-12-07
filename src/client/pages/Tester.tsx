import { useEffect, useMemo, useRef, useState } from 'react';
import { api, type HistoryItem } from '../api.js';
import { useAppState } from '../state.js';
import { navigate } from '../router.js';
import type { Endpoint, Project, TestCollection, TestItem } from '../../shared/schema.js';
import { buildRequestSpec } from '../../shared/codegen.js';
import { compareResponse, type ComparisonResult } from '../../shared/compare.js';
import { uid } from '../../shared/util.js';
import { CodeEditor, formatJson } from '../components/CodeEditor.js';
import { KeyValueTable } from '../components/KeyValueTable.js';
import { EmptyState, Field, Kbd, MethodBadge, StatusText, copyText, formatBytes, formatTime } from '../components/ui.js';
import { PageHeader, ProjectPicker } from './shared.js';
import type { SendResult } from '../types.js';
import { ensureProjectShape } from './builder/defaults.js';
import { HTTP_METHODS, type HttpMethod, type KeyValue } from '../../shared/schema.js';
import { SplitPane } from '../components/SplitPane.js';

interface RequestState {
  method: HttpMethod;
  url: string;
  headers: KeyValue[];
  body: string;
  timeoutMs: number;
  expectedStatus: string;
  expectedBody: string;
}

const EMPTY: RequestState = { method: 'GET', url: 'http://localhost:4010/', headers: [], body: '', timeoutMs: 15000, expectedStatus: '', expectedBody: '' };

function kvFromRecord(rec: Record<string, string>): KeyValue[] {
  return Object.entries(rec).map(([name, value]) => ({ id: uid('kv'), name, value, required: false, description: '' }));
}

function recordFromKv(rows: KeyValue[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const r of rows) if (r.name.trim()) out[r.name.trim()] = r.value;
  return out;
}

export function Tester({ projectId }: { projectId?: string }) {
  const { activeProjectId, mock, settings, toast, refreshProjects } = useAppState();
  const pid = projectId ?? activeProjectId ?? undefined;
  const [req, setReq] = useState<RequestState>(EMPTY);
  const [result, setResult] = useState<SendResult | null>(null);
  const [comparison, setComparison] = useState<ComparisonResult | null>(null);
  const [sending, setSending] = useState(false);
  const [tab, setTab] = useState<'body' | 'headers' | 'compare' | 'raw'>('body');
  const [reqTab, setReqTab] = useState<'headers' | 'body' | 'expect'>('body');
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [project, setProject] = useState<Project | null>(null);
  const [collectionId, setCollectionId] = useState<string | null>(null);
  const [runResults, setRunResults] = useState<{ item: TestItem; result: SendResult; comparison: ComparisonResult }[] | null>(null);
  const [running, setRunning] = useState(false);
  const [sidebar, setSidebar] = useState<'history' | 'collections'>('collections');
  const baseUrl = mock?.running && mock.url ? mock.url : `http://localhost:${settings?.mockPort ?? 4010}`;

  const loadHistory = () => api.history.list(60).then(setHistory).catch(() => setHistory([]));
  useEffect(() => {
    void loadHistory();
  }, []);

  useEffect(() => {
    if (!pid) {
      setProject(null);
      return;
    }
    api.projects.get(pid).then((p) => setProject(ensureProjectShape(p))).catch(() => setProject(null));
  }, [pid]);

  const endpoints = project?.endpoints ?? [];
  const send = async () => {
    if (!req.url.trim()) return toast('Enter a URL first', 'error');
    setSending(true);
    setComparison(null);
    try {
      const res = await api.tester.send({
        projectId: pid ?? null,
        method: req.method,
        url: req.url.trim(),
        headers: recordFromKv(req.headers),
        body: req.body,
        timeoutMs: req.timeoutMs,
      });
      setResult(res);
      setTab('body');
      if (!res.error && (req.expectedStatus || req.expectedBody.trim())) {
        setComparison(
          compareResponse(
            { status: req.expectedStatus.trim() ? Number(req.expectedStatus) : null, body: req.expectedBody },
            { status: res.status, body: res.body },
          ),
        );
        setTab('compare');
      }
      void loadHistory();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setSending(false);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        void send();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [req, pid]);

  const loadEndpoint = (ep: Endpoint) => {
    if (!project) return;
    const spec = buildRequestSpec(project, ep, baseUrl);
    const active = ep.scenarios.find((s) => s.id === ep.activeScenarioId);
    setReq({
      method: ep.method,
      url: spec.url,
      headers: kvFromRecord(spec.headers),
      body: spec.body ?? '',
      timeoutMs: 15000,
      expectedStatus: active ? String(active.statusCode) : '',
      expectedBody: '',
    });
    setResult(null);
    setComparison(null);
  };

  const loadHistoryItem = (h: HistoryItem) => {
    setReq({
      method: (HTTP_METHODS as readonly string[]).includes(h.method) ? (h.method as HttpMethod) : 'GET',
      url: h.url,
      headers: kvFromRecord(h.requestHeaders),
      body: h.requestBody,
      timeoutMs: 15000,
      expectedStatus: '',
      expectedBody: '',
    });
    setResult(h.error ? { ok: false, status: 0, statusText: '', headers: {}, body: '', sizeBytes: 0, durationMs: h.durationMs, url: h.url, truncated: false, error: h.error } : {
      ok: (h.status ?? 0) < 400,
      status: h.status ?? 0,
      statusText: '',
      headers: h.responseHeaders,
      body: h.responseBody,
      sizeBytes: h.sizeBytes,
      durationMs: h.durationMs,
      url: h.url,
      truncated: false,
    });
    setComparison(null);
  };

  // ---- collections ----------------------------------------------------------
  const collection = project?.collections.find((c) => c.id === collectionId) ?? project?.collections[0] ?? null;

  const saveProjectPatch = async (fn: (p: Project) => Project) => {
    if (!pid) return;
    try {
      const fresh = ensureProjectShape(await api.projects.get(pid));
      const saved = await api.projects.save(fn(fresh));
      setProject(ensureProjectShape(saved));
      await refreshProjects();
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  const addToCollection = async (colId: string | null, name: string) => {
    const item: TestItem = {
      id: uid('tst'),
      name,
      method: req.method,
      url: req.url,
      headers: req.headers,
      body: req.body,
      expectedStatus: req.expectedStatus.trim() ? Number(req.expectedStatus) : null,
      expectedBody: req.expectedBody,
    };
    await saveProjectPatch((p) => {
      if (colId && p.collections.some((c) => c.id === colId)) {
        return { ...p, collections: p.collections.map((c) => (c.id === colId ? { ...c, items: [...c.items, item] } : c)) };
      }
      const col: TestCollection = { id: uid('col'), name: 'Saved requests', items: [item] };
      setCollectionId(col.id);
      return { ...p, collections: [...p.collections, col] };
    });
    toast(`Saved "${name}"`, 'success');
  };

  const runCollection = async () => {
    if (!collection) return;
    setRunning(true);
    setRunResults([]);
    const out: { item: TestItem; result: SendResult; comparison: ComparisonResult }[] = [];
    for (const item of collection.items) {
      const res = await api.tester.send({ projectId: pid ?? null, method: item.method, url: item.url, headers: recordFromKv(item.headers), body: item.body, timeoutMs: 15000 });
      const cmp = compareResponse({ status: item.expectedStatus, body: item.expectedBody }, { status: res.status, body: res.body });
      out.push({ item, result: res, comparison: res.error ? { ...cmp, passed: false } : cmp });
      setRunResults([...out]);
    }
    setRunning(false);
    const passed = out.filter((o) => o.comparison.passed).length;
    toast(`${passed}/${out.length} passed`, passed === out.length ? 'success' : 'error');
    void loadHistory();
  };

  const headerRows = useMemo(() => Object.entries(result?.headers ?? {}), [result]);
  const isJson = (result?.headers['content-type'] ?? '').includes('json');

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="shrink-0 space-y-3 border-b border-ink-700 bg-ink-900 px-4 py-3">
        <PageHeader
          title="Request Tester"
          subtitle="Requests are sent from the MockForge server, so browser CORS rules never block your tests."
          actions={
            <>
              {project && (
                <select className="select max-w-[220px] text-xs" value="" aria-label="Load endpoint" onChange={(e) => { const ep = endpoints.find((x) => x.id === e.target.value); if (ep) loadEndpoint(ep); }}>
                  <option value="">Load endpoint…</option>
                  {endpoints.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.method} {e.path}
                    </option>
                  ))}
                </select>
              )}
              <ProjectPicker value={pid} onChange={(id) => navigate({ page: 'tester', projectId: id })} className="max-w-[200px]" />
            </>
          }
        />
        <div className="flex flex-wrap items-center gap-2">
          <select className="select w-28 font-mono text-xs font-semibold" value={req.method} onChange={(e) => setReq({ ...req, method: e.target.value as HttpMethod })} aria-label="Method">
            {HTTP_METHODS.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
          <input className="input min-w-[260px] flex-1 font-mono" value={req.url} onChange={(e) => setReq({ ...req, url: e.target.value })} placeholder="http://localhost:4010/users" aria-label="URL" onKeyDown={(e) => e.key === 'Enter' && void send()} />
          <button className="btn-primary min-w-[96px]" onClick={() => void send()} disabled={sending}>
            {sending ? 'Sending…' : 'Send'} <Kbd>Ctrl ↵</Kbd>
          </button>
          <button className="btn-secondary text-xs" onClick={() => setReq({ ...req, url: baseUrl })} title="Fill with the mock server base URL">
            Mock base URL
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1">
        <SplitPane direction="horizontal" initial={340} min={240} max={600} storageKey="tester-side">
          <div className="flex h-full min-h-0 flex-col border-r border-ink-700 bg-ink-900">
            <div className="flex gap-1 border-b border-ink-700 px-2 pt-1">
              <button className={`tab ${sidebar === 'collections' ? 'tab-active' : ''}`} onClick={() => setSidebar('collections')}>
                Collections
              </button>
              <button className={`tab ${sidebar === 'history' ? 'tab-active' : ''}`} onClick={() => setSidebar('history')}>
                History ({history.length})
              </button>
            </div>
            {sidebar === 'history' ? (
              <div className="min-h-0 flex-1 overflow-auto scrollbar-thin">
                {history.length === 0 && <div className="p-4 text-xs text-ink-500">Requests you send are saved here.</div>}
                {history.map((h) => (
                  <button key={h.id} onClick={() => loadHistoryItem(h)} className="flex w-full items-center gap-2 border-b border-ink-800 px-3 py-2 text-left hover:bg-ink-800">
                    <MethodBadge method={h.method} className="min-w-[46px] text-[10px]" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-mono text-[11px] text-ink-300">{h.url}</div>
                      <div className="text-[10px] text-ink-500">{formatTime(h.createdAt)} · {Math.round(h.durationMs)} ms</div>
                    </div>
                    {h.error ? <span className="text-[11px] text-rose-400">ERR</span> : <StatusText status={h.status ?? 0} />}
                  </button>
                ))}
                {history.length > 0 && (
                  <button className="btn-ghost w-full text-xs text-rose-400" onClick={() => void api.history.clear().then(loadHistory)}>
                    Clear history
                  </button>
                )}
              </div>
            ) : (
              <CollectionsPanel
                project={project}
                collection={collection}
                onSelect={setCollectionId}
                onNew={(name) => void saveProjectPatch((p) => ({ ...p, collections: [...p.collections, { id: uid('col'), name, items: [] }] }))}
                onDelete={(id) => void saveProjectPatch((p) => ({ ...p, collections: p.collections.filter((c) => c.id !== id) }))}
                onLoad={(item) => setReq({ method: item.method, url: item.url, headers: item.headers, body: item.body, timeoutMs: 15000, expectedStatus: item.expectedStatus?.toString() ?? '', expectedBody: item.expectedBody })}
                onRemoveItem={(colId, itemId) => void saveProjectPatch((p) => ({ ...p, collections: p.collections.map((c) => (c.id === colId ? { ...c, items: c.items.filter((i) => i.id !== itemId) } : c)) }))}
                onRun={() => void runCollection()}
                running={running}
                runResults={runResults}
                onSaveCurrent={(name) => void addToCollection(collection?.id ?? null, name)}
                hasProject={!!project}
              />
            )}
          </div>

          <div className="flex h-full min-h-0 min-w-0 flex-col">
            <SplitPane direction="vertical" initial={300} min={160} storageKey="tester-vertical">
              <div className="flex h-full min-h-0 flex-col p-3">
                <div className="flex gap-1 border-b border-ink-700">
                  {(['body', 'headers', 'expect'] as const).map((t) => (
                    <button key={t} className={`tab ${reqTab === t ? 'tab-active' : ''}`} onClick={() => setReqTab(t)}>
                      {t === 'body' ? 'Request body' : t === 'headers' ? `Headers (${req.headers.length})` : 'Expected response'}
                    </button>
                  ))}
                </div>
                <div className="min-h-0 flex-1 overflow-auto pt-3 scrollbar-thin">
                  {reqTab === 'body' && (
                    <div className="flex h-full min-h-[160px] flex-col gap-2">
                      <div className="flex justify-end gap-2">
                        <button className="btn-ghost text-xs" onClick={() => setReq({ ...req, body: formatJson(req.body) })}>
                          Format JSON
                        </button>
                      </div>
                      <div className="min-h-[140px] flex-1">
                        <CodeEditor value={req.body} onChange={(v) => setReq({ ...req, body: v })} language="json" placeholder="Request body (optional)" onRun={() => void send()} />
                      </div>
                    </div>
                  )}
                  {reqTab === 'headers' && (
                    <div className="space-y-3">
                      <KeyValueTable rows={req.headers} onChange={(headers) => setReq({ ...req, headers })} namePlaceholder="Authorization" valuePlaceholder="Bearer …" showRequired={false} />
                      <div className="flex flex-wrap gap-2 text-xs">
                        <span className="text-ink-500">Quick add:</span>
                        <button className="btn-ghost px-2 py-0.5 text-xs" onClick={() => setReq({ ...req, headers: [...req.headers, { id: uid('kv'), name: 'Content-Type', value: 'application/json', required: false, description: '' }] })}>
                          Content-Type JSON
                        </button>
                        <button className="btn-ghost px-2 py-0.5 text-xs" onClick={() => setReq({ ...req, headers: [...req.headers, { id: uid('kv'), name: 'Authorization', value: 'Bearer ', required: false, description: '' }] })}>
                          Bearer token
                        </button>
                        <button className="btn-ghost px-2 py-0.5 text-xs" onClick={() => setReq({ ...req, headers: [...req.headers, { id: uid('kv'), name: 'X-MockForge-Scenario', value: '', required: false, description: '' }] })}>
                          Scenario override
                        </button>
                      </div>
                    </div>
                  )}
                  {reqTab === 'expect' && (
                    <div className="grid gap-3 md:grid-cols-[180px_minmax(0,1fr)]">
                      <Field label="Expected status" hint="Leave empty to skip">
                        <input className="input font-mono" value={req.expectedStatus} onChange={(e) => setReq({ ...req, expectedStatus: e.target.value.replace(/\D/g, '').slice(0, 3) })} placeholder="200" />
                      </Field>
                      <div>
                        <div className="label">Expected body (JSON)</div>
                        <div className="h-40">
                          <CodeEditor value={req.expectedBody} onChange={(v) => setReq({ ...req, expectedBody: v })} placeholder='{"id": "<any>"}' />
                        </div>
                        <p className="mt-1 text-[11px] text-ink-500">Use "&lt;any&gt;", "&lt;number&gt;", "&lt;string&gt;" or "&lt;boolean&gt;" as wildcards.</p>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex h-full min-h-0 flex-col p-3">
                {!result ? (
                  <EmptyState title="No response yet" body="Send a request to see its status, headers, body and timing." />
                ) : (
                  <>
                    <div className="mb-2 flex flex-wrap items-center gap-4 text-sm">
                      {result.error ? (
                        <span className="rounded bg-rose-500/15 px-2 py-1 text-rose-300">Request failed: {result.error}</span>
                      ) : (
                        <>
                          <StatusText status={result.status} />
                          <span className="text-ink-400">{result.statusText}</span>
                        </>
                      )}
                      <span className="font-mono text-xs text-ink-400">{Math.round(result.durationMs)} ms</span>
                      <span className="font-mono text-xs text-ink-400">{formatBytes(result.sizeBytes)}</span>
                      {result.truncated && <span className="text-xs text-amber-300">truncated to 5 MB</span>}
                      <div className="flex-1" />
                      {result.body && (
                        <button className="btn-ghost text-xs" onClick={() => copyText(result.body, () => toast('Body copied', 'success'))}>
                          Copy body
                        </button>
                      )}
                    </div>
                    <div className="flex gap-1 border-b border-ink-700">
                      {(['body', 'headers', 'compare', 'raw'] as const).map((t) => (
                        <button key={t} className={`tab ${tab === t ? 'tab-active' : ''}`} onClick={() => setTab(t)}>
                          {t === 'body' ? 'Body' : t === 'headers' ? `Headers (${headerRows.length})` : t === 'compare' ? `Compare${comparison ? (comparison.passed ? ' ✓' : ' ✗') : ''}` : 'Raw'}
                        </button>
                      ))}
                    </div>
                    <div className="min-h-0 flex-1 overflow-auto pt-3 scrollbar-thin">
                      {tab === 'body' && (
                        <div className="h-full min-h-[160px]">
                          <CodeEditor value={result.body || (result.error ? '' : '')} readOnly language={isJson ? 'json' : 'plaintext'} />
                        </div>
                      )}
                      {tab === 'headers' && (
                        <table className="w-full text-sm">
                          <tbody>
                            {headerRows.map(([k, v]) => (
                              <tr key={k} className="border-b border-ink-800">
                                <td className="w-56 py-1.5 pr-3 align-top font-mono text-xs text-sky-300">{k}</td>
                                <td className="break-all py-1.5 font-mono text-xs text-ink-200">{v}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                      {tab === 'compare' && <ComparePanel comparison={comparison} expectedStatus={req.expectedStatus} />}
                      {tab === 'raw' && (
                        <pre className="whitespace-pre-wrap break-all font-mono text-xs text-ink-300">
                          {`HTTP ${result.status} ${result.statusText}\n${headerRows.map(([k, v]) => `${k}: ${v}`).join('\n')}\n\n${result.body}`}
                        </pre>
                      )}
                    </div>
                  </>
                )}
              </div>
            </SplitPane>
          </div>
        </SplitPane>
      </div>
    </div>
  );
}

function ComparePanel({ comparison, expectedStatus }: { comparison: ComparisonResult | null; expectedStatus: string }) {
  if (!comparison) {
    return <div className="text-sm text-ink-500">Set an expected status or body in the “Expected response” tab, then send the request.</div>;
  }
  return (
    <div className="space-y-3">
      <div className={`rounded-md border px-3 py-2 text-sm ${comparison.passed ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200' : 'border-rose-500/40 bg-rose-500/10 text-rose-200'}`}>
        {comparison.passed ? '✓ Response matches expectations' : '✗ Response differs from expectations'}
      </div>
      <ul className="space-y-1 text-sm">
        <li>Status: {comparison.statusMatches === null ? <span className="text-ink-500">not checked</span> : comparison.statusMatches ? <span className="text-emerald-300">matches {expectedStatus}</span> : <span className="text-rose-300">expected {expectedStatus}</span>}</li>
        <li>Body: {comparison.bodyMatches === null ? <span className="text-ink-500">not checked</span> : comparison.bodyMatches ? <span className="text-emerald-300">matches</span> : <span className="text-rose-300">{comparison.differences.filter((d) => d.path !== 'status').length} difference(s)</span>}</li>
      </ul>
      {comparison.differences.length > 0 && (
        <table className="w-full text-xs">
          <thead>
            <tr className="text-left text-ink-500">
              <th className="py-1 pr-3">Path</th>
              <th className="py-1 pr-3">Kind</th>
              <th className="py-1 pr-3">Expected</th>
              <th className="py-1">Actual</th>
            </tr>
          </thead>
          <tbody>
            {comparison.differences.map((d, i) => (
              <tr key={i} className="border-t border-ink-800 align-top">
                <td className="py-1.5 pr-3 font-mono text-sky-300">{d.path || '$'}</td>
                <td className="py-1.5 pr-3 text-amber-300">{d.kind}</td>
                <td className="py-1.5 pr-3 font-mono text-emerald-300">{d.expected === undefined ? '—' : JSON.stringify(d.expected)}</td>
                <td className="py-1.5 font-mono text-rose-300">{d.actual === undefined ? '—' : JSON.stringify(d.actual)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function CollectionsPanel(props: {
  project: Project | null;
  collection: TestCollection | null;
  onSelect: (id: string) => void;
  onNew: (name: string) => void;
  onDelete: (id: string) => void;
  onLoad: (item: TestItem) => void;
  onRemoveItem: (colId: string, itemId: string) => void;
  onRun: () => void;
  running: boolean;
  runResults: { item: TestItem; result: SendResult; comparison: ComparisonResult }[] | null;
  onSaveCurrent: (name: string) => void;
  hasProject: boolean;
}) {
  const [newName, setNewName] = useState('');
  const [saveName, setSaveName] = useState('');
  const resultsById = useMemo(() => new Map((props.runResults ?? []).map((r) => [r.item.id, r])), [props.runResults]);
  const nameRef = useRef<HTMLInputElement>(null);

  if (!props.hasProject) {
    return <div className="p-4 text-xs text-ink-500">Open a project (top right) to save test collections alongside its endpoints.</div>;
  }
  const { project, collection } = props;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="space-y-2 border-b border-ink-800 p-3">
        <div className="flex gap-1.5">
          <select className="select text-xs" value={collection?.id ?? ''} onChange={(e) => props.onSelect(e.target.value)} aria-label="Collection">
            {(project?.collections ?? []).length === 0 && <option value="">No collections</option>}
            {(project?.collections ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.items.length})
              </option>
            ))}
          </select>
          {collection && (
            <button className="btn-ghost px-2 text-xs text-rose-400" onClick={() => window.confirm(`Delete collection "${collection.name}"?`) && props.onDelete(collection.id)} aria-label="Delete collection">
              ✕
            </button>
          )}
        </div>
        <form
          className="flex gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            if (newName.trim()) props.onNew(newName.trim());
            setNewName('');
          }}
        >
          <input className="input text-xs" placeholder="New collection" value={newName} onChange={(e) => setNewName(e.target.value)} aria-label="New collection name" />
          <button className="btn-secondary px-2 text-xs" type="submit">
            Add
          </button>
        </form>
        <form
          className="flex gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            const n = saveName.trim();
            if (!n) return nameRef.current?.focus();
            props.onSaveCurrent(n);
            setSaveName('');
          }}
        >
          <input ref={nameRef} className="input text-xs" placeholder="Name this request" value={saveName} onChange={(e) => setSaveName(e.target.value)} aria-label="Request name" />
          <button className="btn-secondary px-2 text-xs" type="submit">
            Save
          </button>
        </form>
        <button className="btn-primary w-full text-xs" disabled={!collection || collection.items.length === 0 || props.running} onClick={props.onRun}>
          {props.running ? 'Running…' : `Run collection (${collection?.items.length ?? 0})`}
        </button>
      </div>
      <ul className="min-h-0 flex-1 overflow-auto scrollbar-thin">
        {(collection?.items ?? []).map((item) => {
          const r = resultsById.get(item.id);
          return (
            <li key={item.id} className="group flex items-center gap-2 border-b border-ink-800 px-3 py-2 hover:bg-ink-800">
              <button className="flex min-w-0 flex-1 items-center gap-2 text-left" onClick={() => props.onLoad(item)}>
                <MethodBadge method={item.method} className="min-w-[46px] text-[10px]" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs text-ink-200">{item.name}</span>
                  <span className="block truncate font-mono text-[10px] text-ink-500">{item.url}</span>
                </span>
              </button>
              {r && (
                <span className={`text-[11px] font-semibold ${r.comparison.passed ? 'text-emerald-300' : 'text-rose-300'}`} title={r.result.error ?? ''}>
                  {r.comparison.passed ? 'PASS' : 'FAIL'} <span className="font-mono font-normal text-ink-500">{r.result.status || 'ERR'}</span>
                </span>
              )}
              <button className="hidden text-xs text-ink-500 hover:text-rose-300 group-hover:block" onClick={() => props.onRemoveItem(collection!.id, item.id)} aria-label="Remove request">
                ✕
              </button>
            </li>
          );
        })}
        {collection && collection.items.length === 0 && <li className="p-3 text-xs text-ink-500">Empty. Send a request, then “Save”.</li>}
      </ul>
    </div>
  );
}

export type { Project };
