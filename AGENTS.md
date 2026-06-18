# AGENTS.md

## Cursor Cloud specific instructions

This repo is a single product: the **same REST API implemented in four languages**
(JS, Python, C, C++) plus shared Postgres + Redis. See `README.md` for the full
contract, env vars, and standard run/test/lint commands — this section only
captures non-obvious, durable caveats for running it in the Cursor Cloud VM.

### Environment model
- The dev stack is run **natively** (no Docker in this VM). The startup update
  script only refreshes language deps: `npm ci` (`apps/js` and `apps/gui`) and a
  Python venv at `apps/python/.venv`. System packages (postgresql-16, redis,
  `libpq-dev`, `libhiredis-dev` incl. `hiredis_ssl`, `libpqxx-dev`,
  `libgtest-dev`, `libasio-dev`, `libssl-dev`, `cmake`, `pkg-config`,
  `clang-format`) are baked into the VM snapshot and are NOT reinstalled on
  startup.

### Web dashboard (`apps/gui`)
- `apps/gui` is a Node/Express dashboard that serves a static SPA and
  reverse-proxies `/api/<lang>/*` to the four backends (same origin -> no CORS;
  the API key is injected server-side and the `session` cookie relayed). Run it
  natively with `GUI_PORT=3000 API_KEY=local-dev-key node apps/gui/server.js`
  (defaults proxy to the native dev ports 8081-8084). It needs the four backends
  + Postgres + Redis already running. See README "Web dashboard" for details.
- It has no automated tests or linter of its own; validate it by loading
  http://localhost:3000 and exercising login / add-row / language tabs /
  benchmark.

### Services must be started manually (not in the update script)
Postgres and Redis do not auto-start. At the beginning of a session run:
```bash
sudo pg_ctlcluster 16 main start      # Postgres on 5432
sudo redis-server --daemonize yes     # Redis on 6379
```
The `appdb`/`appuser` (password `apppass`) Postgres role+db and the seeded
`admin@local`/`supersecret` user live on the persisted PG data dir, so after a
snapshot restore they already exist — re-running migrations/seed is idempotent
if needed (see below).

### First-time DB bootstrap (only if appdb is missing)
```bash
sudo -u postgres psql -c "CREATE USER appuser WITH PASSWORD 'apppass';"
sudo -u postgres psql -c "CREATE DATABASE appdb OWNER appuser;"
export PGHOST=127.0.0.1 PGPORT=5432 PGUSER=appuser PGPASSWORD=apppass PGDATABASE=appdb
./db/migrate.sh up
PATH="apps/python/.venv/bin:$PATH" ./db/migrate.sh seed-admin --email admin@local --password supersecret
```
Gotcha: `db/migrate.sh seed-admin` calls bare `python3` and needs `bcrypt`.
System python3 does NOT have it — prepend the venv to PATH (as above) so the
venv's `bcrypt` is used.

### Building / running the four apps
Common env vars (DB_*, REDIS_*, `API_KEY=local-dev-key`,
`JWT_SECRET=local-dev-jwt-secret-change-in-prod`, `COOKIE_SECURE=false`) are
required by every app. Ports: JS 8081, Python 8082, C 8083, C++ 8084.

- **C++ build gotcha:** the default `c++`/`cc` on this VM is Clang and fails to
  link libstdc++. Build the C++ app with GCC: `CC=gcc CXX=g++ cmake -S . -B build`.
  (The C app's `make` works as-is.)
- Python app must be run with the venv interpreter, e.g.
  `apps/python/.venv/bin/python -m uvicorn app.main:app --host 0.0.0.0 --port 8082`.
- `/health` is unauthenticated; all `/api/<lang>/*` routes require the
  `X-API-Key` header AND a `session` cookie from `POST /api/<lang>/auth/login`.

### Tests / lint
Standard commands in `README.md` ("Running the test suite locally") all pass
natively. The unit/integration suites are self-contained (do not require the
live Postgres/Redis). Python lint/test use `apps/python/.venv/bin/{ruff,pytest}`.
