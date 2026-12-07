import { describe, it, expect } from 'vitest';
import { buildRequestSpec, generateSnippet, shellQuote, tsTypeOf } from '../src/shared/codegen.js';
import { endpoint, project, scenario } from './helpers.js';
import { ProjectAuthSchema } from '../src/shared/schema.js';

const ep = endpoint({
  method: 'POST',
  path: '/users/:id',
  name: 'Create user',
  pathParams: [{ id: 'p', name: 'id', type: 'integer', required: true, example: '42', description: '' }],
  queryParams: [{ id: 'q', name: 'notify', type: 'boolean', required: false, example: 'true', description: '' }],
  requestBody: { contentType: 'application/json', example: '{"name":"Ada"}', schema: '' },
  scenarios: [scenario({ id: 'ok', name: 'OK', statusCode: 201, body: '{"id":1,"name":"Ada","tags":["x"]}' })],
  activeScenarioId: 'ok',
  authRequired: true,
});
const p = project({
  endpoints: [ep],
  auth: ProjectAuthSchema.parse({ enabled: true, scheme: 'bearer', validCredentials: ['tok-1'] }),
});
const spec = buildRequestSpec(p, ep, 'http://localhost:4010');

describe('request specification', () => {
  it('fills path and query parameters with examples and adds auth', () => {
    expect(spec.url).toBe('http://localhost:4010/users/42?notify=true');
    expect(spec.headers.Authorization).toBe('Bearer tok-1');
    expect(spec.headers['Content-Type']).toBe('application/json');
    expect(spec.body).toContain('"name": "Ada"');
  });
});

describe('code generation', () => {
  it('fetch snippet contains method, url, headers and body', () => {
    const code = generateSnippet('fetch', spec);
    expect(code).toContain('await fetch("http://localhost:4010/users/42?notify=true"');
    expect(code).toContain('method: "POST"');
    expect(code).toContain('"Authorization": "Bearer tok-1"');
    expect(code).toContain('body: JSON.stringify(');
  });

  it('axios snippet uses the matching verb helper', () => {
    const code = generateSnippet('axios', spec);
    expect(code).toContain("import axios from 'axios';");
    expect(code).toContain('axios.post(');
  });

  it('typescript snippet emits response and request types from examples', () => {
    const code = generateSnippet('typescript', spec);
    expect(code).toContain('export type CreateUserResponse = {');
    expect(code).toContain('id: number;');
    expect(code).toContain('tags: string[];');
    expect(code).toContain('export type CreateUserRequest');
    expect(code).toContain('Promise<CreateUserResponse>');
  });

  it('curl snippet escapes single quotes safely', () => {
    expect(shellQuote("it's")).toBe(`'it'\\''s'`);
    const code = generateSnippet('curl', { ...spec, body: `{"msg":"it's fine"}` });
    expect(code).toContain(`--data-raw '{"msg":"it'\\''s fine"}'`);
    expect(code.startsWith('curl -i -X POST')).toBe(true);
  });

  it('omits -X for GET requests in cURL', () => {
    expect(generateSnippet('curl', { ...spec, method: 'GET', body: undefined }).startsWith('curl -i \\')).toBe(true);
  });

  it('infers TypeScript types for nested values', () => {
    expect(tsTypeOf({ a: null, b: [], c: { d: true } })).toContain('a: null;');
    expect(tsTypeOf([])).toBe('unknown[]');
    expect(tsTypeOf({ 'x-y': 1 })).toContain('"x-y": number;');
  });
});
