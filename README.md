# Lavna / Suro — construction & hardware store

B2C and B2B online store for the Armenian market (AMD, Armenian-first UI).
FastAPI + async SQLAlchemy 2 + PostgreSQL 16 backend; Vite + React + TypeScript storefront.

## Run locally

Requirements: Python 3.11+, Node 22+, PostgreSQL 14+ with a **UTF-8 locale database**
(under the `C` locale, Armenian search returns nothing).

```bash
cp .env.example .env              # set POSTGRES_* and ENVIRONMENT=development

# database
createdb -T template0 -E UTF8 --locale=en_US.UTF-8 hardware_store

# backend
cd backend
python3 -m venv .venv && .venv/bin/pip install -r requirements-dev.txt
.venv/bin/alembic upgrade head
.venv/bin/python -m app.seed.run                       # catalog + images from database/Լավնա.xlsx
SEED_DEMO_PASSWORD='choose-12+-chars' .venv/bin/python -m app.seed.run --demo-users   # optional
.venv/bin/uvicorn app.main:app --reload                # http://127.0.0.1:8000/docs

# storefront (proxies /api to :8000, so session cookies are same-origin)
cd ../frontend && npm ci && npm run dev                # http://localhost:5173
```

**Everyday shortcut:** once the database exists and is seeded, `./run.sh` from the repo
root installs missing dependencies, applies migrations and starts both servers with one
command (prefixed `[api]` / `[web]` logs; Ctrl+C stops both). Other ports:
`API_PORT=8001 WEB_PORT=5174 ./run.sh`.

Demo accounts (after `--demo-users`): `demo.customer@suro.am` (retail) and
`demo.company@suro.am` (verified B2B: wholesale prices, invoice payment, 5,000,000 ֏ credit).

## Test

```bash
cd backend && .venv/bin/pytest -q          # unit + integration + concurrency (needs PostgreSQL)
.venv/bin/ruff check app tests alembic && .venv/bin/mypy app
cd ../frontend && npm test && npm run typecheck && npm run build
```

Integration tests create and drop a throwaway `<POSTGRES_DB>_test` database. Set
`TEST_DB_LOCALE` if `en_US.UTF-8` does not exist on your system (e.g. `C.UTF-8`).

## Docker

```bash
docker compose up -d --build                         # http://localhost:8080
docker compose --profile seed run --rm seed          # import the catalog
```

`web` (nginx) serves the storefront and proxies `/api` to the backend; only it is published.
In production put TLS in front of `web` and set `ENVIRONMENT=production`, strong
`JWT_SECRET`/`JWT_REFRESH_SECRET`, and `CORS_ORIGINS=["https://your-domain"]`; the app refuses
to start otherwise.

## Operations

```bash
cd backend
ADMIN_PASSWORD='…' .venv/bin/python -m app.cli create-admin you@your-domain   # staff account
.venv/bin/python -m app.cli purge          # daily: expired sessions, guest carts, tokens, rate-limit rows
BACKUP_DIR=/var/backups/suro ../ops/backup.sh          # nightly pg_dump (copy it off the server)
BACKUP_DIR=/var/backups/suro ../ops/restore-drill.sh   # monthly: restore into a throwaway DB and verify
.venv/bin/python tests/load/loadtest.py --base http://staging:8000 --users 50 --seconds 60   # never production
```

- **Staff API** (`/api/v1/admin/*`, role `admin`): order search, status (pending → confirmed → shipped →
  delivered, or cancelled with stock returned), payment (paid / refunded), company approval with credit
  limit, account (de)activation, stock count and low-stock report. Every order change is recorded in
  `order_events` with who made it. There is no admin UI yet.
- **Customers** can cancel their own pending, unpaid order (`POST /orders/{number}/cancel`), reset a
  forgotten password, change it, and verify their email. Links in emails use `STORE_PUBLIC_URL`; the
  storefront needs `/reset-password?token=` and `/verify-email?token=` pages that POST the token.
- **Email**: `EMAIL_BACKEND=console` logs mail (bodies only outside production); set `smtp` + `SMTP_*`
  in production. Mail is sent after the response and never fails a request.
- **Card payments** are refused (`CARD_PAYMENTS_ENABLED=false`) until a gateway is integrated;
  `GET /checkout/options` tells the storefront which methods to show.
- **Logs**: one JSON line per request in production (`X-Request-ID` correlates logs, responses and
  500 bodies); query strings and client IPs are not logged. `SENTRY_DSN` enables error tracking.

## Architecture notes

- **Stock** lives only in `inventory`. Checkout locks cart → user → products → inventory
  (`FOR UPDATE`, ordered by id) in one transaction; concurrency tests prove no overselling.
- **Sessions**: access/refresh JWTs only in HttpOnly cookies, re-validated against
  `users.token_version` and `is_active` on every request; refresh tokens rotate with reuse
  detection; CSRF guard via `X-Requested-With`.
- **B2B** = company account **and** verified by staff (`users.is_verified`); until then retail.
  Staff verification is currently a database update — there is no admin UI yet.
- **Search** uses pg_trgm GIN indexes (ILIKE + word similarity, typo tolerant). `random_page_cost=1.1`
  is set on every connection so the planner uses them on any PostgreSQL.
- **Rate limits** are shared by all workers through the `rate_limits` table (`RATE_LIMIT_BACKEND=postgres`,
  required in production); reset/verification emails are additionally limited to one per minute per account.
- Decisions, audit findings and trade-offs: `tasks/audit.md`; performance experiments: `backend/PERF.md`.
