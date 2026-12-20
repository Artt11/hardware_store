"""Test-wide setup. ENVIRONMENT is required by settings and must be set before app import."""

import os

os.environ.setdefault("ENVIRONMENT", "test")
# Most tests reset the in-process limiter between requests; the shared PostgreSQL
# backend has its own tests (tests/integration/test_rate_limit_postgres.py).
os.environ.setdefault("RATE_LIMIT_BACKEND", "memory")
