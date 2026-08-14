"""
Outgoing email.

Configuration comes from the environment. With no `SMTP_HOST` set the
mailer falls back to printing the message to the console, so the whole
contract workflow can be exercised locally without a mail server — the
selection link is right there in the terminal.

    SMTP_HOST       smtp.gmail.com
    SMTP_PORT       587
    SMTP_USER       fleet@example.com
    SMTP_PASSWORD   app-password
    SMTP_TLS        starttls | ssl | none      (default: starttls)
    MAIL_FROM       fleet@example.com          (defaults to SMTP_USER)
    MAIL_FROM_NAME  Fleet MS
    APP_BASE_URL    https://fleet.example.com  (used to build links)
"""

import os
import smtplib
import ssl
from dataclasses import dataclass
from email.message import EmailMessage
from email.utils import formataddr

from dotenv import load_dotenv

load_dotenv()

SMTP_TIMEOUT_SECONDS = 15


@dataclass
class MailResult:
    """The outcome of one send. Never an exception — callers log it instead."""
    ok: bool
    backend: str
    detail: str

    @property
    def delivered(self) -> bool:
        """True only when a real mail server accepted the message."""
        return self.ok and self.backend == "smtp"


def is_configured() -> bool:
    return bool(os.getenv("SMTP_HOST"))


def app_base_url() -> str:
    """
    The public origin used to build links inside emails.

    Railway exposes the deployed domain, so a normal deployment needs no
    extra configuration; locally we point at the Vite dev server.
    """
    explicit = os.getenv("APP_BASE_URL")
    if explicit:
        return explicit.rstrip("/")

    railway_domain = os.getenv("RAILWAY_PUBLIC_DOMAIN")
    if railway_domain:
        return f"https://{railway_domain}"

    return "http://localhost:5173"


def _sender() -> str:
    address = os.getenv("MAIL_FROM") or os.getenv("SMTP_USER") or "fleet-ms@localhost"
    name = os.getenv("MAIL_FROM_NAME", "Fleet MS")
    return formataddr((name, address))


def send_mail(to: str, subject: str, text_body: str, html_body: str | None = None) -> MailResult:
    """
    Send one message and report what happened.

    Delivery problems are returned, not raised: a contract invitation that
    fails to send must still leave the contract in a sane state with the
    failure recorded on its timeline.
    """
    message = EmailMessage()
    message["Subject"] = subject
    message["From"] = _sender()
    message["To"] = to
    message.set_content(text_body)
    if html_body:
        message.add_alternative(html_body, subtype="html")

    if not is_configured():
        print("\n" + "=" * 72)
        print("EMAIL (console backend — set SMTP_HOST to send for real)")
        print(f"To:      {to}")
        print(f"Subject: {subject}")
        print("-" * 72)
        print(text_body)
        print("=" * 72 + "\n", flush=True)
        return MailResult(
            ok=True,
            backend="console",
            detail="SMTP is not configured — the message was written to the server log.",
        )

    host = os.getenv("SMTP_HOST", "")
    mode = os.getenv("SMTP_TLS", "starttls").lower()
    port = int(os.getenv("SMTP_PORT") or (465 if mode == "ssl" else 587))
    user = os.getenv("SMTP_USER")
    password = os.getenv("SMTP_PASSWORD")

    try:
        if mode == "ssl":
            server = smtplib.SMTP_SSL(
                host, port, timeout=SMTP_TIMEOUT_SECONDS, context=ssl.create_default_context()
            )
        else:
            server = smtplib.SMTP(host, port, timeout=SMTP_TIMEOUT_SECONDS)

        with server:
            if mode == "starttls":
                server.starttls(context=ssl.create_default_context())
            if user and password:
                server.login(user, password)
            server.send_message(message)

        return MailResult(ok=True, backend="smtp", detail=f"Sent to {to}.")

    except Exception as exc:  # noqa: BLE001 — every failure mode is reported the same way
        return MailResult(ok=False, backend="smtp", detail=f"{type(exc).__name__}: {exc}")
