import { Store } from '../src/server/store.js';
import { openDatabase } from '../src/server/db.js';
import { ProjectSchema, EndpointSchema, ScenarioSchema, type Endpoint, type Project, type Scenario } from '../src/shared/schema.js';
import { Rng } from '../src/shared/rng.js';
import { RateLimiter, type EngineRequest } from '../src/server/mock/engine.js';

export function memoryStore(): Store {
  return new Store(openDatabase(':memory:'));
}

export function scenario(over: Partial<Scenario> & { name: string }): Scenario {
  return ScenarioSchema.parse({ statusCode: 200, body: '{"ok":true}', ...over });
}

export function endpoint(over: Partial<Endpoint> & { method: Endpoint['method']; path: string }): Endpoint {
  return EndpointSchema.parse({ name: `${over.method} ${over.path}`, ...over });
}

export function project(over: Partial<Project> = {}): Project {
  return ProjectSchema.parse({ name: 'Test project', ...over });
}

export function req(over: Partial<EngineRequest> & { method?: string; path: string }): EngineRequest {
  return { method: 'GET', query: {}, headers: {}, rawBody: '', ...over };
}

export function ctx(p: Project, seed = 1) {
  return { project: p, now: new Date('2026-01-01T00:00:00Z'), rng: new Rng(seed), rateLimiter: new RateLimiter(), counters: new Map<string, number>() };
}
