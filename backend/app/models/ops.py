"""Operational tables: order audit trail, one-time user tokens, shared rate limits.

- `order_events`: every status/payment change with who made it (STRIDE repudiation:
  staff and customers cannot deny a cancellation or a "paid" mark later).
- `user_tokens`: single-use, expiring tokens for password reset and email
  verification. Only the SHA-256 hex digest is stored, like guest cart tokens.
- `rate_limits`: fixed-window counters shared by every worker process.
"""

import uuid
from datetime import datetime

from sqlalchemy import BigInteger, CheckConstraint, DateTime, ForeignKey, Identity, Integer, String, Text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, Timestamps, UUIDPrimaryKey, sql_in
from app.models.order import ORDER_STATUSES, PAYMENT_STATUSES

TOKEN_PURPOSES = ("password_reset", "email_verify")
ORDER_EVENT_KINDS = ("created", "status", "payment")


class OrderEvent(UUIDPrimaryKey, Timestamps, Base):
    __tablename__ = "order_events"
    __table_args__ = (
        CheckConstraint(sql_in("kind", ORDER_EVENT_KINDS), name="kind_valid"),
        CheckConstraint(
            sql_in("to_value", dict.fromkeys((*ORDER_STATUSES, *PAYMENT_STATUSES))), name="to_value_valid"
        ),
    )

    # Insertion order: created_at is the transaction start (now()), so several events
    # written in one transaction would tie; seq orders them unambiguously.
    seq: Mapped[int] = mapped_column(BigInteger, Identity(), nullable=False, unique=True)
    order_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("orders.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    kind: Mapped[str] = mapped_column(String(10), nullable=False)
    from_value: Mapped[str | None] = mapped_column(String(20))
    to_value: Mapped[str] = mapped_column(String(20), nullable=False)
    # NULL actor = guest (the customer who placed a guest order) or the system.
    actor_user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), index=True
    )
    note: Mapped[str | None] = mapped_column(Text)


class UserToken(UUIDPrimaryKey, Timestamps, Base):
    __tablename__ = "user_tokens"
    __table_args__ = (
        CheckConstraint(sql_in("purpose", TOKEN_PURPOSES), name="purpose_valid"),
        CheckConstraint("token_hash ~ '^[0-9a-f]{64}$'", name="token_hash_hex"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    purpose: Mapped[str] = mapped_column(String(20), nullable=False)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class RateLimit(Base):
    __tablename__ = "rate_limits"
    __table_args__ = (CheckConstraint("hits >= 1", name="hits_positive"),)

    key: Mapped[str] = mapped_column(String(200), primary_key=True)
    window_start: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)
    hits: Mapped[int] = mapped_column(Integer, nullable=False)
