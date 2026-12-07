import { useEffect, useMemo, useState } from 'react';
import { api, type MockLog } from '../api.js';
import { useAppState } from '../state.js';
import { navigate } from '../router.js';
import type { Project } from '../../shared/schema.js';
import { ensureProjectShape } from './builder/defaults.js';
import { Card, EmptyState, Field, MethodBadge, StatusText, copyText, formatTime } from '../components/ui.js';
import { PageHeader, ProjectPicker } from './shared.js';

export function MockServerPage({ projectId }: { projectId?: string }) {
  const { mock, settings, activeProjectId, refreshMock, toast, setActiveProjectId } = useAppState();
  const pid = projectId ?? mock?.projectId ?? activeProjectId ?? undefined;
  const [project, setProject] = useState<Project | null>(null);
  const [port, setPort] = useState<number>(settings?.mockPort ?? 4010);
  const [host, setHost] = useState<'127.0.0.1' | '0.0.0.0'>('127.0.0.1');
  const [busy, setBusy] = useState(false);
  const [logs, setLogs] = useState<MockLog[]>([]);
  const [filter, setFilter] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);
  const running = !!mock?.running;

  useEffect(() => {
    if (settings) setPort(settings.mockPort);
  }, [settings]);

  useEffect(() => {
    if (!pid) return setProject(null);
    api.projects.get(pid).then((p) => setProject(ensureProjectShape(p))).catch(() => setProject(null));
  }, [pid]);

  useEffect(() => {
    let alive = true;
    const load = () => api.mock.logs(300).then((l) => alive && setLogs(l)).catch(() => undefined);
    void load();
    const id = setInterval(load, 1500);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  const start = async () => {
    if (!pid) return toast('Choose a project first', 'error');
    if (!Number.isInteger(port) || port < 1024 || port > 65535) return toast('Port must be between 1024 and 65535', 'error');
    setBusy(true);
    try {
      await api.mock.start(pid, port, host);
      setActiveProjectId(pid);
      toast('Mock server is running', 'success');
      await refreshMock();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const stop = async () => {
    setBusy(true);
    try {
      await api.mock.stop();
      toast('Mock server stopped');
      await refreshMock();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const base = mock?.url ?? `http://localhost:${port}`;
  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return logs.filter((l) => !q || `${l.method} ${l.path} ${l.status} ${l.outcome} ${l.scenarioName ?? ''}`.toLowerCase().includes(q));
  }, [logs, filter]);

  const endpoints = project?.endpoints ?? [];

  return (
    <div className="h-full overflow-auto p-6 scrollbar-thin">
      <PageHeader
        title="Mock Server"
        subtitle="A real HTTP server on your machine. Point your app at it instead of the production API."
        actions={<ProjectPicker value={pid} onChange={(id) => navigate({ page: 'mock', projectId: id })} />}
      />

      <div className="grid gap-4 xl:grid-cols-3">
        <Card title="Server" className="xl:col-span-1">
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <span className={`h-2.5 w-2.5 rounded-full ${running ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,.8)]' : 'bg-ink-500'}`} />
              <span className="text-sm font-medium">{running ? 'Running' : 'Stopped'}</span>
              {running && mock?.projectId !== pid && <span className="text-xs text-amber-300">(serving a different project)</span>}
            </div>
            {running && (
              <div className="rounded-md border border-ink-700 bg-ink-850 p-3">
                <div className="text-[11px] uppercase tracking-wide text-ink-500">Base URL</div>
                <div className="mt-0.5 flex items-center gap-2">
                  <code className="flex-1 truncate font-mono text-sm text-sky-300">{mock?.url}</code>
                  <button className="btn-ghost px-2 py-1 text-xs" onClick={() => copyText(mock?.url ?? '', () => toast('URL copied', 'success'))}>
                    Copy
                  </button>
                </div>
                <div className="mt-2 text-xs text-ink-500">
                  Started {mock?.startedAt ? formatTime(mock.startedAt) : ''} · {mock?.requestCount ?? 0} requests served
                </div>
                {mock?.host === '0.0.0.0' && <div className="mt-2 text-xs text-amber-300">Reachable from your LAN. Stop it when you are done.</div>}
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <Field label="Port" hint="1024 – 65535">
                <input type="number" min={1024} max={65535} className="input font-mono" value={port} disabled={running} onChange={(e) => setPort(Math.round(Number(e.target.value)))} />
              </Field>
              <Field label="Bind address">
                <select className="select" value={host} disabled={running} onChange={(e) => setHost(e.target.value as '127.0.0.1' | '0.0.0.0')}>
                  <option value="127.0.0.1">localhost only</option>
                  <option value="0.0.0.0" disabled={!settings?.allowLan}>
                    LAN {settings?.allowLan ? '' : '(enable in Settings)'}
                  </option>
                </select>
              </Field>
            </div>
            <div className="flex gap-2">
              {running ? (
                <button className="btn-danger flex-1" onClick={() => void stop()} disabled={busy}>
                  Stop server
                </button>
              ) : (
                <button className="btn-primary flex-1" onClick={() => void start()} disabled={busy || !pid}>
                  {busy ? 'Starting…' : `Start on port ${port}`}
                </button>
              )}
            </div>
            <p className="text-xs text-ink-500">Edits to endpoints apply to the running server as soon as you save — no restart needed.</p>
          </div>
        </Card>

        <Card title="Try it" className="xl:col-span-2">
          {!running ? (
            <p className="text-sm text-ink-400">Start the server to see ready-to-run commands for your endpoints.</p>
          ) : endpoints.length === 0 ? (
            <p className="text-sm text-ink-400">This project has no endpoints yet.</p>
          ) : (
            <div className="space-y-2">
              {endpoints.slice(0, 6).map((e) => {
                const sample = e.path.replace(/:([A-Za-z0-9_.\-]+)/g, (_m, n: string) => e.pathParams.find((p) => p.name === n)?.example || '1');
                const cmd = `curl -i${e.method === 'GET' ? '' : ` -X ${e.method}`} '${base}${sample}'`;
                return (
                  <div key={e.id} className="flex items-center gap-2 rounded-md border border-ink-700 bg-ink-850 px-3 py-2">
                    <MethodBadge method={e.method} className="min-w-[46px] text-[10px]" />
                    <code className="min-w-0 flex-1 truncate font-mono text-xs text-ink-300">{cmd}</code>
                    <button className="btn-ghost px-2 py-1 text-xs" onClick={() => copyText(cmd, () => toast('cURL copied', 'success'))}>
                      Copy cURL
                    </button>
                  </div>
                );
              })}
              {endpoints.length > 6 && <p className="text-xs text-ink-500">Showing 6 of {endpoints.length}. See API Docs for the full list.</p>}
            </div>
          )}
        </Card>

        <Card
          title={`Request log (${shown.length})`}
          className="xl:col-span-3"
          actions={
            <>
              <input className="input w-56 text-xs" placeholder="Filter by path, status, outcome…" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter logs" />
              <button className="btn-ghost text-xs" onClick={() => void api.mock.clearLogs().then(() => setLogs([]))}>
                Clear
              </button>
            </>
          }
        >
          {logs.length === 0 ? (
            <EmptyState title="No requests yet" body="Every request that reaches the mock server is logged here with its outcome, scenario and timing." />
          ) : (
            <div className="max-h-[480px] overflow-auto scrollbar-thin">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-ink-900 text-left text-[11px] uppercase tracking-wide text-ink-500">
                  <tr>
                    <th className="py-2 pr-3 font-medium">Time</th>
                    <th className="py-2 pr-3 font-medium">Method</th>
                    <th className="py-2 pr-3 font-medium">Path</th>
                    <th className="py-2 pr-3 font-medium">Status</th>
                    <th className="py-2 pr-3 font-medium">Outcome</th>
                    <th className="py-2 pr-3 font-medium">Scenario</th>
                    <th className="py-2 pr-3 text-right font-medium">ms</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((l) => (
                    <LogRow key={l.id} log={l} open={expanded === l.id} onToggle={() => setExpanded(expanded === l.id ? null : l.id)} />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

const OUTCOME_LABEL: Record<string, string> = {
  scenario: 'scenario',
  'no-route': 'no route',
  'method-not-allowed': 'method not allowed',
  unauthorized: 'auth failed',
  'rate-limited': 'rate limited',
  validation: 'validation',
  'injected-failure': 'injected failure',
  'no-scenario': 'no scenario',
  error: 'error',
};

function LogRow({ log, open, onToggle }: { log: MockLog; open: boolean; onToggle: () => void }) {
  const failure = log.outcome === 'injected-failure';
  return (
    <>
      <tr className="cursor-pointer border-t border-ink-800 hover:bg-ink-800/60" onClick={onToggle}>
        <td className="whitespace-nowrap py-1.5 pr-3 font-mono text-xs text-ink-500">{formatTime(log.time)}</td>
        <td className="py-1.5 pr-3">
          <MethodBadge method={log.method} className="min-w-[46px] text-[10px]" />
        </td>
        <td className="max-w-[320px] truncate py-1.5 pr-3 font-mono text-xs text-ink-200">{log.path}</td>
        <td className="py-1.5 pr-3">{failure ? <span className="text-xs text-rose-400">{log.note}</span> : <StatusText status={log.status} />}</td>
        <td className="py-1.5 pr-3 text-xs text-ink-400">{OUTCOME_LABEL[log.outcome] ?? log.outcome}</td>
        <td className="max-w-[200px] truncate py-1.5 pr-3 text-xs text-ink-400">{log.scenarioName ?? '—'}</td>
        <td className="py-1.5 pr-3 text-right font-mono text-xs text-ink-500">{log.durationMs}</td>
      </tr>
      {open && (
        <tr className="bg-ink-850">
          <td colSpan={7} className="px-3 py-3">
            <div className="grid gap-3 md:grid-cols-2">
              <div>
                <div className="label">Request headers</div>
                <pre className="max-h-40 overflow-auto rounded bg-ink-900 p-2 font-mono text-[11px] text-ink-300 scrollbar-thin">{Object.entries(log.requestHeaders).map(([k, v]) => `${k}: ${v}`).join('\n') || '—'}</pre>
              </div>
              <div>
                <div className="label">Request body</div>
                <pre className="max-h-40 overflow-auto rounded bg-ink-900 p-2 font-mono text-[11px] text-ink-300 scrollbar-thin">{log.requestBody || '—'}</pre>
              </div>
            </div>
            <div className="mt-2 text-xs text-ink-500">
              {log.note && <span className="mr-4">Note: {log.note}</span>}
              Response {log.responseBytes} bytes
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
