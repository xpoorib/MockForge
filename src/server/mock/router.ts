import type { Endpoint } from '../../shared/schema.js';
import { normalizePath } from '../../shared/validation.js';

export type RouteMatch =
  | { kind: 'match'; endpoint: Endpoint; params: Record<string, string> }
  | { kind: 'method-not-allowed'; allowed: string[] }
  | { kind: 'none' };

const TYPE_PATTERNS: Record<string, RegExp> = {
  number: /^-?\d+(\.\d+)?$/,
  integer: /^-?\d+$/,
  boolean: /^(true|false)$/,
  uuid: /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/,
};

/** Returns true if a raw path-segment value satisfies the declared parameter type. */
export function paramValueMatches(value: string, type: string | undefined): boolean {
  const re = type ? TYPE_PATTERNS[type] : undefined;
  return re ? re.test(value) : true;
}

function splitPath(pathname: string): string[] {
  return pathname
    .split('/')
    .filter((s) => s.length > 0)
    .map((s) => {
      try {
        return decodeURIComponent(s);
      } catch {
        return s;
      }
    });
}

interface Compiled {
  endpoint: Endpoint;
  segments: string[];
}

/**
 * Finds the endpoint for a request. Literal segments outrank parameter segments, so
 * `/users/me` wins over `/users/:id` when both exist.
 */
export function matchRoute(endpoints: Endpoint[], method: string, pathname: string): RouteMatch {
  const reqMethod = method.toUpperCase() === 'HEAD' ? 'GET' : method.toUpperCase();
  const reqSegments = splitPath(pathname);
  const candidates: Compiled[] = endpoints.map((endpoint) => ({
    endpoint,
    segments: normalizePath(endpoint.path).split('/').filter(Boolean),
  }));

  let best: { endpoint: Endpoint; params: Record<string, string>; score: number } | null = null;
  const pathOnlyMatches: Endpoint[] = [];

  for (const c of candidates) {
    if (c.segments.length !== reqSegments.length) continue;
    const params: Record<string, string> = {};
    let score = 0;
    let ok = true;
    for (let i = 0; i < c.segments.length; i++) {
      const pat = c.segments[i];
      const actual = reqSegments[i];
      if (pat.startsWith(':')) {
        const name = pat.slice(1);
        const def = c.endpoint.pathParams.find((p) => p.name === name);
        if (!paramValueMatches(actual, def?.type)) {
          ok = false;
          break;
        }
        params[name] = actual;
      } else if (pat === actual) {
        score += 2;
      } else {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    pathOnlyMatches.push(c.endpoint);
    if (c.endpoint.method !== reqMethod) continue;
    if (!best || score > best.score) best = { endpoint: c.endpoint, params, score };
  }

  if (best) return { kind: 'match', endpoint: best.endpoint, params: best.params };
  if (pathOnlyMatches.length > 0) {
    return { kind: 'method-not-allowed', allowed: [...new Set(pathOnlyMatches.map((e) => e.method))] };
  }
  return { kind: 'none' };
}
