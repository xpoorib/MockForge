import { HttpError } from './errors.js';

export interface SendInput {
  method: string;
  url: string;
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
}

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

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
const MAX_RESPONSE_BYTES = 5 * 1024 * 1024;
const MAX_TIMEOUT_MS = 120_000;

/** Sends a request from the server (so browser CORS rules do not apply) and measures it. */
export async function sendRequest(input: SendInput): Promise<SendResult> {
  const method = input.method.toUpperCase();
  if (!METHODS.includes(method)) throw new HttpError(400, `Unsupported method ${method}`);
  let target: URL;
  try {
    target = new URL(input.url);
  } catch {
    throw new HttpError(400, 'URL must be an absolute http:// or https:// address');
  }
  if (target.protocol !== 'http:' && target.protocol !== 'https:') {
    throw new HttpError(400, 'Only http:// and https:// URLs can be sent');
  }
  if (input.body && (method === 'GET' || method === 'HEAD')) {
    throw new HttpError(400, `${method} requests cannot have a body`);
  }
  const timeoutMs = Math.min(MAX_TIMEOUT_MS, Math.max(100, input.timeoutMs ?? 15_000));
  const started = performance.now();
  try {
    const res = await fetch(target, {
      method,
      headers: input.headers,
      body: input.body && method !== 'GET' && method !== 'HEAD' ? input.body : undefined,
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    });
    const buf = Buffer.from(await res.arrayBuffer());
    const truncated = buf.byteLength > MAX_RESPONSE_BYTES;
    const slice = truncated ? buf.subarray(0, MAX_RESPONSE_BYTES) : buf;
    const headers: Record<string, string> = {};
    res.headers.forEach((v, k) => {
      headers[k] = v;
    });
    return {
      ok: res.ok,
      status: res.status,
      statusText: res.statusText,
      headers,
      body: slice.toString('utf8'),
      sizeBytes: buf.byteLength,
      durationMs: Math.round((performance.now() - started) * 10) / 10,
      url: target.toString(),
      truncated,
    };
  } catch (err) {
    const e = err as Error & { cause?: { code?: string; message?: string } };
    const reason =
      e.name === 'TimeoutError' || e.name === 'AbortError'
        ? `Timed out after ${timeoutMs} ms`
        : e.cause?.code
          ? `${e.cause.code}: ${e.cause.message ?? 'connection failed'}`
          : e.message;
    return {
      ok: false,
      status: 0,
      statusText: '',
      headers: {},
      body: '',
      sizeBytes: 0,
      durationMs: Math.round((performance.now() - started) * 10) / 10,
      url: target.toString(),
      truncated: false,
      error: reason,
    };
  }
}
