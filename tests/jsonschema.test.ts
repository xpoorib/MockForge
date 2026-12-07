import { describe, it, expect } from 'vitest';
import { validateJsonSchema, parseSchemaText } from '../src/shared/jsonschema.js';
import { validateEndpoint, templateToSampleJson, normalizePath } from '../src/shared/validation.js';
import { endpoint, scenario } from './helpers.js';

const userSchema = {
  type: 'object',
  required: ['name', 'email'],
  additionalProperties: false,
  properties: {
    name: { type: 'string', minLength: 2 },
    email: { type: 'string', format: 'email' },
    age: { type: 'integer', minimum: 0, maximum: 150 },
    role: { type: 'string', enum: ['admin', 'viewer'] },
    tags: { type: 'array', items: { type: 'string' }, maxItems: 3 },
  },
};

describe('JSON schema validation', () => {
  it('accepts a valid document', () => {
    expect(validateJsonSchema(userSchema, { name: 'Ada', email: 'ada@example.com', age: 36, tags: ['a'] })).toEqual([]);
  });

  it('reports missing required fields with a path', () => {
    const issues = validateJsonSchema(userSchema, { name: 'Ada' });
    expect(issues).toEqual([{ path: 'email', message: 'Field is required' }]);
  });

  it('checks types, ranges, enums, formats and array limits', () => {
    const issues = validateJsonSchema(userSchema, {
      name: 'A',
      email: 'not-an-email',
      age: 200,
      role: 'owner',
      tags: ['a', 'b', 'c', 'd'],
    });
    const paths = issues.map((i) => i.path);
    expect(paths).toEqual(expect.arrayContaining(['name', 'email', 'age', 'role', 'tags']));
  });

  it('rejects unexpected properties when additionalProperties is false', () => {
    const issues = validateJsonSchema(userSchema, { name: 'Ada', email: 'a@b.co', extra: 1 });
    expect(issues.some((i) => i.path === 'extra' && i.message === 'Unexpected field')).toBe(true);
  });

  it('validates nested array items and reports their index', () => {
    const schema = { type: 'array', items: { type: 'object', required: ['id'] } };
    expect(validateJsonSchema(schema, [{ id: 1 }, {}])).toEqual([{ path: '[1]', message: 'Field is required' }].map((x) => ({ path: '[1].id', message: x.message })));
  });

  it('supports oneOf and anyOf', () => {
    const schema = { oneOf: [{ type: 'string' }, { type: 'number' }] };
    expect(validateJsonSchema(schema, 5)).toEqual([]);
    expect(validateJsonSchema(schema, true).length).toBe(1);
  });

  it('never executes pattern-less or malformed regex patterns', () => {
    const issues = validateJsonSchema({ type: 'string', pattern: '([' }, 'x');
    expect(issues[0].message).toMatch(/Invalid pattern/);
  });

  it('parses schema text and reports JSON errors', () => {
    expect(parseSchemaText('').schema).toBeUndefined();
    expect(parseSchemaText('{"type":"object"}').schema).toEqual({ type: 'object' });
    expect(parseSchemaText('{bad').error).toMatch(/Invalid JSON/);
    expect(parseSchemaText('[1]').error).toMatch(/JSON object/);
  });
});

describe('endpoint configuration validation', () => {
  it('flags invalid JSON in scenario bodies and unknown tokens', () => {
    const ep = endpoint({
      method: 'GET',
      path: '/x',
      scenarios: [scenario({ name: 'bad', body: '{"a": }' }), scenario({ name: 'tok', body: '{"a": "{{nope}}"}' })],
    });
    const issues = validateEndpoint(ep);
    expect(issues.some((i) => i.level === 'error' && i.message.includes('not valid JSON'))).toBe(true);
    expect(issues.some((i) => i.level === 'warning' && i.message.includes('unknown template token'))).toBe(true);
  });

  it('accepts template tokens inside JSON bodies', () => {
    const ep = endpoint({
      method: 'GET',
      path: '/x/:id',
      pathParams: [{ id: 'p', name: 'id', type: 'string', required: true, example: '', description: '' }],
      scenarios: [scenario({ name: 'ok', body: '{"id": "{{param.id}}", "n": {{number:1:5}}, "list": [{"$repeat": 2, "$item": {"u": "{{uuid}}"}}]}' })],
    });
    expect(validateEndpoint(ep).filter((i) => i.level === 'error')).toEqual([]);
  });

  it('warns about undeclared path parameters', () => {
    const ep = endpoint({ method: 'GET', path: '/users/:id', scenarios: [scenario({ name: 'a' })] });
    expect(validateEndpoint(ep).some((i) => i.message.includes('":id" is not declared'))).toBe(true);
  });

  it('rejects paths containing query strings', () => {
    const ep = endpoint({ method: 'GET', path: '/a?b=1', scenarios: [scenario({ name: 'a' })] });
    expect(validateEndpoint(ep).some((i) => i.level === 'error' && i.message.includes('query'))).toBe(true);
  });

  it('templateToSampleJson turns tokens into JSON-compatible placeholders', () => {
    expect(JSON.parse(templateToSampleJson('{"a": "{{uuid}}", "b": {{number:1:9}}}'))).toEqual({ a: 'x', b: 0 });
  });

  it('normalises OpenAPI-style path placeholders', () => {
    expect(normalizePath('users/{id}/')).toBe('/users/:id');
  });
});
