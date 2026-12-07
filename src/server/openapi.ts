import { parse as parseYaml } from 'yaml';
import { uid, nowIso } from '../shared/util.js';
import { normalizePath } from '../shared/validation.js';
import { sampleFromSchema, inferSchema } from '../shared/examples.js';
import {
  ProjectSchema,
  type Endpoint,
  type Folder,
  type HttpMethod,
  type KeyValue,
  type Param,
  type ParamType,
  type Project,
  type ProjectAuth,
  type Scenario,
  type ScenarioKind,
  HTTP_METHODS,
} from '../shared/schema.js';
import { HttpError } from './errors.js';

type Json = Record<string, any>;

export interface OpenApiImportResult {
  project: Project;
  warnings: string[];
  stats: { endpoints: number; scenarios: number; folders: number };
}

/** Parses an OpenAPI document supplied as JSON or YAML text. */
export function parseOpenApiText(text: string): Json {
  const trimmed = text.trim();
  if (!trimmed) throw new HttpError(400, 'OpenAPI document is empty');
  let doc: unknown;
  try {
    doc = trimmed.startsWith('{') ? JSON.parse(trimmed) : parseYaml(trimmed, { maxAliasCount: 100 });
  } catch (err) {
    throw new HttpError(400, `Could not parse OpenAPI document: ${(err as Error).message}`);
  }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw new HttpError(400, 'OpenAPI document must be an object');
  return doc as Json;
}

/** Resolves local `$ref` pointers (`#/...`) by inlining. Cycles are cut with an empty object. */
export function dereference(root: unknown, node: unknown, stack: string[] = [], depth = 0): unknown {
  if (depth > 60) return {};
  if (Array.isArray(node)) return node.map((n) => dereference(root, n, stack, depth + 1));
  if (!node || typeof node !== 'object') return node;
  const obj = node as Json;
  if (typeof obj.$ref === 'string') {
    const ref = obj.$ref;
    if (!ref.startsWith('#/')) return {};
    if (stack.includes(ref)) return {};
    const target = ref
      .slice(2)
      .split('/')
      .map((seg) => seg.replace(/~1/g, '/').replace(/~0/g, '~'))
      .reduce<unknown>((cur, key) => (cur && typeof cur === 'object' ? (cur as Json)[key] : undefined), root);
    if (target === undefined) return {};
    return dereference(root, target, [...stack, ref], depth + 1);
  }
  const out: Json = {};
  for (const [k, v] of Object.entries(obj)) out[k] = dereference(root, v, stack, depth + 1);
  return out;
}

function paramType(schema: Json | undefined): ParamType {
  if (!schema) return 'string';
  if (schema.format === 'uuid') return 'uuid';
  if (schema.type === 'integer') return 'integer';
  if (schema.type === 'number') return 'number';
  if (schema.type === 'boolean') return 'boolean';
  return 'string';
}

function toParam(p: Json): Param {
  const name = String(p.name ?? '');
  const example = p.example ?? p.schema?.example ?? p.schema?.default ?? '';
  return {
    id: uid('prm'),
    name: name.replace(/[^A-Za-z0-9_.\-]/g, '_'),
    type: paramType(p.schema),
    required: p.in === 'path' ? true : !!p.required,
    example: example === '' ? '' : String(example),
    description: String(p.description ?? '').slice(0, 1000),
  };
}

function scenarioKindFor(code: string): ScenarioKind {
  const n = Number(code);
  if (code === 'default') return 'custom';
  if (n >= 200 && n < 300) return 'success';
  if (n === 401 || n === 403) return 'unauthorized';
  if (n === 404) return 'notFound';
  if (n === 400 || n === 422) return 'validation';
  if (n === 429) return 'rateLimited';
  if (n >= 500) return 'serverError';
  return 'custom';
}

const DEFAULT_CREDENTIAL = 'mockforge-dev-token';

/** Converts an OpenAPI 3.x document into a MockForge project. */
export function importOpenApi(text: string, nameOverride?: string): OpenApiImportResult {
  const raw = parseOpenApiText(text);
  const version = String(raw.openapi ?? raw.swagger ?? '');
  if (!/^3\.\d+/.test(version)) {
    throw new HttpError(400, version ? `Unsupported specification version "${version}". Only OpenAPI 3.x is supported.` : 'Missing "openapi" version field');
  }
  if (!raw.paths || typeof raw.paths !== 'object') throw new HttpError(400, 'OpenAPI document has no "paths"');
  const doc = dereference(raw, raw) as Json;
  const warnings: string[] = [];

  const folders: Folder[] = [];
  const folderFor = (tag: string): string => {
    let f = folders.find((x) => x.name === tag);
    if (!f) {
      f = { id: uid('fld'), name: tag.slice(0, 120) };
      folders.push(f);
    }
    return f.id;
  };

  const endpoints: Endpoint[] = [];
  const seenRoutes = new Set<string>();
  const globalSecurity: unknown[] = Array.isArray(doc.security) ? doc.security : [];
  let anyAuth = false;

  for (const [rawPath, pathItem] of Object.entries(doc.paths as Json)) {
    if (!pathItem || typeof pathItem !== 'object') continue;
    const path = normalizePath(rawPath);
    const sharedParams: Json[] = Array.isArray(pathItem.parameters) ? pathItem.parameters : [];

    for (const key of Object.keys(pathItem)) {
      const m = key.toUpperCase();
      if (['OPTIONS', 'HEAD', 'TRACE'].includes(m)) {
        warnings.push(`Skipped ${m} ${path} (unsupported method)`);
      }
    }

    for (const method of HTTP_METHODS) {
      const op = pathItem[method.toLowerCase()] as Json | undefined;
      if (!op || typeof op !== 'object') continue;
      const routeKey = `${method} ${path}`;
      if (seenRoutes.has(routeKey)) {
        warnings.push(`Duplicate route ${routeKey} skipped`);
        continue;
      }
      seenRoutes.add(routeKey);

      const opParams = Array.isArray(op.parameters) ? op.parameters : [];
      const declaredPathParams: Param[] = [];
      const queryParams: Param[] = [];
      const requestHeaders: KeyValue[] = [];
      for (const rp of [...sharedParams, ...opParams]) {
        if (!rp || typeof rp !== 'object') continue;
        const p = toParam(rp);
        if (!p.name) continue;
        if (rp.in === 'path') {
          if (!declaredPathParams.some((x) => x.name === p.name)) declaredPathParams.push(p);
        } else if (rp.in === 'query') {
          if (!queryParams.some((x) => x.name === p.name)) queryParams.push(p);
        } else if (rp.in === 'header') {
          requestHeaders.push({ id: uid('kv'), name: p.name, value: '', required: p.required, description: p.description });
        }
      }
      // Path template placeholders must be declared even if the spec omitted them.
      for (const seg of path.split('/')) {
        if (seg.startsWith(':') && !declaredPathParams.some((p) => p.name === seg.slice(1))) {
          declaredPathParams.push({ id: uid('prm'), name: seg.slice(1), type: 'string', required: true, example: '', description: '' });
        }
      }

      // Request body
      const reqContent = op.requestBody?.content as Json | undefined;
      const reqCt = reqContent ? (reqContent['application/json'] ? 'application/json' : Object.keys(reqContent)[0]) : undefined;
      const reqMedia = reqCt ? reqContent?.[reqCt] : undefined;
      const reqSchema = reqMedia?.schema;
      const requestBody = {
        contentType: reqCt ?? 'application/json',
        example: reqMedia
          ? JSON.stringify(reqMedia.example ?? sampleFromSchema(reqSchema) ?? {}, null, 2)
          : '',
        schema: reqSchema ? JSON.stringify(reqSchema, null, 2) : '',
      };
      if (!reqMedia) requestBody.contentType = 'application/json';

      // Responses -> scenarios
      const scenarios: Scenario[] = [];
      const responses = (op.responses ?? {}) as Json;
      const codes = Object.keys(responses).sort((a, b) => (a === 'default' ? 1 : b === 'default' ? -1 : Number(a) - Number(b)));
      let responseSchemaText = '';
      for (const code of codes) {
        const resp = responses[code] ?? {};
        const content = resp.content as Json | undefined;
        const ct = content ? (content['application/json'] ? 'application/json' : Object.keys(content)[0]) : 'application/json';
        const media = content && ct ? content[ct] : undefined;
        const statusCode = code === 'default' ? (codes.length === 1 ? 200 : 500) : Number(code);
        if (!Number.isInteger(statusCode) || statusCode < 100 || statusCode > 599) {
          warnings.push(`Skipped response ${code} for ${routeKey}`);
          continue;
        }
        const example = media ? media.example ?? sampleFromSchema(media.schema) : undefined;
        if (!responseSchemaText && media?.schema && scenarioKindFor(code) === 'success') {
          responseSchemaText = JSON.stringify(media.schema, null, 2);
        }
        const headers = Object.entries((resp.headers ?? {}) as Json).map(([name, h]) => ({
          id: uid('kv'),
          name,
          value: String(h?.schema?.example ?? h?.example ?? ''),
          required: false,
          description: String(h?.description ?? '').slice(0, 1000),
        }));
        scenarios.push({
          id: uid('scn'),
          name: `${code} ${String(resp.description ?? '').trim() || (code === 'default' ? 'Default' : '')}`.trim().slice(0, 120),
          kind: scenarioKindFor(code),
          statusCode,
          headers,
          contentType: ct,
          body: example === undefined ? '' : JSON.stringify(example, null, 2),
          delayMs: 0,
          weight: scenarioKindFor(code) === 'success' ? 70 : 10,
          enabled: true,
          match: { query: {}, headers: {}, body: {} },
        });
      }
      if (scenarios.length === 0) {
        scenarios.push({
          id: uid('scn'),
          name: '200 OK',
          kind: 'success',
          statusCode: 200,
          headers: [],
          contentType: 'application/json',
          body: '',
          delayMs: 0,
          weight: 70,
          enabled: true,
          match: { query: {}, headers: {}, body: {} },
        });
      }
      const active = scenarios.find((s) => s.kind === 'success') ?? scenarios[0];

      const secured = Array.isArray(op.security) ? op.security.length > 0 : globalSecurity.length > 0;
      if (secured) anyAuth = true;

      const tag = Array.isArray(op.tags) && op.tags.length > 0 ? String(op.tags[0]) : undefined;
      endpoints.push({
        id: uid('ep'),
        folderId: tag ? folderFor(tag) : null,
        name: String(op.summary ?? op.operationId ?? `${method} ${path}`).slice(0, 120),
        method,
        path,
        description: [op.summary, op.description].filter(Boolean).map(String).join('\n\n').slice(0, 10_000),
        requestHeaders,
        queryParams,
        pathParams: declaredPathParams,
        requestBody,
        responseSchema: responseSchemaText,
        scenarios,
        activeScenarioId: active.id,
        selectionMode: 'deterministic',
        authRequired: secured,
        network: { delayMs: 0, jitterMs: 0, failureRate: 0, failureMode: 'reset', timeoutMs: 5000, rateLimit: null },
      });
    }
  }

  // Authentication: map the first usable security scheme.
  const schemes = (doc.components?.securitySchemes ?? {}) as Json;
  const auth: ProjectAuth = {
    enabled: anyAuth,
    scheme: 'bearer',
    headerName: 'X-API-Key',
    apiKeyLocation: 'header',
    validCredentials: anyAuth ? [DEFAULT_CREDENTIAL] : [],
    invalidCredentials: [] as string[],
  };
  const firstScheme = Object.values(schemes).find((s: Json) => s && typeof s === 'object') as Json | undefined;
  if (firstScheme) {
    if (firstScheme.type === 'http' && firstScheme.scheme === 'basic') auth.scheme = 'basic';
    else if (firstScheme.type === 'apiKey') {
      auth.scheme = 'apiKey';
      auth.headerName = String(firstScheme.name ?? 'X-API-Key');
      auth.apiKeyLocation = firstScheme.in === 'query' ? 'query' : 'header';
    }
    if (anyAuth) auth.validCredentials = [DEFAULT_CREDENTIAL];
  }
  if (anyAuth) warnings.push(`Authentication enabled with test credential "${DEFAULT_CREDENTIAL}". Change it in the Auth tab.`);

  const info = (doc.info ?? {}) as Json;
  const name = (nameOverride?.trim() || String(info.title ?? 'Imported API')).slice(0, 120);
  const project = ProjectSchema.parse({
    id: uid('prj'),
    name,
    description: String(info.description ?? '').slice(0, 5000),
    createdAt: nowIso(),
    updatedAt: nowIso(),
    folders,
    endpoints,
    auth,
    templates: [],
    collections: [],
  });
  if (endpoints.length === 0) warnings.push('The specification contains no operations');
  return {
    project,
    warnings,
    stats: { endpoints: endpoints.length, scenarios: endpoints.reduce((n, e) => n + e.scenarios.length, 0), folders: folders.length },
  };
}

function safeOperationId(method: HttpMethod, path: string): string {
  const parts = path.split('/').filter(Boolean).map((p) => (p.startsWith(':') ? 'By' + p.slice(1)[0].toUpperCase() + p.slice(2) : p));
  const body = parts.map((p) => p.replace(/[^A-Za-z0-9]/g, '')).map((p) => p[0]?.toUpperCase() + p.slice(1)).join('');
  return method.toLowerCase() + (body || 'Root');
}

function tryJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function paramSchema(p: Param): Json {
  const base: Json = { type: p.type === 'uuid' ? 'string' : p.type === 'integer' ? 'integer' : p.type === 'number' ? 'number' : p.type === 'boolean' ? 'boolean' : 'string' };
  if (p.type === 'uuid') base.format = 'uuid';
  if (p.example) base.example = p.example;
  return base;
}

/** Exports a MockForge project as an OpenAPI 3.0.3 document. */
export function exportOpenApi(project: Project): Json {
  const paths: Json = {};
  const securitySchemes: Json = {};
  const folderName = (id: string | null) => project.folders.find((f) => f.id === id)?.name;

  for (const ep of project.endpoints) {
    const openPath = normalizePath(ep.path).replace(/:([A-Za-z0-9_.\-]+)/g, '{$1}');
    paths[openPath] ??= {};
    const op: Json = {
      operationId: safeOperationId(ep.method, normalizePath(ep.path)),
      summary: ep.name,
      parameters: [] as Json[],
      responses: {} as Json,
    };
    if (ep.description) op.description = ep.description;
    const tag = folderName(ep.folderId);
    if (tag) op.tags = [tag];

    for (const p of ep.pathParams) op.parameters.push({ name: p.name, in: 'path', required: true, description: p.description || undefined, schema: paramSchema(p) });
    for (const p of ep.queryParams) op.parameters.push({ name: p.name, in: 'query', required: p.required, description: p.description || undefined, schema: paramSchema(p) });
    for (const h of ep.requestHeaders) op.parameters.push({ name: h.name, in: 'header', required: h.required, description: h.description || undefined, schema: { type: 'string' } });
    if (op.parameters.length === 0) delete op.parameters;

    if (ep.method !== 'GET' && ep.method !== 'DELETE' && (ep.requestBody.example.trim() || ep.requestBody.schema.trim())) {
      const schema = ep.requestBody.schema.trim() ? tryJson(ep.requestBody.schema) : undefined;
      const example = ep.requestBody.example.trim() ? tryJson(ep.requestBody.example) : undefined;
      op.requestBody = {
        required: true,
        content: {
          [ep.requestBody.contentType || 'application/json']: {
            schema: schema ?? (example !== undefined ? inferSchema(example) : { type: 'object' }),
            ...(example !== undefined ? { example } : {}),
          },
        },
      };
    }

    const byCode = new Map<number, Scenario[]>();
    for (const s of ep.scenarios.filter((x) => x.enabled)) {
      byCode.set(s.statusCode, [...(byCode.get(s.statusCode) ?? []), s]);
    }
    for (const [code, list] of byCode) {
      const first = list[0];
      const response: Json = { description: first.name };
      const ct = first.contentType || 'application/json';
      if (first.body.trim()) {
        const isJson = ct.includes('json');
        const parsed = isJson ? tryJson(first.body) : undefined;
        const schemaFromResp = isJson && ep.responseSchema.trim() && first.kind === 'success' ? tryJson(ep.responseSchema) : undefined;
        const media: Json = { schema: schemaFromResp ?? (parsed !== undefined ? inferSchema(parsed) : { type: 'string' }) };
        if (list.length === 1) {
          if (parsed !== undefined) media.example = parsed;
        } else {
          media.examples = Object.fromEntries(
            list.filter((s) => s.body.trim()).map((s) => [s.name.replace(/[^A-Za-z0-9 _-]/g, '').trim() || 'example', { value: tryJson(s.body) ?? s.body }]),
          );
        }
        response.content = { [ct]: media };
      }
      const headers: Json = {};
      for (const h of first.headers) if (h.name) headers[h.name] = { schema: { type: 'string' }, ...(h.value ? { example: h.value } : {}) };
      if (Object.keys(headers).length) response.headers = headers;
      op.responses[String(code)] = response;
    }
    if (Object.keys(op.responses).length === 0) op.responses['200'] = { description: 'OK' };

    if (ep.authRequired && project.auth.enabled) {
      const schemeName = project.auth.scheme;
      securitySchemes[schemeName] = schemeDefinition(project.auth.scheme, project.auth.headerName, project.auth.apiKeyLocation);
      op.security = [{ [schemeName]: [] }];
    }
    paths[openPath][ep.method.toLowerCase()] = op;
  }

  const doc: Json = {
    openapi: '3.0.3',
    info: { title: project.name, version: '1.0.0', description: project.description || undefined },
    paths,
  };
  if (Object.keys(securitySchemes).length) doc.components = { securitySchemes };
  return doc;
}

function schemeDefinition(scheme: string, headerName: string, location: string): Json {
  switch (scheme) {
    case 'bearer':
      return { type: 'http', scheme: 'bearer' };
    case 'basic':
      return { type: 'http', scheme: 'basic' };
    case 'apiKey':
      return { type: 'apiKey', in: location === 'query' ? 'query' : 'header', name: headerName };
    default:
      return { type: 'apiKey', in: 'header', name: headerName };
  }
}


