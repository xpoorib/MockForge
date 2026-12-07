import { describe, it, expect } from 'vitest';
import { compareResponse, diffJson } from '../src/shared/compare.js';

describe('response comparison', () => {
  it('passes when status and body match', () => {
    const r = compareResponse({ status: 200, body: '{"a":1}' }, { status: 200, body: '{"a":1}' });
    expect(r).toMatchObject({ passed: true, statusMatches: true, bodyMatches: true, differences: [] });
  });

  it('fails on status mismatch', () => {
    const r = compareResponse({ status: 200, body: '' }, { status: 500, body: '' });
    expect(r.passed).toBe(false);
    expect(r.differences[0]).toMatchObject({ path: 'status', expected: 200, actual: 500 });
  });

  it('reports missing, extra and changed fields with paths', () => {
    const diffs = diffJson({ user: { id: 1, name: 'A' }, tags: ['x'] }, { user: { id: 2, extra: true }, tags: [] });
    const kinds = Object.fromEntries(diffs.map((d) => [d.path, d.kind]));
    expect(kinds['user.id']).toBe('changed');
    expect(kinds['user.name']).toBe('missing');
    expect(kinds['user.extra']).toBe('extra');
    expect(kinds['tags[0]']).toBe('missing');
  });

  it('supports wildcard placeholders in expected bodies', () => {
    const r = compareResponse({ status: 200, body: '{"id":"<any>","n":"<number>"}' }, { status: 200, body: '{"id":"abc","n":3}' });
    expect(r.passed).toBe(true);
    const bad = compareResponse({ status: 200, body: '{"n":"<number>"}' }, { status: 200, body: '{"n":"3"}' });
    expect(bad.passed).toBe(false);
  });

  it('skips the body check when no expected body is given', () => {
    const r = compareResponse({ status: 204, body: '' }, { status: 204, body: 'anything' });
    expect(r.bodyMatches).toBeNull();
    expect(r.passed).toBe(true);
  });

  it('compares non-JSON bodies textually', () => {
    expect(compareResponse({ status: 200, body: 'ok' }, { status: 200, body: 'ok' }).passed).toBe(true);
    expect(compareResponse({ status: 200, body: 'ok' }, { status: 200, body: 'nope' }).passed).toBe(false);
  });
});
