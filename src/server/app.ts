import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import fastifyStatic from '@fastify/static';
import fs from 'node:fs';
import path from 'node:path';
import { z, ZodError } from 'zod';
import { ProjectSchema, ServerSettingsSchema, HTTP_METHODS, ProjectFileSchema, type Project } from '../shared/schema.js';
import { validateProject } from '../shared/validation.js';
import { buildDocModel, docsToMarkdown } from '../shared/docs.js';
import { buildRequestSpec } from '../shared/codegen.js';
import type { Store } from './store.js';
import { NotFoundError, ValidationError } from './store.js';
import type { MockServerManager } from './mock/manager.js';
import { HttpError } from './errors.js';
import { importOpenApi, exportOpenApi } from './openapi.js';
import { sendRequest } from './tester.js';
import { LIMITS } from '../shared/schema.js';

export interface AppDeps {
  store: Store;
  mock: MockServerManager;
  /** Repository root: used to locate bundled examples and the built web app. */
  rootDir: string;
  dataDir: string;
  version: string;
  /** Serve the built SPA from dist/ when present. */
  serveWeb?: boolean;
}

const ID = z.string().min(1).max(100).regex(/^[A-Za-z0-9_\-]+$/, 'Invalid id');
const EXAMPLE_ID = z.string().regex(/^[a-z0-9-]{1,64}$/, 'Invalid example id');

function parseBody<T extends z.ZodTypeAny>(schema: T, body: unknown): z.infer<T> {
  const res = schema.safeParse(body ?? {});
  if (!res.success) {
    throw new ValidationError('Invalid request', res.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`));
  }
  return res.data;
}

function exampleDir(rootDir: string): string {
  return path.join(rootDir, 'examples');
}

function listExamples(rootDir: string): { id: string; name: string; description: string; endpointCount: number }[] {
  const dir = exampleDir(rootDir);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => /^[a-z0-9-]+\.json$/.test(f))
    .sort()
    .flatMap((f) => {
      try {
        const file = ProjectFileSchema.parse(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
        return [{ id: f.replace(/\.json$/, ''), name: file.project.name, description: file.project.description, endpointCount: file.project.endpoints.length }];
      } catch {
        return [];
      }
    });
}

function readExample(rootDir: string, id: string): unknown {
  const checked = EXAMPLE_ID.safeParse(id);
  if (!checked.success) throw new ValidationError('Invalid example id');
  const parsedId = checked.data;
  const file = path.join(exampleDir(rootDir), `${parsedId}.json`);
  if (!fs.existsSync(file)) throw new NotFoundError(`Example "${parsedId}" not found`);
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function blankProject(name: string, description = ''): Partial<Project> & { name: string } {
  return ProjectSchema.parse({ name, description });
}

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const { store, mock } = deps;
  const app = Fastify({ logger: false, bodyLimit: 6 * 1024 * 1024 });

  app.setErrorHandler((err: Error & { statusCode?: number; code?: string; details?: unknown }, _req, reply) => {
    const zod = err instanceof ZodError;
    const status = zod ? 400 : typeof err.statusCode === 'number' && err.statusCode >= 400 ? err.statusCode : 500;
    const message = status >= 500 ? 'Internal server error' : zod ? 'Invalid request' : err.message;
    if (status >= 500) console.error(err);
    void reply.code(status).send({ error: err.name === 'Error' ? 'Error' : err.name, message, details: err.details ?? undefined });
  });

  app.setNotFoundHandler((req: FastifyRequest, reply: FastifyReply) => {
    if (req.url.startsWith('/api/') || !deps.serveWeb) {
      return reply.code(404).send({ error: 'NotFound', message: `No route for ${req.method} ${req.url}` });
    }
    return reply.sendFile('index.html');
  });

  // ---- health & settings ----------------------------------------------------
  app.get('/api/health', async () => ({ ok: true, version: deps.version, node: process.version, dataDir: deps.dataDir }));

  app.get('/api/settings', async () => store.getSettings());
  app.put('/api/settings', async (req) => {
    const patch = parseBody(ServerSettingsSchema.partial(), req.body);
    return store.updateSettings(patch);
  });

  // ---- projects -------------------------------------------------------------
  app.get('/api/projects', async () => store.listProjects());

  app.post('/api/projects', async (req, reply) => {
    const body = parseBody(
      z.object({
        name: z.string().trim().min(1).max(LIMITS.maxNameLength),
        description: z.string().max(5000).optional(),
        template: z.string().max(100).optional(),
      }),
      req.body,
    );
    const template = body.template ?? 'blank';
    if (template.startsWith('example:')) {
      const file = ProjectFileSchema.parse(readExample(deps.rootDir, template.slice(8)));
      const project = store.createProject({ ...file.project, name: body.name });
      return reply.code(201).send(project);
    }
    const project = store.createProject(blankProject(body.name, body.description));
    return reply.code(201).send(project);
  });

  app.get('/api/projects/:id', async (req) => store.getProject(parseBody(ID, (req.params as { id: string }).id)));

  app.put('/api/projects/:id', async (req) => {
    const id = parseBody(ID, (req.params as { id: string }).id);
    const body = req.body as Record<string, unknown> | undefined;
    if (!body || typeof body !== 'object') throw new ValidationError('Project body is required');
    if (body.id !== undefined && body.id !== id) throw new ValidationError('Project id in body does not match the URL');
    if (!store.hasProject(id)) throw new NotFoundError(`Project "${id}" not found`);
    return store.saveProject({ ...body, id });
  });

  app.delete('/api/projects/:id', async (req) => {
    const id = parseBody(ID, (req.params as { id: string }).id);
    if (mock.status().projectId === id) await mock.stop();
    store.deleteProject(id);
    return { ok: true };
  });

  app.post('/api/projects/:id/duplicate', async (req, reply) => {
    const id = parseBody(ID, (req.params as { id: string }).id);
    return reply.code(201).send(store.duplicateProject(id));
  });

  app.get('/api/projects/:id/export', async (req, reply) => {
    const id = parseBody(ID, (req.params as { id: string }).id);
    const file = store.exportProject(id);
    const safe = file.project.name.replace(/[^A-Za-z0-9_-]+/g, '-').slice(0, 60) || 'project';
    return reply.header('content-disposition', `attachment; filename="${safe}.mockforge.json"`).send(file);
  });

  app.post('/api/projects/import', async (req, reply) => {
    const project = store.importProject(req.body);
    return reply.code(201).send(project);
  });

  app.get('/api/projects/:id/validate', async (req) => {
    const id = parseBody(ID, (req.params as { id: string }).id);
    return { issues: validateProject(store.getProject(id)) };
  });

  app.get('/api/projects/:id/openapi', async (req, reply) => {
    const id = parseBody(ID, (req.params as { id: string }).id);
    const project = store.getProject(id);
    return reply.header('content-disposition', 'attachment; filename="openapi.json"').send(exportOpenApi(project));
  });

  app.get('/api/projects/:id/docs', async (req, reply) => {
    const id = parseBody(ID, (req.params as { id: string }).id);
    const md = docsToMarkdown(buildDocModel(store.getProject(id)));
    return reply.type('text/markdown; charset=utf-8').send(md);
  });

  app.get('/api/projects/:id/spec/:endpointId', async (req) => {
    const params = req.params as { id: string; endpointId: string };
    const project = store.getProject(parseBody(ID, params.id));
    const ep = project.endpoints.find((e) => e.id === params.endpointId);
    if (!ep) throw new NotFoundError('Endpoint not found');
    return buildRequestSpec(project, ep, 'http://localhost:4010');
  });

  // ---- OpenAPI ---------------------------------------------------------------
  app.post('/api/openapi/import', async (req, reply) => {
    const body = parseBody(
      z.object({
        content: z.string().min(1).max(LIMITS.maxProjectImportBytes),
        name: z.string().max(LIMITS.maxNameLength).optional(),
        save: z.boolean().default(true),
      }),
      req.body,
    );
    const result = importOpenApi(body.content, body.name);
    if (!body.save) return reply.send({ ...result, saved: false });
    const project = store.saveProject({ ...result.project, id: undefined });
    return reply.code(201).send({ ...result, project, saved: true });
  });

  // ---- examples --------------------------------------------------------------
  app.get('/api/examples', async () => listExamples(deps.rootDir));

  // ---- mock server -----------------------------------------------------------
  app.get('/api/mock/status', async () => mock.status());

  app.post('/api/mock/start', async (req) => {
    const body = parseBody(
      z.object({
        projectId: ID,
        port: z.number().int().min(1024, 'Port must be 1024 or higher').max(65535, 'Port must be 65535 or lower'),
        host: z.enum(['127.0.0.1', '0.0.0.0', 'localhost']).optional(),
      }),
      req.body,
    );
    return mock.start({ projectId: body.projectId, port: body.port, host: body.host });
  });

  app.post('/api/mock/stop', async () => mock.stop());

  app.get('/api/mock/logs', async (req) => {
    const q = parseBody(z.object({ limit: z.coerce.number().int().min(1).max(2000).default(200) }), req.query);
    return mock.logs(q.limit);
  });

  app.delete('/api/mock/logs', async () => {
    mock.clearLogs();
    return { ok: true };
  });

  // ---- tester & history ------------------------------------------------------
  app.post('/api/tester/send', async (req) => {
    const body = parseBody(
      z.object({
        projectId: ID.optional().nullable(),
        method: z.enum(HTTP_METHODS.concat(['HEAD', 'OPTIONS'] as never) as unknown as [string, ...string[]]),
        url: z.string().min(1).max(2000),
        headers: z.record(z.string().max(200), z.string().max(8000)).default({}),
        body: z.string().max(LIMITS.maxBodyChars).default(''),
        timeoutMs: z.number().int().min(100).max(120_000).default(15_000),
      }),
      req.body,
    );
    const result = await sendRequest(body);
    store.addHistory({
      projectId: body.projectId ?? null,
      method: body.method,
      url: result.url,
      status: result.error ? null : result.status,
      durationMs: result.durationMs,
      sizeBytes: result.sizeBytes,
      requestHeaders: body.headers,
      requestBody: body.body,
      responseHeaders: result.headers,
      responseBody: result.body.slice(0, 100_000),
      error: result.error,
    });
    return result;
  });

  app.get('/api/history', async (req) => {
    const q = parseBody(z.object({ limit: z.coerce.number().int().min(1).max(500).default(100) }), req.query);
    return store.listHistory(q.limit);
  });

  app.delete('/api/history', async () => {
    store.clearHistory();
    return { ok: true };
  });

  // ---- static web app --------------------------------------------------------
  const distDir = path.join(deps.rootDir, 'dist');
  if (deps.serveWeb && fs.existsSync(path.join(distDir, 'index.html'))) {
    await app.register(fastifyStatic, { root: distDir, prefix: '/', wildcard: false });
  } else {
    deps.serveWeb = false;
  }

  void HttpError;
  return app;
}
