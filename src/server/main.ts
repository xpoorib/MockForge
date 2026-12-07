import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDatabase } from './db.js';
import { Store } from './store.js';
import { MockServerManager } from './mock/manager.js';
import { buildApp } from './app.js';
import { errorMessage } from '../shared/util.js';
import { readFileSync } from 'node:fs';

const here = path.dirname(fileURLToPath(import.meta.url));
// Works from both src/server (dev) and dist-server/server (production build).
const rootDir = path.resolve(here, '..', '..');
const pkg = JSON.parse(readFileSync(path.join(rootDir, 'package.json'), 'utf8')) as { version: string };

const dataDir = process.env.MOCKFORGE_DATA_DIR ? path.resolve(process.env.MOCKFORGE_DATA_DIR) : path.join(rootDir, 'data');
const port = Number(process.env.PORT ?? 4000);
const host = process.env.HOST ?? '127.0.0.1';

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error(`Invalid PORT "${process.env.PORT}"`);
  process.exit(1);
}

const db = openDatabase(path.join(dataDir, 'mockforge.db'));
const store = new Store(db);
const mock = new MockServerManager(store);
const app = await buildApp({ store, mock, rootDir, dataDir, version: pkg.version, serveWeb: true });

try {
  await app.listen({ port, host });
} catch (err) {
  const code = (err as NodeJS.ErrnoException).code;
  console.error(code === 'EADDRINUSE' ? `Port ${port} is already in use. Set PORT to another value.` : `Failed to start: ${errorMessage(err)}`);
  db.close();
  process.exit(1);
}
console.log(`MockForge studio running at http://${host === '0.0.0.0' ? 'localhost' : host}:${port}`);
console.log(`Data directory: ${dataDir}`);

const shutdown = async (signal: string) => {
  console.log(`\n${signal} received, shutting down…`);
  await mock.stop().catch(() => undefined);
  await app.close().catch(() => undefined);
  db.close();
  process.exit(0);
};
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
