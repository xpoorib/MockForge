import Fastify, { type FastifyInstance, type FastifyRequest, type FastifyReply } from 'fastify';
import type { Socket } from 'node:net';
import { randomUUID } from 'node:crypto';
import type { Store } from '../store.js';
import { HttpError } from '../errors.js';
import { handleMockRequest, RateLimiter, type EngineRequest, type EngineResult } from './engine.js';
import { Rng } from '../../shared/rng.js';
import type { ServerSettings } from '../../shared/schema.js';
import { errorMessage } from '../../shared/util.js';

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

export interface MockLogEntry {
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

const REDACTED_HEADERS = new Set(['authorization', 'cookie', 'x-api-key', 'proxy-authorization']);
const LOG_BODY_LIMIT = 2000;

function toQuery(search: string): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  for (const [k, v] of new URLSearchParams(search)) {
    const prev = out[k];
    if (prev === undefined) out[k] = v;
    else out[k] = Array.isArray(prev) ? [...prev, v] : [prev, v];
  }
  return out;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Resolves the CORS origin to reflect for a request, or null when the origin is not allowed. */
export function allowedOrigin(settings: ServerSettings['cors'], origin: string | undefined): string | null {
  if (!origin) return settings.origins.includes('*') && !settings.allowCredentials ? '*' : null;
  if (settings.origins.includes('*')) return settings.allowCredentials ? origin : '*';
  return settings.origins.includes(origin) ? origin : null;
}

export function corsHeaders(settings: ServerSettings['cors'], origin: string | undefined): Record<string, string> {
  if (!settings.enabled) return {};
  const allow = allowedOrigin(settings, origin);
  if (!allow) return {};
  const h: Record<string, string> = {
    'access-control-allow-origin': allow,
    'access-control-allow-methods': settings.methods,
    'access-control-allow-headers': settings.headers,
    'access-control-expose-headers': 'Content-Length,Content-Type,Retry-After,X-RateLimit-Limit,X-RateLimit-Remaining',
    'access-control-max-age': String(settings.maxAge),
    vary: 'Origin',
  };
  if (settings.allowCredentials) h['access-control-allow-credentials'] = 'true';
  return h;
}

/**
 * Owns the single running mock server: a real Fastify HTTP listener bound to the
 * configured host and port, plus request logging and runtime state.
 */
export class MockServerManager {
  private app: FastifyInstance | null = null;
  private state: MockStatus = {
    running: false,
    projectId: null,
    host: null,
    port: null,
    url: null,
    startedAt: null,
    requestCount: 0,
    allowLan: false,
  };
  private logBuffer: MockLogEntry[] = [];
  private rateLimiter = new RateLimiter();
  private counters = new Map<string, number>();
  /** One RNG per server session: a seeded project yields a reproducible sequence, not the same roll per request. */
  private rng: Rng = new Rng(null);
  private openSockets = new Set<Socket>();
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly store: Store) {}

  status(): MockStatus {
    return { ...this.state };
  }

  logs(limit = 200): MockLogEntry[] {
    return this.logBuffer.slice(-limit).reverse();
  }

  clearLogs(): void {
    this.logBuffer = [];
  }

  /** Serialises start/stop so concurrent requests cannot race on the listener. */
  private serial<T>(task: () => Promise<T>): Promise<T> {
    const next = this.queue.then(task, task);
    this.queue = next.catch(() => undefined);
    return next;
  }

  start(input: { projectId: string; port: number; host?: string }): Promise<MockStatus> {
    return this.serial(() => this.doStart(input));
  }

  stop(): Promise<MockStatus> {
    return this.serial(() => this.doStop());
  }

  private async doStart(input: { projectId: string; port: number; host?: string }): Promise<MockStatus> {
    const settings = this.store.getSettings();
    if (!Number.isInteger(input.port) || input.port < 1024 || input.port > 65535) {
      throw new HttpError(400, 'Port must be an integer between 1024 and 65535');
    }
    const requested = input.host ?? '127.0.0.1';
    const host = requested === 'localhost' ? '127.0.0.1' : requested;
    if (host !== '127.0.0.1' && host !== '0.0.0.0') {
      throw new HttpError(400, 'Host must be 127.0.0.1 (localhost only) or 0.0.0.0 (LAN)');
    }
    if (host === '0.0.0.0' && !settings.allowLan) {
      throw new HttpError(400, 'LAN access is disabled. Enable "Allow LAN access" in Settings first.');
    }
    if (!this.store.hasProject(input.projectId)) throw new HttpError(404, `Project "${input.projectId}" not found`);

    await this.doStop();

    const app = Fastify({
      logger: false,
      bodyLimit: settings.maxRequestBytes,
      requestTimeout: 0,
      connectionTimeout: 0,
    });
    // Keep the exact bytes of every body so the engine can validate and template it.
    app.removeAllContentTypeParsers();
    app.addContentTypeParser('*', { parseAs: 'buffer' }, (_req, body, done) => done(null, body));

    app.addHook('onRequest', async (req, reply) => {
      const cors = this.store.getSettings().cors;
      const origin = req.headers.origin;
      const ch = corsHeaders(cors, typeof origin === 'string' ? origin : undefined);
      for (const [k, v] of Object.entries(ch)) reply.header(k, v);
      if (req.method === 'OPTIONS' && cors.enabled) {
        reply.code(204).send();
        return reply;
      }
      return undefined;
    });

    app.setErrorHandler((err: Error & { statusCode?: number; code?: string }, req, reply) => {
      const status = err.statusCode && err.statusCode >= 400 ? err.statusCode : 500;
      const message = status === 413 ? 'Request body exceeds the configured limit' : status < 500 ? err.message : 'Internal mock server error';
      this.record(req, { status, outcome: 'error', durationMs: 0, note: err.message, responseBytes: 0 }, '');
      void reply.code(status).type('application/json').send({ error: err.code ?? 'MockError', message });
    });

    app.setNotFoundHandler((req: FastifyRequest, reply: FastifyReply) => this.handle(req, reply));

    try {
      await app.listen({ port: input.port, host });
    } catch (err) {
      await app.close().catch(() => undefined);
      const code = (err as NodeJS.ErrnoException).code;
      if (code === 'EADDRINUSE') {
        throw new HttpError(409, `Port ${input.port} is already in use. Choose a different port.`);
      }
      if (code === 'EACCES') throw new HttpError(403, `Permission denied for port ${input.port}`);
      throw new HttpError(500, `Could not start mock server: ${errorMessage(err)}`);
    }

    this.app = app;
    this.rateLimiter.reset();
    this.counters.clear();
    this.rng = new Rng(this.store.getProject(input.projectId).seed);
    const shownHost = host === '0.0.0.0' ? 'localhost' : host;
    this.state = {
      running: true,
      projectId: input.projectId,
      host,
      port: input.port,
      url: `http://${shownHost}:${input.port}`,
      startedAt: new Date().toISOString(),
      requestCount: 0,
      allowLan: settings.allowLan,
    };
    return this.status();
  }

  private async doStop(): Promise<MockStatus> {
    const app = this.app;
    if (app) {
      for (const s of this.openSockets) s.destroy();
      this.openSockets.clear();
      this.app = null;
      await app.close().catch(() => undefined);
    }
    this.state = { ...this.state, running: false, projectId: null, host: null, port: null, url: null, startedAt: null };
    return this.status();
  }

  private async handle(req: FastifyRequest, reply: FastifyReply): Promise<void> {
    const started = performance.now();
    const projectId = this.state.projectId;
    if (!projectId) {
      await reply.code(503).send({ error: 'Service Unavailable', message: 'No mock project is running' });
      return;
    }

    let rawBody = '';
    if (Buffer.isBuffer(req.body)) rawBody = req.body.toString('utf8');
    const url = req.url;
    const qIndex = url.indexOf('?');
    const pathname = qIndex === -1 ? url : url.slice(0, qIndex);
    const search = qIndex === -1 ? '' : url.slice(qIndex + 1);

    let result: EngineResult;
    try {
      const project = this.store.getProject(projectId);
      const engineReq: EngineRequest = {
        method: req.method,
        path: pathname,
        query: toQuery(search),
        headers: req.headers,
        rawBody,
      };
      result = handleMockRequest(engineReq, {
        project,
        now: new Date(),
        rng: this.rng,
        rateLimiter: this.rateLimiter,
        counters: this.counters,
      });
    } catch (err) {
      result = {
        action: 'respond',
        status: 500,
        headers: { 'content-type': 'application/json; charset=utf-8' },
        body: JSON.stringify({ error: 'Internal Server Error', message: errorMessage(err) }),
        delayMs: 0,
        timeoutMs: 0,
        outcome: 'error' as EngineResult['outcome'],
        note: errorMessage(err),
      };
    }
    this.state.requestCount += 1;

    if (result.delayMs > 0) await sleep(result.delayMs);

    const socket = req.raw.socket;
    if (result.action === 'reset' || result.action === 'timeout') {
      reply.hijack();
      this.record(req, { status: 0, outcome: result.outcome, durationMs: performance.now() - started, note: result.note, responseBytes: 0, endpointId: result.endpointId }, rawBody);
      if (result.action === 'reset') {
        socket.destroy();
      } else {
        this.openSockets.add(socket);
        const timer = setTimeout(() => {
          this.openSockets.delete(socket);
          socket.destroy();
        }, result.timeoutMs);
        timer.unref();
        socket.once('close', () => {
          clearTimeout(timer);
          this.openSockets.delete(socket);
        });
      }
      return;
    }

    reply.code(result.status);
    for (const [k, v] of Object.entries(result.headers)) reply.header(k, v);
    const hasBody = result.body.length > 0 && result.status !== 204 && result.status !== 304;
    this.record(req, {
      status: result.status,
      outcome: result.outcome,
      durationMs: performance.now() - started,
      endpointId: result.endpointId,
      scenarioName: result.scenarioName,
      note: result.note,
      responseBytes: Buffer.byteLength(result.body),
    }, rawBody);
    await reply.send(hasBody ? result.body : undefined);
  }

  private record(
    req: FastifyRequest,
    info: { status: number; outcome: string; durationMs: number; note?: string; responseBytes: number; endpointId?: string; scenarioName?: string },
    rawBody: string,
  ): void {
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries(req.headers)) {
      if (v === undefined) continue;
      headers[k] = REDACTED_HEADERS.has(k) ? '••••••' : Array.isArray(v) ? v.join(', ') : v;
    }
    const limit = this.store.getSettings().logLimit;
    this.logBuffer.push({
      id: randomUUID(),
      time: new Date().toISOString(),
      method: req.method,
      path: req.url,
      status: info.status,
      durationMs: Math.round(info.durationMs * 10) / 10,
      outcome: info.outcome,
      endpointId: info.endpointId,
      scenarioName: info.scenarioName,
      note: info.note,
      requestHeaders: headers,
      requestBody: rawBody.length > LOG_BODY_LIMIT ? rawBody.slice(0, LOG_BODY_LIMIT) + '…' : rawBody,
      responseBytes: info.responseBytes,
    });
    if (this.logBuffer.length > limit) this.logBuffer.splice(0, this.logBuffer.length - limit);
  }
}
