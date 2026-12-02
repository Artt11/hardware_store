"""Shared (PostgreSQL) rate limiter: one budget across all workers."""

import asyncio
from collections.abc import AsyncIterator
from uuid import uuid4

import httpx
import pytest
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.core.config import settings
from app.core.database import get_db_session
from app.core.middleware import CSRF_HEADER, postgres_hit
from app.main import app
from app.models import RateLimit


@pytest.fixture
def postgres_backend(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "RATE_LIMIT_BACKEND", "postgres")


async def test_login_is_limited_through_the_shared_table(
    db_session: AsyncSession, postgres_backend: None
) -> None:
    async def override() -> AsyncIterator[AsyncSession]:
        yield db_session

    app.dependency_overrides[get_db_session] = override
    try:
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://test", headers={CSRF_HEADER: "suro"}
        ) as client:
            codes = [
                (
                    await client.post("/api/v1/auth/login", json={"email": "x@example.com", "password": "x"})
                ).status_code
                for _ in range(settings.RATE_LIMIT_LOGIN_MAX + 1)
            ]
    finally:
        app.dependency_overrides.clear()

    assert codes[:-1] == [401] * settings.RATE_LIMIT_LOGIN_MAX
    assert codes[-1] == 429
    row = await db_session.scalar(select(RateLimit).where(RateLimit.key.like("login:%")))
    assert row is not None and row.hits == settings.RATE_LIMIT_LOGIN_MAX + 1


async def test_parallel_workers_share_one_budget(engine: AsyncEngine) -> None:
    """20 requests from separate connections (as if from different worker processes)
    against a budget of 5: exactly 5 pass."""
    factory = async_sessionmaker(engine, expire_on_commit=False)
    key = f"race:{uuid4()}"

    async def hit() -> int | None:
        async with factory() as session:
            return await postgres_hit(session, key, max_requests=5, window_seconds=60)

    try:
        results = await asyncio.gather(*(hit() for _ in range(20)))
    finally:
        async with engine.begin() as conn:
            await conn.execute(text("DELETE FROM rate_limits WHERE key = :k"), {"k": key})

    assert sum(r is None for r in results) == 5
    assert all(r is not None and 1 <= r <= 61 for r in results if r is not None)


async def test_a_new_window_starts_from_one(db_session: AsyncSession) -> None:
    key = f"window:{uuid4()}"
    await postgres_hit(db_session, key, max_requests=1, window_seconds=60)
    assert await postgres_hit(db_session, key, max_requests=1, window_seconds=60) is not None

    await db_session.execute(
        text("UPDATE rate_limits SET window_start = window_start - interval '1 hour' WHERE key = :k"),
        {"k": key},
    )

    assert await postgres_hit(db_session, key, max_requests=1, window_seconds=60) is None
