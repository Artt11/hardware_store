"""Customer-facing email texts (Armenian first, as the storefront). Plain text only:
customer-supplied values (names, addresses) are never rendered as HTML."""

from decimal import Decimal
from urllib.parse import quote

from app.core.config import settings
from app.models import Order
from app.services.email import Mail

STATUS_TEXT = {
    "pending": "ընդունված է",
    "confirmed": "հաստատված է",
    "shipped": "ուղարկված է",
    "delivered": "առաքված է",
    "cancelled": "չեղարկված է",
}
PAYMENT_TEXT = {
    "card": "քարտով",
    "cash_on_delivery": "կանխիկ՝ ստանալիս",
    "b2b_invoice": "հաշիվ-ապրանքագրով",
}


def _amd(value: Decimal) -> str:
    return f"{value:,.0f} ֏".replace(",", " ")


def _link(path: str, token: str) -> str:
    return f"{settings.STORE_PUBLIC_URL.rstrip('/')}{path}?token={quote(token)}"


def order_placed(order: Order, lines: list[tuple[str, int, Decimal]]) -> Mail:
    items = "\n".join(f"  • {name} × {qty} — {_amd(total)}" for name, qty, total in lines)
    delivery = "Առաքում" if order.delivery_method == "express" else "Խանութից վերցնել"
    text = (
        f"Բարև, {order.customer_name}։\n\n"
        f"Ձեր պատվերը № {order.order_number} ընդունված է։\n\n"
        f"{items}\n\n"
        f"Առաքում՝ {_amd(order.shipping_amount)}\n"
        f"Ընդամենը՝ {_amd(order.total_amount)}\n"
        f"Վճարում՝ {PAYMENT_TEXT.get(order.payment_method, order.payment_method)}\n"
        f"Ստացում՝ {delivery}\n\n"
        "Մենք կկապվենք Ձեզ հետ պատվերը հաստատելու համար։\n"
    )
    return Mail(to=order.customer_email, subject=f"Պատվեր № {order.order_number} ընդունված է", text=text)


def order_status_changed(order: Order) -> Mail:
    state = STATUS_TEXT.get(order.status, order.status)
    text = f"Բարև, {order.customer_name}։\n\nՁեր պատվերը № {order.order_number} {state}։\n"
    if order.status == "cancelled":
        text += "Եթե վճարումն արդեն կատարվել է, գումարը կվերադարձվի։\n"
    return Mail(to=order.customer_email, subject=f"Պատվեր № {order.order_number}՝ {state}", text=text)


def password_reset(email: str, token: str) -> Mail:
    minutes = settings.PASSWORD_RESET_TOKEN_MINUTES
    text = (
        "Ստացել ենք գաղտնաբառի վերականգնման հայտ։\n\n"
        f"Նոր գաղտնաբառ սահմանելու համար բացեք հղումը ({minutes} րոպեի ընթացքում).\n"
        f"{_link('/reset-password', token)}\n\n"
        "Եթե հայտը Դուք չեք ուղարկել, պարզապես անտեսեք այս նամակը։\n"
    )
    return Mail(to=email, subject="Գաղտնաբառի վերականգնում", text=text)


def password_changed(email: str) -> Mail:
    text = (
        "Ձեր հաշվի գաղտնաբառը փոխվել է, և բոլոր սարքերից դուրս եք եկել։\n"
        "Եթե դա Դուք չեք արել, անմիջապես վերականգնեք գաղտնաբառը և կապվեք մեզ հետ։\n"
    )
    return Mail(to=email, subject="Գաղտնաբառը փոխվել է", text=text)


def verify_email(email: str, token: str) -> Mail:
    text = (
        "Շնորհակալություն գրանցվելու համար։\n\n"
        f"Հաստատեք Ձեր էլ. հասցեն՝ բացելով հղումը.\n{_link('/verify-email', token)}\n"
    )
    return Mail(to=email, subject="Հաստատեք Ձեր էլ. հասցեն", text=text)
