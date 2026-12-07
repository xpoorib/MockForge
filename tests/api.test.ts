import { describe, it, expect, afterAll } from 'vitest';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildApp } from '../src/server/app.js';
import { MockServerManager } from '../src/server/mock/manager.js';
import { memoryStore } from './helpers.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const store = memoryStore();
const mock = new MockServerManager(store);
const appPromise = buildApp({ store, mock, rootDir: root, dataDir: ':memory:', version: 'test', serveWeb: false });

afterAll(async () => {
  await mock.stop();
  (await appPromise).close();
});

describe('control API', () => {
  it('reports health', async () => {
    const app = await appPromise;
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.json()).toMatchObject({ ok: true, version: 'test' });
  });

  it('creates a blank project and lists it', async () => {
    const app = await appPromise;
    const created = await app.inject({ method: 'POST', url: '/api/projects', payload: { name: '  My API  ' } });
    expect(created.statusCode).toBe(201);
    const list = await app.inject({ method: 'GET', url: '/api/projects' });
    expect(list.json().map((p: { name: string }) => p.name)).toContain('My API');
  });

  it('creates projects from bundled examples', async () => {
    const app = await appPromise;
    const examples = (await app.inject({ method: 'GET', url: '/api/examples' })).json();
    expect(examples.map((e: { id: string }) => e.id).sort()).toEqual(['ecommerce-catalog', 'users-api']);
    const created = await app.inject({ method: 'POST', url: '/api/projects', payload: { name: 'From example', template: 'example:users-api' } });
    expect(created.statusCode).toBe(201);
    expect(created.json().endpoints.length).toBeGreaterThan(5);
  });

  it('refuses example ids that try to escape the examples folder', async () => {
    const app = await appPromise;
    const res = await app.inject({ method: 'POST', url: '/api/projects', payload: { name: 'x', template: 'example:../../package' } });
    expect(res.statusCode).toBe(400);
  });

  it('rejects malformed ids in URLs', async () => {
    const app = await appPromise;
    const res = await app.inject({ method: 'GET', url: '/api/projects/..%2Fsecret' });
    expect(res.statusCode).toBe(400);
  });

  it('saves edited projects and rejects mismatched ids', async () => {
    const app = await appPromise;
    const { id } = (await app.inject({ method: 'POST', url: '/api/projects', payload: { name: 'Edit me' } })).json();
    const project = (await app.inject({ method: 'GET', url: `/api/projects/${id}` })).json();
    project.description = 'changed';
    const ok = await app.inject({ method: 'PUT', url: `/api/projects/${id}`, payload: project });
    expect(ok.json().description).toBe('changed');
    const mismatch = await app.inject({ method: 'PUT', url: `/api/projects/${id}`, payload: { ...project, id: 'prj_other' } });
    expect(mismatch.statusCode).toBe(400);
  });

  it('round-trips export and import', async () => {
    const app = await appPromise;
    const { id } = (await app.inject({ method: 'POST', url: '/api/projects', payload: { name: 'Export me', template: 'example:ecommerce-catalog' } })).json();
    const exp = await app.inject({ method: 'GET', url: `/api/projects/${id}/export` });
    expect(exp.headers['content-disposition']).toContain('.mockforge.json');
    const imp = await app.inject({ method: 'POST', url: '/api/projects/import', payload: exp.json() });
    expect(imp.statusCode).toBe(201);
    expect(imp.json().id).not.toBe(id);
    const bad = await app.inject({ method: 'POST', url: '/api/projects/import', payload: { format: 'nope' } });
    expect(bad.statusCode).toBe(400);
  });

  it('imports OpenAPI documents and exports them again', async () => {
    const app = await appPromise;
    const spec = {
      openapi: '3.0.0',
      info: { title: 'Imported' },
      paths: { '/ping': { get: { responses: { '200': { description: 'pong', content: { 'application/json': { example: { ok: true } } } } } } } },
    };
    const res = await app.inject({ method: 'POST', url: '/api/openapi/import', payload: { content: JSON.stringify(spec) } });
    expect(res.statusCode).toBe(201);
    const { project } = res.json();
    const openapi = await app.inject({ method: 'GET', url: `/api/projects/${project.id}/openapi` });
    expect(openapi.json().paths['/ping'].get).toBeDefined();
    const docs = await app.inject({ method: 'GET', url: `/api/projects/${project.id}/docs` });
    expect(docs.body).toContain('GET /ping');
  });

  it('previews OpenAPI imports without saving when save=false', async () => {
    const app = await appPromise;
    const before = (await app.inject({ method: 'GET', url: '/api/projects' })).json().length;
    const res = await app.inject({
      method: 'POST',
      url: '/api/openapi/import',
      payload: { content: JSON.stringify({ openapi: '3.1.0', info: { title: 'Preview' }, paths: {} }), save: false },
    });
    expect(res.json().saved).toBe(false);
    expect((await app.inject({ method: 'GET', url: '/api/projects' })).json().length).toBe(before);
  });

  it('returns clear errors for invalid OpenAPI documents', async () => {
    const app = await appPromise;
    const res = await app.inject({ method: 'POST', url: '/api/openapi/import', payload: { content: '{"swagger":"2.0"}' } });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/Unsupported specification/);
  });

  it('validates settings input', async () => {
    const app = await appPromise;
    const bad = await app.inject({ method: 'PUT', url: '/api/settings', payload: { mockPort: 99999 } });
    expect(bad.statusCode).toBe(400);
    const good = await app.inject({ method: 'PUT', url: '/api/settings', payload: { logLimit: 100 } });
    expect(good.json().logLimit).toBe(100);
  });

  it('refuses to start the mock server on a privileged port', async () => {
    const app = await appPromise;
    const { id } = (await app.inject({ method: 'POST', url: '/api/projects', payload: { name: 'Port test' } })).json();
    const res = await app.inject({ method: 'POST', url: '/api/mock/start', payload: { projectId: id, port: 80 } });
    expect(res.statusCode).toBe(400);
  });

  it('sends test requests through the tester and records history', async () => {
    const app = await appPromise;
    const res = await app.inject({ method: 'POST', url: '/api/tester/send', payload: { method: 'GET', url: 'http://127.0.0.1:1/none', timeoutMs: 500 } });
    expect(res.json().ok).toBe(false);
    const hist = await app.inject({ method: 'GET', url: '/api/history' });
    expect(hist.json()[0].url).toContain('127.0.0.1:1');
  });

  it('returns JSON 404s for unknown API routes', async () => {
    const app = await appPromise;
    const res = await app.inject({ method: 'GET', url: '/api/unknown' });
    expect(res.statusCode).toBe(404);
    expect(res.json().error).toBe('NotFound');
  });

  it('deletes projects', async () => {
    const app = await appPromise;
    const { id } = (await app.inject({ method: 'POST', url: '/api/projects', payload: { name: 'Bye' } })).json();
    expect((await app.inject({ method: 'DELETE', url: `/api/projects/${id}` })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: `/api/projects/${id}` })).statusCode).toBe(404);
  });
});
