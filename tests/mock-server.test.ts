import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import net from 'node:net';
import { memoryStore, endpoint, scenario } from './helpers.js';
import { MockServerManager } from '../src/server/mock/manager.js';
import { HttpError } from '../src/server/errors.js';
import { ProjectAuthSchema, type Project } from '../src/shared/schema.js';
import { sendRequest } from '../src/server/tester.js';
import { validateProject } from '../src/shared/validation.js';

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const port = (srv.address() as net.AddressInfo).port;
      srv.close(() => resolve(port));
    });
  });
}

const store = memoryStore();
const mock = new MockServerManager(store);

const projectInput = (): Project =>
  store.createProject({
    name: 'Live',
    auth: ProjectAuthSchema.parse({ enabled: true, scheme: 'bearer', validCredentials: ['good'], invalidCredentials: ['revoked'] }),
    endpoints: [
      endpoint({
        method: 'GET',
        path: '/hello/:name',
        pathParams: [{ id: 'p', name: 'name', type: 'string', required: true, example: '', description: '' }],
        scenarios: [scenario({ id: 'ok', name: 'OK', headers: [{ id: 'h', name: 'X-Greeting', value: 'hi {{param.name}}', required: false, description: '' }], body: '{"message":"hello {{param.name}}","q":"{{query.q}}"}' })],
        activeScenarioId: 'ok',
      }),
      endpoint({
        method: 'POST',
        path: '/echo',
        requestBody: { contentType: 'application/json', example: '', schema: '{"type":"object","required":["name"]}' },
        scenarios: [
          scenario({ id: 'echo', name: 'Echo', body: '{"got":"{{body.name}}"}' }),
          scenario({ id: 'v', name: 'Validation', kind: 'validation', statusCode: 422, body: '{"e":1}' }),
        ],
        activeScenarioId: 'echo',
      }),
      endpoint({
        method: 'GET',
        path: '/private',
        authRequired: true,
        scenarios: [scenario({ id: 'ok', name: 'OK', body: '{"secret":true}' })],
        activeScenarioId: 'ok',
      }),
      endpoint({
        method: 'GET',
        path: '/limited',
        scenarios: [scenario({ id: 'ok', name: 'OK' })],
        activeScenarioId: 'ok',
        network: { delayMs: 0, jitterMs: 0, failureRate: 0, failureMode: 'reset', timeoutMs: 5000, rateLimit: { limit: 2, windowMs: 60000 } },
      }),
      endpoint({
        method: 'GET',
        path: '/reset',
        scenarios: [scenario({ id: 'ok', name: 'OK' })],
        activeScenarioId: 'ok',
        network: { delayMs: 0, jitterMs: 0, failureRate: 1, failureMode: 'reset', timeoutMs: 5000, rateLimit: null },
      }),
      endpoint({
        method: 'GET',
        path: '/slow',
        scenarios: [scenario({ id: 'ok', name: 'OK', delayMs: 300 })],
        activeScenarioId: 'ok',
      }),
      endpoint({
        method: 'GET',
        path: '/hang',
        scenarios: [scenario({ id: 'ok', name: 'OK' })],
        activeScenarioId: 'ok',
        network: { delayMs: 0, jitterMs: 0, failureRate: 1, failureMode: 'timeout', timeoutMs: 400, rateLimit: null },
      }),
    ],
  });

let base = '';
let projectId = '';

beforeAll(async () => {
  projectId = projectInput().id;
});

afterAll(async () => {
  await mock.stop();
});

afterEach(() => {
  mock.clearLogs();
});

async function start(): Promise<string> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const port = await freePort();
    try {
      const st = await mock.start({ projectId, port });
      base = st.url!;
      return base;
    } catch (err) {
      if (!(err instanceof HttpError) || err.statusCode !== 409) throw err;
    }
  }
  throw new Error('could not find a free port');
}

describe('mock HTTP server', () => {
  it('starts on the requested port and answers real HTTP requests', async () => {
    await start();
    const res = await fetch(`${base}/hello/world?q=1`);
    expect(res.status).toBe(200);
    expect(res.headers.get('x-greeting')).toBe('hi world');
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(await res.json()).toEqual({ message: 'hello world', q: '1' });
    expect(mock.status()).toMatchObject({ running: true, host: '127.0.0.1' });
  });

  it('parses JSON bodies and uses body-based scenario tokens', async () => {
    await start();
    const res = await fetch(`${base}/echo`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Ada' }) });
    expect(await res.json()).toEqual({ got: 'Ada' });
  });

  it('returns validation failures from the validation scenario', async () => {
    await start();
    const res = await fetch(`${base}/echo`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    expect(res.status).toBe(422);
  });

  it('answers unknown routes with 404 and wrong methods with 405', async () => {
    await start();
    expect((await fetch(`${base}/missing`)).status).toBe(404);
    const wrong = await fetch(`${base}/echo`);
    expect(wrong.status).toBe(405);
    expect(wrong.headers.get('allow')).toBe('POST');
  });

  it('enforces authentication with 401 and 403 for revoked tokens', async () => {
    await start();
    expect((await fetch(`${base}/private`)).status).toBe(401);
    expect((await fetch(`${base}/private`, { headers: { authorization: 'Bearer revoked' } })).status).toBe(403);
    expect((await fetch(`${base}/private`, { headers: { authorization: 'Bearer good' } })).status).toBe(200);
  });

  it('rate limits with 429 and a Retry-After header', async () => {
    await start();
    expect((await fetch(`${base}/limited`)).status).toBe(200);
    expect((await fetch(`${base}/limited`)).status).toBe(200);
    const third = await fetch(`${base}/limited`);
    expect(third.status).toBe(429);
    expect(Number(third.headers.get('retry-after'))).toBeGreaterThan(0);
  });

  it('simulates connection resets as network errors on the client', async () => {
    await start();
    await expect(fetch(`${base}/reset`)).rejects.toThrow();
  });

  it('simulates timeouts by holding the connection before dropping it', async () => {
    await start();
    const t0 = Date.now();
    await expect(fetch(`${base}/hang`, { signal: AbortSignal.timeout(5000) })).rejects.toThrow();
    expect(Date.now() - t0).toBeGreaterThanOrEqual(350);
  });

  it('applies configured response delays', async () => {
    await start();
    const t0 = Date.now();
    await fetch(`${base}/slow`);
    expect(Date.now() - t0).toBeGreaterThanOrEqual(280);
  });

  it('answers CORS preflight requests', async () => {
    await start();
    const res = await fetch(`${base}/echo`, {
      method: 'OPTIONS',
      headers: { origin: 'http://app.test', 'access-control-request-method': 'POST' },
    });
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(res.headers.get('access-control-allow-methods')).toContain('POST');
  });

  it('records request logs with redacted credentials', async () => {
    await start();
    await fetch(`${base}/private`, { headers: { authorization: 'Bearer good' } });
    const [latest] = mock.logs(1);
    expect(latest.path).toBe('/private');
    expect(latest.status).toBe(200);
    expect(latest.requestHeaders.authorization).not.toContain('good');
  });

  it('rejects request bodies above the configured limit', async () => {
    await start();
    const big = 'x'.repeat(1024 * 1024 + 10);
    const res = await fetch(`${base}/echo`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: big });
    expect(res.status).toBe(413);
  });

  it('stops cleanly and refuses connections afterwards', async () => {
    await start();
    const st = await mock.stop();
    expect(st.running).toBe(false);
    await expect(fetch(`${base}/hello/x`)).rejects.toThrow();
  });

  it('handles port conflicts with a clear 409 error', async () => {
    const blocker = net.createServer();
    await new Promise<void>((r) => blocker.listen(0, '127.0.0.1', () => r()));
    const port = (blocker.address() as net.AddressInfo).port;
    try {
      await expect(mock.start({ projectId, port })).rejects.toMatchObject({ statusCode: 409 });
      expect(mock.status().running).toBe(false);
    } finally {
      await new Promise((r) => blocker.close(r));
    }
  });

  it('validates port and host configuration', async () => {
    await expect(mock.start({ projectId, port: 80 })).rejects.toMatchObject({ statusCode: 400 });
    await expect(mock.start({ projectId, port: 4010, host: '0.0.0.0' })).rejects.toThrow(/LAN access is disabled/);
    await expect(mock.start({ projectId, port: 4010, host: '10.1.1.1' as never })).rejects.toThrow(/Host must be/);
    await expect(mock.start({ projectId: 'nope', port: 4010 })).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('request tester', () => {
  it('sends requests to the running mock and reports status, headers and timing', async () => {
    await start();
    const r = await sendRequest({ method: 'GET', url: `${base}/hello/tester?q=2` });
    expect(r.status).toBe(200);
    expect(r.headers['x-greeting']).toBe('hi tester');
    expect(JSON.parse(r.body).message).toBe('hello tester');
    expect(r.durationMs).toBeGreaterThanOrEqual(0);
  });

  it('reports connection errors without throwing', async () => {
    const port = await freePort();
    const r = await sendRequest({ method: 'GET', url: `http://127.0.0.1:${port}/` });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/ECONNREFUSED|fetch failed|connect/i);
  });

  it('rejects non-HTTP schemes and bad URLs', async () => {
    await expect(sendRequest({ method: 'GET', url: 'file:///etc/passwd' })).rejects.toMatchObject({ statusCode: 400 });
    await expect(sendRequest({ method: 'GET', url: 'not a url' })).rejects.toMatchObject({ statusCode: 400 });
    await expect(sendRequest({ method: 'GET', url: 'http://x.test', body: 'nope' })).rejects.toMatchObject({ statusCode: 400 });
  });

  it('bundled example projects validate without errors', async () => {
    const { ProjectFileSchema } = await import('../src/shared/schema.js');
    const fs = await import('node:fs');
    for (const f of ['users-api.json', 'ecommerce-catalog.json']) {
      const file = ProjectFileSchema.parse(JSON.parse(fs.readFileSync(new URL(`../examples/${f}`, import.meta.url), 'utf8')));
      const errors = validateProject(file.project).filter((i) => i.level === 'error');
      expect(errors, f).toEqual([]);
    }
  });
});
