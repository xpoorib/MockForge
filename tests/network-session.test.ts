import { describe, it, expect, afterEach } from 'vitest';
import net from 'node:net';
import { memoryStore, endpoint, scenario } from './helpers.js';
import { MockServerManager } from '../src/server/mock/manager.js';
import { ProjectAuthSchema } from '../src/shared/schema.js';

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const port = (srv.address() as net.AddressInfo).port;
      srv.close(() => resolve(port));
    });
  });
}

describe('per-session randomness', () => {
  const store = memoryStore();
  const mock = new MockServerManager(store);

  afterEach(async () => {
    await mock.stop();
  });

  it('a seeded project with a 50% failure rate drops some requests and serves others', async () => {
    // Regression: the RNG used to be re-created for every request, so a seeded
    // project rolled the same value each time and never (or always) failed.
    const project = store.createProject({
      name: 'Flaky',
      seed: 7,
      auth: ProjectAuthSchema.parse({}),
      endpoints: [
        endpoint({
          method: 'GET',
          path: '/flaky',
          scenarios: [scenario({ id: 'ok', name: 'OK', body: '{"ok":true}' })],
          activeScenarioId: 'ok',
          network: { delayMs: 0, jitterMs: 0, failureRate: 0.5, failureMode: 'reset', timeoutMs: 5000, rateLimit: null },
        }),
      ],
    });
    const port = await freePort();
    await mock.start({ projectId: project.id, port });

    let ok = 0;
    let dropped = 0;
    for (let i = 0; i < 30; i++) {
      try {
        const res = await fetch(`http://127.0.0.1:${port}/flaky`);
        await res.text();
        if (res.status === 200) ok++;
      } catch {
        dropped++;
      }
    }
    expect(ok).toBeGreaterThan(0);
    expect(dropped).toBeGreaterThan(0);
    expect(mock.logs(100).some((l) => l.outcome === 'injected-failure')).toBe(true);
  });
});
