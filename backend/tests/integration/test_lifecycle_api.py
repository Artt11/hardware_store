"""Order lifecycle, staff API, password reset/change and email verification."""

import re
from collections.abc import AsyncIterator, Callable
from datetime import timedelta
from decimal import Decimal
from typing import Any

import httpx
import pytest
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_db_session
from app.core.middleware import CSRF_HEADER, limiter
from app.main import app
from app.models import Inventory, OrderEvent, User
from app.seed.excel import ProductRow
from app.seed.run import product_id_for, seed_catalog
from app.services import email, tokens

PASSWORD = "Strong-pass-2026"
NEW_PASSWORD = "Even-stronger-2027"
SCREW, HAMMER = product_id_for("00001"), product_id_for("00002")
ClientFactory = Callable[[], httpx.AsyncClient]


def row(sku: str, name: str, retail: str) -> ProductRow:
    return ProductRow(
        row_number=4,
        sku=sku,
        name=name,
        unit_of_measure="հատ",
        category_slug="other",
        retail_price=Decimal(retail),
        wholesale_price=Decimal("0"),
        discount_percent=Decimal("0"),
        barcode=None,
        description=None,
        vat_applicable=True,
        is_active=True,
    )


@pytest.fixture
async def new_client(db_session: AsyncSession) -> AsyncIterator[ClientFactory]:
    """Factory: each call is a separate browser (own cookie jar), same database."""
    await seed_catalog(
        db_session,
        [row("00001", "Պտուտակ", "1000"), row("00002", "Մուրճ", "4500")],
        image_urls={},
        default_stock=5,
    )

    async def override() -> AsyncIterator[AsyncSession]:
        yield db_session

    app.dependency_overrides[get_db_session] = override
    limiter.reset()
    email.outbox.clear()
    clients: list[httpx.AsyncClient] = []
    transport = httpx.ASGITransport(app=app)

    def make() -> httpx.AsyncClient:
        c = httpx.AsyncClient(transport=transport, base_url="http://test", headers={CSRF_HEADER: "suro"})
        clients.append(c)
        return c

    yield make
    for c in clients:
        await c.aclose()
    app.dependency_overrides.clear()


async def sign_up(client: httpx.AsyncClient, email_address: str, **extra: Any) -> dict[str, Any]:
    body: dict[str, Any] = {
        "email": email_address,
        "password": PASSWORD,
        "first_name": "Աննա",
        "last_name": "Սարգսյան",
        **extra,
    }
    response = await client.post("/api/v1/auth/register", json=body)
    assert response.status_code == 201, response.text
    return response.json()


async def make_admin(client: httpx.AsyncClient, db: AsyncSession) -> None:
    profile = await sign_up(client, "staff@suro.am")
    await db.execute(update(User).where(User.email == profile["email"]).values(role="admin"))
    await db.commit()


async def place_order(client: httpx.AsyncClient, qty: int = 2, **extra: Any) -> dict[str, Any]:
    assert (await client.put(f"/api/v1/cart/items/{SCREW}", json={"quantity": qty})).status_code == 200
    body = {
        "delivery_method": "pickup",
        "payment_method": "cash_on_delivery",
        "customer": {"name": "Աննա Սարգսյան", "phone": "+37491000001"},
        **extra,
    }
    response = await client.post("/api/v1/checkout", json=body)
    assert response.status_code == 201, response.text
    return response.json()


async def stock(db: AsyncSession, product_id: Any) -> int:
    value = await db.scalar(select(Inventory.quantity_on_hand).where(Inventory.product_id == product_id))
    assert value is not None
    return value


def token_from(mail: email.Mail) -> str:
    match = re.search(r"token=([A-Za-z0-9_-]+)", mail.text)
    assert match, mail.text
    return match.group(1)


# --- Checkout options and card gate --------------------------------------------------


async def test_card_payment_is_refused_while_no_gateway_exists(new_client: ClientFactory) -> None:
    client = new_client()
    await sign_up(client, "anna@example.com")
    await client.put(f"/api/v1/cart/items/{SCREW}", json={"quantity": 1})

    response = await client.post(
        "/api/v1/checkout",
        json={
            "delivery_method": "pickup",
            "payment_method": "card",
            "customer": {"name": "Աննա", "phone": "+37491000001"},
        },
    )

    assert response.status_code == 422
    assert "Card payment" in response.json()["detail"]


async def test_checkout_options_offer_only_what_the_viewer_may_use(new_client: ClientFactory) -> None:
    options = (await new_client().get("/api/v1/checkout/options")).json()

    assert options["payment_methods"] == ["cash_on_delivery"]
    assert Decimal(options["free_shipping_threshold"]) > 0


# --- Order created: audit trail and confirmation email -------------------------------


async def test_checkout_records_an_event_and_emails_the_customer(
    new_client: ClientFactory, db_session: AsyncSession
) -> None:
    client = new_client()
    await sign_up(client, "anna@example.com")
    email.outbox.clear()

    order = await place_order(client)

    events = (await db_session.scalars(select(OrderEvent))).all()
    assert [(e.kind, e.to_value) for e in events] == [("created", "pending")]
    [mail] = email.outbox
    assert mail.to == "anna@example.com"
    assert order["order_number"] in mail.subject
    assert "Պտուտակ × 2" in mail.text


# --- Customer cancellation -----------------------------------------------------------


async def test_customer_cancels_pending_order_and_stock_comes_back(
    new_client: ClientFactory, db_session: AsyncSession
) -> None:
    client = new_client()
    await sign_up(client, "anna@example.com")
    order = await place_order(client, qty=3)
    assert await stock(db_session, SCREW) == 2

    response = await client.post(f"/api/v1/orders/{order['order_number']}/cancel", json={"reason": "Սխալ"})

    assert response.status_code == 200, response.text
    assert response.json()["status"] == "cancelled"
    assert await stock(db_session, SCREW) == 5
    again = await client.post(f"/api/v1/orders/{order['order_number']}/cancel")
    assert again.status_code == 409
    assert await stock(db_session, SCREW) == 5, "a second cancel must not restock twice"


async def test_customer_cannot_cancel_someone_elses_order(new_client: ClientFactory) -> None:
    anna, mallory = new_client(), new_client()
    await sign_up(anna, "anna@example.com")
    await sign_up(mallory, "mallory@example.com")
    order = await place_order(anna)

    response = await mallory.post(f"/api/v1/orders/{order['order_number']}/cancel")

    assert response.status_code == 404


async def test_confirmed_order_cannot_be_cancelled_by_the_customer(
    new_client: ClientFactory, db_session: AsyncSession
) -> None:
    customer, staff = new_client(), new_client()
    await sign_up(customer, "anna@example.com")
    await make_admin(staff, db_session)
    order = await place_order(customer)
    await staff.post(f"/api/v1/admin/orders/{order['order_number']}/status", json={"status": "confirmed"})

    response = await customer.post(f"/api/v1/orders/{order['order_number']}/cancel")

    assert response.status_code == 409


# --- Staff API -----------------------------------------------------------------------


async def test_admin_routes_require_staff(new_client: ClientFactory) -> None:
    guest, customer = new_client(), new_client()
    await sign_up(customer, "anna@example.com")

    assert (await guest.get("/api/v1/admin/orders")).status_code == 401
    assert (await customer.get("/api/v1/admin/orders")).status_code == 403
    assert (
        await customer.put(f"/api/v1/admin/inventory/{SCREW}", json={"quantity_on_hand": 999})
    ).status_code == 403


async def test_staff_moves_order_through_its_lifecycle_with_audit_trail(
    new_client: ClientFactory, db_session: AsyncSession
) -> None:
    customer, staff = new_client(), new_client()
    await sign_up(customer, "anna@example.com")
    await make_admin(staff, db_session)
    number = (await place_order(customer))["order_number"]
    base = f"/api/v1/admin/orders/{number}"

    for step in ("confirmed", "shipped", "delivered"):
        response = await staff.post(f"{base}/status", json={"status": step, "note": f"to {step}"})
        assert response.status_code == 200, response.text
    paid = await staff.post(f"{base}/payment", json={"payment_status": "paid"})

    detail = paid.json()
    assert detail["status"] == "delivered"
    assert detail["payment_status"] == "paid"
    assert [(e["kind"], e["to_value"]) for e in detail["events"]] == [
        ("created", "pending"),
        ("status", "confirmed"),
        ("status", "shipped"),
        ("status", "delivered"),
        ("payment", "paid"),
    ]
    assert all(e["actor_user_id"] for e in detail["events"][1:]), "staff changes name their actor"
    assert any("առաքված" in m.subject for m in email.outbox)


async def test_invalid_transitions_are_refused(new_client: ClientFactory, db_session: AsyncSession) -> None:
    customer, staff = new_client(), new_client()
    await sign_up(customer, "anna@example.com")
    await make_admin(staff, db_session)
    base = f"/api/v1/admin/orders/{(await place_order(customer))['order_number']}"

    assert (await staff.post(f"{base}/status", json={"status": "delivered"})).status_code == 409
    assert (await staff.post(f"{base}/payment", json={"payment_status": "refunded"})).status_code == 409
    assert (
        await staff.post("/api/v1/admin/orders/SURO-9999999/status", json={"status": "confirmed"})
    ).status_code == 404


async def test_staff_cancel_restocks_and_refund_is_allowed_only_after_cancel(
    new_client: ClientFactory, db_session: AsyncSession
) -> None:
    customer, staff = new_client(), new_client()
    await sign_up(customer, "anna@example.com")
    await make_admin(staff, db_session)
    base = f"/api/v1/admin/orders/{(await place_order(customer, qty=4))['order_number']}"
    await staff.post(f"{base}/payment", json={"payment_status": "paid"})
    assert (await staff.post(f"{base}/payment", json={"payment_status": "refunded"})).status_code == 409

    await staff.post(f"{base}/status", json={"status": "cancelled"})
    refunded = await staff.post(f"{base}/payment", json={"payment_status": "refunded"})

    assert refunded.json()["payment_status"] == "refunded"
    assert await stock(db_session, SCREW) == 5


async def test_admin_order_search(new_client: ClientFactory, db_session: AsyncSession) -> None:
    customer, staff = new_client(), new_client()
    await sign_up(customer, "anna@example.com")
    await make_admin(staff, db_session)
    number = (await place_order(customer))["order_number"]

    by_email = (await staff.get("/api/v1/admin/orders", params={"q": "anna@"})).json()
    by_status = (await staff.get("/api/v1/admin/orders", params={"status": "shipped"})).json()
    wildcard = (await staff.get("/api/v1/admin/orders", params={"q": "%%"})).json()

    assert [o["order_number"] for o in by_email["items"]] == [number]
    assert by_status["total_items"] == 0
    assert wildcard["total_items"] == 0


async def test_company_approval_unlocks_invoice_payment(
    new_client: ClientFactory, db_session: AsyncSession
) -> None:
    company, staff = new_client(), new_client()
    profile = await sign_up(
        company,
        "b2b@build.am",
        account_type="company",
        first_name=None,
        last_name=None,
        company_name="Build LLC",
        tax_id="02345678",
        contact_person="Դավիթ",
    )
    await make_admin(staff, db_session)
    pending = (await staff.get("/api/v1/admin/users", params={"awaiting_approval": True})).json()
    assert [u["email"] for u in pending["items"]] == ["b2b@build.am"]

    approved = await staff.post(
        f"/api/v1/admin/users/{profile['id']}/approve-company",
        json={"credit_limit": "100000.00", "payment_terms_days": 30},
    )
    assert approved.status_code == 200, approved.text
    options = (await company.get("/api/v1/checkout/options")).json()
    order = await place_order(company, payment_method="b2b_invoice")

    assert "b2b_invoice" in options["payment_methods"]
    assert order["payment_status"] == "invoiced"


async def test_approving_an_individual_is_refused(
    new_client: ClientFactory, db_session: AsyncSession
) -> None:
    customer, staff = new_client(), new_client()
    profile = await sign_up(customer, "anna@example.com")
    await make_admin(staff, db_session)

    response = await staff.post(f"/api/v1/admin/users/{profile['id']}/approve-company", json={})

    assert response.status_code == 409


async def test_deactivation_signs_the_user_out_everywhere(
    new_client: ClientFactory, db_session: AsyncSession
) -> None:
    customer, staff = new_client(), new_client()
    profile = await sign_up(customer, "anna@example.com")
    await make_admin(staff, db_session)
    assert (await customer.get("/api/v1/auth/me")).status_code == 200

    await staff.post(f"/api/v1/admin/users/{profile['id']}/deactivate")

    assert (await customer.get("/api/v1/auth/me")).status_code == 401
    login = await new_client().post(
        "/api/v1/auth/login", json={"email": "anna@example.com", "password": PASSWORD}
    )
    assert login.status_code == 401


async def test_staff_cannot_deactivate_themselves(
    new_client: ClientFactory, db_session: AsyncSession
) -> None:
    staff = new_client()
    await make_admin(staff, db_session)
    me = (await staff.get("/api/v1/auth/me")).json()

    assert (await staff.post(f"/api/v1/admin/users/{me['id']}/deactivate")).status_code == 409


async def test_stock_update_and_low_stock_report(new_client: ClientFactory, db_session: AsyncSession) -> None:
    staff = new_client()
    await make_admin(staff, db_session)

    updated = await staff.put(
        f"/api/v1/admin/inventory/{SCREW}", json={"quantity_on_hand": 2, "reorder_point": 3}
    )
    low = (await staff.get("/api/v1/admin/inventory/low-stock")).json()
    negative = await staff.put(f"/api/v1/admin/inventory/{SCREW}", json={"quantity_on_hand": -1})

    assert updated.json()["quantity_on_hand"] == 2
    assert low[0]["sku"] == "00001", "emptiest first"
    assert low[0]["quantity_on_hand"] == 2
    assert negative.status_code == 422


# --- Password reset / change ---------------------------------------------------------


async def test_password_reset_flow(new_client: ClientFactory) -> None:
    signed_in = new_client()
    await sign_up(signed_in, "anna@example.com")
    email.outbox.clear()

    forgot = await new_client().post("/api/v1/auth/password/forgot", json={"email": "anna@example.com"})
    assert forgot.status_code == 202
    [mail] = email.outbox
    assert settings.STORE_PUBLIC_URL in mail.text
    token = token_from(mail)

    reset = await new_client().post(
        "/api/v1/auth/password/reset", json={"token": token, "password": NEW_PASSWORD}
    )
    assert reset.status_code == 204, reset.text
    assert (await signed_in.get("/api/v1/auth/me")).status_code == 401, "old sessions are revoked"
    login = await new_client().post(
        "/api/v1/auth/login", json={"email": "anna@example.com", "password": NEW_PASSWORD}
    )
    assert login.status_code == 200
    assert login.json()["email_verified"] is True
    reuse = await new_client().post(
        "/api/v1/auth/password/reset", json={"token": token, "password": NEW_PASSWORD}
    )
    assert reuse.status_code == 400


async def test_forgot_password_for_unknown_email_looks_the_same(new_client: ClientFactory) -> None:
    response = await new_client().post("/api/v1/auth/password/forgot", json={"email": "nobody@example.com"})

    assert response.status_code == 202
    assert response.content == b""
    assert not email.outbox


async def test_only_the_latest_reset_link_works(
    new_client: ClientFactory, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(tokens, "RESEND_INTERVAL", timedelta(0))
    client = new_client()
    await sign_up(client, "anna@example.com")
    for _ in range(2):
        await client.post("/api/v1/auth/password/forgot", json={"email": "anna@example.com"})
    first, second = (token_from(m) for m in list(email.outbox)[-2:])

    stale = await client.post("/api/v1/auth/password/reset", json={"token": first, "password": NEW_PASSWORD})
    fresh = await client.post("/api/v1/auth/password/reset", json={"token": second, "password": NEW_PASSWORD})

    assert stale.status_code == 400
    assert fresh.status_code == 204


async def test_reset_rejects_weak_password_and_garbage_token(new_client: ClientFactory) -> None:
    client = new_client()

    weak = await client.post("/api/v1/auth/password/reset", json={"token": "a" * 43, "password": "short"})
    garbage = await client.post(
        "/api/v1/auth/password/reset", json={"token": "a" * 43, "password": NEW_PASSWORD}
    )

    assert weak.status_code == 422
    assert garbage.status_code == 400


async def test_change_password_needs_current_and_signs_out_other_devices(new_client: ClientFactory) -> None:
    laptop, phone = new_client(), new_client()
    await sign_up(laptop, "anna@example.com")
    await phone.post("/api/v1/auth/login", json={"email": "anna@example.com", "password": PASSWORD})

    wrong = await laptop.post(
        "/api/v1/auth/password/change",
        json={"current_password": "Wrong-pass-1", "new_password": NEW_PASSWORD},
    )
    ok = await laptop.post(
        "/api/v1/auth/password/change", json={"current_password": PASSWORD, "new_password": NEW_PASSWORD}
    )

    assert wrong.status_code == 400
    assert ok.status_code == 200, ok.text
    assert (await laptop.get("/api/v1/auth/me")).status_code == 200, "this device keeps a fresh session"
    assert (await phone.get("/api/v1/auth/me")).status_code == 401


# --- Email verification --------------------------------------------------------------


async def test_registration_sends_a_verification_link(new_client: ClientFactory) -> None:
    client = new_client()
    profile = await sign_up(client, "anna@example.com")
    assert profile["email_verified"] is False
    [mail] = email.outbox

    verified = await client.post("/api/v1/auth/email/verify", json={"token": token_from(mail)})
    again = await client.post("/api/v1/auth/email/verify", json={"token": token_from(mail)})

    assert verified.status_code == 200
    assert verified.json()["email_verified"] is True
    assert (await client.get("/api/v1/auth/me")).json()["email_verified"] is True
    assert again.status_code == 400


async def test_resend_verification_requires_sign_in(
    new_client: ClientFactory, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(tokens, "RESEND_INTERVAL", timedelta(0))
    client = new_client()
    assert (await client.post("/api/v1/auth/email/verify/resend")).status_code == 401
    await sign_up(client, "anna@example.com")

    assert (await client.post("/api/v1/auth/email/verify/resend")).status_code == 202
    assert len(email.outbox) == 2


async def test_reset_emails_are_throttled_per_account_not_only_per_ip(new_client: ClientFactory) -> None:
    await sign_up(new_client(), "anna@example.com")
    email.outbox.clear()

    for _ in range(3):  # three different "IPs" (fresh clients); the limiter is reset per test
        response = await new_client().post("/api/v1/auth/password/forgot", json={"email": "anna@example.com"})
        assert response.status_code == 202

    assert len(email.outbox) == 1, "one email per minute per account, however many requests"
