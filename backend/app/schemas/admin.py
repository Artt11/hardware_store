"""Staff (admin) API contract."""

import uuid
from datetime import datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.commerce import OrderDetail

OrderStatus = Literal["pending", "confirmed", "shipped", "delivered", "cancelled"]
PaymentStatus = Literal["pending", "paid", "invoiced", "refunded"]


class StatusChange(BaseModel):
    status: OrderStatus
    note: str | None = Field(default=None, max_length=1000)


class PaymentChange(BaseModel):
    payment_status: Literal["paid", "refunded"]
    note: str | None = Field(default=None, max_length=1000)


class OrderEventView(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    kind: str
    from_value: str | None
    to_value: str
    actor_user_id: uuid.UUID | None
    note: str | None
    created_at: datetime


class AdminOrderDetail(OrderDetail):
    events: list[OrderEventView]


class AdminUserView(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    email: str
    account_type: str
    role: str
    first_name: str | None
    last_name: str | None
    phone: str | None
    company_name: str | None
    tax_id: str | None
    contact_person: str | None
    is_verified: bool
    is_active: bool
    email_verified_at: datetime | None
    credit_limit: Decimal
    payment_terms_days: int
    created_at: datetime
    last_login_at: datetime | None


class AdminUserPage(BaseModel):
    items: list[AdminUserView]
    page: int
    page_size: int
    total_items: int


class CompanyApproval(BaseModel):
    credit_limit: Decimal = Field(default=Decimal("0"), ge=0, le=Decimal("999999999.99"), decimal_places=2)
    payment_terms_days: int = Field(default=0, ge=0, le=180)


class StockUpdate(BaseModel):
    quantity_on_hand: int = Field(ge=0, le=1_000_000)
    reorder_point: int | None = Field(default=None, ge=0, le=1_000_000)


class StockView(BaseModel):
    product_id: uuid.UUID
    sku: str
    name: str
    quantity_on_hand: int
    reorder_point: int
