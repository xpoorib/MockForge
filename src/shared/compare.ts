/**
 * Compares an expected response with an actual one. In expected JSON, the string
 * "<any>" matches any non-null value, and "<number>" / "<string>" match by type.
 */
export interface Difference {
  path: string;
  kind: 'changed' | 'missing' | 'extra' | 'type';
  expected?: unknown;
  actual?: unknown;
}

export interface ComparisonResult {
  passed: boolean;
  statusMatches: boolean | null;
  bodyMatches: boolean | null;
  differences: Difference[];
}

const WILDCARDS: Record<string, (v: unknown) => boolean> = {
  '<any>': (v) => v !== undefined && v !== null,
  '<number>': (v) => typeof v === 'number',
  '<string>': (v) => typeof v === 'string',
  '<boolean>': (v) => typeof v === 'boolean',
};

function join(path: string, key: string | number): string {
  return typeof key === 'number' ? `${path}[${key}]` : path ? `${path}.${key}` : String(key);
}

export function diffJson(expected: unknown, actual: unknown, path = '', out: Difference[] = []): Difference[] {
  if (typeof expected === 'string' && expected in WILDCARDS) {
    if (!WILDCARDS[expected](actual)) out.push({ path, kind: 'type', expected, actual });
    return out;
  }
  if (Array.isArray(expected)) {
    if (!Array.isArray(actual)) {
      out.push({ path, kind: 'type', expected: 'array', actual });
      return out;
    }
    const n = Math.max(expected.length, actual.length);
    for (let i = 0; i < n; i++) {
      if (i >= actual.length) out.push({ path: join(path, i), kind: 'missing', expected: expected[i] });
      else if (i >= expected.length) out.push({ path: join(path, i), kind: 'extra', actual: actual[i] });
      else diffJson(expected[i], actual[i], join(path, i), out);
    }
    return out;
  }
  if (expected && typeof expected === 'object') {
    if (!actual || typeof actual !== 'object' || Array.isArray(actual)) {
      out.push({ path, kind: 'type', expected: 'object', actual });
      return out;
    }
    const e = expected as Record<string, unknown>;
    const a = actual as Record<string, unknown>;
    for (const k of Object.keys(e)) {
      if (!(k in a)) out.push({ path: join(path, k), kind: 'missing', expected: e[k] });
      else diffJson(e[k], a[k], join(path, k), out);
    }
    for (const k of Object.keys(a)) if (!(k in e)) out.push({ path: join(path, k), kind: 'extra', actual: a[k] });
    return out;
  }
  if (JSON.stringify(expected) !== JSON.stringify(actual)) out.push({ path, kind: 'changed', expected, actual });
  return out;
}

export function compareResponse(
  expected: { status: number | null; body: string },
  actual: { status: number; body: string },
): ComparisonResult {
  const differences: Difference[] = [];
  const statusMatches = expected.status === null ? null : expected.status === actual.status;
  if (statusMatches === false) {
    differences.push({ path: 'status', kind: 'changed', expected: expected.status, actual: actual.status });
  }
  let bodyMatches: boolean | null = null;
  if (expected.body.trim()) {
    let expJson: unknown;
    let actJson: unknown;
    try {
      expJson = JSON.parse(expected.body);
    } catch {
      expJson = expected.body;
    }
    try {
      actJson = JSON.parse(actual.body);
    } catch {
      actJson = actual.body;
    }
    const diffs = diffJson(expJson, actJson);
    bodyMatches = diffs.length === 0;
    differences.push(...diffs);
  }
  return {
    passed: statusMatches !== false && bodyMatches !== false,
    statusMatches,
    bodyMatches,
    differences,
  };
}
