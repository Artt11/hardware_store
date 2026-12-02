"""Single-use, expiring tokens for password reset and email verification.

The raw token (32 random bytes, urlsafe) goes only into the emailed link; the
database keeps its SHA-256 digest, so a leaked table cannot be replayed. Issuing a
new token deletes the user's unused ones of the same purpose (only the latest link
works). Consuming locks the row, so a link opened twice at once succeeds once.
"""

import hashlib
import secrets
from datetime import UTC, datetime, timedelta
from typing import Literal

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import User, UserToken

Purpose = Literal["password_reset", "email_verify"]
# At most one email per user and purpose in this interval, whatever the client IP:
# per-IP rate limits alone would let an attacker with many IPs flood a victim's inbox.
RESEND_INTERVAL = timedelta(seconds=60)


class TooSoon(Exception):
    pass


class InvalidToken(Exception):
    """Unknown, expired, already used, or for a deactivated account: one error."""


def _digest(raw: str) -> str:
    return hashlib.sha256(raw.encode()).hexdigest()


async def issue(db: AsyncSession, user: User, purpose: Purpose, lifetime: timedelta) -> str:
    """Raises TooSoon if a token of this purpose was issued less than RESEND_INTERVAL ago."""
    recent = await db.scalar(
        select(UserToken.id).where(
            UserToken.user_id == user.id,
            UserToken.purpose == purpose,
            UserToken.created_at > datetime.now(UTC) - RESEND_INTERVAL,
        )
    )
    if recent is not None:
        raise TooSoon
    await db.execute(
        delete(UserToken).where(
            UserToken.user_id == user.id, UserToken.purpose == purpose, UserToken.used_at.is_(None)
        )
    )
    raw = secrets.token_urlsafe(32)
    db.add(
        UserToken(
            user_id=user.id, purpose=purpose, token_hash=_digest(raw), expires_at=datetime.now(UTC) + lifetime
        )
    )
    await db.flush()
    return raw


async def consume(db: AsyncSession, raw: str, purpose: Purpose) -> User:
    """Mark the token used and return its (locked) user. The caller commits."""
    token = await db.scalar(
        select(UserToken)
        .where(UserToken.token_hash == _digest(raw), UserToken.purpose == purpose)
        .with_for_update()
    )
    now = datetime.now(UTC)
    if token is None or token.used_at is not None or token.expires_at <= now:
        raise InvalidToken
    user = await db.scalar(select(User).where(User.id == token.user_id).with_for_update())
    if user is None or not user.is_active:
        raise InvalidToken
    token.used_at = now
    return user
