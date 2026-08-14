"""
Pydantic schemas — the shapes the JSON API accepts and returns.

Request schemas end in `Create`/`Update`, response schemas in `Out`.
Response schemas set `from_attributes=True` so they can be built
straight from SQLAlchemy model instances.
"""

import re
from datetime import date, datetime
from typing import Annotated, Optional

from pydantic import AfterValidator, BaseModel, ConfigDict, Field

from app.models import (
    ContractEventType,
    ContractStatus,
    FuelType,
    MaintenanceType,
    Role,
    VehicleSource,
    VehicleStatus,
)


class _Out(BaseModel):
    model_config = ConfigDict(from_attributes=True)


_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _valid_email(value: str) -> str:
    """
    Deliberately permissive: fleets run on internal domains like
    `admin@fleet.local`, which strict RFC validators reject as reserved.
    """
    cleaned = value.strip()
    if not _EMAIL_RE.match(cleaned):
        raise ValueError("Enter a valid email address.")
    return cleaned


Email = Annotated[str, AfterValidator(_valid_email)]


# ---------------------------------------------------------------------------
# Auth
# ---------------------------------------------------------------------------

class LoginRequest(BaseModel):
    email: str
    password: str


class UserOut(_Out):
    id: int
    name: str
    email: str
    role: Role
    is_active: bool
    created_at: datetime


class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: str = Field(min_length=8)


# ---------------------------------------------------------------------------
# Users
# ---------------------------------------------------------------------------

class UserCreate(BaseModel):
    name: str = Field(min_length=1)
    email: Email
    password: str = Field(min_length=8)
    role: Role


class UserUpdate(BaseModel):
    name: str = Field(min_length=1)
    email: Email
    role: Role
    is_active: bool


# ---------------------------------------------------------------------------
# Vehicles
# ---------------------------------------------------------------------------

class VehicleUpdate(BaseModel):
    """
    Profiles are created from contracts, never by hand — only correcting
    an existing one goes through the API.
    """
    plate: str = Field(min_length=1)
    brand: str = Field(min_length=1)
    model: str = Field(min_length=1)
    vin: Optional[str] = Field(default=None, max_length=32)
    year: Optional[int] = Field(default=None, ge=1900, le=2100)
    color: Optional[str] = None
    fuel_type: Optional[FuelType] = None
    current_km: int = Field(default=0, ge=0)
    notes: Optional[str] = None
    status: VehicleStatus


class ContractVehicle(BaseModel):
    """
    The car named on a contract. Matched to an existing profile by plate;
    when the plate is new, a profile is created from these fields.
    """
    plate: str = Field(min_length=1, max_length=20)
    brand: str = Field(min_length=1, max_length=50)
    model: str = Field(min_length=1, max_length=50)
    vin: Optional[str] = Field(default=None, max_length=32)
    year: Optional[int] = Field(default=None, ge=1900, le=2100)
    color: Optional[str] = Field(default=None, max_length=30)
    fuel_type: Optional[FuelType] = None


class VehicleOut(_Out):
    id: int
    plate: str
    brand: str
    model: str
    vin: Optional[str]
    year: Optional[int]
    color: Optional[str]
    fuel_type: Optional[FuelType]
    status: VehicleStatus
    current_km: int
    notes: Optional[str]
    source: VehicleSource
    created_at: datetime


# ---------------------------------------------------------------------------
# Drivers
# ---------------------------------------------------------------------------

class DriverCreate(BaseModel):
    user_id: int
    license_number: str = Field(min_length=1)
    license_expiry: date
    notes: Optional[str] = None


class DriverUpdate(BaseModel):
    license_number: str = Field(min_length=1)
    license_expiry: date
    notes: Optional[str] = None


class DriverOut(_Out):
    id: int
    user_id: int
    license_number: str
    license_expiry: date
    notes: Optional[str]
    user: UserOut


# ---------------------------------------------------------------------------
# Maintenance
# ---------------------------------------------------------------------------

class MaintenanceBase(BaseModel):
    vehicle_id: int
    maintenance_type: MaintenanceType
    date: date
    cost: Optional[float] = Field(default=None, ge=0)
    km_at_service: Optional[int] = Field(default=None, ge=0)
    next_service_km: Optional[int] = Field(default=None, ge=0)
    description: Optional[str] = None


class MaintenanceCreate(MaintenanceBase):
    pass


class MaintenanceUpdate(MaintenanceBase):
    pass


class MaintenanceOut(_Out):
    id: int
    vehicle_id: int
    maintenance_type: MaintenanceType
    date: date
    cost: Optional[float]
    km_at_service: Optional[int]
    next_service_km: Optional[int]
    description: Optional[str]
    created_at: datetime
    vehicle: Optional[VehicleOut] = None


# ---------------------------------------------------------------------------
# Contracts
# ---------------------------------------------------------------------------

class ContractCreate(BaseModel):
    driver_id: int
    start_date: date
    title: Optional[str] = Field(default=None, max_length=120)
    #: Left empty when the driver is the one who picks the car.
    vehicle_id: Optional[int] = None
    #: The car named on the contract itself — typed in or read from the
    #: PDF. Creates the profile when its plate is one we have not seen.
    vehicle: Optional[ContractVehicle] = None
    end_date: Optional[date] = None
    selection_deadline: Optional[date] = None
    notes: Optional[str] = None
    #: Restricts the driver's choice. Empty means "any available vehicle".
    offered_vehicle_ids: list[int] = Field(default_factory=list)


class ContractUpdate(ContractCreate):
    """
    The same editable fields as on create — status is never set directly,
    it only moves through the workflow endpoints below.
    """


class ContractAttachmentOut(_Out):
    id: int
    filename: str
    content_type: str
    size_bytes: int
    description: Optional[str]
    uploaded_at: datetime
    uploaded_by: Optional[UserOut] = None


class ContractEventOut(_Out):
    id: int
    event_type: ContractEventType
    message: Optional[str]
    actor_label: Optional[str]
    created_at: datetime
    actor: Optional[UserOut] = None


class ContractOut(_Out):
    id: int
    title: Optional[str]
    vehicle_id: Optional[int]
    driver_id: int
    start_date: date
    end_date: Optional[date]
    status: ContractStatus
    notes: Optional[str]
    selection_deadline: Optional[date]
    invitation_sent_at: Optional[datetime]
    invitation_email: Optional[str]
    selected_at: Optional[datetime]
    decided_at: Optional[datetime]
    decision_comment: Optional[str]
    closed_at: Optional[datetime]
    created_at: datetime
    vehicle: Optional[VehicleOut] = None
    driver: Optional[UserOut] = None
    created_by: Optional[UserOut] = None
    decided_by: Optional[UserOut] = None


class ContractDetailOut(ContractOut):
    """The single-contract view: the whole paper trail in one response."""
    offered_vehicles: list[VehicleOut] = []
    attachments: list[ContractAttachmentOut] = []
    events: list[ContractEventOut] = []


# --- Workflow requests ------------------------------------------------------

class InvitationRequest(BaseModel):
    """Sends the email that asks the driver to choose a vehicle."""
    message: Optional[str] = Field(default=None, max_length=2000)
    selection_deadline: Optional[date] = None
    expires_in_days: int = Field(default=14, ge=1, le=180)


class InvitationResult(BaseModel):
    contract: ContractDetailOut
    email_delivered: bool
    email_detail: str
    #: Returned so a manager can pass the link on by hand when no flow is set.
    selection_link: str


class VehicleSelectionRequest(BaseModel):
    vehicle_id: int
    comment: Optional[str] = Field(default=None, max_length=1000)


class DeclineRequest(BaseModel):
    reason: Optional[str] = Field(default=None, max_length=1000)


class DecisionRequest(BaseModel):
    approve: bool
    comment: Optional[str] = Field(default=None, max_length=1000)


class CloseRequest(BaseModel):
    reason: Optional[str] = Field(default=None, max_length=1000)
    end_date: Optional[date] = None


# --- The offer as the driver sees it (no login) -----------------------------

class OfferVehicleOut(_Out):
    """Only what someone choosing a car needs — no internal fleet notes."""
    id: int
    plate: str
    brand: str
    model: str
    year: Optional[int]
    color: Optional[str]
    fuel_type: Optional[FuelType]
    current_km: int


class ContractOfferOut(BaseModel):
    contract_id: int
    title: Optional[str]
    status: ContractStatus
    driver_name: str
    requested_by: Optional[str]
    start_date: date
    end_date: Optional[date]
    selection_deadline: Optional[date]
    notes: Optional[str]
    vehicles: list[OfferVehicleOut]
    selected_vehicle_id: Optional[int]


# ---------------------------------------------------------------------------
# Reading a contract PDF
# ---------------------------------------------------------------------------

class DocumentScanOut(BaseModel):
    """
    What a contract PDF turned out to say. Every field is optional — this
    is a suggestion to confirm, not a record.
    """
    text_found: bool
    pages: int
    plate: Optional[str] = None
    vin: Optional[str] = None
    brand: Optional[str] = None
    model: Optional[str] = None
    year: Optional[int] = None
    fuel_type: Optional[FuelType] = None
    start_date: Optional[date] = None
    end_date: Optional[date] = None
    found: list[str] = []
    #: Plain-language summary for the person who uploaded the file.
    message: str


# ---------------------------------------------------------------------------
# Dashboard
# ---------------------------------------------------------------------------

class DashboardStats(BaseModel):
    total_vehicles: int
    available: int
    in_use: int
    in_maintenance: int
    active_contracts: int
    awaiting_selection: int
    pending_approval: int
    recent_maintenance: list[MaintenanceOut]
