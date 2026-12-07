import { describe, it, expect } from 'vitest';
import { checkAuth } from '../src/server/mock/auth.js';
import { ProjectAuthSchema } from '../src/shared/schema.js';

const base = (over: Record<string, unknown>) =>
  ProjectAuthSchema.parse({ enabled: true, validCredentials: ['good-token'], invalidCredentials: ['revoked-token'], ...over });

describe('authentication simulation', () => {
  it('accepts a valid bearer token', () => {
    expect(checkAuth(base({ scheme: 'bearer' }), { headers: { authorization: 'Bearer good-token' }, query: {} })).toEqual({ ok: true });
  });

  it('rejects missing bearer tokens with 401 and a challenge', () => {
    const r = checkAuth(base({ scheme: 'bearer' }), { headers: {}, query: {} });
    expect(r).toMatchObject({ ok: false, status: 401, reason: 'Missing credentials', challenge: 'Bearer realm="MockForge"' });
  });

  it('returns 403 for explicitly invalid (revoked) credentials', () => {
    const r = checkAuth(base({ scheme: 'bearer' }), { headers: { authorization: 'Bearer revoked-token' }, query: {} });
    expect(r).toMatchObject({ ok: false, status: 403 });
  });

  it('returns 401 for unknown credentials', () => {
    const r = checkAuth(base({ scheme: 'bearer' }), { headers: { authorization: 'Bearer nope' }, query: {} });
    expect(r).toMatchObject({ ok: false, status: 401, reason: 'Invalid credentials' });
  });

  it('is case-insensitive for the auth scheme keyword', () => {
    expect(checkAuth(base({ scheme: 'bearer' }), { headers: { authorization: 'bearer good-token' }, query: {} }).ok).toBe(true);
  });

  it('checks API keys in a custom header', () => {
    const a = base({ scheme: 'apiKey', headerName: 'X-API-Key', validCredentials: ['key-1'], invalidCredentials: [] });
    expect(checkAuth(a, { headers: { 'x-api-key': 'key-1' }, query: {} }).ok).toBe(true);
    expect(checkAuth(a, { headers: {}, query: {} }).ok).toBe(false);
  });

  it('checks API keys in the query string when configured', () => {
    const a = base({ scheme: 'apiKey', headerName: 'api_key', apiKeyLocation: 'query', validCredentials: ['key-2'], invalidCredentials: [] });
    expect(checkAuth(a, { headers: {}, query: { api_key: 'key-2' } }).ok).toBe(true);
    expect(checkAuth(a, { headers: { api_key: 'key-2' }, query: {} }).ok).toBe(false);
  });

  it('accepts basic auth as user:password', () => {
    const a = base({ scheme: 'basic', validCredentials: ['alice:s3cret'], invalidCredentials: ['alice:old'] });
    const good = 'Basic ' + Buffer.from('alice:s3cret').toString('base64');
    const bad = 'Basic ' + Buffer.from('alice:old').toString('base64');
    const wrong = 'Basic ' + Buffer.from('alice:wrong').toString('base64');
    expect(checkAuth(a, { headers: { authorization: good }, query: {} }).ok).toBe(true);
    expect(checkAuth(a, { headers: { authorization: bad }, query: {} })).toMatchObject({ status: 403 });
    expect(checkAuth(a, { headers: { authorization: wrong }, query: {} })).toMatchObject({ status: 401 });
  });

  it('checks custom header authentication', () => {
    const a = base({ scheme: 'customHeader', headerName: 'X-Tenant-Token', validCredentials: ['tenant-abc'], invalidCredentials: [] });
    expect(checkAuth(a, { headers: { 'x-tenant-token': 'tenant-abc' }, query: {} }).ok).toBe(true);
    expect(checkAuth(a, { headers: { 'x-tenant-token': 'other' }, query: {} }).ok).toBe(false);
  });
});
