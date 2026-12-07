import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, type MockStatus, type ProjectSummary } from './api.js';
import type { ServerSettings } from '../shared/schema.js';

export type ToastKind = 'success' | 'error' | 'info';
export interface Toast {
  id: number;
  kind: ToastKind;
  message: string;
}

interface AppState {
  toast: (message: string, kind?: ToastKind) => void;
  toasts: Toast[];
  dismissToast: (id: number) => void;
  projects: ProjectSummary[];
  refreshProjects: () => Promise<void>;
  settings: ServerSettings | null;
  refreshSettings: () => Promise<void>;
  mock: MockStatus | null;
  refreshMock: () => Promise<void>;
  activeProjectId: string | null;
  setActiveProjectId: (id: string | null) => void;
  paletteOpen: boolean;
  setPaletteOpen: (open: boolean) => void;
  serverOnline: boolean;
}

const Ctx = createContext<AppState | null>(null);

const ACTIVE_KEY = 'mockforge.activeProject';

export function AppStateProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [settings, setSettings] = useState<ServerSettings | null>(null);
  const [mock, setMock] = useState<MockStatus | null>(null);
  const [serverOnline, setServerOnline] = useState(true);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [activeProjectId, setActiveRaw] = useState<string | null>(() => localStorage.getItem(ACTIVE_KEY));
  const nextToast = useRef(1);

  const setActiveProjectId = useCallback((id: string | null) => {
    setActiveRaw(id);
    if (id) localStorage.setItem(ACTIVE_KEY, id);
    else localStorage.removeItem(ACTIVE_KEY);
  }, []);

  const dismissToast = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  const toast = useCallback(
    (message: string, kind: ToastKind = 'info') => {
      const id = nextToast.current++;
      setToasts((t) => [...t.slice(-4), { id, kind, message }]);
      setTimeout(() => dismissToast(id), kind === 'error' ? 7000 : 3500);
    },
    [dismissToast],
  );

  const refreshProjects = useCallback(async () => {
    try {
      setProjects(await api.projects.list());
      setServerOnline(true);
    } catch {
      setServerOnline(false);
    }
  }, []);

  const refreshSettings = useCallback(async () => {
    try {
      setSettings(await api.settings.get());
    } catch {
      /* surfaced by pages */
    }
  }, []);

  const refreshMock = useCallback(async () => {
    try {
      setMock(await api.mock.status());
    } catch {
      /* offline */
    }
  }, []);

  useEffect(() => {
    void refreshProjects();
    void refreshSettings();
    void refreshMock();
  }, [refreshProjects, refreshSettings, refreshMock]);

  // Keep the mock-server status fresh so the top bar reflects reality.
  useEffect(() => {
    const id = setInterval(() => void refreshMock(), 2000);
    return () => clearInterval(id);
  }, [refreshMock]);

  const value = useMemo<AppState>(
    () => ({
      toast,
      toasts,
      dismissToast,
      projects,
      refreshProjects,
      settings,
      refreshSettings,
      mock,
      refreshMock,
      activeProjectId,
      setActiveProjectId,
      paletteOpen,
      setPaletteOpen,
      serverOnline,
    }),
    [toast, toasts, dismissToast, projects, refreshProjects, settings, refreshSettings, mock, refreshMock, activeProjectId, setActiveProjectId, paletteOpen, serverOnline],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAppState(): AppState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAppState must be used inside AppStateProvider');
  return v;
}
