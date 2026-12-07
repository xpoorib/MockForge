/** Generates a reasonably unique id that works in both Node and browsers (including non-secure contexts). */
export function uid(prefix = ''): string {
  const c = (globalThis as unknown as { crypto?: { randomUUID?: () => string } }).crypto;
  let raw: string;
  if (c && typeof c.randomUUID === 'function') {
    raw = c.randomUUID().replace(/-/g, '').slice(0, 16);
  } else {
    raw = Array.from({ length: 16 }, () => Math.floor(Math.random() * 16).toString(16)).join('');
  }
  return prefix ? `${prefix}_${raw}` : raw;
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** Escapes a value for safe inclusion in HTML text. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
