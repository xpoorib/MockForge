import { uid } from './util.js';
import type { KeyValue } from './schema.js';

/** Builds a plausible sample value from a JSON Schema. Used for OpenAPI import and docs. */
export function sampleFromSchema(schema: unknown, depth = 0): unknown {
  if (!schema || typeof schema !== 'object' || depth > 6) return null;
  const s = schema as Record<string, unknown>;
  if (s.example !== undefined) return s.example;
  if (s.default !== undefined) return s.default;
  if (Array.isArray(s.enum) && s.enum.length) return s.enum[0];
  for (const key of ['oneOf', 'anyOf', 'allOf'] as const) {
    if (Array.isArray(s[key]) && (s[key] as unknown[]).length) return sampleFromSchema((s[key] as unknown[])[0], depth + 1);
  }
  const type = Array.isArray(s.type) ? (s.type as string[])[0] : (s.type as string | undefined);
  if (type === 'object' || (!type && s.properties)) {
    const out: Record<string, unknown> = {};
    const props = (s.properties ?? {}) as Record<string, unknown>;
    for (const [k, v] of Object.entries(props)) out[k] = sampleFromSchema(v, depth + 1);
    return out;
  }
  if (type === 'array') {
    return [sampleFromSchema(s.items, depth + 1)];
  }
  if (type === 'integer' || type === 'number') {
    if (typeof s.minimum === 'number') return s.minimum;
    return type === 'integer' ? 1 : 1.5;
  }
  if (type === 'boolean') return true;
  if (type === 'string' || !type) {
    switch (s.format) {
      case 'email':
        return 'user@example.com';
      case 'uuid':
        return '3f1c6a52-8d1e-4b7a-9c2d-0a1b2c3d4e5f';
      case 'date':
        return '2026-01-15';
      case 'date-time':
        return '2026-01-15T10:30:00Z';
      case 'uri':
      case 'url':
        return 'https://example.com';
      default:
        return typeof s.minLength === 'number' && s.minLength > 6 ? 'example'.padEnd(s.minLength, 'x') : 'string';
    }
  }
  return null;
}

/** Produces a sample value suitable for filling a path/query parameter. */
export function sampleForParam(type: string, example: string): string {
  if (example.trim()) return example;
  switch (type) {
    case 'uuid':
      return '3f1c6a52-8d1e-4b7a-9c2d-0a1b2c3d4e5f';
    case 'number':
    case 'integer':
      return '1';
    case 'boolean':
      return 'true';
    default:
      return 'example';
  }
}

export function kv(name: string, value = '', extra: Partial<KeyValue> = {}): KeyValue {
  return { id: uid('kv'), name, value, required: false, description: '', ...extra };
}

/** Infers a permissive JSON Schema from a sample value. */
export function inferSchema(value: unknown): Record<string, unknown> {
  if (value === null) return { nullable: true };
  if (Array.isArray(value)) return { type: 'array', items: value.length ? inferSchema(value[0]) : {} };
  if (typeof value === 'object') {
    const props: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) props[k] = inferSchema(v);
    return { type: 'object', properties: props };
  }
  if (typeof value === 'number') return { type: Number.isInteger(value) ? 'integer' : 'number' };
  if (typeof value === 'boolean') return { type: 'boolean' };
  return { type: 'string' };
}
