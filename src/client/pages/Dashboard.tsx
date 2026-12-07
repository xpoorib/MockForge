import { useEffect, useState } from 'react';
import { api, type HistoryItem } from '../api.js';
import { useAppState } from '../state.js';
import { navigate } from '../router.js';
import { Card, EmptyState, MethodBadge, StatusText, formatTime } from '../components/ui.js';
import { PageHeader } from './shared.js';

export function Dashboard() {
  const { projects, mock, activeProjectId, setActiveProjectId, serverOnline } = useAppState();
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const endpointTotal = projects.reduce((n, p) => n + p.endpointCount, 0);

  useEffect(() => {
    api.history.list(6).then(setHistory).catch(() => setHistory([]));
  }, []);

  const open = (id: string) => {
    setActiveProjectId(id);
    navigate({ page: 'builder', projectId: id });
  };

  return (
    <div className="h-full overflow-auto p-6 scrollbar-thin">
      <PageHeader title="Dashboard" subtitle="Design, mock and test APIs entirely on your machine." />

      {!serverOnline && (
        <div className="mb-4 rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          MockForge cannot reach its local server. Start it with <code className="font-mono">npm start</code> and reload.
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-4">
        <Stat label="Projects" value={projects.length} />
        <Stat label="Endpoints" value={endpointTotal} />
        <Stat label="Mock server" value={mock?.running ? `:${mock.port}` : 'Stopped'} tone={mock?.running ? 'good' : 'muted'} />
        <Stat label="Requests served" value={mock?.requestCount ?? 0} />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <Card title="Projects" className="xl:col-span-2" actions={<button className="btn-secondary text-xs" onClick={() => navigate('#/projects')}>All projects →</button>}>
          {projects.length === 0 ? (
            <EmptyState
              title="No projects yet"
              body="Create a project, import an OpenAPI file, or start from a bundled example."
              action={
                <div className="flex gap-2">
                  <button className="btn-primary" onClick={() => navigate('#/projects')}>Go to projects</button>
                </div>
              }
            />
          ) : (
            <ul className="divide-y divide-ink-800">
              {projects.slice(0, 8).map((p) => (
                <li key={p.id} className="flex items-center gap-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium text-ink-100">{p.name}</div>
                    <div className="truncate text-xs text-ink-500">
                      {p.endpointCount} endpoints · updated {new Date(p.updatedAt).toLocaleString()}
                    </div>
                  </div>
                  {activeProjectId === p.id && <span className="rounded bg-accent/15 px-1.5 py-0.5 text-[10px] text-accent">active</span>}
                  <button className="btn-secondary px-2.5 py-1 text-xs" onClick={() => open(p.id)}>
                    Open
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Quick actions">
          <div className="grid gap-2">
            <QuickAction label="Send a test request" hint="Inspect status, headers and timing" onClick={() => navigate(activeProjectId ? { page: 'tester', projectId: activeProjectId } : { page: 'tester' })} />
            <QuickAction label="Start the mock server" hint="Serve your endpoints on a local port" onClick={() => navigate(activeProjectId ? { page: 'mock', projectId: activeProjectId } : { page: 'mock' })} />
            <QuickAction label="Import an OpenAPI file" hint="JSON or YAML, OpenAPI 3.x" onClick={() => navigate('#/projects')} />
            <QuickAction label="Browse API documentation" hint="Generated from your endpoints" onClick={() => navigate(activeProjectId ? { page: 'docs', projectId: activeProjectId } : { page: 'docs' })} />
          </div>
        </Card>

        <Card title="Recent requests" className="xl:col-span-3" actions={<button className="btn-ghost text-xs" onClick={() => navigate({ page: 'tester' })}>Open tester →</button>}>
          {history.length === 0 ? (
            <div className="text-sm text-ink-500">Requests you send from the Request Tester appear here.</div>
          ) : (
            <table className="w-full text-sm">
              <tbody>
                {history.map((h) => (
                  <tr key={h.id} className="border-b border-ink-800 last:border-0">
                    <td className="w-24 py-2 text-xs text-ink-500">{formatTime(h.createdAt)}</td>
                    <td className="w-20 py-2">
                      <MethodBadge method={h.method} />
                    </td>
                    <td className="truncate py-2 font-mono text-xs text-ink-300">{h.url}</td>
                    <td className="w-20 py-2 text-right">{h.error ? <span className="text-xs text-rose-400">error</span> : <StatusText status={h.status ?? 0} />}</td>
                    <td className="w-20 py-2 text-right font-mono text-xs text-ink-500">{Math.round(h.durationMs)} ms</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>
    </div>
  );
}

function Stat({ label, value, tone = 'default' }: { label: string; value: string | number; tone?: 'default' | 'good' | 'muted' }) {
  const color = tone === 'good' ? 'text-emerald-300' : tone === 'muted' ? 'text-ink-400' : 'text-ink-50';
  return (
    <div className="panel p-4">
      <div className="text-xs uppercase tracking-wide text-ink-500">{label}</div>
      <div className={`mt-1 text-2xl font-semibold ${color}`}>{value}</div>
    </div>
  );
}

function QuickAction({ label, hint, onClick }: { label: string; hint: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="rounded-md border border-ink-700 bg-ink-850 px-3 py-2.5 text-left transition-colors hover:border-ink-500 hover:bg-ink-800">
      <div className="text-sm font-medium text-ink-100">{label}</div>
      <div className="text-xs text-ink-500">{hint}</div>
    </button>
  );
}
