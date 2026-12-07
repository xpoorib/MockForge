import { describe, it, expect } from 'vitest';
import { memoryStore, endpoint, scenario } from './helpers.js';
import { ValidationError, NotFoundError } from '../src/server/store.js';
import { ProjectSchema } from '../src/shared/schema.js';

describe('project storage', () => {
  it('creates, reads, updates and lists projects', () => {
    const s = memoryStore();
    const p = s.createProject({ name: 'Alpha' });
    expect(s.getProject(p.id).name).toBe('Alpha');
    s.saveProject({ ...p, name: 'Beta', endpoints: [endpoint({ method: 'GET', path: '/a' })] });
    const list = s.listProjects();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ name: 'Beta', endpointCount: 1 });
  });

  it('rejects invalid projects with details', () => {
    const s = memoryStore();
    expect(() => s.saveProject({ name: '' })).toThrow(ValidationError);
    try {
      s.saveProject({ name: 'x', endpoints: [{ method: 'FETCH', path: '/a', name: 'n' }] });
    } catch (err) {
      expect((err as ValidationError).details).toEqual(expect.arrayContaining([expect.stringContaining('endpoints.0.method')]));
    }
  });

  it('duplicates projects with a new id and a copy suffix', () => {
    const s = memoryStore();
    const p = s.createProject({ name: 'Orig', endpoints: [endpoint({ method: 'GET', path: '/x', scenarios: [scenario({ name: 's' })] })] });
    const copy = s.duplicateProject(p.id);
    expect(copy.id).not.toBe(p.id);
    expect(copy.name).toBe('Orig (copy)');
    expect(copy.endpoints).toHaveLength(1);
  });

  it('deletes projects and reports missing ones', () => {
    const s = memoryStore();
    const p = s.createProject({ name: 'Gone' });
    s.deleteProject(p.id);
    expect(() => s.getProject(p.id)).toThrow(NotFoundError);
    expect(() => s.deleteProject(p.id)).toThrow(NotFoundError);
  });

  it('exports and re-imports a project under a new id', () => {
    const s = memoryStore();
    const p = s.createProject({ name: 'Portable', endpoints: [endpoint({ method: 'PUT', path: '/p/:id', pathParams: [{ id: 'x', name: 'id', type: 'string', required: true, example: '', description: '' }] })] });
    const file = JSON.parse(JSON.stringify(s.exportProject(p.id)));
    const imported = s.importProject(file);
    expect(imported.id).not.toBe(p.id);
    expect(imported.endpoints[0].method).toBe('PUT');
    expect(s.listProjects()).toHaveLength(2);
  });

  it('refuses to import files that are not MockForge exports', () => {
    const s = memoryStore();
    expect(() => s.importProject({ hello: 'world' })).toThrow(/Not a valid MockForge project file/);
    expect(() => s.importProject({ format: 'mockforge-project', version: 2, exportedAt: 'x', project: {} })).toThrow(ValidationError);
  });

  it('persists settings and merges partial updates', () => {
    const s = memoryStore();
    expect(s.getSettings().mockPort).toBe(4010);
    s.updateSettings({ mockPort: 5555 });
    expect(s.getSettings().mockPort).toBe(5555);
    expect(() => s.updateSettings({ mockPort: 80 })).toThrow(ValidationError);
    expect(() => s.updateSettings({ maxRequestBytes: 10 })).toThrow(ValidationError);
  });

  it('keeps request history within the configured limit', () => {
    const s = memoryStore();
    s.updateSettings({ historyLimit: 10 });
    for (let i = 0; i < 15; i++) {
      s.addHistory({ projectId: null, method: 'GET', url: `http://x/${i}`, status: 200, durationMs: 1, sizeBytes: 0, requestHeaders: {}, requestBody: '', responseHeaders: {}, responseBody: '' });
    }
    const list = s.listHistory(100);
    expect(list).toHaveLength(10);
    expect(list[0].url).toBe('http://x/14');
    s.clearHistory();
    expect(s.listHistory()).toHaveLength(0);
  });

  it('project schema applies defaults for minimal input', () => {
    const p = ProjectSchema.parse({ name: 'Min' });
    expect(p.folders).toEqual([]);
    expect(p.auth.enabled).toBe(false);
    expect(p.id).toMatch(/^prj_/);
  });
});
