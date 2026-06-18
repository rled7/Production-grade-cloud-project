# AGENTS.md

## Cursor Cloud specific instructions

This repo runs the **same REST API in four languages** (JS, Python, C, C++) on a
shared Postgres + Redis. Standard setup/run/test commands live in `README.md`
("Getting started", "Native path", "Running the test suite locally"). The notes
below only cover non-obvious, environment-specific caveats. Docker is **not**
used here — the four apps are run natively against locally-installed Postgres and
Redis (Docker is not installed in this environment).

### Services & how they run

| Service | Port | Run from | Command (after env vars below) |
|---------|------|----------|--------------------------------|
| JS (Express)   | 8081 | `apps/js`     | `PORT=8081 APP_LANG=js node src/server.js` |
| Python (FastAPI)| 8082 | `apps/python` | `. .venv/bin/activate && PORT=8082 APP_LANG=python python -m uvicorn app.main:app --host 0.0.0.0 --port 8082` |
| C (mongoose)   | 8083 | `apps/c`      | `make server && PORT=8083 APP_LANG=c ./server` |
| C++ (Crow)     | 8084 | `apps/cpp`    | `cmake -S . -B build && cmake --build build -j && PORT=8084 APP_LANG=cpp ./build/server` |

Shared env vars every app expects:
`DB_HOST=127.0.0.1 DB_PORT=5432 DB_NAME=appdb DB_USER=appuser DB_PASSWORD=apppass REDIS_HOST=127.0.0.1 REDIS_PORT=6379 API_KEY=local-dev-key JWT_SECRET=local-dev-jwt-secret-change-in-prod COOKIE_SECURE=false ACCESS_LOG_PATH=./access.log`

### Postgres & Redis must be started manually each session

The update script only refreshes language dependencies. System packages and the
Postgres data dir (with the seeded `appdb`) persist in the VM snapshot, but the
daemons do **not** auto-start. Start them at the beginning of a session:

```bash
sudo pg_ctlcluster 16 main start     # Postgres on 5432
sudo redis-server /etc/redis/redis.conf --daemonize yes   # Redis on 6379
```

The database `appdb` / role `appuser` (password `apppass`) and a seeded admin
user (`admin@local` / `supersecret`, roles admin+writer+reader) already exist in
the snapshot. If starting from a clean DB, recreate them and run migrations:

```bash
sudo -u postgres psql -c "CREATE USER appuser WITH PASSWORD 'apppass';"
sudo -u postgres createdb -O appuser appdb
PGHOST=127.0.0.1 PGUSER=appuser PGPASSWORD=apppass PGDATABASE=appdb ./db/migrate.sh up
PGHOST=127.0.0.1 PGUSER=appuser PGPASSWORD=apppass PGDATABASE=appdb \
  ./db/migrate.sh seed-admin --email admin@local --password supersecret
```

Note: the README mentions `db/init.sql`, but that file does not exist — schema is
applied via `db/migrate.sh` (migrations under `db/migrations/`). Each app also
runs `CREATE TABLE IF NOT EXISTS` on startup, but the `users` table + admin seed
come only from `db/migrate.sh`.

### C++ build gotcha (clang vs g++)

The project targets **g++** (Dockerfile/CI use `build-essential`), but the base
image's default `c++` alternative is `clang++`, which fails to link `libstdc++`
(`cannot find -lstdc++`) and breaks `cmake -S . -B build`. This has been fixed in
the snapshot with `sudo update-alternatives --set c++ /usr/bin/g++`. If a fresh
VM ever regresses, either re-run that command or build with
`cmake -S . -B build -DCMAKE_CXX_COMPILER=g++`.

### Python venv

Python deps live in `apps/python/.venv` (created by the update script). Activate
it (`. apps/python/.venv/bin/activate`) before running `uvicorn`, `pytest`, or
`ruff`.

### Lint / test (see README "Running the test suite" for full list)

- JS: `cd apps/js && npm run lint && npm test`
- Python: `cd apps/python && . .venv/bin/activate && ruff check . && pytest -q`
- C: `cd apps/c && make test` (clang-format: `clang-format --dry-run -Werror apps/c/src/*.c apps/c/src/*.h apps/c/tests/test_handlers.c`)
- C++: `cd apps/cpp && cmake --build build --target unit_tests -j && ./build/unit_tests`

### Quick smoke test (any language `<lang>` on its port)

```bash
KEY=local-dev-key
curl -s -c /tmp/ck -X POST http://localhost:8081/api/js/auth/login \
  -H "X-API-Key: $KEY" -H 'content-type: application/json' \
  -d '{"email":"admin@local","password":"supersecret"}'
curl -s -b /tmp/ck -H "X-API-Key: $KEY" -X POST http://localhost:8081/api/js/data \
  -H 'content-type: application/json' -d '{"content":"hello"}'
curl -s -b /tmp/ck -H "X-API-Key: $KEY" http://localhost:8081/api/js/data   # source:db then source:cache
```
