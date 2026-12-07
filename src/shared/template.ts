import { Rng } from './rng.js';

/**
 * Safe response templating. Placeholders look like `{{name}}` or `{{name:arg:arg}}`.
 * Only the whitelisted generators and request references below are resolvable;
 * nothing is evaluated, so templates cannot run user code.
 *
 * JSON bodies additionally support repetition:  {"$repeat": 5, "$item": { ... }}
 * inside arrays, where `{{index}}` is the 0-based position of each item.
 */

export interface TemplateRequest {
  method: string;
  path: string;
  params: Record<string, string>;
  query: Record<string, string | string[]>;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
}

export interface TemplateContext {
  rng: Rng;
  now: Date;
  request: TemplateRequest;
  counter: number;
  index?: number;
}

export interface GeneratorInfo {
  token: string;
  description: string;
  example: string;
}

export const GENERATORS: GeneratorInfo[] = [
  { token: 'uuid', description: 'Random UUID v4', example: '{{uuid}}' },
  { token: 'name', description: 'Full person name', example: '{{name}}' },
  { token: 'firstName', description: 'First name', example: '{{firstName}}' },
  { token: 'lastName', description: 'Last name', example: '{{lastName}}' },
  { token: 'email', description: 'Email address', example: '{{email}}' },
  { token: 'phone', description: 'Phone number (E.164-like)', example: '{{phone}}' },
  { token: 'address', description: 'Postal address object {street, city, state, zip, country}', example: '{{address}}' },
  { token: 'city', description: 'City name', example: '{{city}}' },
  { token: 'country', description: 'Country name', example: '{{country}}' },
  { token: 'company', description: 'Company name', example: '{{company}}' },
  { token: 'date', description: 'Date YYYY-MM-DD within the last 3 years', example: '{{date}}' },
  { token: 'datetime', description: 'ISO 8601 date-time within the last 3 years', example: '{{datetime}}' },
  { token: 'now', description: 'Current ISO 8601 date-time', example: '{{now}}' },
  { token: 'timestamp', description: 'Current Unix time in seconds', example: '{{timestamp}}' },
  { token: 'number:min:max', description: 'Random integer between min and max', example: '{{number:1:100}}' },
  { token: 'float:min:max:decimals', description: 'Random decimal number', example: '{{float:0:500:2}}' },
  { token: 'boolean', description: 'Random true/false', example: '{{boolean}}' },
  { token: 'word', description: 'Lorem-style word', example: '{{word}}' },
  { token: 'sentence', description: 'Lorem-style sentence', example: '{{sentence}}' },
  { token: 'product', description: 'Product object {id, sku, name, category, price, currency, inStock}', example: '{{product}}' },
  { token: 'user', description: 'User object {id, name, email, phone, role, createdAt, address}', example: '{{user}}' },
  { token: 'counter', description: 'Increments on every request to this endpoint', example: '{{counter}}' },
  { token: 'index', description: 'Position inside a $repeat block', example: '{{index}}' },
  { token: 'param.<name>', description: 'Path parameter from the request', example: '{{param.id}}' },
  { token: 'query.<name>', description: 'Query-string value from the request', example: '{{query.page}}' },
  { token: 'header.<name>', description: 'Request header value (case-insensitive)', example: '{{header.x-request-id}}' },
  { token: 'body.<path>', description: 'Value from the JSON request body, e.g. body.user.name', example: '{{body.name}}' },
  { token: 'request.method', description: 'HTTP method of the request', example: '{{request.method}}' },
  { token: 'request.path', description: 'Path of the request', example: '{{request.path}}' },
];

const FIRST_NAMES = ['Ada', 'Grace', 'Linus', 'Margaret', 'Alan', 'Barbara', 'Dennis', 'Frances', 'Ken', 'Radia', 'Tim', 'Hedy', 'Edsger', 'Joan', 'Donald', 'Sophie', 'Mateo', 'Amara', 'Ravi', 'Yuki', 'Olu', 'Noor', 'Lucas', 'Elena'];
const LAST_NAMES = ['Lovelace', 'Hopper', 'Torvalds', 'Hamilton', 'Turing', 'Liskov', 'Ritchie', 'Allen', 'Thompson', 'Perlman', 'Berners-Lee', 'Lamarr', 'Dijkstra', 'Clarke', 'Knuth', 'Moreau', 'Garcia', 'Okafor', 'Patel', 'Tanaka', 'Adeyemi', 'Haddad', 'Rossi', 'Novak'];
const STREETS = ['Oak Avenue', 'Maple Street', 'Harbour Road', 'Station Lane', 'Riverside Drive', 'Elm Court', 'Market Square', 'Hill Crescent', 'Cedar Way', 'King Street'];
const CITIES = ['Springfield', 'Riverton', 'Lakeside', 'Brighton', 'Northfield', 'Ashford', 'Greenville', 'Fairview', 'Clifton', 'Oakdale'];
const STATES = ['CA', 'NY', 'TX', 'WA', 'IL', 'MA', 'OR', 'CO', 'GA', 'NC'];
const COUNTRIES = ['United States', 'United Kingdom', 'Canada', 'Germany', 'France', 'Japan', 'Australia', 'Brazil', 'India', 'Nigeria'];
const COMPANIES = ['Acme Labs', 'Northwind Systems', 'Globex Works', 'Initech Cloud', 'Umbrella Data', 'Stark Dynamics', 'Hooli Analytics', 'Pied Piper', 'Wayne Logistics', 'Tyrell Robotics'];
const PRODUCTS = ['Wireless Keyboard', 'Ergonomic Chair', 'Standing Desk', 'USB-C Hub', 'Noise-Cancelling Headphones', 'Mechanical Keyboard', '4K Monitor', 'Laptop Stand', 'Webcam Pro', 'Smart Lamp'];
const CATEGORIES = ['electronics', 'furniture', 'accessories', 'office', 'audio'];
const ROLES = ['admin', 'editor', 'viewer', 'member'];
const WORDS = ['lorem', 'ipsum', 'dolor', 'sit', 'amet', 'consectetur', 'adipiscing', 'elit', 'sed', 'do', 'eiusmod', 'tempor', 'magna', 'aliqua', 'veniam', 'quis', 'nostrud'];
const DAY_MS = 24 * 60 * 60 * 1000;

function fullName(rng: Rng): string {
  return `${rng.pick(FIRST_NAMES)} ${rng.pick(LAST_NAMES)}`;
}

function email(rng: Rng, name: string): string {
  const slug = name.toLowerCase().replace(/[^a-z]+/g, '.').replace(/^\.|\.$/g, '');
  const domain = rng.pick(['example.com', 'example.org', 'mail.test', 'demo.dev']);
  return `${slug}${rng.int(1, 99)}@${domain}`;
}

function phone(rng: Rng): string {
  return `+1-${rng.int(200, 989)}-${rng.int(200, 989)}-${rng.int(1000, 9999)}`;
}

function address(rng: Rng): Record<string, string> {
  return {
    street: `${rng.int(1, 9999)} ${rng.pick(STREETS)}`,
    city: rng.pick(CITIES),
    state: rng.pick(STATES),
    zip: String(rng.int(10000, 99999)),
    country: rng.pick(COUNTRIES),
  };
}

function randomDate(rng: Rng, now: Date): Date {
  return new Date(now.getTime() - rng.int(0, 3 * 365) * DAY_MS - rng.int(0, DAY_MS - 1));
}

function product(rng: Rng): Record<string, unknown> {
  const name = rng.pick(PRODUCTS);
  return {
    id: rng.hex(8),
    sku: `SKU-${rng.int(10000, 99999)}`,
    name,
    category: rng.pick(CATEGORIES),
    price: rng.float(5, 499, 2),
    currency: 'USD',
    inStock: rng.bool(0.8),
  };
}

function user(rng: Rng, now: Date): Record<string, unknown> {
  const name = fullName(rng);
  return {
    id: rng.hex(12),
    name,
    email: email(rng, name),
    phone: phone(rng),
    role: rng.pick(ROLES),
    createdAt: randomDate(rng, now).toISOString(),
    address: address(rng),
  };
}

function lorem(rng: Rng, count: number): string {
  const out: string[] = [];
  for (let i = 0; i < count; i++) out.push(rng.pick(WORDS));
  const s = out.join(' ');
  return s.charAt(0).toUpperCase() + s.slice(1) + '.';
}

function lookupPath(source: unknown, dotted: string): unknown {
  let cur: unknown = source;
  for (const part of dotted.split('.').filter(Boolean)) {
    if (cur === null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

/** Resolves a single token. Returns `undefined` if the token is unknown. */
export function resolveToken(token: string, ctx: TemplateContext): unknown {
  const [head, ...args] = token.split(':');
  const rng = ctx.rng;
  const req = ctx.request;

  if (head.startsWith('param.')) return req.params[head.slice(6)] ?? '';
  if (head.startsWith('query.')) {
    const v = req.query[head.slice(6)];
    return Array.isArray(v) ? v.join(',') : v ?? '';
  }
  if (head.startsWith('header.')) {
    const v = req.headers[head.slice(7).toLowerCase()];
    return Array.isArray(v) ? v.join(',') : v ?? '';
  }
  if (head.startsWith('body.')) {
    const v = lookupPath(req.body, head.slice(5));
    return v === undefined ? '' : v;
  }

  switch (head) {
    case 'uuid':
      return [rng.hex(8), rng.hex(4), '4' + rng.hex(3), (8 + rng.int(0, 3)).toString(16) + rng.hex(3), rng.hex(12)].join('-');
    case 'name':
      return fullName(rng);
    case 'firstName':
      return rng.pick(FIRST_NAMES);
    case 'lastName':
      return rng.pick(LAST_NAMES);
    case 'email':
      return email(rng, fullName(rng));
    case 'phone':
      return phone(rng);
    case 'address':
      return address(rng);
    case 'city':
      return rng.pick(CITIES);
    case 'country':
      return rng.pick(COUNTRIES);
    case 'company':
      return rng.pick(COMPANIES);
    case 'date':
      return randomDate(rng, ctx.now).toISOString().slice(0, 10);
    case 'datetime':
      return randomDate(rng, ctx.now).toISOString();
    case 'now':
      return ctx.now.toISOString();
    case 'timestamp':
      return Math.floor(ctx.now.getTime() / 1000);
    case 'number': {
      const min = Number(args[0] ?? 0);
      const max = Number(args[1] ?? 100);
      if (!Number.isFinite(min) || !Number.isFinite(max)) return undefined;
      return rng.int(min, max);
    }
    case 'float': {
      const min = Number(args[0] ?? 0);
      const max = Number(args[1] ?? 100);
      const decimals = Math.min(6, Math.max(0, Number(args[2] ?? 2)));
      if (!Number.isFinite(min) || !Number.isFinite(max)) return undefined;
      return rng.float(min, max, decimals);
    }
    case 'boolean':
      return rng.bool();
    case 'word':
      return rng.pick(WORDS);
    case 'sentence':
      return lorem(rng, rng.int(5, 10));
    case 'product':
      return product(rng);
    case 'user':
      return user(rng, ctx.now);
    case 'counter':
      return ctx.counter;
    case 'index':
      return ctx.index ?? 0;
    case 'request.method':
      return req.method;
    case 'request.path':
      return req.path;
    default:
      return undefined;
  }
}

const TOKEN_RE = /\{\{\s*([^{}]+?)\s*\}\}/g;

/** Lists tokens in a template that are not supported. Used by validation in the editor. */
export function findUnknownTokens(text: string): string[] {
  const unknown = new Set<string>();
  for (const m of text.matchAll(TOKEN_RE)) {
    const token = m[1];
    const head = token.split(':')[0];
    const known =
      /^(param|query|header|body)\.[A-Za-z0-9_.\-]+$/.test(head) ||
      GENERATORS.some((g) => g.token === head || (g.token.includes(':') && g.token.split(':')[0] === head));
    if (!known) unknown.add(token);
  }
  return [...unknown];
}

function stringify(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

/** Renders a string. A string that is exactly one token keeps the generated type (object, number...). */
export function renderString(text: string, ctx: TemplateContext): unknown {
  const whole = /^\s*\{\{\s*([^{}]+?)\s*\}\}\s*$/.exec(text);
  if (whole) {
    const v = resolveToken(whole[1], ctx);
    if (v !== undefined) return v;
  }
  return text.replace(TOKEN_RE, (_m, token: string) => {
    const v = resolveToken(token, ctx);
    return v === undefined ? '' : stringify(v);
  });
}

const MAX_REPEAT = 100;

/** Recursively renders a parsed JSON value. Supports `$repeat` / `$item` blocks. */
export function renderJsonValue(value: unknown, ctx: TemplateContext): unknown {
  if (typeof value === 'string') return renderString(value, ctx);
  if (Array.isArray(value)) {
    const out: unknown[] = [];
    for (const item of value) {
      if (item && typeof item === 'object' && !Array.isArray(item) && '$repeat' in item && '$item' in item) {
        const count = Math.min(MAX_REPEAT, Math.max(0, Math.floor(Number((item as Record<string, unknown>).$repeat) || 0)));
        for (let i = 0; i < count; i++) {
          out.push(renderJsonValue((item as Record<string, unknown>).$item, { ...ctx, index: i, counter: ctx.counter }));
        }
      } else {
        out.push(renderJsonValue(item, ctx));
      }
    }
    return out;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = renderJsonValue(v, ctx);
    return out;
  }
  return value;
}

export interface RenderedBody {
  body: string;
  /** True when the template was valid JSON and was rendered structurally. */
  structured: boolean;
}

/** Renders a response body template. JSON templates are rendered structurally; anything else as text. */
export function renderBody(template: string, ctx: TemplateContext, asJson: boolean): RenderedBody {
  if (!template.trim()) return { body: '', structured: false };
  if (asJson) {
    try {
      const parsed: unknown = JSON.parse(template);
      return { body: JSON.stringify(renderJsonValue(parsed, ctx), null, 2), structured: true };
    } catch {
      // fall through to plain-text interpolation
    }
  }
  return { body: template.replace(TOKEN_RE, (_m, token: string) => stringify(resolveToken(token, ctx) ?? '')), structured: false };
}
