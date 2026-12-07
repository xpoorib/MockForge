import type { ProjectAuth } from '../../shared/schema.js';

export interface AuthRequest {
  headers: Record<string, string | string[] | undefined>;
  query: Record<string, string | string[]>;
}

export type AuthResult =
  | { ok: true }
  | { ok: false; status: 401 | 403; reason: string; challenge?: string };

function headerValue(req: AuthRequest, name: string): string | undefined {
  const v = req.headers[name.toLowerCase()];
  return Array.isArray(v) ? v[0] : v;
}

function queryValue(req: AuthRequest, name: string): string | undefined {
  const v = req.query[name];
  return Array.isArray(v) ? v[0] : v;
}

/**
 * Checks the request credentials against the project auth configuration.
 * - Credentials in `validCredentials` are accepted.
 * - Credentials in `invalidCredentials` are rejected with 403 (explicitly revoked / forbidden test credentials).
 * - Anything else, including missing credentials, is rejected with 401.
 */
export function checkAuth(auth: ProjectAuth, req: AuthRequest): AuthResult {
  let presented: string | undefined;
  let challenge: string | undefined;

  switch (auth.scheme) {
    case 'bearer': {
      const h = headerValue(req, 'authorization');
      const m = h && /^Bearer\s+(.+)$/i.exec(h.trim());
      presented = m ? m[1].trim() : undefined;
      challenge = 'Bearer realm="MockForge"';
      break;
    }
    case 'basic': {
      const h = headerValue(req, 'authorization');
      const m = h && /^Basic\s+(.+)$/i.exec(h.trim());
      if (m) {
        const raw = m[1].trim();
        let decoded = raw;
        try {
          decoded = Buffer.from(raw, 'base64').toString('utf8');
        } catch {
          decoded = raw;
        }
        // Accept either "user:pass" or the raw base64 token as configured.
        presented = validOrInvalid(auth, decoded) ? decoded : raw;
      }
      challenge = 'Basic realm="MockForge"';
      break;
    }
    case 'apiKey': {
      presented = auth.apiKeyLocation === 'query' ? queryValue(req, auth.headerName) : headerValue(req, auth.headerName);
      break;
    }
    case 'customHeader': {
      presented = headerValue(req, auth.headerName);
      break;
    }
  }

  if (presented && auth.validCredentials.includes(presented)) return { ok: true };
  if (presented && auth.invalidCredentials.includes(presented)) {
    return { ok: false, status: 403, reason: 'Credentials are not permitted' };
  }
  return { ok: false, status: 401, reason: presented ? 'Invalid credentials' : 'Missing credentials', challenge };
}

function validOrInvalid(auth: ProjectAuth, value: string): boolean {
  return auth.validCredentials.includes(value) || auth.invalidCredentials.includes(value);
}
