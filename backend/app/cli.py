"""Operations commands.

    python -m app.cli purge            # delete expired sessions, guest carts, tokens, rate-limit rows
    python -m app.cli create-admin EMAIL --first-name ... --last-name ...
        # password from ADMIN_PASSWORD (never a CLI argument: it would land in shell history)

Run `purge` daily from cron or a scheduled container, e.g.
    docker compose run --rm migrate python -m app.cli purge
"""

import argparse
import asyncio
import os
import sys
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import SessionFactory, dispose_engine
from app.core.security import ahash_password
from app.models import Cart, RateLimit, User, UserSession, UserToken
from app.schemas.auth import MIN_PASSWORD_LENGTH, validate_new_password

# Used tokens are kept a while for support questions ("I never got/used the link").
USED_TOKEN_RETENTION = timedelta(days=30)
RATE_LIMIT_RETENTION = timedelta(days=1)


async def purge(db: AsyncSession, *, now: datetime | None = None) -> dict[str, int]:
    now = now or datetime.now(UTC)
    statements = {
        "user_sessions": delete(UserSession).where(UserSession.expires_at <= now),
        "guest_carts": delete(Cart).where(Cart.user_id.is_(None), Cart.expires_at <= now),
        "user_tokens": delete(UserToken).where(
            (UserToken.expires_at <= now - USED_TOKEN_RETENTION)
            | (UserToken.used_at <= now - USED_TOKEN_RETENTION)
        ),
        "rate_limits": delete(RateLimit).where(RateLimit.window_start <= now - RATE_LIMIT_RETENTION),
    }
    counts = {}
    for name, statement in statements.items():
        result = await db.execute(statement)
        counts[name] = int(result.rowcount or 0)  # type: ignore[attr-defined]
    await db.commit()
    return counts


async def create_admin(
    db: AsyncSession, email: str, password: str, *, first_name: str, last_name: str
) -> User:
    """Create a staff account, or promote an existing one (its password is then reset)."""
    validate_new_password(password)
    if len(password) < MIN_PASSWORD_LENGTH:
        raise ValueError(f"Password must be at least {MIN_PASSWORD_LENGTH} characters")
    password_hash = await ahash_password(password)
    user = await db.scalar(select(User).where(User.email == email))
    if user is None:
        user = User(email=email, first_name=first_name, last_name=last_name, password_hash=password_hash)
        db.add(user)
    else:
        user.password_hash = password_hash
        user.token_version += 1
    user.role = "admin"
    user.is_active = True
    user.email_verified_at = user.email_verified_at or datetime.now(UTC)
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise
    return user


async def _run(args: argparse.Namespace) -> int:
    try:
        async with SessionFactory() as db:
            if args.command == "purge":
                for name, count in (await purge(db)).items():
                    print(f"{name}: {count} deleted")
                return 0
            password = os.environ.get("ADMIN_PASSWORD", "")
            if not password:
                print("Set ADMIN_PASSWORD in the environment.", file=sys.stderr)
                return 2
            try:
                user = await create_admin(
                    db, args.email, password, first_name=args.first_name, last_name=args.last_name
                )
            except ValueError as exc:
                print(f"Refused: {exc}", file=sys.stderr)
                return 2
            print(f"Admin ready: {user.email}")
            return 0
    finally:
        await dispose_engine()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m app.cli", description=__doc__.splitlines()[0])
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("purge", help="delete expired sessions, guest carts, tokens and rate-limit rows")
    admin = sub.add_parser("create-admin", help="create or promote a staff account (ADMIN_PASSWORD env)")
    admin.add_argument("email")
    admin.add_argument("--first-name", default="Admin")
    admin.add_argument("--last-name", default="Suro")
    return asyncio.run(_run(parser.parse_args(argv)))


if __name__ == "__main__":
    raise SystemExit(main())
