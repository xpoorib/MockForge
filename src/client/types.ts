export interface SendResult {
  ok: boolean;
  status: number;
  statusText: string;
  headers: Record<string, string>;
  body: string;
  sizeBytes: number;
  durationMs: number;
  url: string;
  truncated: boolean;
  error?: string;
}

export type PageId = 'dashboard' | 'projects' | 'builder' | 'tester' | 'mock' | 'docs' | 'settings';

export type Route =
  | { page: 'dashboard' }
  | { page: 'projects' }
  | { page: 'builder'; projectId?: string; endpointId?: string }
  | { page: 'tester'; projectId?: string }
  | { page: 'mock'; projectId?: string }
  | { page: 'docs'; projectId?: string }
  | { page: 'settings' };
