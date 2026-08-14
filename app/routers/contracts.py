"""
Contract API — the end-to-end assignment of a car to a driver.

A contract is created as a DRAFT, then an invitation goes out to the
registered user it is for — handed to a Power Automate flow, which is
what actually sends the email. It carries the contract details and a
personal link where they choose their car. Their choice comes back for
approval, and approval is what finally puts the vehicle in use.

    DRAFT ─send──▶ AWAITING_SELECTION ─driver picks──▶ PENDING_APPROVAL
      ─approve──▶ ACTIVE ─close──▶ EXPIRED

Every step writes to the contract's timeline, and files (the signed PDF,
insurance, a handover checklist) can be attached at any point.
"""

import secrets
from datetime import date, datetime, timedelta
from pathlib import PurePath
from typing import Optional

from fastapi import (
    APIRouter, Depends, File, Form, HTTPException, Response, UploadFile, status
)
from sqlalchemy.orm import Session

from app import emails
from app.auth import get_current_user, require_roles
from app.database import get_db
from app.models import (
    CLOSED_CONTRACT_STATUSES,
    Contract,
    ContractAttachment,
    ContractEvent,
    ContractEventType,
    ContractStatus,
    Driver,
    Role,
    User,
    Vehicle,
    VehicleSource,
    VehicleStatus,
)
from app.notifier import NotificationResult, app_base_url, build_payload, send
from app.schemas import (
    CloseRequest,
    ContractAttachmentOut,
    ContractCreate,
    ContractDetailOut,
    ContractOfferOut,
    ContractOut,
    ContractUpdate,
    ContractVehicle,
    DeclineRequest,
    DecisionRequest,
    InvitationRequest,
    InvitationResult,
    OfferVehicleOut,
    VehicleSelectionRequest,
)

router = APIRouter(prefix="/api/contracts", tags=["contracts"])

# Choosing a vehicle from an emailed link needs no login, so those routes
# live on their own router. It is registered before the one above, since
# `/selection/{token}` would otherwise be read as a contract id.
public_router = APIRouter(prefix="/api/contracts/selection", tags=["contract selection"])

MANAGERS = (Role.ADMIN, Role.FLEET_MANAGER)

MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024

#: Paperwork a fleet actually files. Anything executable stays out.
ALLOWED_ATTACHMENT_SUFFIXES = {
    ".pdf", ".png", ".jpg", ".jpeg", ".webp", ".heic", ".gif",
    ".doc", ".docx", ".odt", ".rtf", ".txt",
    ".xls", ".xlsx", ".ods", ".csv",
    ".eml", ".msg", ".zip",
}


# ---------------------------------------------------------------------------
# Lookup and permission helpers
# ---------------------------------------------------------------------------

def _get_or_404(contract_id: int, db: Session) -> Contract:
    contract = db.query(Contract).filter(Contract.id == contract_id).first()
    if not contract:
        raise HTTPException(status_code=404, detail="Contract not found.")
    return contract


def _require_visible(contract: Contract, user: User) -> None:
    if user.role == Role.EMPLOYEE and contract.driver_id != user.id:
        raise HTTPException(status_code=403, detail="You cannot view this contract.")


def _validate_parties(vehicle_id: Optional[int], driver_id: int, db: Session) -> User:
    """Checks both ends of the contract exist, and hands back the driver."""
    if vehicle_id is not None and not db.query(Vehicle).filter(Vehicle.id == vehicle_id).first():
        raise HTTPException(status_code=404, detail="Vehicle not found.")
    driver = db.query(User).filter(User.id == driver_id).first()
    if not driver:
        raise HTTPException(status_code=404, detail="Driver not found.")
    if not driver.is_active:
        raise HTTPException(status_code=400, detail="That user account is deactivated.")
    return driver


def _log(
    db: Session,
    contract: Contract,
    event_type: ContractEventType,
    message: Optional[str] = None,
    actor: Optional[User] = None,
    actor_label: Optional[str] = None,
) -> None:
    """Append one line to the contract's timeline."""
    db.add(
        ContractEvent(
            contract=contract,
            event_type=event_type,
            message=message,
            actor_id=actor.id if actor else None,
            actor_label=actor_label or (actor.name if actor else None),
        )
    )


# ---------------------------------------------------------------------------
# Vehicle bookkeeping
# ---------------------------------------------------------------------------

def _hold_vehicle(contract: Contract, db: Session) -> None:
    """Mark the contract's vehicle as in use — called on activation only."""
    if not contract.vehicle_id:
        return
    vehicle = db.query(Vehicle).filter(Vehicle.id == contract.vehicle_id).first()
    if vehicle and vehicle.status == VehicleStatus.AVAILABLE:
        vehicle.status = VehicleStatus.IN_USE


def _release_vehicle(vehicle_id: Optional[int], db: Session, except_contract_id: Optional[int] = None) -> None:
    """
    Free a vehicle unless another live contract still holds it. Vehicles
    under maintenance or decommissioned are left exactly as they are.
    """
    if not vehicle_id:
        return

    vehicle = db.query(Vehicle).filter(Vehicle.id == vehicle_id).first()
    if not vehicle or vehicle.status != VehicleStatus.IN_USE:
        return

    query = db.query(Contract).filter(
        Contract.vehicle_id == vehicle_id,
        Contract.status == ContractStatus.ACTIVE,
    )
    if except_contract_id is not None:
        query = query.filter(Contract.id != except_contract_id)

    if not query.first():
        vehicle.status = VehicleStatus.AVAILABLE


def _selectable_vehicles(contract: Contract, db: Session) -> list[Vehicle]:
    """
    What the driver may choose from: the manager's shortlist if there is
    one, otherwise everything currently available. The car already picked
    stays on the list so it can be shown as the current choice.
    """
    if contract.offered_vehicles:
        candidates = list(contract.offered_vehicles)
    else:
        candidates = (
            db.query(Vehicle)
            .filter(Vehicle.status == VehicleStatus.AVAILABLE)
            .order_by(Vehicle.brand, Vehicle.model)
            .all()
        )

    vehicles = [v for v in candidates if v.status == VehicleStatus.AVAILABLE]
    if contract.vehicle and contract.vehicle.id not in {v.id for v in vehicles}:
        vehicles.append(contract.vehicle)
    return vehicles


def normalise_plate(plate: str) -> str:
    return plate.upper().strip()


def resolve_vehicle(named: ContractVehicle, db: Session, source: VehicleSource) -> Vehicle:
    """
    Turn the car named on a contract into a profile.

    An existing plate wins — the same car appears on contract after
    contract, and each one may know a little more about it, so blanks are
    filled in rather than overwritten. A plate we have never seen becomes
    a new profile.
    """
    plate = normalise_plate(named.plate)
    vehicle = db.query(Vehicle).filter(Vehicle.plate == plate).first()

    if vehicle is None:
        vehicle = Vehicle(
            plate=plate,
            brand=named.brand.strip(),
            model=named.model.strip(),
            vin=(named.vin or None),
            year=named.year,
            color=named.color,
            fuel_type=named.fuel_type,
            source=source,
        )
        db.add(vehicle)
        db.flush()  # so the contract can reference it in the same commit
        return vehicle

    for field in ("vin", "year", "color", "fuel_type"):
        if getattr(vehicle, field) is None and getattr(named, field) is not None:
            setattr(vehicle, field, getattr(named, field))

    return vehicle


def _apply_offer(contract: Contract, vehicle_ids: list[int], db: Session) -> None:
    unique_ids = list(dict.fromkeys(vehicle_ids))
    if not unique_ids:
        contract.offered_vehicles = []
        return

    vehicles = db.query(Vehicle).filter(Vehicle.id.in_(unique_ids)).all()
    if len(vehicles) != len(unique_ids):
        raise HTTPException(status_code=404, detail="One of the offered vehicles does not exist.")
    contract.offered_vehicles = vehicles


# ---------------------------------------------------------------------------
# Invitation links and notifications
# ---------------------------------------------------------------------------

def _new_token() -> str:
    return secrets.token_urlsafe(32)


def _selection_link(token: str) -> str:
    return f"{app_base_url()}/contracts/select/{token}"


def _contract_link(contract_id: int) -> str:
    return f"{app_base_url()}/contracts/{contract_id}"


def _clear_token(contract: Contract) -> None:
    contract.selection_token = None
    contract.selection_token_expires_at = None


def _dispatch(
    db: Session,
    contract: Contract,
    kind: str,
    message: emails.Message,
    to: str,
    link: str,
) -> NotificationResult:
    """
    Hand one message to the Power Automate flow, recording it on the
    timeline if the flow could not be reached.
    """
    result = send(
        build_payload(
            kind=kind,
            to=to,
            subject=message.subject,
            text_body=message.text,
            html_body=message.html,
            link=link,
            context=message.context,
        )
    )
    if not result.ok:
        _log(
            db,
            contract,
            ContractEventType.INVITATION_FAILED,
            f"Could not notify {to}: {result.detail}",
        )
    return result


# ---------------------------------------------------------------------------
# Reading contracts
# ---------------------------------------------------------------------------

@router.get("", response_model=list[ContractOut])
def list_contracts(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    query = db.query(Contract)
    if current_user.role not in MANAGERS and current_user.role != Role.FINANCE:
        query = query.filter(Contract.driver_id == current_user.id)
    return query.order_by(Contract.created_at.desc(), Contract.id.desc()).all()


@router.get("/{contract_id}", response_model=ContractDetailOut)
def get_contract(
    contract_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    contract = _get_or_404(contract_id, db)
    _require_visible(contract, current_user)
    return contract


@router.get("/{contract_id}/options", response_model=list[OfferVehicleOut])
def list_selectable_vehicles(
    contract_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """The vehicles this contract's driver may choose from, while signed in."""
    contract = _get_or_404(contract_id, db)
    _require_visible(contract, current_user)
    return _selectable_vehicles(contract, db)


# ---------------------------------------------------------------------------
# Creating and editing
# ---------------------------------------------------------------------------

@router.post("", response_model=ContractDetailOut, status_code=status.HTTP_201_CREATED)
def create_contract(
    payload: ContractCreate,
    current_user: User = Depends(require_roles(*MANAGERS)),
    db: Session = Depends(get_db),
):
    driver = _validate_parties(payload.vehicle_id, payload.driver_id, db)

    if payload.end_date and payload.end_date < payload.start_date:
        raise HTTPException(status_code=400, detail="End date cannot be before the start date.")

    fields = payload.model_dump(exclude={"offered_vehicle_ids", "vehicle"})
    if payload.vehicle:
        fields["vehicle_id"] = resolve_vehicle(payload.vehicle, db, VehicleSource.CONTRACT).id

    driver_profile = db.query(Driver).filter(Driver.user_id == payload.driver_id).first()

    contract = Contract(
        **fields,
        status=ContractStatus.DRAFT,
        driver_profile_id=driver_profile.id if driver_profile else None,
        created_by_id=current_user.id,
    )
    db.add(contract)
    _apply_offer(contract, payload.offered_vehicle_ids, db)
    _log(
        db,
        contract,
        ContractEventType.CREATED,
        f"Contract drafted for {driver.name}.",
        actor=current_user,
    )

    db.commit()
    db.refresh(contract)
    return contract


@router.put("/{contract_id}", response_model=ContractDetailOut)
def update_contract(
    contract_id: int,
    payload: ContractUpdate,
    current_user: User = Depends(require_roles(*MANAGERS)),
    db: Session = Depends(get_db),
):
    contract = _get_or_404(contract_id, db)
    _validate_parties(payload.vehicle_id, payload.driver_id, db)

    if payload.end_date and payload.end_date < payload.start_date:
        raise HTTPException(status_code=400, detail="End date cannot be before the start date.")

    previous_vehicle_id = contract.vehicle_id

    fields = payload.model_dump(exclude={"offered_vehicle_ids", "vehicle"})
    if payload.vehicle:
        fields["vehicle_id"] = resolve_vehicle(payload.vehicle, db, VehicleSource.CONTRACT).id

    for field, value in fields.items():
        setattr(contract, field, value)
    _apply_offer(contract, payload.offered_vehicle_ids, db)

    driver_profile = db.query(Driver).filter(Driver.user_id == payload.driver_id).first()
    contract.driver_profile_id = driver_profile.id if driver_profile else None

    # Swapping the car on a live contract hands the old one back.
    if previous_vehicle_id != contract.vehicle_id:
        _release_vehicle(previous_vehicle_id, db, except_contract_id=contract.id)
        if contract.status == ContractStatus.ACTIVE:
            _hold_vehicle(contract, db)

    _log(db, contract, ContractEventType.UPDATED, "Contract details edited.", actor=current_user)

    db.commit()
    db.refresh(contract)
    return contract


@router.delete("/{contract_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_contract(
    contract_id: int,
    current_user: User = Depends(require_roles(Role.ADMIN)),
    db: Session = Depends(get_db),
):
    contract = _get_or_404(contract_id, db)
    _release_vehicle(contract.vehicle_id, db, except_contract_id=contract.id)
    db.delete(contract)
    db.commit()


# ---------------------------------------------------------------------------
# Step 1 — send the invitation that starts the process
# ---------------------------------------------------------------------------

@router.post("/{contract_id}/invitation", response_model=InvitationResult)
def send_invitation(
    contract_id: int,
    payload: InvitationRequest,
    current_user: User = Depends(require_roles(*MANAGERS)),
    db: Session = Depends(get_db),
):
    """
    Emails the contract's driver and moves it to AWAITING_SELECTION.

    Resending is allowed and mints a fresh link — the previous one stops
    working, so a forwarded email cannot be used later.
    """
    contract = _get_or_404(contract_id, db)

    if contract.status not in (ContractStatus.DRAFT, ContractStatus.AWAITING_SELECTION):
        raise HTTPException(
            status_code=400,
            detail=f"An invitation cannot be sent while the contract is {contract.status.value.lower().replace('_', ' ')}.",
        )

    if payload.selection_deadline:
        contract.selection_deadline = payload.selection_deadline

    contract.selection_token = _new_token()
    contract.selection_token_expires_at = datetime.utcnow() + timedelta(days=payload.expires_in_days)
    contract.status = ContractStatus.AWAITING_SELECTION
    contract.invitation_sent_at = datetime.utcnow()
    contract.invitation_email = contract.driver.email

    link = _selection_link(contract.selection_token)
    message = emails.build_invitation(
        contract=contract,
        vehicles=_selectable_vehicles(contract, db),
        link=link,
        sender=current_user,
        message=payload.message,
    )
    result = send(
        build_payload(
            kind="contract_invitation",
            to=contract.driver.email,
            subject=message.subject,
            text_body=message.text,
            html_body=message.html,
            link=link,
            context=message.context,
        )
    )

    if result.ok:
        note = f"Invitation sent to {contract.driver.email}."
        if result.backend == "console":
            note += " (Power Automate is not configured — the message went to the server log.)"
        _log(db, contract, ContractEventType.INVITATION_SENT, note, actor=current_user)
    else:
        _log(
            db,
            contract,
            ContractEventType.INVITATION_FAILED,
            f"The flow could not send to {contract.driver.email}: {result.detail}",
            actor=current_user,
        )

    db.commit()
    db.refresh(contract)

    return InvitationResult(
        contract=ContractDetailOut.model_validate(contract),
        email_delivered=result.delivered,
        email_detail=result.detail,
        selection_link=link,
    )


# ---------------------------------------------------------------------------
# Step 2 — the driver picks a car (signed in, or from the emailed link)
# ---------------------------------------------------------------------------

def _record_selection(
    contract: Contract,
    vehicle_id: int,
    comment: Optional[str],
    db: Session,
    actor: Optional[User],
    actor_label: str,
) -> None:
    """Shared by the signed-in route and the public token route."""
    if contract.status != ContractStatus.AWAITING_SELECTION:
        raise HTTPException(
            status_code=400,
            detail="This contract is not waiting for a vehicle to be chosen.",
        )

    if contract.selection_deadline and contract.selection_deadline < date.today():
        raise HTTPException(
            status_code=400,
            detail="The deadline for choosing a vehicle has passed. Please contact the fleet team.",
        )

    allowed = {vehicle.id for vehicle in _selectable_vehicles(contract, db)}
    if vehicle_id not in allowed:
        raise HTTPException(
            status_code=400,
            detail="That vehicle is not available for this contract.",
        )

    vehicle = db.query(Vehicle).filter(Vehicle.id == vehicle_id).first()
    contract.vehicle_id = vehicle_id
    contract.selected_at = datetime.utcnow()
    # A fresh choice clears whatever a manager decided about the last one.
    contract.status = ContractStatus.PENDING_APPROVAL
    contract.decided_at = None
    contract.decided_by_id = None
    contract.decision_comment = None

    _log(
        db,
        contract,
        ContractEventType.VEHICLE_SELECTED,
        f"Chose {vehicle.brand} {vehicle.model} ({vehicle.plate})."
        + (f" Comment: {comment}" if comment else ""),
        actor=actor,
        actor_label=actor_label,
    )


@router.post("/{contract_id}/selection", response_model=ContractDetailOut)
def select_vehicle(
    contract_id: int,
    payload: VehicleSelectionRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Choose the vehicle while signed in — the driver, or a manager on their behalf."""
    contract = _get_or_404(contract_id, db)
    if current_user.role not in MANAGERS and contract.driver_id != current_user.id:
        raise HTTPException(status_code=403, detail="This contract is not yours to answer.")

    _record_selection(
        contract, payload.vehicle_id, payload.comment, db,
        actor=current_user, actor_label=current_user.name,
    )

    if contract.created_by and contract.created_by.id != current_user.id:
        _dispatch(
            db,
            contract,
            kind="contract_vehicle_selected",
            message=emails.build_selection_notice(
                contract, _contract_link(contract.id), declined=False, comment=payload.comment
            ),
            to=contract.created_by.email,
            link=_contract_link(contract.id),
        )

    db.commit()
    db.refresh(contract)
    return contract


# ---------------------------------------------------------------------------
# Step 3 — a manager approves or rejects the choice
# ---------------------------------------------------------------------------

@router.post("/{contract_id}/decision", response_model=ContractDetailOut)
def decide(
    contract_id: int,
    payload: DecisionRequest,
    current_user: User = Depends(require_roles(*MANAGERS)),
    db: Session = Depends(get_db),
):
    """
    Approving activates the contract and puts the car in use. Rejecting
    sends it back to the driver, who can choose again with the same link.
    """
    contract = _get_or_404(contract_id, db)

    # A manager who assigned the car themselves can approve straight from
    # the draft, skipping the email round trip entirely.
    approvable = (ContractStatus.PENDING_APPROVAL, ContractStatus.DRAFT)
    if contract.status not in approvable:
        raise HTTPException(status_code=400, detail="There is no pending choice to decide on.")
    if not contract.vehicle_id:
        raise HTTPException(status_code=400, detail="No vehicle has been chosen yet.")

    contract.decided_at = datetime.utcnow()
    contract.decided_by_id = current_user.id
    contract.decision_comment = payload.comment

    if payload.approve:
        vehicle = db.query(Vehicle).filter(Vehicle.id == contract.vehicle_id).first()
        if vehicle and vehicle.status not in (VehicleStatus.AVAILABLE, VehicleStatus.IN_USE):
            raise HTTPException(
                status_code=400,
                detail=f"That vehicle is {vehicle.status.value.lower()} and cannot be assigned.",
            )
        contract.status = ContractStatus.ACTIVE
        _clear_token(contract)
        _hold_vehicle(contract, db)
        _log(
            db, contract, ContractEventType.APPROVED,
            "Approved — the contract is active." + (f" {payload.comment}" if payload.comment else ""),
            actor=current_user,
        )
    else:
        contract.status = ContractStatus.AWAITING_SELECTION
        rejected_vehicle_id, contract.vehicle_id = contract.vehicle_id, None
        contract.selected_at = None
        _release_vehicle(rejected_vehicle_id, db, except_contract_id=contract.id)
        _log(
            db, contract, ContractEventType.REJECTED,
            "Choice rejected — the driver has been asked to pick again."
            + (f" {payload.comment}" if payload.comment else ""),
            actor=current_user,
        )

    _dispatch(
        db,
        contract,
        kind="contract_decision",
        message=emails.build_decision_notice(
            contract, _contract_link(contract.id), approved=payload.approve
        ),
        to=contract.driver.email,
        link=_contract_link(contract.id),
    )

    db.commit()
    db.refresh(contract)
    return contract


# ---------------------------------------------------------------------------
# Ending a contract
# ---------------------------------------------------------------------------

@router.post("/{contract_id}/cancel", response_model=ContractDetailOut)
def cancel_contract(
    contract_id: int,
    payload: CloseRequest,
    current_user: User = Depends(require_roles(*MANAGERS)),
    db: Session = Depends(get_db),
):
    contract = _get_or_404(contract_id, db)
    if contract.status in CLOSED_CONTRACT_STATUSES:
        raise HTTPException(status_code=400, detail="This contract is already closed.")

    contract.status = ContractStatus.CANCELLED
    contract.closed_at = datetime.utcnow()
    _clear_token(contract)
    _release_vehicle(contract.vehicle_id, db, except_contract_id=contract.id)
    _log(
        db, contract, ContractEventType.CANCELLED,
        payload.reason or "Contract cancelled.", actor=current_user,
    )

    db.commit()
    db.refresh(contract)
    return contract


@router.post("/{contract_id}/close", response_model=ContractDetailOut)
def close_contract(
    contract_id: int,
    payload: CloseRequest,
    current_user: User = Depends(require_roles(*MANAGERS)),
    db: Session = Depends(get_db),
):
    """Ends an active contract and hands the vehicle back to the fleet."""
    contract = _get_or_404(contract_id, db)
    if contract.status != ContractStatus.ACTIVE:
        raise HTTPException(status_code=400, detail="Only an active contract can be closed.")

    contract.status = ContractStatus.EXPIRED
    contract.closed_at = datetime.utcnow()
    contract.end_date = payload.end_date or contract.end_date or date.today()
    _release_vehicle(contract.vehicle_id, db, except_contract_id=contract.id)
    _log(
        db, contract, ContractEventType.COMPLETED,
        payload.reason or "Contract closed and vehicle returned.", actor=current_user,
    )

    db.commit()
    db.refresh(contract)
    return contract


# ---------------------------------------------------------------------------
# Attachments
# ---------------------------------------------------------------------------

def _safe_filename(raw: Optional[str]) -> str:
    """Strip any directory part a browser may include and cap the length."""
    name = PurePath(raw or "").name.strip() or "attachment"
    return name[:255]


def _may_edit_attachments(contract: Contract, user: User) -> bool:
    return user.role in MANAGERS or contract.driver_id == user.id


@router.post(
    "/{contract_id}/attachments",
    response_model=ContractAttachmentOut,
    status_code=status.HTTP_201_CREATED,
)
async def upload_attachment(
    contract_id: int,
    file: UploadFile = File(...),
    description: Optional[str] = Form(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    contract = _get_or_404(contract_id, db)
    if not _may_edit_attachments(contract, current_user):
        raise HTTPException(status_code=403, detail="You cannot add files to this contract.")

    filename = _safe_filename(file.filename)
    suffix = PurePath(filename).suffix.lower()
    if suffix not in ALLOWED_ATTACHMENT_SUFFIXES:
        allowed = ", ".join(sorted(ALLOWED_ATTACHMENT_SUFFIXES))
        raise HTTPException(status_code=400, detail=f"That file type is not accepted. Allowed: {allowed}")

    if file.size is not None and file.size > MAX_ATTACHMENT_BYTES:
        raise HTTPException(status_code=413, detail="Files must be 10 MB or smaller.")

    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail="That file is empty.")
    if len(data) > MAX_ATTACHMENT_BYTES:
        raise HTTPException(status_code=413, detail="Files must be 10 MB or smaller.")

    attachment = ContractAttachment(
        contract_id=contract.id,
        filename=filename,
        content_type=file.content_type or "application/octet-stream",
        size_bytes=len(data),
        description=(description or None),
        data=data,
        uploaded_by_id=current_user.id,
    )
    db.add(attachment)
    _log(db, contract, ContractEventType.ATTACHMENT_ADDED, f"Attached {filename}.", actor=current_user)

    db.commit()
    db.refresh(attachment)
    return attachment


@router.get("/{contract_id}/attachments/{attachment_id}")
def download_attachment(
    contract_id: int,
    attachment_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    contract = _get_or_404(contract_id, db)
    _require_visible(contract, current_user)

    attachment = (
        db.query(ContractAttachment)
        .filter(
            ContractAttachment.id == attachment_id,
            ContractAttachment.contract_id == contract.id,
        )
        .first()
    )
    if not attachment:
        raise HTTPException(status_code=404, detail="Attachment not found.")

    # Always served as a download: an uploaded file must never be rendered
    # as a page on this origin, whatever its declared type says.
    ascii_name = attachment.filename.encode("ascii", "ignore").decode() or "attachment"
    return Response(
        content=attachment.data,
        media_type=attachment.content_type,
        headers={
            "Content-Disposition": f'attachment; filename="{ascii_name}"',
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.delete("/{contract_id}/attachments/{attachment_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_attachment(
    contract_id: int,
    attachment_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    contract = _get_or_404(contract_id, db)
    attachment = (
        db.query(ContractAttachment)
        .filter(
            ContractAttachment.id == attachment_id,
            ContractAttachment.contract_id == contract.id,
        )
        .first()
    )
    if not attachment:
        raise HTTPException(status_code=404, detail="Attachment not found.")

    is_uploader = attachment.uploaded_by_id == current_user.id
    if current_user.role not in MANAGERS and not is_uploader:
        raise HTTPException(status_code=403, detail="You cannot remove this file.")

    filename = attachment.filename
    db.delete(attachment)
    _log(db, contract, ContractEventType.ATTACHMENT_REMOVED, f"Removed {filename}.", actor=current_user)
    db.commit()


# ---------------------------------------------------------------------------
# The public offer — reached from the emailed link, no login required
# ---------------------------------------------------------------------------

def _contract_for_token(token: str, db: Session) -> Contract:
    contract = db.query(Contract).filter(Contract.selection_token == token).first()
    if not contract:
        raise HTTPException(status_code=404, detail="This link is no longer valid.")

    if contract.selection_token_expires_at and contract.selection_token_expires_at < datetime.utcnow():
        raise HTTPException(
            status_code=410,
            detail="This link has expired. Ask the fleet team to send a new one.",
        )

    if contract.status != ContractStatus.AWAITING_SELECTION:
        raise HTTPException(
            status_code=409,
            detail="This request has already been answered.",
        )

    return contract


def _offer_payload(contract: Contract, db: Session) -> ContractOfferOut:
    return ContractOfferOut(
        contract_id=contract.id,
        title=contract.title,
        status=contract.status,
        driver_name=contract.driver.name,
        requested_by=contract.created_by.name if contract.created_by else None,
        start_date=contract.start_date,
        end_date=contract.end_date,
        selection_deadline=contract.selection_deadline,
        notes=contract.notes,
        vehicles=_selectable_vehicles(contract, db),
        selected_vehicle_id=contract.vehicle_id,
    )


@public_router.get("/{token}", response_model=ContractOfferOut)
def view_offer(token: str, db: Session = Depends(get_db)):
    contract = _contract_for_token(token, db)

    # Record the first open only — a refresh is not news.
    already_seen = any(
        event.event_type == ContractEventType.OFFER_VIEWED for event in contract.events
    )
    if not already_seen:
        _log(
            db, contract, ContractEventType.OFFER_VIEWED,
            "Opened the vehicle selection link.",
            actor_label=contract.driver.name,
        )
        db.commit()
        db.refresh(contract)

    return _offer_payload(contract, db)


@public_router.post("/{token}", response_model=ContractOfferOut)
def choose_from_offer(
    token: str,
    payload: VehicleSelectionRequest,
    db: Session = Depends(get_db),
):
    contract = _contract_for_token(token, db)
    _record_selection(
        contract, payload.vehicle_id, payload.comment, db,
        actor=None, actor_label=contract.driver.name,
    )

    if contract.created_by:
        _dispatch(
            db,
            contract,
            kind="contract_vehicle_selected",
            message=emails.build_selection_notice(
                contract, _contract_link(contract.id), declined=False, comment=payload.comment
            ),
            to=contract.created_by.email,
            link=_contract_link(contract.id),
        )

    db.commit()
    db.refresh(contract)
    return _offer_payload(contract, db)


@public_router.post("/{token}/decline", response_model=ContractOfferOut)
def decline_offer(token: str, payload: DeclineRequest, db: Session = Depends(get_db)):
    contract = _contract_for_token(token, db)

    contract.status = ContractStatus.DECLINED
    contract.closed_at = datetime.utcnow()
    contract.decision_comment = payload.reason
    _clear_token(contract)
    _log(
        db, contract, ContractEventType.DECLINED,
        payload.reason or "Declined the vehicle offer.",
        actor_label=contract.driver.name,
    )

    if contract.created_by:
        _dispatch(
            db,
            contract,
            kind="contract_declined",
            message=emails.build_selection_notice(
                contract, _contract_link(contract.id), declined=True, comment=payload.reason
            ),
            to=contract.created_by.email,
            link=_contract_link(contract.id),
        )

    db.commit()
    db.refresh(contract)
    return _offer_payload(contract, db)
