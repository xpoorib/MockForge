/**
 * A small, dependency-free JSON Schema validator covering the commonly used
 * subset of draft-07 / OpenAPI 3.0 schemas. Unsupported keywords are ignored
 * (never executed), so schemas are data only.
 */
export interface SchemaIssue {
  path: string;
  message: string;
}

export type JsonSchema = Record<string, unknown>;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/;

function jsonType(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (typeof value === 'number') return Number.isInteger(value) ? 'integer' : 'number';
  return typeof value;
}

function matchesType(value: unknown, type: string): boolean {
  const actual = jsonType(value);
  if (type === 'number') return actual === 'number' || actual === 'integer';
  return actual === type;
}

function at(path: string, key: string | number): string {
  return typeof key === 'number' ? `${path}[${key}]` : path ? `${path}.${key}` : key;
}

export function validateJsonSchema(schema: unknown, value: unknown, path = ''): SchemaIssue[] {
  const issues: SchemaIssue[] = [];
  if (schema === true || schema === undefined) return issues;
  if (schema === false || typeof schema !== 'object' || schema === null) {
    return [{ path: path || '$', message: 'Schema rejects this value' }];
  }
  const s = schema as JsonSchema;
  const where = path || '$';

  if (Array.isArray(s.allOf)) {
    for (const sub of s.allOf) issues.push(...validateJsonSchema(sub, value, path));
  }
  if (Array.isArray(s.anyOf) && s.anyOf.length > 0) {
    const ok = s.anyOf.some((sub) => validateJsonSchema(sub, value, path).length === 0);
    if (!ok) issues.push({ path: where, message: 'Value does not match any allowed schema' });
  }
  if (Array.isArray(s.oneOf) && s.oneOf.length > 0) {
    const count = s.oneOf.filter((sub) => validateJsonSchema(sub, value, path).length === 0).length;
    if (count !== 1) issues.push({ path: where, message: `Value must match exactly one schema (matched ${count})` });
  }

  if (value === undefined) return issues;

  if (s.nullable === true && value === null) return issues;

  if (s.type !== undefined) {
    const types = Array.isArray(s.type) ? (s.type as string[]) : [s.type as string];
    if (!types.some((t) => matchesType(value, t))) {
      issues.push({ path: where, message: `Expected ${types.join(' | ')} but received ${jsonType(value)}` });
      return issues;
    }
  }

  if (Array.isArray(s.enum) && !s.enum.some((e) => JSON.stringify(e) === JSON.stringify(value))) {
    issues.push({ path: where, message: `Value must be one of ${s.enum.map((e) => JSON.stringify(e)).join(', ')}` });
  }
  if ('const' in s && JSON.stringify(s.const) !== JSON.stringify(value)) {
    issues.push({ path: where, message: `Value must equal ${JSON.stringify(s.const)}` });
  }

  if (typeof value === 'string') {
    if (typeof s.minLength === 'number' && value.length < s.minLength) {
      issues.push({ path: where, message: `Must be at least ${s.minLength} characters` });
    }
    if (typeof s.maxLength === 'number' && value.length > s.maxLength) {
      issues.push({ path: where, message: `Must be at most ${s.maxLength} characters` });
    }
    if (typeof s.pattern === 'string') {
      try {
        if (!new RegExp(s.pattern).test(value)) issues.push({ path: where, message: `Must match pattern ${s.pattern}` });
      } catch {
        issues.push({ path: where, message: `Invalid pattern in schema: ${s.pattern}` });
      }
    }
    if (s.format === 'email' && !EMAIL_RE.test(value)) issues.push({ path: where, message: 'Must be a valid email' });
    if (s.format === 'uuid' && !UUID_RE.test(value)) issues.push({ path: where, message: 'Must be a valid UUID' });
    if (s.format === 'date' && !DATE_RE.test(value)) issues.push({ path: where, message: 'Must be a date (YYYY-MM-DD)' });
    if (s.format === 'date-time' && !DATETIME_RE.test(value)) {
      issues.push({ path: where, message: 'Must be an ISO 8601 date-time' });
    }
  }

  if (typeof value === 'number') {
    if (typeof s.minimum === 'number' && value < s.minimum) issues.push({ path: where, message: `Must be >= ${s.minimum}` });
    if (typeof s.maximum === 'number' && value > s.maximum) issues.push({ path: where, message: `Must be <= ${s.maximum}` });
    if (typeof s.exclusiveMinimum === 'number' && value <= s.exclusiveMinimum) {
      issues.push({ path: where, message: `Must be > ${s.exclusiveMinimum}` });
    }
    if (typeof s.exclusiveMaximum === 'number' && value >= s.exclusiveMaximum) {
      issues.push({ path: where, message: `Must be < ${s.exclusiveMaximum}` });
    }
    if (typeof s.multipleOf === 'number' && s.multipleOf > 0 && Math.abs(value / s.multipleOf - Math.round(value / s.multipleOf)) > 1e-9) {
      issues.push({ path: where, message: `Must be a multiple of ${s.multipleOf}` });
    }
  }

  if (Array.isArray(value)) {
    if (typeof s.minItems === 'number' && value.length < s.minItems) issues.push({ path: where, message: `Must have at least ${s.minItems} items` });
    if (typeof s.maxItems === 'number' && value.length > s.maxItems) issues.push({ path: where, message: `Must have at most ${s.maxItems} items` });
    if (s.items && typeof s.items === 'object') {
      value.forEach((item, i) => issues.push(...validateJsonSchema(s.items, item, at(path, i))));
    }
  }

  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    const obj = value as Record<string, unknown>;
    const props = (s.properties && typeof s.properties === 'object' ? s.properties : {}) as Record<string, unknown>;
    const required = Array.isArray(s.required) ? (s.required as string[]) : [];
    for (const key of required) {
      if (!(key in obj) || obj[key] === undefined) issues.push({ path: at(path, key), message: 'Field is required' });
    }
    for (const [key, sub] of Object.entries(props)) {
      if (key in obj) issues.push(...validateJsonSchema(sub, obj[key], at(path, key)));
    }
    if (s.additionalProperties === false) {
      for (const key of Object.keys(obj)) {
        if (!(key in props)) issues.push({ path: at(path, key), message: 'Unexpected field' });
      }
    } else if (s.additionalProperties && typeof s.additionalProperties === 'object') {
      for (const key of Object.keys(obj)) {
        if (!(key in props)) issues.push(...validateJsonSchema(s.additionalProperties, obj[key], at(path, key)));
      }
    }
  }

  return issues;
}

/** Parses schema text and returns either the schema or a human-readable error. */
export function parseSchemaText(text: string): { schema?: JsonSchema; error?: string } {
  if (!text.trim()) return {};
  try {
    const parsed: unknown = JSON.parse(text);
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { error: 'Schema must be a JSON object' };
    }
    return { schema: parsed as JsonSchema };
  } catch (err) {
    return { error: `Invalid JSON: ${(err as Error).message}` };
  }
}
