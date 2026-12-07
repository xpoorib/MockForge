import { z } from 'zod';
import { uid, nowIso } from './util.js';

export const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;
export type HttpMethod = (typeof HTTP_METHODS)[number];

export const SCENARIO_KINDS = [
  'success',
  'unauthorized',
  'notFound',
  'validation',
  'serverError',
  'rateLimited',
  'custom',
] as const;
export type ScenarioKind = (typeof SCENARIO_KINDS)[number];

export const PARAM_TYPES = ['string', 'number', 'integer', 'boolean', 'uuid'] as const;
export type ParamType = (typeof PARAM_TYPES)[number];

export const AUTH_SCHEMES = ['bearer', 'apiKey', 'basic', 'customHeader'] as const;
export type AuthScheme = (typeof AUTH_SCHEMES)[number];

/** Limits that keep configuration and imports bounded. */
export const LIMITS = {
  maxNameLength: 120,
  maxPathLength: 500,
  maxBodyChars: 1_000_000,
  maxEndpointsPerProject: 2000,
  maxScenariosPerEndpoint: 100,
  maxProjectImportBytes: 5 * 1024 * 1024,
  maxDelayMs: 60_000,
  maxTimeoutMs: 120_000,
} as const;

export const KeyValueSchema = z.object({
  id: z.string().default(() => uid('kv')),
  name: z.string().max(200).default(''),
  value: z.string().max(4000).default(''),
  required: z.boolean().default(false),
  description: z.string().max(1000).default(''),
});
export type KeyValue = z.infer<typeof KeyValueSchema>;

export const ParamSchema = z.object({
  id: z.string().default(() => uid('prm')),
  name: z.string().min(1).max(200).regex(/^[A-Za-z0-9_.\-]+$/, 'Parameter names may only contain letters, digits, _, . and -'),
  type: z.enum(PARAM_TYPES).default('string'),
  required: z.boolean().default(false),
  example: z.string().max(1000).default(''),
  description: z.string().max(1000).default(''),
});
export type Param = z.infer<typeof ParamSchema>;

export const ScenarioMatchSchema = z.object({
  query: z.record(z.string(), z.string()).default({}),
  headers: z.record(z.string(), z.string()).default({}),
  body: z.record(z.string(), z.unknown()).default({}),
});
export type ScenarioMatch = z.infer<typeof ScenarioMatchSchema>;

export const ScenarioSchema = z.object({
  id: z.string().default(() => uid('scn')),
  name: z.string().min(1).max(120),
  kind: z.enum(SCENARIO_KINDS).default('custom'),
  statusCode: z.number().int().min(100).max(599).default(200),
  headers: z.array(KeyValueSchema).max(100).default([]),
  contentType: z.string().max(200).default('application/json'),
  body: z.string().max(LIMITS.maxBodyChars).default(''),
  delayMs: z.number().int().min(0).max(LIMITS.maxDelayMs).default(0),
  weight: z.number().min(0).max(100).default(1),
  enabled: z.boolean().default(true),
  match: ScenarioMatchSchema.default({ query: {}, headers: {}, body: {} }),
});
export type Scenario = z.infer<typeof ScenarioSchema>;

export const RateLimitSchema = z.object({
  limit: z.number().int().min(1).max(100_000),
  windowMs: z.number().int().min(100).max(3_600_000),
});

export const NetworkSchema = z.object({
  delayMs: z.number().int().min(0).max(LIMITS.maxDelayMs).default(0),
  jitterMs: z.number().int().min(0).max(LIMITS.maxDelayMs).default(0),
  failureRate: z.number().min(0).max(1).default(0),
  failureMode: z.enum(['reset', 'timeout']).default('reset'),
  timeoutMs: z.number().int().min(100).max(LIMITS.maxTimeoutMs).default(5000),
  rateLimit: RateLimitSchema.nullable().default(null),
});
export type Network = z.infer<typeof NetworkSchema>;

export const RequestBodySchema = z.object({
  contentType: z.string().max(200).default('application/json'),
  example: z.string().max(LIMITS.maxBodyChars).default(''),
  /** JSON Schema (as text) used to validate incoming request bodies. */
  schema: z.string().max(LIMITS.maxBodyChars).default(''),
});

export const EndpointSchema = z.object({
  id: z.string().default(() => uid('ep')),
  folderId: z.string().nullable().default(null),
  name: z.string().min(1).max(LIMITS.maxNameLength),
  method: z.enum(HTTP_METHODS),
  path: z.string().min(1).max(LIMITS.maxPathLength),
  description: z.string().max(10_000).default(''),
  requestHeaders: z.array(KeyValueSchema).max(100).default([]),
  queryParams: z.array(ParamSchema).max(100).default([]),
  pathParams: z.array(ParamSchema).max(100).default([]),
  requestBody: RequestBodySchema.default({ contentType: 'application/json', example: '', schema: '' }),
  /** JSON Schema (as text) the active response body is checked against in the editor. */
  responseSchema: z.string().max(LIMITS.maxBodyChars).default(''),
  scenarios: z.array(ScenarioSchema).max(LIMITS.maxScenariosPerEndpoint).default([]),
  activeScenarioId: z.string().nullable().default(null),
  selectionMode: z.enum(['deterministic', 'random']).default('deterministic'),
  authRequired: z.boolean().default(false),
  network: NetworkSchema.default({
    delayMs: 0,
    jitterMs: 0,
    failureRate: 0,
    failureMode: 'reset',
    timeoutMs: 5000,
    rateLimit: null,
  }),
});
export type Endpoint = z.infer<typeof EndpointSchema>;

export const FolderSchema = z.object({
  id: z.string().default(() => uid('fld')),
  name: z.string().min(1).max(LIMITS.maxNameLength),
});
export type Folder = z.infer<typeof FolderSchema>;

export const ProjectAuthSchema = z.object({
  enabled: z.boolean().default(false),
  scheme: z.enum(AUTH_SCHEMES).default('bearer'),
  headerName: z.string().max(200).default('X-API-Key'),
  apiKeyLocation: z.enum(['header', 'query']).default('header'),
  /** Credentials the mock accepts. For bearer: token, apiKey: key, basic: "user:pass", customHeader: header value. */
  validCredentials: z.array(z.string().max(1000)).max(200).default([]),
  /** Credentials intentionally rejected; useful to exercise client error handling. */
  invalidCredentials: z.array(z.string().max(1000)).max(200).default([]),
});
export type ProjectAuth = z.infer<typeof ProjectAuthSchema>;

export const ResponseTemplateSchema = z.object({
  id: z.string().default(() => uid('tpl')),
  name: z.string().min(1).max(120),
  content: z.string().max(LIMITS.maxBodyChars),
});
export type ResponseTemplate = z.infer<typeof ResponseTemplateSchema>;

export const TestItemSchema = z.object({
  id: z.string().default(() => uid('tst')),
  name: z.string().min(1).max(200),
  method: z.enum(HTTP_METHODS).default('GET'),
  url: z.string().max(2000).default(''),
  headers: z.array(KeyValueSchema).max(100).default([]),
  body: z.string().max(LIMITS.maxBodyChars).default(''),
  expectedStatus: z.number().int().min(100).max(599).nullable().default(null),
  expectedBody: z.string().max(LIMITS.maxBodyChars).default(''),
});
export type TestItem = z.infer<typeof TestItemSchema>;

export const TestCollectionSchema = z.object({
  id: z.string().default(() => uid('col')),
  name: z.string().min(1).max(120),
  items: z.array(TestItemSchema).max(500).default([]),
});
export type TestCollection = z.infer<typeof TestCollectionSchema>;

export const ProjectSchema = z.object({
  id: z.string().default(() => uid('prj')),
  name: z.string().trim().min(1, 'Project name is required').max(LIMITS.maxNameLength),
  description: z.string().max(5000).default(''),
  createdAt: z.string().default(nowIso),
  updatedAt: z.string().default(nowIso),
  /** Optional seed; when set, generated data and random scenario selection become reproducible. */
  seed: z.number().int().min(0).max(2 ** 31 - 1).nullable().default(null),
  folders: z.array(FolderSchema).max(500).default([]),
  endpoints: z.array(EndpointSchema).max(LIMITS.maxEndpointsPerProject).default([]),
  auth: ProjectAuthSchema.default({
    enabled: false,
    scheme: 'bearer',
    headerName: 'X-API-Key',
    apiKeyLocation: 'header',
    validCredentials: [],
    invalidCredentials: [],
  }),
  templates: z.array(ResponseTemplateSchema).max(200).default([]),
  collections: z.array(TestCollectionSchema).max(100).default([]),
});
export type Project = z.infer<typeof ProjectSchema>;

/** Portable export envelope. Importing validates the envelope and the project inside it. */
export const ProjectFileSchema = z.object({
  format: z.literal('mockforge-project'),
  version: z.literal(1),
  exportedAt: z.string(),
  project: ProjectSchema,
});
export type ProjectFile = z.infer<typeof ProjectFileSchema>;

export const ServerSettingsSchema = z.object({
  mockPort: z.number().int().min(1024).max(65535).default(4010),
  allowLan: z.boolean().default(false),
  cors: z
    .object({
      enabled: z.boolean().default(true),
      origins: z.array(z.string().max(300)).max(100).default(['*']),
      methods: z.string().max(200).default('GET,POST,PUT,PATCH,DELETE,OPTIONS,HEAD'),
      headers: z.string().max(1000).default('Content-Type,Authorization,X-API-Key,X-MockForge-Scenario'),
      allowCredentials: z.boolean().default(false),
      maxAge: z.number().int().min(0).max(86400).default(600),
    })
    .default({
      enabled: true,
      origins: ['*'],
      methods: 'GET,POST,PUT,PATCH,DELETE,OPTIONS,HEAD',
      headers: 'Content-Type,Authorization,X-API-Key,X-MockForge-Scenario',
      allowCredentials: false,
      maxAge: 600,
    }),
  maxRequestBytes: z.number().int().min(1024).max(10 * 1024 * 1024).default(1024 * 1024),
  logLimit: z.number().int().min(10).max(5000).default(500),
  historyLimit: z.number().int().min(10).max(2000).default(200),
  theme: z.enum(['dark', 'light']).default('dark'),
});
export type ServerSettings = z.infer<typeof ServerSettingsSchema>;
