import { useEffect, useMemo } from 'react';
import { useAppState } from './state.js';
import { navigate, useRoute } from './router.js';
import type { PageId, Route } from './types.js';
import { CommandPalette, type Command } from './components/CommandPalette.js';
import { Toasts } from './components/Toasts.js';
import { Kbd } from './components/ui.js';
import { api } from './api.js';
import { Dashboard } from './pages/Dashboard.js';
import { Projects } from './pages/Projects.js';
import { BuilderPage } from './pages/builder/BuilderPage.js';
import { Tester } from './pages/Tester.js';
import { MockServerPage } from './pages/MockServer.js';
import { DocsPage } from './pages/Docs.js';
import { SettingsPage } from './pages/Settings.js';

const NAV: { id: PageId; label: string; icon: string; hash: string; key: string }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: '◧', hash: '#/dashboard', key: '1' },
  { id: 'projects', label: 'Projects', icon: '▤', hash: '#/projects', key: '2' },
  { id: 'builder', label: 'Endpoints', icon: '⌁', hash: '#/builder', key: '3' },
  { id: 'tester', label: 'Request Tester', icon: '➜', hash: '#/tester', key: '4' },
  { id: 'mock', label: 'Mock Server', icon: '⏻', hash: '#/mock', key: '5' },
  { id: 'docs', label: 'API Docs', icon: '≣', hash: '#/docs', key: '6' },
  { id: 'settings', label: 'Settings', icon: '⚙', hash: '#/settings', key: '7' },
];

const SHORTCUTS: [string, string][] = [
  ['Ctrl/⌘ K', 'Open command palette'],
  ['Ctrl/⌘ S', 'Save the current project'],
  ['Ctrl/⌘ Enter', 'Send request (Tester) or run the test (in editors)'],
  ['Ctrl/⌘ N', 'New endpoint (Endpoints screen)'],
  ['Alt 1 – 7', 'Jump to a screen'],
];

export const SHORTCUT_LIST = SHORTCUTS;

function isEditable(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable || !!el.closest?.('.monaco-editor');
}

export function App() {
  const route = useRoute();
  const state = useAppState();
  const { activeProjectId, setPaletteOpen, paletteOpen, mock, projects, serverOnline, toast } = state;

  // Global keyboard shortcuts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen(!paletteOpen);
        return;
      }
      if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent('mockforge:save'));
        return;
      }
      if (e.altKey && !mod && /^[1-7]$/.test(e.key)) {
        const item = NAV[Number(e.key) - 1];
        e.preventDefault();
        navigate(item.hash);
        return;
      }
      if (mod && e.key.toLowerCase() === 'n' && !isEditable(e.target) && route.page === 'builder') {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent('mockforge:new-endpoint'));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [paletteOpen, setPaletteOpen, route.page]);

  const activeProject = projects.find((p) => p.id === activeProjectId);

  const commands = useMemo<Command[]>(() => {
    const list: Command[] = NAV.map((n) => ({
      id: `nav-${n.id}`,
      label: `Go to ${n.label}`,
      group: 'Navigate',
      hint: `Alt ${n.key}`,
      run: () => navigate(n.hash),
    }));
    list.push({
      id: 'new-project',
      label: 'New project',
      group: 'Projects',
      run: () => {
        navigate('#/projects');
        setTimeout(() => window.dispatchEvent(new CustomEvent('mockforge:new-project')), 50);
      },
    });
    list.push({ id: 'new-endpoint', label: 'New endpoint', group: 'Endpoints', hint: 'Ctrl N', run: () => {
      if (activeProjectId) navigate({ page: 'builder', projectId: activeProjectId });
      setTimeout(() => window.dispatchEvent(new CustomEvent('mockforge:new-endpoint')), 50);
    } });
    if (activeProjectId) {
      list.push({
        id: 'start-mock',
        label: `Start mock server for "${activeProject?.name ?? 'active project'}"`,
        group: 'Mock server',
        run: () => {
          void api.mock
            .start(activeProjectId, state.settings?.mockPort ?? 4010, 'localhost')
            .then(() => {
              toast('Mock server started', 'success');
              void state.refreshMock();
              navigate({ page: 'mock', projectId: activeProjectId });
            })
            .catch((err: Error) => toast(err.message, 'error'));
        },
      });
    }
    if (mock?.running) {
      list.push({
        id: 'stop-mock',
        label: 'Stop mock server',
        group: 'Mock server',
        run: () => void api.mock.stop().then(() => state.refreshMock()).then(() => toast('Mock server stopped')),
      });
    }
    for (const p of projects.slice(0, 20)) {
      list.push({ id: `open-${p.id}`, label: `Open project: ${p.name}`, group: 'Projects', run: () => { state.setActiveProjectId(p.id); navigate({ page: 'builder', projectId: p.id }); } });
    }
    list.push({ id: 'shortcuts', label: 'Show keyboard shortcuts', group: 'Help', run: () => navigate('#/settings') });
    return list;
  }, [activeProjectId, activeProject, mock?.running, projects, state, toast]);

  const navActive = route.page;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-12 shrink-0 items-center gap-3 border-b border-ink-700 bg-ink-900 px-3">
        <button className="flex items-center gap-2 rounded px-2 py-1 hover:bg-ink-800" onClick={() => navigate('#/dashboard')} aria-label="MockForge home">
          <span className="grid h-6 w-6 place-items-center rounded-md bg-gradient-to-br from-sky-400 to-violet-500 text-xs font-black text-ink-950">M</span>
          <span className="text-sm font-semibold tracking-tight">MockForge</span>
        </button>
        <span className="text-ink-600">/</span>
        <button
          className="max-w-[260px] truncate rounded px-2 py-1 text-sm text-ink-300 hover:bg-ink-800"
          title="Switch project"
          onClick={() => navigate('#/projects')}
        >
          {activeProject?.name ?? 'No project selected'}
        </button>
        <div className="flex-1" />
        {!serverOnline && <span className="rounded bg-rose-500/15 px-2 py-1 text-xs text-rose-300">Server offline</span>}
        <button
          className={`flex items-center gap-2 rounded-full border px-3 py-1 text-xs ${mock?.running ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300' : 'border-ink-600 text-ink-400 hover:bg-ink-800'}`}
          onClick={() => navigate(mock?.running && mock.projectId ? { page: 'mock', projectId: mock.projectId } : { page: 'mock' })}
          title="Mock server status"
        >
          <span className={`h-2 w-2 rounded-full ${mock?.running ? 'animate-pulse bg-emerald-400' : 'bg-ink-500'}`} />
          {mock?.running ? `Mock running · ${mock.url}` : 'Mock stopped'}
        </button>
        <button className="btn-secondary px-2.5 py-1 text-xs" onClick={() => setPaletteOpen(true)}>
          Commands <Kbd>Ctrl K</Kbd>
        </button>
      </header>

      <div className="flex min-h-0 flex-1">
        <nav className="flex w-52 shrink-0 flex-col gap-0.5 border-r border-ink-700 bg-ink-900 p-2" aria-label="Main">
          {NAV.map((n) => {
            const active = navActive === n.id;
            return (
              <button
                key={n.id}
                onClick={() => navigate(n.id === 'builder' && activeProjectId ? { page: 'builder', projectId: activeProjectId } : n.id === 'tester' && activeProjectId ? { page: 'tester', projectId: activeProjectId } : n.id === 'mock' && activeProjectId ? { page: 'mock', projectId: activeProjectId } : n.id === 'docs' && activeProjectId ? { page: 'docs', projectId: activeProjectId } : n.hash)}
                className={`flex items-center gap-3 rounded-md px-3 py-2 text-left text-sm transition-colors ${active ? 'bg-ink-700/70 text-ink-50' : 'text-ink-400 hover:bg-ink-800 hover:text-ink-100'}`}
                aria-current={active ? 'page' : undefined}
              >
                <span className="w-4 text-center text-base leading-none opacity-80">{n.icon}</span>
                <span className="flex-1">{n.label}</span>
                <span className="font-mono text-[10px] text-ink-600">{n.key}</span>
              </button>
            );
          })}
          <div className="mt-auto space-y-1 px-2 pb-1 text-[11px] text-ink-600">
            <div>Offline-first · local data</div>
            <div>{state.settings ? `Mock port ${state.settings.mockPort}` : ''}</div>
          </div>
        </nav>

        <main className="min-h-0 min-w-0 flex-1 overflow-hidden bg-ink-950">
          <PageRouter route={route} />
        </main>
      </div>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} commands={commands} />
      <Toasts />
    </div>
  );
}

function PageRouter({ route }: { route: Route }) {
  switch (route.page) {
    case 'dashboard':
      return <Dashboard />;
    case 'projects':
      return <Projects />;
    case 'builder':
      return <BuilderPage projectId={route.projectId} endpointId={route.endpointId} />;
    case 'tester':
      return <Tester projectId={route.projectId} />;
    case 'mock':
      return <MockServerPage projectId={route.projectId} />;
    case 'docs':
      return <DocsPage projectId={route.projectId} />;
    case 'settings':
      return <SettingsPage />;
  }
}
