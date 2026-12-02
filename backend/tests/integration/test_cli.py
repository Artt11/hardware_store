"""Operations CLI: purge of expired rows, admin creation."""

from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.cli import create_admin, purge
from app.models import Cart, RateLimit, User, UserSession, UserToken

NOW = datetime(2027, 1, 1, tzinfo=UTC)


async def count(db: AsyncSession, model: type) -> int:
    return await db.scalar(select(func.count()).select_from(model)) or 0


async def test_purge_removes_only_expired_rows(db_session: AsyncSession) -> None:
    user = User(email="anna@example.com", password_hash="x", first_name="Ա", last_name="Ս")
    db_session.add(user)
    await db_session.flush()
    old, fresh = NOW - timedelta(days=40), NOW + timedelta(days=1)
    db_session.add_all(
        [
            UserSession(user_id=user.id, current_jti="a" * 32, expires_at=old),
            UserSession(user_id=user.id, current_jti="b" * 32, expires_at=fresh),
            Cart(guest_token_hash="0" * 64, expires_at=old),
            Cart(guest_token_hash="1" * 64, expires_at=fresh),
            UserToken(user_id=user.id, purpose="password_reset", token_hash="2" * 64, expires_at=old),
            UserToken(user_id=user.id, purpose="email_verify", token_hash="3" * 64, expires_at=fresh),
            RateLimit(key="login:1.2.3.4", window_start=old, hits=3),
            RateLimit(key="login:5.6.7.8", window_start=NOW, hits=1),
        ]
    )
    await db_session.commit()

    counts = await purge(db_session, now=NOW)

    assert counts == {"user_sessions": 1, "guest_carts": 1, "user_tokens": 1, "rate_limits": 1}
    for model in (UserSession, Cart, UserToken, RateLimit):
        assert await count(db_session, model) == 1


async def test_create_admin_and_promote_existing(db_session: AsyncSession) -> None:
    created = await create_admin(
        db_session, "staff@suro.am", "Staff-pass-2026", first_name="Ա", last_name="Ս"
    )
    assert created.role == "admin"

    customer = User(email="boss@suro.am", password_hash="x", first_name="Բ", last_name="Գ")
    db_session.add(customer)
    await db_session.commit()
    promoted = await create_admin(db_session, "boss@suro.am", "Boss-pass-2026", first_name="Բ", last_name="Գ")

    assert promoted.id == customer.id
    assert promoted.role == "admin"
    assert promoted.token_version == 2, "old sessions of a promoted account are revoked"


async def test_create_admin_refuses_weak_password(db_session: AsyncSession) -> None:
    with pytest.raises(ValueError):
        await create_admin(db_session, "staff@suro.am", "short1", first_name="Ա", last_name="Ս")
