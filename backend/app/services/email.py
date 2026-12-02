"""Outgoing email.

Backends (EMAIL_BACKEND):
- console: nothing is sent. Messages are kept in `outbox` (tests read it) and logged;
  outside production the body is logged too, so reset/verification links can be
  followed locally. In production only recipient and subject are logged: a body
  can carry a password-reset link, which must never reach log storage.
- smtp: stdlib smtplib in a worker thread (STARTTLS or implicit TLS, with timeout).

Mail is sent from FastAPI BackgroundTasks after the response, and `send_safely`
never raises: an SMTP outage must not turn a placed order into a 500.
"""

import asyncio
import logging
import smtplib
import ssl
from collections import deque
from dataclasses import dataclass
from email.message import EmailMessage
from email.utils import formatdate, make_msgid

from app.core.config import settings

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class Mail:
    to: str
    subject: str
    text: str


outbox: deque[Mail] = deque(maxlen=100)


def _build(mail: Mail) -> EmailMessage:
    message = EmailMessage()
    message["From"] = settings.EMAIL_FROM
    message["To"] = mail.to
    message["Subject"] = mail.subject
    message["Date"] = formatdate(localtime=False)
    message["Message-ID"] = make_msgid()
    message.set_content(mail.text)
    return message


def _smtp_send(mail: Mail) -> None:
    context = ssl.create_default_context()
    timeout = settings.SMTP_TIMEOUT_SECONDS
    smtp: smtplib.SMTP
    if settings.SMTP_SECURITY == "ssl":
        smtp = smtplib.SMTP_SSL(settings.SMTP_HOST, settings.SMTP_PORT, timeout=timeout, context=context)
    else:
        smtp = smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=timeout)
    with smtp:
        if settings.SMTP_SECURITY == "starttls":
            smtp.starttls(context=context)
        if settings.SMTP_USERNAME:
            smtp.login(settings.SMTP_USERNAME, settings.SMTP_PASSWORD.get_secret_value())
        smtp.send_message(_build(mail))


async def send(mail: Mail) -> None:
    if settings.EMAIL_BACKEND == "smtp":
        await asyncio.to_thread(_smtp_send, mail)
        logger.info("email sent", extra={"email_subject": mail.subject})
        return
    outbox.append(mail)
    if settings.is_production:
        logger.warning("email NOT sent (console backend)", extra={"email_subject": mail.subject})
    else:
        logger.info("email (console backend) to=%s subject=%s\n%s", mail.to, mail.subject, mail.text)


async def send_safely(mail: Mail) -> None:
    try:
        await send(mail)
    except Exception:
        logger.exception("email delivery failed", extra={"email_subject": mail.subject})
