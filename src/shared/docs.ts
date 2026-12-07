import type { Endpoint, Project } from './schema.js';
import { normalizePath } from './validation.js';

export interface DocResponse {
  statusCode: number;
  name: string;
  kind: string;
  contentType: string;
  example: string;
}

export interface DocEndpoint {
  id: string;
  method: string;
  path: string;
  name: string;
  description: string;
  auth: boolean;
  pathParams: { name: string; type: string; required: boolean; description: string }[];
  queryParams: { name: string; type: string; required: boolean; description: string }[];
  headers: { name: string; required: boolean; description: string }[];
  requestContentType: string | null;
  requestExample: string;
  requestSchema: string;
  responses: DocResponse[];
}

export interface DocGroup {
  name: string;
  endpoints: DocEndpoint[];
}

export interface DocModel {
  title: string;
  description: string;
  auth: { enabled: boolean; scheme: string; headerName: string; location: string };
  groups: DocGroup[];
}

function docEndpoint(ep: Endpoint, project: Project): DocEndpoint {
  return {
    id: ep.id,
    method: ep.method,
    path: normalizePath(ep.path),
    name: ep.name,
    description: ep.description,
    auth: ep.authRequired && project.auth.enabled,
    pathParams: ep.pathParams.map((p) => ({ name: p.name, type: p.type, required: true, description: p.description })),
    queryParams: ep.queryParams.map((p) => ({ name: p.name, type: p.type, required: p.required, description: p.description })),
    headers: ep.requestHeaders.map((h) => ({ name: h.name, required: h.required, description: h.description })),
    requestContentType: ep.requestBody.example || ep.requestBody.schema ? ep.requestBody.contentType : null,
    requestExample: ep.requestBody.example,
    requestSchema: ep.requestBody.schema,
    responses: ep.scenarios
      .filter((s) => s.enabled)
      .map((s) => ({ statusCode: s.statusCode, name: s.name, kind: s.kind, contentType: s.contentType, example: s.body })),
  };
}

/** Produces a structured description of the project's API, used by the Docs screen and Markdown export. */
export function buildDocModel(project: Project): DocModel {
  const groups: DocGroup[] = [];
  const folderIds = new Set(project.folders.map((f) => f.id));
  const ordered = [...project.folders.map((f) => ({ id: f.id, name: f.name })), { id: null, name: 'Ungrouped' }];
  for (const f of ordered) {
    const eps = project.endpoints.filter((e) => (f.id === null ? e.folderId === null || !folderIds.has(e.folderId ?? '') : e.folderId === f.id));
    if (eps.length === 0) continue;
    groups.push({ name: f.name, endpoints: eps.map((e) => docEndpoint(e, project)) });
  }
  return {
    title: project.name,
    description: project.description,
    auth: {
      enabled: project.auth.enabled,
      scheme: project.auth.scheme,
      headerName: project.auth.headerName,
      location: project.auth.scheme === 'apiKey' ? project.auth.apiKeyLocation : project.auth.scheme === 'customHeader' ? 'header' : 'header',
    },
    groups,
  };
}

function authDescription(model: DocModel): string {
  const a = model.auth;
  switch (a.scheme) {
    case 'bearer':
      return 'Send `Authorization: Bearer <token>`.';
    case 'basic':
      return 'Send `Authorization: Basic <base64(user:password)>`.';
    case 'apiKey':
      return a.location === 'query' ? `Pass the key as the \`${a.headerName}\` query parameter.` : `Send the key in the \`${a.headerName}\` header.`;
    default:
      return `Send the credential in the \`${a.headerName}\` header.`;
  }
}

/** Renders the doc model as Markdown. */
export function docsToMarkdown(model: DocModel): string {
  const lines: string[] = [`# ${model.title}`, ''];
  if (model.description) lines.push(model.description, '');
  if (model.auth.enabled) lines.push('## Authentication', '', authDescription(model), '');
  lines.push('## Endpoints', '');
  for (const g of model.groups) {
    lines.push(`### ${g.name}`, '');
    for (const e of g.endpoints) {
      lines.push(`#### \`${e.method} ${e.path}\` — ${e.name}`, '');
      if (e.description) lines.push(e.description, '');
      if (e.auth) lines.push('_Requires authentication._', '');
      const params = [...e.pathParams, ...e.queryParams];
      if (params.length) {
        lines.push('| Parameter | In | Type | Required | Description |', '| --- | --- | --- | --- | --- |');
        for (const p of e.pathParams) lines.push(`| ${p.name} | path | ${p.type} | yes | ${p.description} |`);
        for (const p of e.queryParams) lines.push(`| ${p.name} | query | ${p.type} | ${p.required ? 'yes' : 'no'} | ${p.description} |`);
        lines.push('');
      }
      if (e.requestExample) {
        lines.push('**Request body**', '', '```json', e.requestExample, '```', '');
      }
      for (const r of e.responses) {
        lines.push(`**${r.statusCode}** — ${r.name}`, '');
        if (r.example) lines.push('```' + (r.contentType.includes('json') ? 'json' : ''), r.example, '```', '');
      }
    }
  }
  return lines.join('\n');
}
