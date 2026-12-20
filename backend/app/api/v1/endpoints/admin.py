"""Staff API (role=admin): orders, company approval, customer accounts, stock.

Every route depends on AdminUser (401 signed out, 403 for customers). Order changes
are recorded in order_events with the staff member's id. There is no admin UI yet;
these endpoints are what it (or an internal tool) will call.
"""

import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, BackgroundTasks, HTTPException, Query, status

from app.api.deps import AdminUser, DbSession
from app.schemas.admin import (
    AdminOrderDetail,
    AdminUserPage,
    AdminUserView,
    CompanyApproval,
    OrderEventView,
    OrderStatus,
    PaymentChange,
    StatusChange,
    StockUpdate,
    StockView,
)
from app.schemas.commerce import OrderPage
from app.services import admin as admin_service
from app.services import notifications
from app.services import orders as order_service
from app.services.email import send_safely

router = APIRouter(prefix="/admin", tags=["Admin"])

ORDER_NOT_FOUND = HTTPException(status.HTTP_404_NOT_FOUND, "Order not found.")
USER_NOT_FOUND = HTTPException(status.HTTP_404_NOT_FOUND, "User not found.")
NOTIFY_ON = {"confirmed", "shipped", "delivered", "cancelled"}


async def _detail(db: DbSession, order_number: str) -> AdminOrderDetail:
    try:
        order_id = await order_service.order_id_for(db, order_number)
    except order_service.OrderNotFound:
        raise ORDER_NOT_FOUND from None
    detail = await order_service.order_detail(db, order_id)
    events = await order_service.order_events(db, order_id)
    return AdminOrderDetail(**detail.model_dump(), events=[OrderEventView.model_validate(e) for e in events])


@router.get("/orders", response_model=OrderPage)
async def list_orders(
    _admin: AdminUser,
    db: DbSession,
    status_filter: Annotated[OrderStatus | None, Query(alias="status")] = None,
    q: Annotated[str | None, Query(min_length=2, max_length=100)] = None,
    page: Annotated[int, Query(ge=1, le=10_000)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 50,
) -> OrderPage:
    return await order_service.search_orders(
        db, status=status_filter, query=q, page=page, page_size=page_size
    )


@router.get("/orders/{order_number}", response_model=AdminOrderDetail)
async def get_order(order_number: str, _admin: AdminUser, db: DbSession) -> AdminOrderDetail:
    return await _detail(db, order_number)


@router.post("/orders/{order_number}/status", response_model=AdminOrderDetail)
async def change_status(
    order_number: str, payload: StatusChange, admin: AdminUser, db: DbSession, background: BackgroundTasks
) -> AdminOrderDetail:
    try:
        order = await order_service.change_status(
            db, order_number, payload.status, actor_id=admin.id, note=payload.note
        )
    except order_service.OrderNotFound:
        raise ORDER_NOT_FOUND from None
    except order_service.InvalidTransition as exc:
        await db.rollback()
        raise HTTPException(
            status.HTTP_409_CONFLICT, f"Cannot change status from {exc.current} to {exc.requested}."
        ) from None
    if order.status in NOTIFY_ON:
        background.add_task(send_safely, notifications.order_status_changed(order))
    return await _detail(db, order_number)


@router.post("/orders/{order_number}/payment", response_model=AdminOrderDetail)
async def change_payment(
    order_number: str, payload: PaymentChange, admin: AdminUser, db: DbSession
) -> AdminOrderDetail:
    try:
        await order_service.change_payment_status(
            db, order_number, payload.payment_status, actor_id=admin.id, note=payload.note
        )
    except order_service.OrderNotFound:
        raise ORDER_NOT_FOUND from None
    except order_service.InvalidTransition as exc:
        await db.rollback()
        raise HTTPException(
            status.HTTP_409_CONFLICT, f"Cannot change payment from {exc.current} to {exc.requested}."
        ) from None
    return await _detail(db, order_number)


@router.get("/users", response_model=AdminUserPage)
async def list_users(
    _admin: AdminUser,
    db: DbSession,
    account_type: Literal["individual", "company"] | None = None,
    awaiting_approval: bool = False,
    page: Annotated[int, Query(ge=1, le=10_000)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 50,
) -> AdminUserPage:
    return await admin_service.list_users(
        db, account_type=account_type, awaiting_approval=awaiting_approval, page=page, page_size=page_size
    )


@router.post("/users/{user_id}/approve-company", response_model=AdminUserView)
async def approve_company(
    user_id: uuid.UUID, payload: CompanyApproval, _admin: AdminUser, db: DbSession
) -> AdminUserView:
    try:
        user = await admin_service.approve_company(
            db, user_id, credit_limit=payload.credit_limit, payment_terms_days=payload.payment_terms_days
        )
    except admin_service.UserNotFound:
        raise USER_NOT_FOUND from None
    except admin_service.NotACompany:
        await db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "Only company accounts can be approved.") from None
    return AdminUserView.model_validate(user)


@router.post("/users/{user_id}/revoke-company", response_model=AdminUserView)
async def revoke_company(user_id: uuid.UUID, _admin: AdminUser, db: DbSession) -> AdminUserView:
    try:
        user = await admin_service.revoke_company(db, user_id)
    except admin_service.UserNotFound:
        raise USER_NOT_FOUND from None
    except admin_service.NotACompany:
        await db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "Not a company account.") from None
    return AdminUserView.model_validate(user)


async def _set_active(
    db: DbSession, user_id: uuid.UUID, admin_id: uuid.UUID, *, active: bool
) -> AdminUserView:
    try:
        user = await admin_service.set_active(db, user_id, active=active, actor_id=admin_id)
    except admin_service.UserNotFound:
        raise USER_NOT_FOUND from None
    except admin_service.CannotDeactivateSelf:
        raise HTTPException(status.HTTP_409_CONFLICT, "You cannot deactivate your own account.") from None
    return AdminUserView.model_validate(user)


@router.post("/users/{user_id}/deactivate", response_model=AdminUserView)
async def deactivate_user(user_id: uuid.UUID, admin: AdminUser, db: DbSession) -> AdminUserView:
    """Blocks sign-in and ends every session of that user immediately."""
    return await _set_active(db, user_id, admin.id, active=False)


@router.post("/users/{user_id}/activate", response_model=AdminUserView)
async def activate_user(user_id: uuid.UUID, admin: AdminUser, db: DbSession) -> AdminUserView:
    return await _set_active(db, user_id, admin.id, active=True)


@router.put("/inventory/{product_id}", response_model=StockView)
async def set_stock(
    product_id: uuid.UUID, payload: StockUpdate, _admin: AdminUser, db: DbSession
) -> StockView:
    """Absolute stock count after a stocktake or delivery (not a delta)."""
    try:
        return await admin_service.set_stock(
            db, product_id, quantity_on_hand=payload.quantity_on_hand, reorder_point=payload.reorder_point
        )
    except admin_service.ProductNotFound:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Product not found.") from None


@router.get("/inventory/low-stock", response_model=list[StockView])
async def low_stock(
    _admin: AdminUser, db: DbSession, limit: Annotated[int, Query(ge=1, le=500)] = 100
) -> list[StockView]:
    """Active products at or below their reorder point, emptiest first."""
    return await admin_service.low_stock(db, limit=limit)
