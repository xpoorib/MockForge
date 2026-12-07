import { describe, it, expect } from 'vitest';
import { importOpenApi, exportOpenApi, dereference, parseOpenApiText } from '../src/server/openapi.js';
import { validateProject } from '../src/shared/validation.js';
import { HttpError } from '../src/server/errors.js';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const SPEC = `
openapi: 3.0.3
info:
  title: Pet Store
  description: Sample pets
paths:
  /pets:
    get:
      tags: [Pets]
      summary: List pets
      parameters:
        - name: limit
          in: query
          required: false
          schema: { type: integer, example: 10 }
      responses:
        '200':
          description: A list
          content:
            application/json:
              schema:
                type: array
                items: { $ref: '#/components/schemas/Pet' }
        default:
          description: Unexpected error
    post:
      tags: [Pets]
      operationId: createPet
      security:
        - bearerAuth: []
      requestBody:
        required: true
        content:
          application/json:
            schema: { $ref: '#/components/schemas/Pet' }
      responses:
        '201':
          description: Created
        '400':
          description: Invalid input
  /pets/{petId}:
    parameters:
      - name: petId
        in: path
        required: true
        schema: { type: string, format: uuid }
    get:
      tags: [Pets]
      responses:
        '200':
          description: One pet
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Pet' }
        '404':
          description: Not found
components:
  securitySchemes:
    bearerAuth:
      type: http
      scheme: bearer
  schemas:
    Pet:
      type: object
      required: [name]
      properties:
        id: { type: string, format: uuid }
        name: { type: string, example: Rex }
        tag: { type: string }
`;

describe('OpenAPI import', () => {
  const res = importOpenApi(SPEC);

  it('creates endpoints for every operation with normalised paths', () => {
    const routes = res.project.endpoints.map((e) => `${e.method} ${e.path}`).sort();
    expect(routes).toEqual(['GET /pets', 'GET /pets/:petId', 'POST /pets']);
    expect(res.stats.endpoints).toBe(3);
  });

  it('groups endpoints into folders by tag', () => {
    expect(res.project.folders.map((f) => f.name)).toEqual(['Pets']);
    expect(res.project.endpoints.every((e) => e.folderId === res.project.folders[0].id)).toBe(true);
  });

  it('maps responses to scenarios with kinds and status codes', () => {
    const get = res.project.endpoints.find((e) => e.method === 'GET' && e.path === '/pets/:petId')!;
    expect(get.scenarios.map((s) => [s.statusCode, s.kind])).toEqual([
      [200, 'success'],
      [404, 'notFound'],
    ]);
    expect(get.pathParams[0]).toMatchObject({ name: 'petId', type: 'uuid', required: true });
    const active = get.scenarios.find((s) => s.id === get.activeScenarioId);
    expect(active?.statusCode).toBe(200);
  });

  it('dereferences $ref schemas into the request and response bodies', () => {
    const post = res.project.endpoints.find((e) => e.method === 'POST')!;
    const schema = JSON.parse(post.requestBody.schema);
    expect(schema.required).toEqual(['name']);
    expect(JSON.parse(post.requestBody.example)).toMatchObject({ name: 'Rex' });
    expect(post.authRequired).toBe(true);
  });

  it('turns query parameters into typed query params with examples', () => {
    const list = res.project.endpoints.find((e) => e.path === '/pets' && e.method === 'GET')!;
    expect(list.queryParams[0]).toMatchObject({ name: 'limit', type: 'integer', example: '10', required: false });
    expect(list.description).toContain('List pets');
  });

  it('configures project auth from the security scheme and produces a valid project', () => {
    expect(res.project.auth.enabled).toBe(true);
    expect(res.project.auth.scheme).toBe('bearer');
    expect(res.project.auth.validCredentials.length).toBe(1);
    const errors = validateProject(res.project).filter((i) => i.level === 'error');
    expect(errors).toEqual([]);
  });

  it('accepts YAML and JSON documents equally', () => {
    const json = JSON.stringify(parseOpenApiText(SPEC));
    const fromJson = importOpenApi(json);
    expect(fromJson.project.endpoints.length).toBe(3);
  });

  it('rejects Swagger 2 and non-OpenAPI input with clear errors', () => {
    expect(() => importOpenApi('{"swagger":"2.0","paths":{}}')).toThrow(HttpError);
    expect(() => importOpenApi('{"openapi":"3.0.0"}')).toThrow(/no "paths"/);
    expect(() => importOpenApi('just text: [')).toThrow(/Could not parse/);
    expect(() => importOpenApi('')).toThrow(/empty/);
  });

  it('handles circular references without hanging', () => {
    const cyclic = `{"openapi":"3.0.0","paths":{"/n":{"get":{"responses":{"200":{"description":"ok","content":{"application/json":{"schema":{"$ref":"#/components/schemas/Node"}}}}}}}},
      "components":{"schemas":{"Node":{"type":"object","properties":{"child":{"$ref":"#/components/schemas/Node"}}}}}}`;
    const r = importOpenApi(cyclic);
    expect(r.project.endpoints.length).toBe(1);
  });

  it('dereference resolves JSON pointer escapes', () => {
    const root = { a: { 'b/c': { v: 1 } }, x: { $ref: '#/a/b~1c' } };
    expect(dereference(root, root.x)).toEqual({ v: 1 });
  });

  it('exports back to OpenAPI 3.0 with brace-style paths and security schemes', () => {
    const doc = exportOpenApi(res.project) as { paths: Record<string, Record<string, unknown>>; components: { securitySchemes: Record<string, unknown> }; openapi: string };
    expect(doc.openapi).toBe('3.0.3');
    expect(Object.keys(doc.paths).sort()).toEqual(['/pets', '/pets/{petId}']);
    expect(doc.components.securitySchemes.bearer).toEqual({ type: 'http', scheme: 'bearer' });
  });

  it('round-trips: re-importing an export keeps the same routes', () => {
    const exported = exportOpenApi(res.project);
    const again = importOpenApi(JSON.stringify(exported));
    const routes = (p: { endpoints: { method: string; path: string }[] }) => p.endpoints.map((e) => `${e.method} ${e.path}`).sort();
    expect(routes(again.project)).toEqual(routes(res.project));
  });

  it('imports the bundled example specification shape without errors', () => {
    const minimal = readFileSync(path.join(__dirname, '..', 'examples', 'users-api.json'), 'utf8');
    const file = JSON.parse(minimal);
    const exported = exportOpenApi(file.project);
    expect(importOpenApi(JSON.stringify(exported)).project.endpoints.length).toBe(file.project.endpoints.length);
  });
});
