import type { Endpoint, Project, Scenario, ScenarioKind } from '../../shared/schema.js';
import { parseSchemaText, validateJsonSchema } from '../../shared/jsonschema.js';
import { renderBody, renderString, type TemplateContext } from '../../shared/template.js';
import { Rng } from '../../shared/rng.js';
import { checkAuth } from './auth.js';
import { matchRoute } from './router.js';

export const SCENARIO_OVERRIDE_HEADER = 'x-mockforge-scenario';

export interface EngineRequest {
  method: string;
  path: string;
  query: Record<string, string | string[]>;
  headers: Record<string, string | string[] | undefined>;
  rawBody: string;
}

export type Outcome =
  | 'success'
  | 'scenario'
  | 'no-route'
  | 'method-not-allowed'
  | 'unauthorized'
  | 'rate-limited'
  | 'validation'
  | 'injected-failure'
  | 'no-scenario';

export interface EngineResult {
  action: 'respond' | 'reset' | 'timeout';
  status: number;
  headers: Record<string, string>;
  body: string;
  delayMs: number;
  timeoutMs: number;
  outcome: Outcome;
  endpointId?: string;
  scenarioId?: string;
  scenarioName?: string;
  note?: string;
}

/** Fixed-window-free sliding log rate limiter keyed by endpoint. */
export class RateLimiter {
  private hits = new Map<string, number[]>();

  /** Returns null when allowed, or the number of milliseconds to wait before retrying. */
  hit(key: string, limit: number, windowMs: number, nowMs: number): { retryAfterMs: number } | null {
    const list = (this.hits.get(key) ?? []).filter((t) => t > nowMs - windowMs);
    if (list.length >= limit) {
      this.hits.set(key, list);
      return { retryAfterMs: Math.max(0, list[0] + windowMs - nowMs) };
    }
    list.push(nowMs);
    this.hits.set(key, list);
    return null;
  }

  reset(): void {
    this.hits.clear();
  }
}

export interface EngineContext {
  project: Project;
  now: Date;
  rng: Rng;
  rateLimiter: RateLimiter;
  counters: Map<string, number>;
}

function header(req: EngineRequest, name: string): string | undefined {
  const v = req.headers[name.toLowerCase()];
  return Array.isArray(v) ? v.join(', ') : v;
}

function queryValue(req: EngineRequest, name: string): string | undefined {
  const v = req.query[name];
  if (v === undefined) return undefined;
  return Array.isArray(v) ? v[0] : v;
}

function parseBody(req: EngineRequest): { value?: unknown; error?: string } {
  if (!req.rawBody.trim()) return {};
  try {
    return { value: JSON.parse(req.rawBody) as unknown };
  } catch (err) {
    return { error: (err as Error).message };
  }
}

function getPath(obj: unknown, dotted: string): unknown {
  let cur: unknown = obj;
  for (const part of dotted.split('.')) {
    if (cur === null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

function scalarEquals(actual: unknown, expected: unknown): boolean {
  if (actual === undefined) return false;
  if (typeof actual === 'object') return JSON.stringify(actual) === JSON.stringify(expected);
  return String(actual) === String(expected);
}

/** Checks a scenario's conditional match rules (query, headers, body) against the request. */
export function scenarioMatches(s: Scenario, req: EngineRequest, body: unknown): boolean {
  for (const [k, v] of Object.entries(s.match.query)) {
    const actual = queryValue(req, k);
    if (actual === undefined || actual !== v) return false;
  }
  for (const [k, v] of Object.entries(s.match.headers)) {
    const actual = header(req, k);
    if (actual === undefined || actual !== v) return false;
  }
  for (const [k, v] of Object.entries(s.match.body)) {
    if (!scalarEquals(getPath(body, k), v)) return false;
  }
  return true;
}

function weightedPick(pool: Scenario[], rng: Rng): Scenario | undefined {
  const weighted = pool.filter((s) => s.weight > 0);
  if (weighted.length === 0) return pool[0];
  const total = weighted.reduce((sum, s) => sum + s.weight, 0);
  let roll = rng.next() * total;
  for (const s of weighted) {
    roll -= s.weight;
    if (roll < 0) return s;
  }
  return weighted[weighted.length - 1];
}

function selectScenario(
  endpoint: Endpoint,
  req: EngineRequest,
  body: unknown,
  rng: Rng,
  preferKind?: ScenarioKind,
): Scenario | undefined {
  const override = header(req, SCENARIO_OVERRIDE_HEADER)?.trim();
  if (override) {
    const forced = endpoint.scenarios.find((s) => s.id === override || s.name === override);
    if (forced) return forced;
  }

  const matching = endpoint.scenarios.filter((s) => s.enabled && scenarioMatches(s, req, body));

  if (preferKind) {
    // Failure paths only use scenarios of that kind; otherwise the built-in response applies.
    return matching.find((s) => s.kind === preferKind);
  }

  // Scenarios with explicit match rules are more specific than unconditional ones,
  // so a satisfied rule takes precedence over the default (active) scenario.
  const hasRules = (s: Scenario) =>
    Object.keys(s.match.query).length + Object.keys(s.match.headers).length + Object.keys(s.match.body).length > 0;
  const specific = matching.filter(hasRules);
  const pool = specific.length > 0 ? specific : matching;

  if (endpoint.selectionMode === 'random') return weightedPick(pool, rng);

  const active = endpoint.activeScenarioId ? pool.find((s) => s.id === endpoint.activeScenarioId) : undefined;
  return active ?? pool[0];
}

function jsonResult(
  status: number,
  payload: unknown,
  extra: Partial<EngineResult> & { outcome: Outcome },
  headers: Record<string, string> = {},
): EngineResult {
  return {
    action: 'respond',
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...headers },
    body: JSON.stringify(payload, null, 2),
    delayMs: 0,
    timeoutMs: 0,
    ...extra,
  };
}

/**
 * Decides how a mock request is answered. This function is pure apart from the
 * supplied RNG, rate limiter and counters, so it can be tested without HTTP.
 */
export function handleMockRequest(req: EngineRequest, ctx: EngineContext): EngineResult {
  const { project } = ctx;
  const route = matchRoute(project.endpoints, req.method, req.path);

  if (route.kind === 'none') {
    return jsonResult(404, { error: 'Not Found', message: `No mock route matches ${req.method} ${req.path}` }, { outcome: 'no-route' });
  }
  if (route.kind === 'method-not-allowed') {
    return jsonResult(
      405,
      { error: 'Method Not Allowed', message: `${req.method} is not defined for ${req.path}`, allow: route.allowed },
      { outcome: 'method-not-allowed' },
      { allow: route.allowed.join(', ') },
    );
  }

  const endpoint = route.endpoint;
  const net = endpoint.network;
  const counter = (ctx.counters.get(endpoint.id) ?? 0) + 1;
  ctx.counters.set(endpoint.id, counter);
  const base = { endpointId: endpoint.id };
  const sharedNow = ctx.now;

  const parsed = parseBody(req);
  const body = parsed.value;
  const tctx: TemplateContext = {
    rng: ctx.rng,
    now: sharedNow,
    counter,
    request: {
      method: req.method.toUpperCase(),
      path: req.path,
      params: route.params,
      query: req.query,
      headers: req.headers,
      body,
    },
  };

  // 1. Rate limiting (applies to every request that reaches the endpoint).
  if (net.rateLimit) {
    const denied = ctx.rateLimiter.hit(endpoint.id, net.rateLimit.limit, net.rateLimit.windowMs, sharedNow.getTime());
    if (denied) {
      const retrySec = Math.max(1, Math.ceil(denied.retryAfterMs / 1000));
      const headers = { 'retry-after': String(retrySec), 'x-ratelimit-limit': String(net.rateLimit.limit), 'x-ratelimit-remaining': '0' };
      const sc = selectScenario(endpoint, req, body, ctx.rng, 'rateLimited');
      if (sc) return renderScenario(sc, tctx, { ...base, outcome: 'rate-limited', headers, note: 'rate limit exceeded' });
      return jsonResult(429, { error: 'Too Many Requests', retryAfterSeconds: retrySec }, { ...base, outcome: 'rate-limited', note: 'rate limit exceeded' }, headers);
    }
  }

  // 2. Authentication.
  if (endpoint.authRequired && project.auth.enabled) {
    const auth = checkAuth(project.auth, req);
    if (!auth.ok) {
      const headers: Record<string, string> = auth.challenge && auth.status === 401 ? { 'www-authenticate': auth.challenge } : {};
      const sc = selectScenario(endpoint, req, body, ctx.rng, 'unauthorized');
      if (sc) return renderScenario(sc, tctx, { ...base, outcome: 'unauthorized', headers, note: auth.reason, statusOverride: auth.status });
      return jsonResult(auth.status, { error: auth.status === 401 ? 'Unauthorized' : 'Forbidden', message: auth.reason }, { ...base, outcome: 'unauthorized', note: auth.reason }, headers);
    }
  }

  // 3. Injected network failures.
  if (net.failureRate > 0 && ctx.rng.next() < net.failureRate) {
    return {
      ...base,
      action: net.failureMode === 'timeout' ? 'timeout' : 'reset',
      status: 0,
      headers: {},
      body: '',
      delayMs: 0,
      timeoutMs: net.timeoutMs,
      outcome: 'injected-failure',
      note: net.failureMode === 'timeout' ? `held for ${net.timeoutMs} ms then dropped` : 'connection reset',
    };
  }

  // 4. Request validation.
  const issues = validateRequest(endpoint, req, body, parsed.error);
  if (issues.length > 0) {
    const sc = selectScenario(endpoint, req, body, ctx.rng, 'validation');
    if (sc) return renderScenario(sc, tctx, { ...base, outcome: 'validation', note: issues[0].message });
    return jsonResult(400, { error: 'Validation failed', issues }, { ...base, outcome: 'validation', note: issues[0].message });
  }

  // 5. Normal scenario selection.
  const sc = selectScenario(endpoint, req, body, ctx.rng);
  if (!sc) {
    return jsonResult(501, { error: 'Not Implemented', message: 'No enabled response scenario matches this request' }, { ...base, outcome: 'no-scenario' });
  }
  const jitter = net.jitterMs > 0 ? ctx.rng.int(0, net.jitterMs) : 0;
  return renderScenario(sc, tctx, { ...base, outcome: 'scenario', extraDelay: net.delayMs + jitter });
}

interface RenderOptions {
  endpointId?: string;
  outcome: Outcome;
  headers?: Record<string, string>;
  note?: string;
  statusOverride?: number;
  extraDelay?: number;
}

function renderScenario(sc: Scenario, tctx: TemplateContext, opts: RenderOptions): EngineResult {
  const headers: Record<string, string> = { ...(opts.headers ?? {}) };
  for (const h of sc.headers) {
    if (!h.name.trim()) continue;
    const rendered = renderString(h.value, tctx);
    headers[h.name.toLowerCase()] = typeof rendered === 'string' ? rendered : JSON.stringify(rendered);
  }
  const isJson = sc.contentType.includes('json');
  const { body } = renderBody(sc.body, tctx, isJson);
  if (body && !headers['content-type']) headers['content-type'] = sc.contentType || 'text/plain; charset=utf-8';
  const status = opts.statusOverride ?? sc.statusCode;
  return {
    action: 'respond',
    status,
    headers,
    body: status === 204 || status === 304 ? '' : body,
    delayMs: sc.delayMs + (opts.extraDelay ?? 0),
    timeoutMs: 0,
    outcome: opts.outcome,
    endpointId: opts.endpointId,
    scenarioId: sc.id,
    scenarioName: sc.name,
    note: opts.note,
  };
}

export interface RequestIssue {
  path: string;
  message: string;
}

/** Validates the incoming request against declared parameters, headers and body schema. */
export function validateRequest(
  endpoint: Endpoint,
  req: EngineRequest,
  body: unknown,
  parseError?: string,
): RequestIssue[] {
  const issues: RequestIssue[] = [];
  for (const q of endpoint.queryParams) {
    const v = queryValue(req, q.name);
    if (q.required && (v === undefined || v === '')) issues.push({ path: `query.${q.name}`, message: 'Query parameter is required' });
    else if (v !== undefined && (q.type === 'number' || q.type === 'integer') && !/^-?\d+(\.\d+)?$/.test(v)) {
      issues.push({ path: `query.${q.name}`, message: `Must be a ${q.type}` });
    }
  }
  for (const h of endpoint.requestHeaders) {
    if (h.required && !header(req, h.name)) issues.push({ path: `header.${h.name}`, message: 'Header is required' });
  }
  const schema = parseSchemaText(endpoint.requestBody.schema);
  if (schema.schema) {
    if (parseError !== undefined) {
      issues.push({ path: 'body', message: `Body is not valid JSON: ${parseError}` });
    } else if (body === undefined) {
      issues.push({ path: 'body', message: 'Request body is required' });
    } else {
      issues.push(...validateJsonSchema(schema.schema, body, 'body').map((i) => ({ path: i.path, message: i.message })));
    }
  }
  return issues;
}
