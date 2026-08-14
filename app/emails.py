"""
The messages the contract workflow sends.

Each builder returns a `Message`: a ready-to-send subject and body for a
flow that just forwards them, plus a `context` dict carrying the same
information field by field for a flow that would rather compose the mail
itself. Everything from the database is HTML-escaped before it reaches a
template — contract titles and notes are free text typed by users.
"""

from dataclasses import dataclass, field
from html import escape
from typing import Any, Iterable, Optional

from app.models import Contract, User, Vehicle


@dataclass
class Message:
    subject: str
    text: str
    html: str
    context: dict[str, Any] = field(default_factory=dict)


def _iso(value) -> Optional[str]:
    return value.isoformat() if value else None


def _vehicle_context(vehicle: Optional[Vehicle]) -> Optional[dict[str, Any]]:
    if not vehicle:
        return None
    return {
        "id": vehicle.id,
        "plate": vehicle.plate,
        "brand": vehicle.brand,
        "model": vehicle.model,
        "year": vehicle.year,
        "colour": vehicle.color,
        "fuel_type": vehicle.fuel_type.value if vehicle.fuel_type else None,
    }


def _date(value) -> str:
    return value.strftime("%d %b %Y") if value else "—"


def _vehicle_line(vehicle: Vehicle) -> str:
    """One vehicle as a single plain-text line, skipping what isn't known."""
    name = f"{vehicle.brand} {vehicle.model}"
    if vehicle.year:
        name += f" ({vehicle.year})"
    bits = [name, vehicle.plate]
    if vehicle.color:
        bits.append(vehicle.color)
    if vehicle.fuel_type:
        bits.append(vehicle.fuel_type.value.title())
    return " · ".join(bits)


def _shell(title: str, body: str) -> str:
    """
    A plain, table-free HTML body. Mail clients strip most styling, so
    this leans on inline styles and stays readable when they are gone.
    """
    return f"""\
<!doctype html>
<html>
  <body style="margin:0;padding:24px;background:#f5f5f5;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#18181b;">
    <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e4e4e7;border-radius:10px;padding:28px;">
      <p style="margin:0 0 4px;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#71717a;">Fleet MS</p>
      <h1 style="margin:0 0 20px;font-size:20px;line-height:1.3;">{title}</h1>
      {body}
      <p style="margin:28px 0 0;padding-top:16px;border-top:1px solid #e4e4e7;font-size:12px;color:#71717a;">
        This message was sent by the Fleet MS contract workflow.
      </p>
    </div>
  </body>
</html>"""


def _details_html(rows: list[tuple[str, str]]) -> str:
    cells = "".join(
        f'<tr>'
        f'<td style="padding:4px 12px 4px 0;font-size:13px;color:#71717a;white-space:nowrap;">{escape(label)}</td>'
        f'<td style="padding:4px 0;font-size:13px;">{escape(value)}</td>'
        f'</tr>'
        for label, value in rows
    )
    return f'<table style="border-collapse:collapse;margin:0 0 20px;">{cells}</table>'


def _button_html(href: str, label: str) -> str:
    return (
        f'<p style="margin:0 0 20px;">'
        f'<a href="{escape(href, quote=True)}" '
        f'style="display:inline-block;background:#18181b;color:#fafafa;text-decoration:none;'
        f'padding:11px 20px;border-radius:8px;font-size:14px;font-weight:600;">{escape(label)}</a>'
        f"</p>"
    )


# ---------------------------------------------------------------------------
# 1. The invitation that starts the process
# ---------------------------------------------------------------------------

def build_invitation(
    contract: Contract,
    vehicles: Iterable[Vehicle],
    link: str,
    sender: User,
    message: Optional[str] = None,
) -> Message:
    """The email that asks a registered user to choose their vehicle."""
    vehicles = list(vehicles)
    label = contract.title or f"Contract #{contract.id}"

    rows = [
        ("Reference", f"#{contract.id}"),
        ("Starts", _date(contract.start_date)),
        ("Ends", _date(contract.end_date) if contract.end_date else "Open-ended"),
        ("Requested by", f"{sender.name} ({sender.email})"),
    ]
    if contract.selection_deadline:
        rows.append(("Reply by", _date(contract.selection_deadline)))
    if contract.notes:
        rows.append(("Notes", contract.notes))

    subject = f"Choose your vehicle — {label}"

    # --- plain text ---
    text_lines = [
        f"Hello {contract.driver.name},",
        "",
        f"A vehicle contract has been prepared for you: {label}.",
        "Please choose the car you would like assigned to it.",
        "",
    ]
    text_lines += [f"{key}: {value}" for key, value in rows]
    if message:
        text_lines += ["", f"Message from {sender.name}:", message]

    text_lines += ["", "Vehicles available to you:"]
    if vehicles:
        text_lines += [f"  - {_vehicle_line(vehicle)}" for vehicle in vehicles]
    else:
        text_lines.append("  (none right now — the fleet team will be in touch)")

    text_lines += [
        "",
        "Pick your vehicle here:",
        link,
        "",
        "The link is personal to you. Please don't forward it.",
    ]

    # --- html ---
    if vehicles:
        vehicle_items = "".join(
            f'<li style="margin:0 0 6px;font-size:14px;">{escape(_vehicle_line(vehicle))}</li>'
            for vehicle in vehicles
        )
        vehicle_html = (
            '<p style="margin:0 0 8px;font-size:14px;font-weight:600;">Vehicles available to you</p>'
            f'<ul style="margin:0 0 20px;padding-left:20px;color:#3f3f46;">{vehicle_items}</ul>'
        )
    else:
        vehicle_html = (
            '<p style="margin:0 0 20px;font-size:14px;color:#71717a;">'
            "No vehicles are free at this moment — the fleet team will be in touch.</p>"
        )

    message_html = (
        f'<p style="margin:0 0 20px;padding:12px 14px;background:#f4f4f5;border-radius:8px;'
        f'font-size:14px;white-space:pre-line;">{escape(message)}</p>'
        if message
        else ""
    )

    html = _shell(
        f"Choose your vehicle for {escape(label)}",
        f'<p style="margin:0 0 20px;font-size:14px;">Hello {escape(contract.driver.name)}, a vehicle '
        f"contract has been prepared for you. Pick the car you would like assigned to it.</p>"
        + _details_html(rows)
        + message_html
        + vehicle_html
        + _button_html(link, "Choose my vehicle")
        + '<p style="margin:0;font-size:12px;color:#71717a;">'
        "This link is personal to you — please don't forward it.</p>",
    )

    return Message(
        subject=subject,
        text="\n".join(text_lines),
        html=html,
        context={
            "contract_id": contract.id,
            "title": label,
            "driver_name": contract.driver.name,
            "driver_email": contract.driver.email,
            "start_date": _iso(contract.start_date),
            "end_date": _iso(contract.end_date),
            "selection_deadline": _iso(contract.selection_deadline),
            "notes": contract.notes,
            "requested_by": sender.name,
            "requested_by_email": sender.email,
            "message": message,
            "vehicles": [_vehicle_context(vehicle) for vehicle in vehicles],
        },
    )


# ---------------------------------------------------------------------------
# 2. Follow-ups
# ---------------------------------------------------------------------------

def build_selection_notice(
    contract: Contract,
    link: str,
    declined: bool,
    comment: Optional[str] = None,
) -> Message:
    """Tells the manager who started the contract what the driver did."""
    label = contract.title or f"Contract #{contract.id}"
    who = contract.driver.name

    if declined:
        subject = f"{who} declined — {label}"
        headline = f"{who} declined the vehicle offer"
        body_line = "No vehicle has been assigned. The contract is marked declined."
    else:
        vehicle = contract.vehicle
        picked = _vehicle_line(vehicle) if vehicle else "a vehicle"
        subject = f"{who} chose a vehicle — {label}"
        headline = f"{who} chose {picked}"
        body_line = "The contract is waiting for your approval before it becomes active."

    rows = [("Reference", f"#{contract.id}"), ("Driver", f"{who} ({contract.driver.email})")]
    if comment:
        rows.append(("Comment", comment))

    text = "\n".join(
        [headline, "", body_line, ""]
        + [f"{key}: {value}" for key, value in rows]
        + ["", "Open the contract:", link]
    )

    html = _shell(
        escape(headline),
        f'<p style="margin:0 0 20px;font-size:14px;">{escape(body_line)}</p>'
        + _details_html(rows)
        + _button_html(link, "Open the contract"),
    )

    return Message(
        subject=subject,
        text=text,
        html=html,
        context={
            "contract_id": contract.id,
            "title": label,
            "driver_name": who,
            "driver_email": contract.driver.email,
            "declined": declined,
            "comment": comment,
            "vehicle": _vehicle_context(contract.vehicle),
        },
    )


def build_decision_notice(contract: Contract, link: str, approved: bool) -> Message:
    """Tells the driver whether their choice was approved."""
    label = contract.title or f"Contract #{contract.id}"
    vehicle = contract.vehicle
    picked = _vehicle_line(vehicle) if vehicle else "—"

    if approved:
        subject = f"Approved — {label}"
        headline = "Your vehicle contract is active"
        body_line = f"{picked} is now assigned to you."
        button = "View the contract"
    else:
        subject = f"Please choose again — {label}"
        headline = "Your vehicle choice was not approved"
        body_line = "Please open the contract and choose a different vehicle."
        button = "Choose another vehicle"

    rows = [
        ("Reference", f"#{contract.id}"),
        ("Starts", _date(contract.start_date)),
        ("Ends", _date(contract.end_date) if contract.end_date else "Open-ended"),
    ]
    if approved:
        rows.insert(1, ("Vehicle", picked))
    if contract.decision_comment:
        rows.append(("Comment", contract.decision_comment))

    text = "\n".join(
        [f"Hello {contract.driver.name},", "", headline + ".", body_line, ""]
        + [f"{key}: {value}" for key, value in rows]
        + ["", link]
    )

    html = _shell(
        escape(headline),
        f'<p style="margin:0 0 20px;font-size:14px;">Hello {escape(contract.driver.name)}, '
        f"{escape(body_line)}</p>" + _details_html(rows) + _button_html(link, button),
    )

    return Message(
        subject=subject,
        text=text,
        html=html,
        context={
            "contract_id": contract.id,
            "title": label,
            "driver_name": contract.driver.name,
            "driver_email": contract.driver.email,
            "approved": approved,
            "comment": contract.decision_comment,
            "start_date": _iso(contract.start_date),
            "end_date": _iso(contract.end_date),
            "vehicle": _vehicle_context(contract.vehicle),
        },
    )
