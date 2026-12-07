import type { Endpoint, HttpMethod, Project, Scenario, ScenarioKind } from '../../../shared/schema.js';
import { uid } from '../../../shared/util.js';

export type PresetKey = 'success' | 'created' | 'noContent' | 'unauthorized' | 'notFound' | 'validation' | 'serverError' | 'rateLimited' | 'custom';

interface Preset {
  label: string;
  name: string;
  kind: ScenarioKind;
  statusCode: number;
  body: string;
  weight: number;
  headers?: { name: string; value: string }[];
}

export const SCENARIO_PRESETS: Record<PresetKey, Preset> = {
  success: { label: 'Successful response', name: '200 OK', kind: 'success', statusCode: 200, body: '{\n  "id": "{{uuid}}",\n  "message": "ok"\n}', weight: 70 },
  created: { label: 'Created (201)', name: '201 Created', kind: 'success', statusCode: 201, body: '{\n  "id": "{{uuid}}",\n  "createdAt": "{{now}}"\n}', weight: 70 },
  noContent: { label: 'No content (204)', name: '204 No Content', kind: 'custom', statusCode: 204, body: '', weight: 20 },
  unauthorized: { label: 'Unauthorized (401)', name: '401 Unauthorized', kind: 'unauthorized', statusCode: 401, body: '{\n  "error": "Unauthorized",\n  "message": "Missing or invalid credentials"\n}', weight: 10, headers: [{ name: 'WWW-Authenticate', value: 'Bearer realm="MockForge"' }] },
  notFound: { label: 'Not found (404)', name: '404 Not Found', kind: 'notFound', statusCode: 404, body: '{\n  "error": "NotFound",\n  "message": "Resource does not exist"\n}', weight: 10 },
  validation: { label: 'Validation failure (422)', name: '422 Validation failed', kind: 'validation', statusCode: 422, body: '{\n  "error": "ValidationError",\n  "message": "The request body is invalid"\n}', weight: 10 },
  serverError: { label: 'Server error (500)', name: '500 Internal Server Error', kind: 'serverError', statusCode: 500, body: '{\n  "error": "InternalServerError",\n  "requestId": "{{uuid}}"\n}', weight: 5 },
  rateLimited: { label: 'Rate limited (429)', name: '429 Too Many Requests', kind: 'rateLimited', statusCode: 429, body: '{\n  "error": "TooManyRequests"\n}', weight: 5, headers: [{ name: 'Retry-After', value: '30' }] },
  custom: { label: 'Custom response', name: 'Custom response', kind: 'custom', statusCode: 200, body: '{}', weight: 10 },
};

let counter = 0;
const kvPreset = (name: string, value: string) => ({ id: uid('kv') + (counter++), name, value, required: false, description: '' });

export function makeScenario(key: PresetKey, overrides: Partial<Scenario> = {}): Scenario {
  const p = SCENARIO_PRESETS[key];
  return {
    id: uid('scn'),
    name: p.name,
    kind: p.kind,
    statusCode: p.statusCode,
    headers: (p.headers ?? []).map((h) => kvPreset(h.name, h.value)),
    contentType: p.body ? 'application/json' : 'text/plain',
    body: p.body,
    delayMs: 0,
    weight: p.weight,
    enabled: true,
    match: { query: {}, headers: {}, body: {} },
    ...overrides,
  };
}

export function makeEndpoint(opts: { folderId?: string | null; method?: HttpMethod; path?: string; name?: string } = {}): Endpoint {
  const method = opts.method ?? 'GET';
  const path = opts.path ?? '/new-endpoint';
  const scenario = makeScenario('success');
  return {
    id: uid('ep'),
    folderId: opts.folderId ?? null,
    name: opts.name ?? `${method} ${path}`,
    method,
    path,
    description: '',
    requestHeaders: [],
    queryParams: [],
    pathParams: [],
    requestBody: { contentType: 'application/json', example: '', schema: '' },
    responseSchema: '',
    scenarios: [scenario],
    activeScenarioId: scenario.id,
    selectionMode: 'deterministic',
    authRequired: false,
    network: { delayMs: 0, jitterMs: 0, failureRate: 0, failureMode: 'reset', timeoutMs: 5000, rateLimit: null },
  };
}

export const BUILTIN_TEMPLATES: { name: string; content: string }[] = [
  {
    name: 'User record',
    content: '{\n  "id": "{{uuid}}",\n  "name": "{{name}}",\n  "email": "{{email}}",\n  "phone": "{{phone}}",\n  "address": {{address}}\n}',
  },
  {
    name: 'Paginated list',
    content: '{\n  "data": [\n    { "$repeat": 10, "$item": { "id": "{{uuid}}", "name": "{{name}}" } }\n  ],\n  "page": {{query.page}},\n  "total": {{number:10:500}}\n}',
  },
  {
    name: 'Product list',
    content: '{\n  "items": [\n    { "$repeat": 5, "$item": {{product}} }\n  ]\n}',
  },
  {
    name: 'Error object',
    content: '{\n  "error": "BadRequest",\n  "message": "Describe the problem",\n  "timestamp": "{{now}}"\n}',
  },
  {
    name: 'Empty collection',
    content: '{\n  "data": [],\n  "total": 0\n}',
  },
];

export function ensureProjectShape(p: Project): Project {
  return { ...p, folders: p.folders ?? [], endpoints: p.endpoints ?? [], templates: p.templates ?? [], collections: p.collections ?? [] };
}

/** Compares two projects ignoring server-managed timestamps. */
export function stableJson(p: Project | null): string {
  if (!p) return '';
  const { updatedAt: _u, ...rest } = p;
  void _u;
  return JSON.stringify(rest);
}
