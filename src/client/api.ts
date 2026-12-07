import type {
  Project,
  ProjectFile,
  ServerSettings,
  Endpoint,
  HttpMethod,
} from '../shared/schema.js';
import type { ValidationIssue } from '../shared/validation.js';
import type { RequestSpec } from '../shared/codegen.js';
import type { SendResult } from './types.js';

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export interface ProjectSummary {
  id: string;
  name: string;
  description: string;
  endpointCount: number;
  updatedAt: string;
}

export interface MockStatus {
  running: boolean;
  projectId: string | null;
  host: string | null;
  port: number | null;
  url: string | null;
  startedAt: string | null;
  requestCount: number;
  allowLan: boolean;
}

export interface MockLog {
  id: string;
  time: string;
  method: string;
  path: string;
  status: number;
  durationMs: number;
  outcome: string;
  endpointId?: string;
  scenarioName?: string;
  note?: string;
  requestHeaders: Record<string, string>;
  requestBody: string;
  responseBytes: number;
}

export interface HistoryItem {
  id: string;
  createdAt: string;
  projectId: string | null;
  method: string;
  url: string;
  status: number | null;
  durationMs: number;
  sizeBytes: number;
  requestHeaders: Record<string, string>;
  requestBody: string;
  responseHeaders: Record<string, string>;
  responseBody: string;
  error?: string;
}

export interface ExampleInfo {
  id: string;
  name: string;
  description: string;
  endpointCount: number;
}

export interface OpenApiImportResult {
  project: Project;
  warnings: string[];
  stats: { endpoints: number; scenarios: number; folders: number };
  saved: boolean;
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: body !== undefined ? { 'content-type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError('Cannot reach the MockForge server. Is `npm start` (or `npm run dev`) running?', 0);
  }
  const text = await res.text();
  let data: unknown = undefined;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  if (!res.ok) {
    const obj = (data && typeof data === 'object' ? data : {}) as { message?: string; details?: unknown };
    const details = obj.details;
    const msg = obj.message ?? (typeof data === 'string' && data ? data : res.statusText) ?? 'Request failed';
    throw new ApiError(Array.isArray(details) && details.length ? `${msg}: ${details.slice(0, 3).join('; ')}` : msg, res.status, details);
  }
  return data as T;
}

export const api = {
  health: () => request<{ ok: boolean; version: string; node: string; dataDir: string }>('GET', '/api/health'),

  projects: {
    list: () => request<ProjectSummary[]>('GET', '/api/projects'),
    get: (id: string) => request<Project>('GET', `/api/projects/${id}`),
    create: (name: string, template = 'blank', description?: string) =>
      request<Project>('POST', '/api/projects', { name, template, description }),
    save: (project: Project) => request<Project>('PUT', `/api/projects/${project.id}`, project),
    remove: (id: string) => request<{ ok: boolean }>('DELETE', `/api/projects/${id}`),
    duplicate: (id: string) => request<Project>('POST', `/api/projects/${id}/duplicate`),
    importFile: (file: ProjectFile) => request<Project>('POST', '/api/projects/import', file),
    validate: (id: string) => request<{ issues: ValidationIssue[] }>('GET', `/api/projects/${id}/validate`),
    docs: async (id: string): Promise<string> => {
      const res = await fetch(`/api/projects/${id}/docs`);
      if (!res.ok) throw new ApiError('Could not generate documentation', res.status);
      return res.text();
    },
    spec: (id: string, endpointId: string) => request<RequestSpec>('GET', `/api/projects/${id}/spec/${endpointId}`),
  },

  examples: () => request<ExampleInfo[]>('GET', '/api/examples'),

  openapi: {
    import: (content: string, opts: { name?: string; save: boolean }) =>
      request<OpenApiImportResult>('POST', '/api/openapi/import', { content, ...opts }),
  },

  mock: {
    status: () => request<MockStatus>('GET', '/api/mock/status'),
    start: (projectId: string, port: number, host: string) =>
      request<MockStatus>('POST', '/api/mock/start', { projectId, port, host }),
    stop: () => request<MockStatus>('POST', '/api/mock/stop'),
    logs: (limit = 200) => request<MockLog[]>('GET', `/api/mock/logs?limit=${limit}`),
    clearLogs: () => request<{ ok: boolean }>('DELETE', '/api/mock/logs'),
  },

  tester: {
    send: (input: {
      projectId?: string | null;
      method: HttpMethod | 'HEAD' | 'OPTIONS';
      url: string;
      headers: Record<string, string>;
      body: string;
      timeoutMs: number;
    }) => request<SendResult>('POST', '/api/tester/send', input),
  },

  history: {
    list: (limit = 100) => request<HistoryItem[]>('GET', `/api/history?limit=${limit}`),
    clear: () => request<{ ok: boolean }>('DELETE', '/api/history'),
  },

  settings: {
    get: () => request<ServerSettings>('GET', '/api/settings'),
    update: (patch: Partial<ServerSettings>) => request<ServerSettings>('PUT', '/api/settings', patch),
  },
};

export type { Endpoint, HttpMethod };

/** Triggers a browser download for text content. */
export function downloadText(filename: string, content: string, mime = 'application/json'): void {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
