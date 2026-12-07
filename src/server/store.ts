import type { DatabaseSync } from 'node:sqlite';
import { ProjectSchema, ProjectFileSchema, ServerSettingsSchema, LIMITS } from '../shared/schema.js';
import type { Project, ProjectFile, ServerSettings } from '../shared/schema.js';
import { uid, nowIso } from '../shared/util.js';

export interface ProjectSummary {
  id: string;
  name: string;
  description: string;
  endpointCount: number;
  updatedAt: string;
}

export interface HistoryEntry {
  id: string;
  createdAt: string;
  projectId: string | null;
  method: string;
  url: string;
  status: number | null;
  durationMs: number;
  sizeBytes: number;
  requestHeaders: Record<string, string>;
  requestBody: string;
  responseHeaders: Record<string, string>;
  responseBody: string;
  error?: string;
}

export class NotFoundError extends Error {
  readonly statusCode = 404;
}

export class ValidationError extends Error {
  readonly statusCode = 400;
  constructor(message: string, readonly details?: unknown) {
    super(message);
  }
}

export class Store {
  constructor(private readonly db: DatabaseSync) {}

  // ---- projects -------------------------------------------------------------

  listProjects(): ProjectSummary[] {
    const rows = this.db
      .prepare('SELECT id, name, updated_at, data FROM projects ORDER BY updated_at DESC')
      .all() as { id: string; name: string; updated_at: string; data: string }[];
    return rows.map((r) => {
      const p = JSON.parse(r.data) as Project;
      return {
        id: r.id,
        name: r.name,
        description: p.description ?? '',
        endpointCount: Array.isArray(p.endpoints) ? p.endpoints.length : 0,
        updatedAt: r.updated_at,
      };
    });
  }

  getProject(id: string): Project {
    const row = this.db.prepare('SELECT data FROM projects WHERE id = ?').get(id) as { data: string } | undefined;
    if (!row) throw new NotFoundError(`Project "${id}" not found`);
    return ProjectSchema.parse(JSON.parse(row.data));
  }

  hasProject(id: string): boolean {
    return !!this.db.prepare('SELECT 1 FROM projects WHERE id = ?').get(id);
  }

  /** Validates and stores a project. `updatedAt` is refreshed on every save. */
  saveProject(input: unknown): Project {
    const parsed = ProjectSchema.safeParse(input);
    if (!parsed.success) {
      throw new ValidationError('Project is invalid', parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`));
    }
    const project: Project = { ...parsed.data, updatedAt: nowIso() };
    if (project.endpoints.length > LIMITS.maxEndpointsPerProject) {
      throw new ValidationError(`A project may contain at most ${LIMITS.maxEndpointsPerProject} endpoints`);
    }
    const existing = this.hasProject(project.id);
    if (existing) {
      this.db
        .prepare('UPDATE projects SET name = ?, updated_at = ?, data = ? WHERE id = ?')
        .run(project.name, project.updatedAt, JSON.stringify(project), project.id);
    } else {
      this.db
        .prepare('INSERT INTO projects (id, name, updated_at, data) VALUES (?, ?, ?, ?)')
        .run(project.id, project.name, project.updatedAt, JSON.stringify(project));
    }
    return project;
  }

  /** Creates a brand-new project with a fresh id. */
  createProject(base: Partial<Project> & { name: string }): Project {
    return this.saveProject({ ...base, id: uid('prj'), createdAt: nowIso(), updatedAt: nowIso() });
  }

  deleteProject(id: string): void {
    const res = this.db.prepare('DELETE FROM projects WHERE id = ?').run(id);
    if (Number(res.changes) === 0) throw new NotFoundError(`Project "${id}" not found`);
  }

  duplicateProject(id: string): Project {
    const src = this.getProject(id);
    const copy: Project = {
      ...structuredClone(src),
      id: uid('prj'),
      name: `${src.name} (copy)`.slice(0, LIMITS.maxNameLength),
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
    return this.saveProject(copy);
  }

  exportProject(id: string): ProjectFile {
    const project = this.getProject(id);
    return { format: 'mockforge-project', version: 1, exportedAt: nowIso(), project };
  }

  /** Imports a MockForge export file. Always creates a new project id to avoid overwriting data. */
  importProject(input: unknown): Project {
    const parsed = ProjectFileSchema.safeParse(input);
    if (!parsed.success) {
      throw new ValidationError(
        'Not a valid MockForge project file',
        parsed.error.issues.slice(0, 20).map((i) => `${i.path.join('.')}: ${i.message}`),
      );
    }
    return this.createProject({ ...parsed.data.project, id: uid('prj') });
  }

  // ---- settings -------------------------------------------------------------

  getSettings(): ServerSettings {
    const rows = this.db.prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[];
    const raw: Record<string, unknown> = {};
    for (const r of rows) {
      try {
        raw[r.key] = JSON.parse(r.value);
      } catch {
        // ignore corrupt rows; defaults apply
      }
    }
    return ServerSettingsSchema.parse(raw);
  }

  updateSettings(patch: unknown): ServerSettings {
    const current = this.getSettings();
    const merged = ServerSettingsSchema.safeParse({ ...current, ...(patch as object) });
    if (!merged.success) {
      throw new ValidationError('Settings are invalid', merged.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`));
    }
    const upsert = this.db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
    for (const [k, v] of Object.entries(merged.data)) upsert.run(k, JSON.stringify(v));
    return merged.data;
  }

  // ---- request history ------------------------------------------------------

  addHistory(entry: Omit<HistoryEntry, 'id' | 'createdAt'>): HistoryEntry {
    const full: HistoryEntry = { ...entry, id: uid('his'), createdAt: nowIso() };
    this.db.prepare('INSERT INTO history (id, created_at, data) VALUES (?, ?, ?)').run(full.id, full.createdAt, JSON.stringify(full));
    const limit = this.getSettings().historyLimit;
    this.db
      .prepare('DELETE FROM history WHERE rowid IN (SELECT rowid FROM history ORDER BY rowid DESC LIMIT -1 OFFSET ?)')
      .run(limit);
    return full;
  }

  listHistory(limit = 100): HistoryEntry[] {
    const rows = this.db.prepare('SELECT data FROM history ORDER BY rowid DESC LIMIT ?').all(limit) as { data: string }[];
    return rows.map((r) => JSON.parse(r.data) as HistoryEntry);
  }

  clearHistory(): void {
    this.db.prepare('DELETE FROM history').run();
  }
}
