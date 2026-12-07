# Deployment

MockForge is a single Node.js process. It serves the web app, the control API, and (when started) the mock HTTP server. It is designed for developer machines, CI runners, and shared test environments on a trusted network.

## Local (recommended)

```bash
npm ci
npm run build
npm start                 # http://127.0.0.1:4000
```

Keep the default `HOST=127.0.0.1`. Start the mock server from the Mock Server screen (default port 4010).

## Shared test environment on a LAN

1. In **Settings → Mock server**, enable **Allow LAN access**. The mock then binds to `0.0.0.0`.
2. Choose **Bind address: LAN** on the Mock Server screen and start the server.
3. To expose the control UI as well, set `HOST=0.0.0.0` and put it behind an authenticated reverse proxy. MockForge has no built-in user accounts, so do not expose the control API directly to untrusted networks.

## systemd (Linux)

```ini
# /etc/systemd/system/mockforge.service
[Unit]
Description=MockForge
After=network.target

[Service]
WorkingDirectory=/opt/mockforge
Environment=NODE_ENV=production
Environment=PORT=4000
Environment=HOST=127.0.0.1
Environment=MOCKFORGE_DATA_DIR=/var/lib/mockforge
ExecStart=/usr/bin/node --disable-warning=ExperimentalWarning dist-server/server/main.js
Restart=on-failure
User=mockforge

[Install]
WantedBy=multi-user.target
```

Create `/var/lib/mockforge` owned by the service user before starting.

## Reverse proxy

Terminate TLS and add authentication in front of the control API. Proxy `/` and `/api` to the Node process. Do not proxy the mock port unless you intend to expose the mock to those clients.

## Data and backups

- All state lives in `mockforge.db` (SQLite, WAL mode) inside `MOCKFORGE_DATA_DIR`.
- Back up with the server stopped, or use `sqlite3 mockforge.db ".backup backup.db"` while it runs.
- Projects can also be exported one by one as `*.mockforge.json` from the Projects screen.

## Upgrading

Stop the server, pull the new code, run `npm ci && npm run build`, then start again. Database migrations are not required for this release.

## Requirements and limits

- Node.js 22.13.0 or newer.
- Request bodies: 1 MB default (configurable up to 10 MB). Project imports: 5 MB. Scenario bodies: 1,000,000 characters.
- Mock server listens on one port at a time.
