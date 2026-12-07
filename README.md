# MockForge

A local-first API mocking and testing studio. Design endpoints in a browser IDE, run a real HTTP mock server on your machine, test it from the built-in request tester, and generate docs and client code. Everything runs offline on Node.js with SQLite. No Docker, no paid APIs, no cloud accounts.

## Features

- **Projects** – create (blank, OpenAPI import, or a bundled example), rename, duplicate, delete, save, export/import as `*.mockforge.json`, and organise endpoints into folders.
- **Endpoint builder** – GET/POST/PUT/PATCH/DELETE; path with `:params`, query and path parameters, headers, request body with JSON Schema, response scenarios with status, headers and body, descriptions.
- **Monaco JSON editor** – validation, schema checking of response bodies, templates, token insertion.
- **Scenarios** – success, 401, 404, 422, 500 and custom. Deterministic or weighted-random selection, conditional match rules on query, headers and body, and an `X-MockForge-Scenario` override.
- **Real mock server** – start/stop on a configurable port, dynamic route params, query and body matching, custom status and headers, CORS, request log with redacted credentials, and port-conflict reporting.
- **Network simulation** – response delay with jitter, timeouts, injected connection resets or held-then-dropped timeouts, per-endpoint rate limiting (429 with `Retry-After`).
- **Auth simulation** – bearer, API key (header or query), basic and custom header. Each project has valid and invalid (revoked) test credentials: missing or unknown credentials get 401, revoked ones get 403.
- **Data generators** – names, emails, UUIDs, addresses, phones, dates, numbers, products, users, and more, with optional seeds for reproducible output. Templates are whitelist-only: no code is evaluated.
- **Request tester** – send requests, inspect status, headers, body and timing; history; collections with run-all; expected vs actual comparison with `<any>`, `<number>`, `<string>` and `<boolean>` wildcards.
- **OpenAPI 3.x** – import (JSON or YAML), export, validation, and generated API documentation (in-app and Markdown download, plus OpenAPI JSON download).
- **Code generation** – fetch, Axios, TypeScript and cURL, each with copy.
- **UI** – dark-first IDE layout, resizable panels, command palette (Ctrl/⌘+K), keyboard shortcuts, toasts. Screens: Dashboard, Projects, Endpoint Builder, Request Tester, Mock Server, API Docs, Settings.

## Requirements

- Node.js **22.13.0 or newer** (uses the built-in `node:sqlite` module)
- npm 10+

## Quick start

```bash
npm install
npm run dev
```

- Web app: http://localhost:5173
- Control API: http://localhost:4000 (proxied from the web app at `/api`)

Open the app, choose **Projects → Bundled examples → Users & Auth API**, then open **Mock Server** and press **Start**. The server listens on `127.0.0.1:4010` by default.

Try it from a terminal:

```bash
curl -i http://127.0.0.1:4010/users
curl -i -H "Authorization: Bearer demo-token-123" http://127.0.0.1:4010/me
curl -i -H "Authorization: Bearer expired-token-000" http://127.0.0.1:4010/me   # 403, revoked
curl -i http://127.0.0.1:4010/unstable    # drops roughly 30% of connections
```

## Production build

```bash
npm run build      # compiles the server to dist-server/ and the web app to dist/
npm start          # serves the web app and API on http://127.0.0.1:4000
```

## Scripts

| Script | Purpose |
| --- | --- |
| `npm run dev` | API (`tsx watch`) and Vite dev server together |
| `npm run build` | Type-safe server build plus production web bundle |
| `npm start` | Run the built server (serves `dist/` as well) |
| `npm test` | Run the full Vitest suite (unit, integration, HTTP server) |
| `npm run typecheck` | `tsc` for server and web code |

## Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `4000` | Control API and bundled web app port |
| `HOST` | `127.0.0.1` | Control API bind address |
| `MOCKFORGE_DATA_DIR` | `./data` | Folder holding `mockforge.db` (SQLite) |
| `MOCKFORGE_API` | `http://127.0.0.1:4000` | Where the Vite dev server proxies `/api` |

Mock server settings (default port 4010, CORS origins, request size limit, log sizes, LAN access) are editable in **Settings**.

## Examples

`examples/` contains two ready-to-import projects. Both are JSON files in the `mockforge-project` format:

- `users-api.json` – Users & Auth API: 10 endpoints, bearer auth enabled (valid token `demo-token-123`, revoked token `expired-token-000`), templates, rate-limited `/search`, unreliable `/unstable`, and a smoke-test collection.
- `ecommerce-catalog.json` – E-commerce Catalog: 6 endpoints, auth disabled. Error scenarios are selected with the `x-simulate` header: `/products/:sku` → `not-found`, `/orders/:orderId` → `error` (uuid path param). `POST /orders` returns 422 for invalid bodies.

## Security model

- **Localhost by default.** Both the control API and the mock server bind to `127.0.0.1`. LAN exposure needs an explicit opt-in in Settings (mock) or `HOST` (control API).
- **No code execution.** Templates only expand a fixed set of generators and JSON paths. User input is never passed to `eval`, `Function`, or a shell.
- **No arbitrary file access.** Static serving is limited to the built `dist/` folder. Path-traversal attempts receive the SPA fallback page, never a file outside `dist/`.
- **Validated input.** All API bodies, imports, ports (1024–65535), IDs and project files pass Zod and the shared validators before use. Imports are capped in size.
- **Request limits.** Mock request bodies default to 1 MB (configurable, max 10 MB). The tester caps responses at 5 MB and enforces timeouts of 100 ms to 120 s.
- **Tester restrictions.** The request tester only accepts absolute `http://` and `https://` URLs and does not follow redirects automatically.
- **Credentials.** Authorization headers and credential values are redacted in the mock request log.
- **Port handling.** A port already in use returns a clear 409 error instead of crashing.

## Testing

```bash
npm test
```

The suite (139 tests across 12 files) covers JSON Schema validation, the template engine, endpoint and parameter matching, auth schemes, the scenario and network engine, OpenAPI import/export, code generation, response comparison, the SQLite store, the Fastify control API, and the mock server over real TCP sockets.

## Project layout

```
src/shared/   Schemas, validators, template engine, codegen, docs, OpenAPI helpers (used by client and server)
src/server/   Fastify control API, SQLite store, mock engine, mock HTTP server manager, request tester
src/client/   React + Tailwind + Monaco web app
tests/        Vitest suites
examples/     Importable example projects
docs/         Deployment notes
```

## Known limitations

- The Monaco editor is bundled locally; the production JavaScript bundle is about 4.7 MB before compression (gzip roughly 1.1 MB) because Monaco ships a large language set. Vite warns about this at build time.
- Screenshots are not included in this repository yet.
- Mock responses are generated synchronously per request; there is no streaming or WebSocket mocking.

## License

Specify a license before publishing. See `docs/DEPLOYMENT.md` for deployment notes.
