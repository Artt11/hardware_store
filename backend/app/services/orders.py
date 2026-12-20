"""Order history and the order lifecycle.

Visibility: users only ever see their own orders (lookup is scoped by user_id, so
another user's order number returns 404, not 403: no existence leak).

Lifecycle (every change is written to `order_events` with its actor):

    status:   pending -> confirmed -> shipped -> delivered
              pending | confirmed -> cancelled      (stock goes back to inventory)
    payment:  pending | invoiced -> paid -> refunded (refund only once cancelled)

Customers may cancel their own order while it is still `pending` and unpaid; staff
drive every other transition. Cancelling locks the order row first, then inventory
rows `FOR UPDATE ORDER BY id`: the same inventory order checkout uses, so the two
can never deadlock, and a double-clicked cancel restores stock only once.
"""

import uuid

from sqlalchemy import desc, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models import Inventory, Order, OrderEvent, OrderItem
from app.schemas.commerce import OrderDetail, OrderPage, OrderSummary
from app.services.catalog import escape_like

STATUS_TRANSITIONS: dict[str, frozenset[str]] = {
    "pending": frozenset({"confirmed", "cancelled"}),
    "confirmed": frozenset({"shipped", "cancelled"}),
    "shipped": frozenset({"delivered"}),
    "delivered": frozenset(),
    "cancelled": frozenset(),
}
PAYMENT_TRANSITIONS: dict[str, frozenset[str]] = {
    "pending": frozenset({"paid"}),
    "invoiced": frozenset({"paid"}),
    "paid": frozenset({"refunded"}),
    "refunded": frozenset(),
}


class OrderNotFound(Exception):
    pass


class InvalidTransition(Exception):
    def __init__(self, current: str, requested: str) -> None:
        super().__init__(f"cannot change {current!r} to {requested!r}")
        self.current = current
        self.requested = requested


async def list_orders(db: AsyncSession, user_id: uuid.UUID, *, page: int, page_size: int) -> OrderPage:
    total = await db.scalar(select(func.count()).select_from(Order).where(Order.user_id == user_id)) or 0
    orders = await db.scalars(
        select(Order)
        .where(Order.user_id == user_id)
        .order_by(desc(Order.created_at), desc(Order.order_number))
        .limit(page_size)
        .offset((page - 1) * page_size)
    )
    return OrderPage(
        items=[OrderSummary.model_validate(o) for o in orders],
        page=page,
        page_size=page_size,
        total_items=total,
    )


async def get_order(db: AsyncSession, user_id: uuid.UUID, order_number: str) -> OrderDetail | None:
    order = await db.scalar(
        select(Order)
        .options(selectinload(Order.items))
        .where(Order.user_id == user_id, Order.order_number == order_number)
    )
    return OrderDetail.model_validate(order) if order else None


async def search_orders(
    db: AsyncSession, *, status: str | None, query: str | None, page: int, page_size: int
) -> OrderPage:
    """Staff view across all customers. `query` matches order number, email, phone or name."""
    filters = []
    if status:
        filters.append(Order.status == status)
    if query:
        like = f"%{escape_like(query)}%"
        columns = (
            Order.order_number,
            Order.customer_email,
            Order.customer_phone,
            Order.customer_name,
            Order.company_name,
        )
        filters.append(or_(*(column.ilike(like, escape="\\") for column in columns)))
    total = await db.scalar(select(func.count()).select_from(Order).where(*filters)) or 0
    orders = await db.scalars(
        select(Order)
        .where(*filters)
        .order_by(desc(Order.created_at), desc(Order.order_number))
        .limit(page_size)
        .offset((page - 1) * page_size)
    )
    return OrderPage(
        items=[OrderSummary.model_validate(o) for o in orders],
        page=page,
        page_size=page_size,
        total_items=total,
    )


async def _lock_order(db: AsyncSession, order_number: str, *, user_id: uuid.UUID | None) -> Order:
    stmt = select(Order).where(Order.order_number == order_number).with_for_update()
    if user_id is not None:
        stmt = stmt.where(Order.user_id == user_id)
    order = await db.scalar(stmt)
    if order is None:
        raise OrderNotFound
    return order


async def _restock(db: AsyncSession, order: Order) -> None:
    lines = (
        await db.execute(
            select(OrderItem.product_id, OrderItem.quantity).where(OrderItem.order_id == order.id)
        )
    ).all()
    returned: dict[uuid.UUID, int] = {}
    for product_id, quantity in lines:
        returned[product_id] = returned.get(product_id, 0) + quantity
    rows = await db.scalars(
        select(Inventory).where(Inventory.product_id.in_(returned)).order_by(Inventory.id).with_for_update()
    )
    for inventory in rows:
        inventory.quantity_on_hand += returned[inventory.product_id]


async def _apply_status(
    db: AsyncSession, order: Order, new_status: str, *, actor_id: uuid.UUID | None, note: str | None
) -> None:
    if new_status not in STATUS_TRANSITIONS.get(order.status, frozenset()):
        raise InvalidTransition(order.status, new_status)
    if new_status == "cancelled":
        await _restock(db, order)
    db.add(
        OrderEvent(
            order_id=order.id,
            kind="status",
            from_value=order.status,
            to_value=new_status,
            actor_user_id=actor_id,
            note=note,
        )
    )
    order.status = new_status


async def cancel_own_order(
    db: AsyncSession, order_number: str, *, user_id: uuid.UUID, reason: str | None
) -> Order:
    """Customer self-service: only while pending and not yet paid."""
    order = await _lock_order(db, order_number, user_id=user_id)
    if order.status != "pending" or order.payment_status == "paid":
        raise InvalidTransition(order.status, "cancelled")
    await _apply_status(db, order, "cancelled", actor_id=user_id, note=reason)
    await db.commit()
    return order


async def change_status(
    db: AsyncSession, order_number: str, new_status: str, *, actor_id: uuid.UUID, note: str | None
) -> Order:
    order = await _lock_order(db, order_number, user_id=None)
    await _apply_status(db, order, new_status, actor_id=actor_id, note=note)
    await db.commit()
    return order


async def change_payment_status(
    db: AsyncSession, order_number: str, new_status: str, *, actor_id: uuid.UUID, note: str | None
) -> Order:
    order = await _lock_order(db, order_number, user_id=None)
    allowed = PAYMENT_TRANSITIONS.get(order.payment_status, frozenset())
    refund_of_live_order = new_status == "refunded" and order.status != "cancelled"
    if new_status not in allowed or refund_of_live_order:
        raise InvalidTransition(order.payment_status, new_status)
    db.add(
        OrderEvent(
            order_id=order.id,
            kind="payment",
            from_value=order.payment_status,
            to_value=new_status,
            actor_user_id=actor_id,
            note=note,
        )
    )
    order.payment_status = new_status
    await db.commit()
    return order


async def order_detail(db: AsyncSession, order_id: uuid.UUID) -> OrderDetail:
    order = await db.scalar(select(Order).options(selectinload(Order.items)).where(Order.id == order_id))
    assert order is not None
    return OrderDetail.model_validate(order)


async def order_id_for(db: AsyncSession, order_number: str) -> uuid.UUID:
    order_id = await db.scalar(select(Order.id).where(Order.order_number == order_number))
    if order_id is None:
        raise OrderNotFound
    return order_id


async def order_events(db: AsyncSession, order_id: uuid.UUID) -> list[OrderEvent]:
    return list(
        await db.scalars(select(OrderEvent).where(OrderEvent.order_id == order_id).order_by(OrderEvent.seq))
    )
