import { describe, it, expect } from 'vitest';
import { matchRoute, paramValueMatches } from '../src/server/mock/router.js';
import { endpoint } from './helpers.js';

const eps = [
  endpoint({ method: 'GET', path: '/users' }),
  endpoint({ method: 'GET', path: '/users/:id', pathParams: [{ id: 'a', name: 'id', type: 'integer', required: true, example: '', description: '' }] }),
  endpoint({ method: 'GET', path: '/users/me' }),
  endpoint({ method: 'DELETE', path: '/users/:id' }),
  endpoint({ method: 'GET', path: '/orders/:orderId/items/:itemId' }),
  endpoint({ method: 'POST', path: '/users/{id}/avatar' }),
];

describe('route matching', () => {
  it('matches static routes', () => {
    const m = matchRoute(eps, 'GET', '/users');
    expect(m.kind).toBe('match');
    if (m.kind === 'match') expect(m.endpoint.path).toBe('/users');
  });

  it('extracts dynamic parameters', () => {
    const m = matchRoute(eps, 'GET', '/orders/abc/items/42');
    expect(m.kind === 'match' && m.params).toEqual({ orderId: 'abc', itemId: '42' });
  });

  it('prefers literal segments over parameters', () => {
    const m = matchRoute(eps, 'GET', '/users/me');
    expect(m.kind === 'match' && m.endpoint.path).toBe('/users/me');
  });

  it('enforces typed path parameters', () => {
    expect(matchRoute(eps, 'GET', '/users/12').kind).toBe('match');
    // /users/:id only accepts integers for GET; DELETE on the same path still exists, so this is a 405 not a 200.
    expect(matchRoute(eps, 'GET', '/users/abc').kind).not.toBe('match');
  });

  it('distinguishes methods and reports allowed methods (405)', () => {
    const m = matchRoute(eps, 'PATCH', '/users/3');
    expect(m).toEqual({ kind: 'method-not-allowed', allowed: ['GET', 'DELETE'] });
  });

  it('returns none for unknown paths', () => {
    expect(matchRoute(eps, 'GET', '/nothing/here').kind).toBe('none');
    expect(matchRoute(eps, 'GET', '/users/1/extra').kind).toBe('none');
  });

  it('treats trailing slashes and OpenAPI-style braces as equivalent', () => {
    expect(matchRoute(eps, 'POST', '/users/9/avatar/').kind).toBe('match');
  });

  it('decodes percent-encoded segments', () => {
    const m = matchRoute([endpoint({ method: 'GET', path: '/files/:name' })], 'GET', '/files/hello%20world');
    expect(m.kind === 'match' && m.params.name).toBe('hello world');
  });

  it('maps HEAD onto GET routes', () => {
    expect(matchRoute(eps, 'HEAD', '/users').kind).toBe('match');
  });

  it('validates parameter value patterns', () => {
    expect(paramValueMatches('-3', 'integer')).toBe(true);
    expect(paramValueMatches('3.5', 'integer')).toBe(false);
    expect(paramValueMatches('3.5', 'number')).toBe(true);
    expect(paramValueMatches('true', 'boolean')).toBe(true);
    expect(paramValueMatches('x', undefined)).toBe(true);
  });
});
