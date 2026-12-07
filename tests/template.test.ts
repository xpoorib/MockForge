import { describe, it, expect } from 'vitest';
import { renderBody, renderString, findUnknownTokens, GENERATORS, type TemplateContext } from '../src/shared/template.js';
import { Rng } from '../src/shared/rng.js';

function tctx(seed = 42, over: Partial<TemplateContext['request']> = {}): TemplateContext {
  return {
    rng: new Rng(seed),
    now: new Date('2026-06-01T12:00:00.000Z'),
    counter: 3,
    request: {
      method: 'POST',
      path: '/users/7',
      params: { id: '7' },
      query: { page: '2', tag: ['a', 'b'] },
      headers: { 'x-request-id': 'abc' },
      body: { name: 'Ada', profile: { city: 'London' } },
      ...over,
    },
  };
}

describe('template engine', () => {
  it('resolves request references', () => {
    const out = renderBody('{"id": "{{param.id}}", "page": "{{query.page}}", "rid": "{{header.X-Request-Id}}", "city": "{{body.profile.city}}", "m": "{{request.method}}", "c": {{counter}}}', tctx(), true);
    expect(JSON.parse(out.body)).toEqual({ id: '7', page: '2', rid: 'abc', city: 'London', m: 'POST', c: 3 });
  });

  it('keeps types when a string is exactly one token', () => {
    const out = renderBody('{"user": "{{user}}", "n": "{{number:5:5}}"}', tctx(), true);
    const parsed = JSON.parse(out.body);
    expect(typeof parsed.user).toBe('object');
    expect(parsed.user.email).toContain('@');
    expect(parsed.n).toBe(5);
  });

  it('expands $repeat blocks with an index token', () => {
    const out = renderBody('[{"$repeat": 3, "$item": {"i": "{{index}}", "id": "{{uuid}}"}}]', tctx(), true);
    const items = JSON.parse(out.body) as { i: number; id: string }[];
    expect(items.map((x) => x.i)).toEqual([0, 1, 2]);
    expect(new Set(items.map((x) => x.id)).size).toBe(3);
  });

  it('caps $repeat counts to protect the server', () => {
    const out = renderBody('[{"$repeat": 100000, "$item": 1}]', tctx(), true);
    expect(JSON.parse(out.body).length).toBe(100);
  });

  it('is deterministic for the same seed', () => {
    const a = renderBody('{"u": "{{user}}", "e": "{{email}}"}', tctx(9), true).body;
    const b = renderBody('{"u": "{{user}}", "e": "{{email}}"}', tctx(9), true).body;
    expect(a).toBe(b);
  });

  it('generates UUIDs in the expected shape', () => {
    const v = renderString('{{uuid}}', tctx()) as string;
    expect(v).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('generates dates relative to the supplied clock', () => {
    const d = renderString('{{date}}', tctx()) as string;
    expect(d).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(renderString('{{timestamp}}', tctx())).toBe(Math.floor(Date.parse('2026-06-01T12:00:00Z') / 1000));
  });

  it('leaves unknown tokens empty instead of executing anything', () => {
    expect(renderString('a{{process.exit}}b', tctx())).toBe('ab');
    expect(renderString('{{__proto__}}', tctx())).toBe('');
  });

  it('returns plain text for non-JSON bodies', () => {
    expect(renderBody('Hello {{param.id}}', tctx(), false).body).toBe('Hello 7');
  });

  it('lists unknown tokens for validation', () => {
    expect(findUnknownTokens('{{uuid}} {{param.x}} {{bogus}} {{number:1:2}}')).toEqual(['bogus']);
  });

  it('documents every generator it supports', () => {
    expect(GENERATORS.length).toBeGreaterThan(20);
    for (const g of GENERATORS) expect(g.description.length).toBeGreaterThan(5);
  });
});

describe('Rng', () => {
  it('produces the same sequence for the same seed', () => {
    const a = new Rng(1);
    const b = new Rng(1);
    expect([a.next(), a.next()]).toEqual([b.next(), b.next()]);
  });

  it('returns integers in range', () => {
    const r = new Rng(3);
    for (let i = 0; i < 200; i++) {
      const n = r.int(2, 5);
      expect(n).toBeGreaterThanOrEqual(2);
      expect(n).toBeLessThanOrEqual(5);
    }
  });
});
