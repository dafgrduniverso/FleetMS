"""
Outbound notifications, sent through Power Automate.

Fleet MS never talks to a mail server. It POSTs a JSON document to a Power
Automate flow ("When an HTTP request is received"), and the flow sends the
email from the account it already runs as. No mailbox credentials are
stored here, and nothing has to be opened up on the network beyond one
outbound HTTPS call.

    POWER_AUTOMATE_URL     the flow's HTTP POST URL
    POWER_AUTOMATE_KEY     optional shared secret (see _KEY_HEADER)
    POWER_AUTOMATE_TIMEOUT seconds to wait for the flow (default 15)
    APP_BASE_URL           public origin, used to build links in messages

With `POWER_AUTOMATE_URL` unset the payload is written to the server log
instead, so the whole workflow can be exercised before the flow exists.

The payload is the contract between this app and the flow — see
`build_payload` for its shape, and the README for how to bind it.
"""

import json
import os
import urllib.error
import urllib.request
from dataclasses import dataclass
from typing import Any, Optional

from dotenv import load_dotenv

load_dotenv()

DEFAULT_TIMEOUT_SECONDS = 15

#: Sent when POWER_AUTOMATE_KEY is set, for a flow that checks a shared
#: secret on top of the signature already baked into its URL.
_KEY_HEADER = "x-fleetms-key"


@dataclass
class NotificationResult:
    """The outcome of one send. Never an exception — callers log it instead."""
    ok: bool
    backend: str
    detail: str

    @property
    def delivered(self) -> bool:
        """True only when the flow accepted the request."""
        return self.ok and self.backend == "power-automate"


def is_configured() -> bool:
    return bool(os.getenv("POWER_AUTOMATE_URL"))


def app_base_url() -> str:
    """
    The public origin used to build links inside messages.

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


def build_payload(
    kind: str,
    to: str,
    subject: str,
    text_body: str,
    html_body: str,
    link: str,
    context: Optional[dict[str, Any]] = None,
) -> dict[str, Any]:
    """
    The JSON handed to the flow.

    `subject` and `html_body` are ready to drop straight into a "Send an
    email (V2)" action; `context` carries the same information field by
    field for flows that would rather compose the message themselves or
    branch on it.
    """
    return {
        "kind": kind,
        "to": to,
        "subject": subject,
        "html_body": html_body,
        "text_body": text_body,
        "link": link,
        "context": context or {},
    }


def send(payload: dict[str, Any]) -> NotificationResult:
    """
    POST one payload to the flow and report what happened.

    Failures are returned, not raised: an invitation that cannot be
    delivered must still leave the contract in a sane state with the
    problem recorded on its timeline.
    """
    url = os.getenv("POWER_AUTOMATE_URL")
    body = json.dumps(payload, ensure_ascii=False, default=str).encode("utf-8")

    if not url:
        print("\n" + "=" * 72)
        print("NOTIFICATION (console — set POWER_AUTOMATE_URL to send for real)")
        print(f"To:      {payload.get('to')}")
        print(f"Subject: {payload.get('subject')}")
        print(f"Link:    {payload.get('link')}")
        print("-" * 72)
        print(payload.get("text_body", ""))
        print("=" * 72 + "\n", flush=True)
        return NotificationResult(
            ok=True,
            backend="console",
            detail="Power Automate is not configured — the message was written to the server log.",
        )

    request = urllib.request.Request(url, data=body, method="POST")
    request.add_header("Content-Type", "application/json; charset=utf-8")
    key = os.getenv("POWER_AUTOMATE_KEY")
    if key:
        request.add_header(_KEY_HEADER, key)

    timeout = float(os.getenv("POWER_AUTOMATE_TIMEOUT") or DEFAULT_TIMEOUT_SECONDS)

    try:
        # urllib is used rather than a client library so the image stays
        # free of another dependency; it honours HTTPS_PROXY the same way.
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return NotificationResult(
                ok=True,
                backend="power-automate",
                detail=f"The flow accepted the request (HTTP {response.status}).",
            )

    except urllib.error.HTTPError as exc:
        # Power Automate puts the reason in the body; the status alone
        # rarely says which part of the flow rejected it.
        detail = exc.read(500).decode("utf-8", "replace").strip()
        return NotificationResult(
            ok=False,
            backend="power-automate",
            detail=f"The flow refused the request (HTTP {exc.code}). {detail}".strip(),
        )

    except Exception as exc:  # noqa: BLE001 — every failure is reported the same way
        return NotificationResult(
            ok=False,
            backend="power-automate",
            detail=f"Could not reach the flow: {type(exc).__name__}: {exc}",
        )
