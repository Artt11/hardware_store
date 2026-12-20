"""Staff operations on customers and stock (orders live in app.services.orders)."""

import uuid
from decimal import Decimal

from sqlalchemy import ColumnElement, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Inventory, Product, User, UserSession
from app.schemas.admin import AdminUserPage, AdminUserView, StockView


class UserNotFound(Exception):
    pass


class NotACompany(Exception):
    pass


class CannotDeactivateSelf(Exception):
    pass


class ProductNotFound(Exception):
    pass


async def list_users(
    db: AsyncSession, *, account_type: str | None, awaiting_approval: bool, page: int, page_size: int
) -> AdminUserPage:
    filters: list[ColumnElement[bool]] = []
    if account_type:
        filters.append(User.account_type == account_type)
    if awaiting_approval:
        filters += [User.account_type == "company", User.is_verified.is_(False), User.is_active.is_(True)]
    total = await db.scalar(select(func.count()).select_from(User).where(*filters)) or 0
    users = await db.scalars(
        select(User)
        .where(*filters)
        .order_by(User.created_at.desc())
        .limit(page_size)
        .offset((page - 1) * page_size)
    )
    return AdminUserPage(
        items=[AdminUserView.model_validate(u) for u in users],
        page=page,
        page_size=page_size,
        total_items=total,
    )


async def _lock_user(db: AsyncSession, user_id: uuid.UUID) -> User:
    user = await db.scalar(select(User).where(User.id == user_id).with_for_update())
    if user is None:
        raise UserNotFound
    return user


async def approve_company(
    db: AsyncSession, user_id: uuid.UUID, *, credit_limit: Decimal, payment_terms_days: int
) -> User:
    """Grant B2B status: wholesale prices, and invoice payment within the credit limit."""
    user = await _lock_user(db, user_id)
    if user.account_type != "company":
        raise NotACompany
    user.is_verified = True
    user.credit_limit = credit_limit
    user.payment_terms_days = payment_terms_days
    await db.commit()
    return user


async def revoke_company(db: AsyncSession, user_id: uuid.UUID) -> User:
    """Back to retail. Credit is withdrawn; already invoiced orders stay as they are."""
    user = await _lock_user(db, user_id)
    if user.account_type != "company":
        raise NotACompany
    user.is_verified = False
    user.credit_limit = Decimal("0")
    user.payment_terms_days = 0
    await db.commit()
    return user


async def set_active(db: AsyncSession, user_id: uuid.UUID, *, active: bool, actor_id: uuid.UUID) -> User:
    """Deactivation signs the user out everywhere at once (token_version bump + sessions)."""
    if not active and user_id == actor_id:
        raise CannotDeactivateSelf
    user = await _lock_user(db, user_id)
    user.is_active = active
    if not active:
        user.token_version += 1
        for session in await db.scalars(select(UserSession).where(UserSession.user_id == user.id)):
            await db.delete(session)
    await db.commit()
    return user


async def set_stock(
    db: AsyncSession, product_id: uuid.UUID, *, quantity_on_hand: int, reorder_point: int | None
) -> StockView:
    row = (
        await db.execute(
            select(Inventory, Product.sku, Product.name)
            .join(Product, Product.id == Inventory.product_id)
            .where(Inventory.product_id == product_id)
            .with_for_update(of=Inventory)
        )
    ).first()
    if row is None:
        raise ProductNotFound
    inventory, sku, name = row
    inventory.quantity_on_hand = quantity_on_hand
    if reorder_point is not None:
        inventory.reorder_point = reorder_point
    await db.commit()
    return StockView(
        product_id=product_id,
        sku=sku,
        name=name,
        quantity_on_hand=inventory.quantity_on_hand,
        reorder_point=inventory.reorder_point,
    )


async def low_stock(db: AsyncSession, *, limit: int) -> list[StockView]:
    rows = await db.execute(
        select(
            Inventory.product_id,
            Product.sku,
            Product.name,
            Inventory.quantity_on_hand,
            Inventory.reorder_point,
        )
        .join(Product, Product.id == Inventory.product_id)
        .where(Product.is_active, Inventory.quantity_on_hand <= Inventory.reorder_point)
        .order_by(Inventory.quantity_on_hand, Product.sku)
        .limit(limit)
    )
    return [
        StockView(product_id=pid, sku=sku, name=name, quantity_on_hand=qty, reorder_point=rp)
        for pid, sku, name, qty, rp in rows
    ]
