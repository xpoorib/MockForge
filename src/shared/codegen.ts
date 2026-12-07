import type { Endpoint, Project, Scenario } from './schema.js';
import { normalizePath } from './validation.js';
import { sampleForParam } from './examples.js';

export interface RequestSpec {
  method: string;
  url: string;
  headers: Record<string, string>;
  body?: string;
  contentType?: string;
  /** Example response body used to type the TypeScript output. */
  responseExample?: string;
  name: string;
}

export type SnippetLanguage = 'fetch' | 'axios' | 'typescript' | 'curl';

export const SNIPPET_LANGUAGES: { id: SnippetLanguage; label: string }[] = [
  { id: 'fetch', label: 'JavaScript (fetch)' },
  { id: 'axios', label: 'Axios' },
  { id: 'typescript', label: 'TypeScript' },
  { id: 'curl', label: 'cURL' },
];

function sampleCredential(project: Project): string {
  return project.auth.validCredentials[0] ?? 'YOUR_CREDENTIAL';
}

/** Builds a concrete example request for an endpoint against a base URL. */
export function buildRequestSpec(project: Project, ep: Endpoint, baseUrl: string): RequestSpec {
  let path = normalizePath(ep.path);
  for (const p of ep.pathParams) {
    path = path.replace(`:${p.name}`, encodeURIComponent(sampleForParam(p.type, p.example)));
  }
  const query = new URLSearchParams();
  for (const q of ep.queryParams) {
    if (q.required || q.example) query.set(q.name, sampleForParam(q.type, q.example));
  }
  const headers: Record<string, string> = {};
  for (const h of ep.requestHeaders) {
    if (!h.name) continue;
    if (h.value || h.required) headers[h.name] = h.value || 'example';
  }

  if (ep.authRequired && project.auth.enabled) {
    const cred = sampleCredential(project);
    const a = project.auth;
    if (a.scheme === 'bearer') headers.Authorization = `Bearer ${cred}`;
    else if (a.scheme === 'basic') headers.Authorization = `Basic ${base64(cred)}`;
    else if (a.scheme === 'customHeader') headers[a.headerName] = cred;
    else if (a.scheme === 'apiKey') {
      if (a.apiKeyLocation === 'query') query.set(a.headerName, cred);
      else headers[a.headerName] = cred;
    }
  }

  const hasBody = ep.method !== 'GET' && ep.method !== 'DELETE' && ep.requestBody.example.trim().length > 0;
  let body: string | undefined;
  if (hasBody) {
    body = ep.requestBody.example;
    if (ep.requestBody.contentType.includes('json')) {
      try {
        body = JSON.stringify(JSON.parse(ep.requestBody.example), null, 2);
      } catch {
        // keep the raw example
      }
    }
    headers['Content-Type'] = ep.requestBody.contentType;
  }

  const qs = query.toString();
  const active: Scenario | undefined =
    ep.scenarios.find((s) => s.id === ep.activeScenarioId) ?? ep.scenarios.find((s) => s.kind === 'success') ?? ep.scenarios[0];
  return {
    name: ep.name,
    method: ep.method,
    url: `${baseUrl.replace(/\/+$/, '')}${path}${qs ? `?${qs}` : ''}`,
    headers,
    body,
    contentType: hasBody ? ep.requestBody.contentType : undefined,
    responseExample: active && active.contentType.includes('json') ? active.body : undefined,
  };
}

/** Escapes a string for use inside a single-quoted POSIX shell argument. */
export function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

function indent(text: string, spaces: number): string {
  const pad = ' '.repeat(spaces);
  return text
    .split('\n')
    .map((line, i) => (i === 0 ? line : pad + line))
    .join('\n');
}

function jsLiteral(value: string): string {
  return JSON.stringify(value);
}

function headersLiteral(headers: Record<string, string>, spaces: number): string {
  const entries = Object.entries(headers);
  if (entries.length === 0) return '{}';
  const pad = ' '.repeat(spaces + 2);
  return `{\n${entries.map(([k, v]) => `${pad}${jsLiteral(k)}: ${jsLiteral(v)}`).join(',\n')}\n${' '.repeat(spaces)}}`;
}

function bodyExpression(spec: RequestSpec): string | undefined {
  if (spec.body === undefined) return undefined;
  if (spec.contentType?.includes('json')) {
    try {
      return indent(JSON.stringify(JSON.parse(spec.body), null, 2), 0);
    } catch {
      // not JSON after all
    }
  }
  return jsLiteral(spec.body);
}

export function fetchSnippet(spec: RequestSpec): string {
  const lines = [`const response = await fetch(${jsLiteral(spec.url)}, {`, `  method: ${jsLiteral(spec.method)},`];
  if (Object.keys(spec.headers).length) lines.push(`  headers: ${headersLiteral(spec.headers, 2)},`);
  const body = bodyExpression(spec);
  if (body !== undefined) {
    const isJson = !!spec.contentType?.includes('json') && (body.startsWith('{') || body.startsWith('['));
    lines.push(isJson ? `  body: JSON.stringify(${indent(body, 2)}),` : `  body: ${body},`);
  }
  lines.push('});', '', 'const data = await response.json();', 'console.log(response.status, data);');
  return lines.join('\n');
}

export function axiosSnippet(spec: RequestSpec): string {
  const config = Object.keys(spec.headers).length ? `{\n  headers: ${headersLiteral(spec.headers, 2)}\n}` : undefined;
  const method = spec.method.toLowerCase();
  const body = bodyExpression(spec);
  const args: string[] = [jsLiteral(spec.url)];
  if (body !== undefined && method !== 'get' && method !== 'delete') {
    args.push(body);
  }
  if (config) args.push(config);
  return [`import axios from 'axios';`, '', `const { data, status } = await axios.${method}(${args.join(', ')});`, 'console.log(status, data);'].join('\n');
}

/** Converts an example JSON value into a TypeScript type expression. */
export function tsTypeOf(value: unknown, depth = 0): string {
  const pad = '  '.repeat(depth + 1);
  const close = '  '.repeat(depth);
  if (value === null) return 'null';
  if (typeof value === 'string') return 'string';
  if (typeof value === 'number') return 'number';
  if (typeof value === 'boolean') return 'boolean';
  if (Array.isArray(value)) {
    if (value.length === 0) return 'unknown[]';
    const inner = tsTypeOf(value[0], depth);
    return inner.includes('\n') ? `Array<${inner}>` : `${inner}[]`;
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) return 'Record<string, unknown>';
    const lines = entries.map(([k, v]) => {
      const key = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(k) ? k : JSON.stringify(k);
      return `${pad}${key}: ${tsTypeOf(v, depth + 1)};`;
    });
    return `{\n${lines.join('\n')}\n${close}}`;
  }
  return 'unknown';
}

function pascal(name: string): string {
  const words = name.split(/[^A-Za-z0-9]+/).filter(Boolean);
  const out = words.map((w) => w[0].toUpperCase() + w.slice(1)).join('');
  return /^[0-9]/.test(out) || !out ? `Api${out}` : out;
}

function camel(name: string): string {
  const p = pascal(name);
  return p.charAt(0).toLowerCase() + p.slice(1);
}

export function typescriptSnippet(spec: RequestSpec): string {
  const base = pascal(spec.name || `${spec.method} request`);
  const fnName = camel(spec.name || `${spec.method} request`);
  const parts: string[] = [];
  let respType = 'unknown';
  if (spec.responseExample) {
    try {
      respType = `${base}Response`;
      parts.push(`export type ${respType} = ${tsTypeOf(JSON.parse(spec.responseExample))};`);
    } catch {
      respType = 'unknown';
    }
  }
  let bodyParam = '';
  let bodyArg = '';
  if (spec.body !== undefined) {
    let reqType = 'string';
    if (spec.contentType?.includes('json')) {
      try {
        reqType = `${base}Request`;
        parts.push(`export type ${reqType} = ${tsTypeOf(JSON.parse(spec.body))};`);
      } catch {
        reqType = 'string';
      }
    }
    bodyParam = `body: ${reqType}`;
    bodyArg = spec.contentType?.includes('json') && reqType !== 'string' ? 'JSON.stringify(body)' : 'body';
  }
  const headers = Object.keys(spec.headers).length ? `\n      headers: ${headersLiteral(spec.headers, 6)},` : '';
  const bodyLine = bodyArg ? `\n      body: ${bodyArg},` : '';
  const hasBodyParam = bodyParam ? `${bodyParam}` : '';
  parts.push(
    [
      `export async function ${fnName}(${hasBodyParam}): Promise<${respType}> {`,
      `  const response = await fetch(${jsLiteral(spec.url)}, {`,
      `    method: ${jsLiteral(spec.method)},${headers}${bodyLine}`,
      `  });`,
      `  if (!response.ok) {`,
      `    throw new Error(\`Request failed with status \${response.status}\`);`,
      `  }`,
      `  return (await response.json()) as ${respType};`,
      `}`,
    ].join('\n'),
  );
  return parts.join('\n\n');
}

export function curlSnippet(spec: RequestSpec): string {
  const parts = [spec.method === 'GET' ? 'curl -i' : `curl -i -X ${spec.method}`, shellQuote(spec.url)];
  for (const [k, v] of Object.entries(spec.headers)) parts.push(`-H ${shellQuote(`${k}: ${v}`)}`);
  if (spec.body !== undefined) parts.push(`--data-raw ${shellQuote(spec.body)}`);
  return parts.join(' \\\n  ');
}

export function generateSnippet(lang: SnippetLanguage, spec: RequestSpec): string {
  switch (lang) {
    case 'fetch':
      return fetchSnippet(spec);
    case 'axios':
      return axiosSnippet(spec);
    case 'typescript':
      return typescriptSnippet(spec);
    case 'curl':
      return curlSnippet(spec);
  }
}

/** Base64 without relying on Node's Buffer, so the same code runs in the browser. */
function base64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}
