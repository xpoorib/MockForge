import { describe, it, expect } from 'vitest';
import { handleMockRequest, scenarioMatches, validateRequest, RateLimiter, SCENARIO_OVERRIDE_HEADER } from '../src/server/mock/engine.js';
import { endpoint, scenario, project, req, ctx } from './helpers.js';
import { ProjectAuthSchema, type Endpoint } from '../src/shared/schema.js';

const userEp = (over: Partial<Endpoint> = {}) =>
  endpoint({
    method: 'GET',
    path: '/users/:id',
    pathParams: [{ id: 'p', name: 'id', type: 'string', required: true, example: '', description: '' }],
    scenarios: [
      scenario({ id: 's-ok', name: 'OK', statusCode: 200, body: '{"id":"{{param.id}}"}', weight: 80 }),
      scenario({ id: 's-404', name: 'Missing', kind: 'notFound', statusCode: 404, body: '{"error":"nope"}', weight: 20, match: { query: {}, headers: {}, body: {} } }),
    ],
    activeScenarioId: 's-ok',
    ...over,
  });

describe('deterministic scenario selection', () => {
  it('uses the active scenario and renders path params', () => {
    const p = project({ endpoints: [userEp()] });
    const r = handleMockRequest(req({ path: '/users/55' }), ctx(p));
    expect(r.status).toBe(200);
    expect(JSON.parse(r.body)).toEqual({ id: '55' });
    expect(r.scenarioName).toBe('OK');
    expect(r.outcome).toBe('scenario');
  });

  it('honours the X-MockForge-Scenario override by id or name', () => {
    const p = project({ endpoints: [userEp()] });
    const byName = handleMockRequest(req({ path: '/users/1', headers: { [SCENARIO_OVERRIDE_HEADER]: 'Missing' } }), ctx(p));
    expect(byName.status).toBe(404);
    const byId = handleMockRequest(req({ path: '/users/1', headers: { [SCENARIO_OVERRIDE_HEADER]: 's-404' } }), ctx(p));
    expect(byId.status).toBe(404);
  });

  it('returns 404 from the router when no route matches', () => {
    const r = handleMockRequest(req({ path: '/nope' }), ctx(project({ endpoints: [userEp()] })));
    expect(r.status).toBe(404);
    expect(r.outcome).toBe('no-route');
  });

  it('returns 405 with an Allow header for wrong methods', () => {
    const r = handleMockRequest(req({ method: 'POST', path: '/users/1' }), ctx(project({ endpoints: [userEp()] })));
    expect(r.status).toBe(405);
    expect(r.headers.allow).toBe('GET');
  });

  it('returns 501 when an endpoint has no scenario', () => {
    const p = project({ endpoints: [endpoint({ method: 'GET', path: '/empty', scenarios: [] })] });
    expect(handleMockRequest(req({ path: '/empty' }), ctx(p)).status).toBe(501);
  });
});

describe('conditional scenario matching', () => {
  it('selects scenarios by query, header and body rules', () => {
    const ep = endpoint({
      method: 'POST',
      path: '/login',
      scenarios: [
        scenario({ id: 'bad', name: 'Bad password', statusCode: 401, match: { query: {}, headers: {}, body: { password: 'wrong' } } }),
        scenario({ id: 'ok', name: 'Success', statusCode: 200 }),
        scenario({ id: 'qs', name: 'Query rule', statusCode: 202, match: { query: { mode: 'async' }, headers: {}, body: {} } }),
      ],
      activeScenarioId: 'ok',
    });
    const p = project({ endpoints: [ep] });
    const bad = handleMockRequest(req({ method: 'POST', path: '/login', rawBody: '{"password":"wrong"}', headers: { 'content-type': 'application/json' } }), ctx(p));
    expect(bad.status).toBe(401);
    const good = handleMockRequest(req({ method: 'POST', path: '/login', rawBody: '{"password":"right"}' }), ctx(p));
    expect(good.status).toBe(200);
    const async = handleMockRequest(req({ method: 'POST', path: '/login', query: { mode: 'async' }, rawBody: '{}' }), ctx(p));
    expect(async.status).toBe(202);
  });

  it('matches nested body paths and headers', () => {
    const s = scenario({ name: 'x', match: { query: {}, headers: { 'x-tier': 'gold' }, body: { 'user.role': 'admin' } } });
    expect(scenarioMatches(s, req({ path: '/', headers: { 'x-tier': 'gold' } }), { user: { role: 'admin' } })).toBe(true);
    expect(scenarioMatches(s, req({ path: '/', headers: { 'x-tier': 'silver' } }), { user: { role: 'admin' } })).toBe(false);
    expect(scenarioMatches(s, req({ path: '/', headers: { 'x-tier': 'gold' } }), { user: { role: 'guest' } })).toBe(false);
  });
});

describe('random scenario selection', () => {
  it('chooses by weight and never picks zero-weight scenarios', () => {
    const ep = endpoint({
      method: 'GET',
      path: '/flip',
      selectionMode: 'random',
      scenarios: [
        scenario({ id: 'a', name: 'A', statusCode: 200, weight: 90 }),
        scenario({ id: 'b', name: 'B', statusCode: 500, weight: 10 }),
        scenario({ id: 'z', name: 'Z', statusCode: 418, weight: 0 }),
      ],
    });
    const p = project({ endpoints: [ep] });
    const counts: Record<number, number> = {};
    for (let i = 0; i < 1000; i++) {
      const r = handleMockRequest(req({ path: '/flip' }), ctx(p, i + 1));
      counts[r.status] = (counts[r.status] ?? 0) + 1;
    }
    expect(counts[418]).toBeUndefined();
    expect(counts[200]).toBeGreaterThan(800);
    expect(counts[500]).toBeGreaterThan(30);
    expect(counts[500]).toBeLessThan(200);
  });
});

describe('authentication in the engine', () => {
  const secured = () =>
    project({
      auth: ProjectAuthSchema.parse({ enabled: true, scheme: 'bearer', validCredentials: ['tok'], invalidCredentials: ['revoked'] }),
      endpoints: [
        endpoint({
          method: 'GET',
          path: '/me',
          authRequired: true,
          scenarios: [
            scenario({ id: 'ok', name: 'OK', statusCode: 200 }),
            scenario({ id: 'unauth', name: 'Unauthorized', kind: 'unauthorized', statusCode: 401, body: '{"e":"unauth"}' }),
          ],
          activeScenarioId: 'ok',
        }),
      ],
    });

  it('uses the unauthorized scenario for missing credentials', () => {
    const r = handleMockRequest(req({ path: '/me' }), ctx(secured()));
    expect(r.status).toBe(401);
    expect(r.scenarioName).toBe('Unauthorized');
    expect(r.headers['www-authenticate']).toContain('Bearer');
  });

  it('serves the active scenario for valid credentials', () => {
    const r = handleMockRequest(req({ path: '/me', headers: { authorization: 'Bearer tok' } }), ctx(secured()));
    expect(r.status).toBe(200);
  });

  it('answers 403 for revoked credentials even without an unauthorized scenario', () => {
    const p = secured();
    p.endpoints[0].scenarios = [];
    p.endpoints[0].activeScenarioId = null;
    const r = handleMockRequest(req({ path: '/me', headers: { authorization: 'Bearer revoked' } }), ctx(p));
    expect(r.status).toBe(403);
    expect(JSON.parse(r.body).error).toBe('Forbidden');
  });

  it('does not enforce auth when the project auth is disabled', () => {
    const p = secured();
    p.auth.enabled = false;
    expect(handleMockRequest(req({ path: '/me' }), ctx(p)).status).toBe(200);
  });
});

describe('request validation', () => {
  const ep = endpoint({
    method: 'POST',
    path: '/items',
    queryParams: [
      { id: 'q1', name: 'page', type: 'integer', required: true, example: '', description: '' },
      { id: 'q2', name: 'filter', type: 'string', required: false, example: '', description: '' },
    ],
    requestHeaders: [{ id: 'h1', name: 'X-Tenant', value: '', required: true, description: '' }],
    requestBody: {
      contentType: 'application/json',
      example: '',
      schema: JSON.stringify({ type: 'object', required: ['sku'], properties: { sku: { type: 'string' }, qty: { type: 'integer', minimum: 1 } } }),
    },
    scenarios: [scenario({ id: 'ok', name: 'OK', statusCode: 201 }), scenario({ id: 'bad', name: 'Validation', kind: 'validation', statusCode: 422, body: '{"e":"v"}' })],
    activeScenarioId: 'ok',
  });

  it('reports missing query, header and body problems', () => {
    const issues = validateRequest(ep, req({ method: 'POST', path: '/items', rawBody: '{"qty":0}' }), { qty: 0 });
    const paths = issues.map((i) => i.path);
    expect(paths).toContain('query.page');
    expect(paths).toContain('header.X-Tenant');
    expect(paths).toContain('body.sku');
    expect(paths).toContain('body.qty');
  });

  it('reports invalid JSON bodies', () => {
    const issues = validateRequest(ep, req({ method: 'POST', path: '/items', rawBody: '{nope' }), undefined, 'Unexpected token');
    expect(issues.map((i) => i.message)).toContain('Body is not valid JSON: Unexpected token');
  });

  it('uses the validation scenario when the request is invalid', () => {
    const r = handleMockRequest(req({ method: 'POST', path: '/items', rawBody: '{"qty":1}' }), ctx(project({ endpoints: [ep] })));
    expect(r.status).toBe(422);
    expect(r.outcome).toBe('validation');
  });

  it('returns a built-in 400 with issues when no validation scenario exists', () => {
    const p = project({ endpoints: [{ ...ep, scenarios: [scenario({ id: 'ok', name: 'OK' })], activeScenarioId: 'ok' }] });
    const r = handleMockRequest(req({ method: 'POST', path: '/items', rawBody: '{}' }), ctx(p));
    expect(r.status).toBe(400);
    expect(JSON.parse(r.body).issues.length).toBeGreaterThan(0);
  });

  it('accepts a fully valid request', () => {
    const r = handleMockRequest(
      req({ method: 'POST', path: '/items', query: { page: '1' }, headers: { 'x-tenant': 'acme' }, rawBody: '{"sku":"A1","qty":2}' }),
      ctx(project({ endpoints: [ep] })),
    );
    expect(r.status).toBe(201);
  });
});

describe('network simulation', () => {
  it('enforces rate limits with 429 and Retry-After', () => {
    const ep = endpoint({
      method: 'GET',
      path: '/rl',
      scenarios: [scenario({ id: 'ok', name: 'OK' })],
      activeScenarioId: 'ok',
      network: { delayMs: 0, jitterMs: 0, failureRate: 0, failureMode: 'reset', timeoutMs: 5000, rateLimit: { limit: 2, windowMs: 60000 } },
    });
    const p = project({ endpoints: [ep] });
    const c = ctx(p);
    expect(handleMockRequest(req({ path: '/rl' }), c).status).toBe(200);
    expect(handleMockRequest(req({ path: '/rl' }), c).status).toBe(200);
    const limited = handleMockRequest(req({ path: '/rl' }), c);
    expect(limited.status).toBe(429);
    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('sliding window frees capacity after the window passes', () => {
    const rl = new RateLimiter();
    expect(rl.hit('e', 1, 1000, 0)).toBeNull();
    expect(rl.hit('e', 1, 1000, 500)).not.toBeNull();
    expect(rl.hit('e', 1, 1000, 1001)).toBeNull();
  });

  it('injects connection resets and timeouts at the configured rate', () => {
    const mk = (mode: 'reset' | 'timeout') =>
      endpoint({
        method: 'GET',
        path: '/flaky',
        scenarios: [scenario({ id: 'ok', name: 'OK' })],
        activeScenarioId: 'ok',
        network: { delayMs: 0, jitterMs: 0, failureRate: 1, failureMode: mode, timeoutMs: 1234, rateLimit: null },
      });
    const reset = handleMockRequest(req({ path: '/flaky' }), ctx(project({ endpoints: [mk('reset')] })));
    expect(reset.action).toBe('reset');
    const timeout = handleMockRequest(req({ path: '/flaky' }), ctx(project({ endpoints: [mk('timeout')] })));
    expect(timeout.action).toBe('timeout');
    expect(timeout.timeoutMs).toBe(1234);
  });

  it('applies scenario and network delays', () => {
    const ep = endpoint({
      method: 'GET',
      path: '/slow',
      scenarios: [scenario({ id: 'ok', name: 'OK', delayMs: 100 })],
      activeScenarioId: 'ok',
      network: { delayMs: 50, jitterMs: 0, failureRate: 0, failureMode: 'reset', timeoutMs: 5000, rateLimit: null },
    });
    expect(handleMockRequest(req({ path: '/slow' }), ctx(project({ endpoints: [ep] }))).delayMs).toBe(150);
  });

  it('renders counter tokens per endpoint', () => {
    const ep = endpoint({ method: 'GET', path: '/c', scenarios: [scenario({ id: 'ok', name: 'OK', body: '{"n": {{counter}}}' })], activeScenarioId: 'ok' });
    const c = ctx(project({ endpoints: [ep] }));
    handleMockRequest(req({ path: '/c' }), c);
    expect(JSON.parse(handleMockRequest(req({ path: '/c' }), c).body)).toEqual({ n: 2 });
  });

  it('is reproducible for a fixed project seed', () => {
    const ep = endpoint({ method: 'GET', path: '/u', scenarios: [scenario({ id: 'ok', name: 'OK', body: '{"u":"{{name}}"}' })], activeScenarioId: 'ok' });
    const a = handleMockRequest(req({ path: '/u' }), ctx(project({ endpoints: [ep] }), 77)).body;
    const b = handleMockRequest(req({ path: '/u' }), ctx(project({ endpoints: [ep] }), 77)).body;
    expect(a).toBe(b);
  });
});
