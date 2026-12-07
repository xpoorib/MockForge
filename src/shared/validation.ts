import type { Endpoint, Project } from './schema.js';
import { parseSchemaText, validateJsonSchema } from './jsonschema.js';
import { findUnknownTokens } from './template.js';

export interface ValidationIssue {
  level: 'error' | 'warning';
  message: string;
  endpointId?: string;
  scenarioId?: string;
}

/** Converts OpenAPI-style `{id}` segments to the `:id` style used internally, and drops trailing slashes. */
export function normalizePath(path: string): string {
  let p = path.trim().replace(/\{([^}/]+)\}/g, ':$1');
  if (!p.startsWith('/')) p = '/' + p;
  if (p.length > 1) p = p.replace(/\/+$/, '');
  return p.replace(/\/{2,}/g, '/');
}

export function pathParamNames(path: string): string[] {
  return [...normalizePath(path).matchAll(/:([A-Za-z0-9_.\-]+)/g)].map((m) => m[1]);
}

/**
 * Makes a JSON template parseable for validation purposes: quoted tokens become "x"
 * and bare tokens become 0, so that structure can be checked before rendering.
 */
export function templateToSampleJson(text: string): string {
  return text.replace(/"\s*\{\{[^{}]+\}\}\s*"/g, '"x"').replace(/\{\{[^{}]+\}\}/g, '0');
}

function checkJsonBody(text: string): string | undefined {
  try {
    JSON.parse(templateToSampleJson(text));
    return undefined;
  } catch (err) {
    return (err as Error).message;
  }
}

export function validateEndpoint(endpoint: Endpoint): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const id = endpoint.id;
  const push = (level: 'error' | 'warning', message: string, scenarioId?: string) =>
    issues.push({ level, message, endpointId: id, scenarioId });

  if (!endpoint.path.startsWith('/')) push('error', 'Path must start with "/"');
  if (/\s/.test(endpoint.path)) push('error', 'Path must not contain whitespace');
  if (/[?#]/.test(endpoint.path)) push('error', 'Path must not contain "?" or "#" (put query parameters in the Query tab)');

  const declared = new Set(endpoint.pathParams.map((p) => p.name));
  const inPath = pathParamNames(endpoint.path);
  for (const name of inPath) if (!declared.has(name)) push('warning', `Path parameter ":${name}" is not declared`);
  for (const name of declared) if (!inPath.includes(name)) push('warning', `Declared path parameter "${name}" is not used in the path`);

  const names = new Set<string>();
  for (const p of [...endpoint.queryParams, ...endpoint.pathParams, ...endpoint.requestHeaders]) {
    if (names.has(p.name)) push('warning', `Duplicate parameter name "${p.name}"`);
    names.add(p.name);
  }

  const schema = parseSchemaText(endpoint.requestBody.schema);
  if (schema.error) push('error', `Request body schema: ${schema.error}`);
  if (endpoint.requestBody.example.trim() && endpoint.requestBody.contentType.includes('json')) {
    const err = checkJsonBody(endpoint.requestBody.example);
    if (err) push('error', `Request example is not valid JSON: ${err}`);
  }

  const respSchema = parseSchemaText(endpoint.responseSchema);
  if (respSchema.error) push('error', `Response schema: ${respSchema.error}`);

  if (endpoint.scenarios.length === 0) push('warning', 'Endpoint has no response scenarios');
  if (endpoint.activeScenarioId && !endpoint.scenarios.some((s) => s.id === endpoint.activeScenarioId)) {
    push('warning', 'Active scenario no longer exists');
  }
  if (endpoint.selectionMode === 'random' && endpoint.scenarios.length > 0 && endpoint.scenarios.every((s) => s.weight === 0 || !s.enabled)) {
    push('warning', 'Random mode needs at least one enabled scenario with weight > 0');
  }

  const seenNames = new Set<string>();
  for (const s of endpoint.scenarios) {
    if (seenNames.has(s.name)) push('warning', `Duplicate scenario name "${s.name}"`, s.id);
    seenNames.add(s.name);
    if (s.statusCode === 204 && s.body.trim()) push('warning', `Status 204 must not have a body ("${s.name}")`, s.id);
    if (s.body.trim() && s.contentType.includes('json')) {
      const err = checkJsonBody(s.body);
      if (err) push('error', `Scenario "${s.name}" body is not valid JSON: ${err}`, s.id);
    }
    const unknown = findUnknownTokens(s.body);
    if (unknown.length) push('warning', `Scenario "${s.name}" has unknown template token(s): ${unknown.join(', ')}`, s.id);
    if (respSchema.schema && s.body.trim() && s.contentType.includes('json') && s.kind !== 'serverError') {
      try {
        const sample = JSON.parse(templateToSampleJson(s.body));
        const found = validateJsonSchema(respSchema.schema, sample);
        if (found.length) push('warning', `Scenario "${s.name}" does not match the response schema: ${found[0].path} ${found[0].message}`, s.id);
      } catch {
        // already reported above
      }
    }
  }

  if (endpoint.network.rateLimit && endpoint.network.rateLimit.limit < 1) push('error', 'Rate limit must be at least 1');
  if (endpoint.network.failureRate > 0 && endpoint.network.failureMode === 'timeout' && endpoint.network.timeoutMs < 1000) {
    push('warning', 'Very short timeouts may look like network errors');
  }
  return issues;
}

export function validateProject(project: Project): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const seen = new Map<string, string>();
  for (const ep of project.endpoints) {
    issues.push(...validateEndpoint(ep));
    const key = `${ep.method} ${normalizePath(ep.path)}`;
    if (seen.has(key)) {
      issues.push({ level: 'error', message: `Duplicate route ${key} (also "${seen.get(key)}")`, endpointId: ep.id });
    } else {
      seen.set(key, ep.name);
    }
    if (ep.folderId && !project.folders.some((f) => f.id === ep.folderId)) {
      issues.push({ level: 'warning', message: 'Endpoint refers to a missing folder', endpointId: ep.id });
    }
  }
  if (project.auth.enabled && project.auth.validCredentials.length === 0) {
    issues.push({ level: 'warning', message: 'Authentication is enabled but no valid test credentials are configured' });
  }
  for (const t of project.templates) {
    if (t.content.trim() && !checkJsonBody(t.content)) continue;
    if (t.content.trim()) issues.push({ level: 'warning', message: `Template "${t.name}" is not valid JSON` });
  }
  return issues;
}
