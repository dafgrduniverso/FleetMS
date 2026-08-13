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
    ContractStatus,
    FuelType,
    MaintenanceType,
    Role,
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

class VehicleBase(BaseModel):
    plate: str = Field(min_length=1)
    brand: str = Field(min_length=1)
    model: str = Field(min_length=1)
    year: int = Field(ge=1900, le=2100)
    color: Optional[str] = None
    fuel_type: FuelType
    current_km: int = Field(default=0, ge=0)
    notes: Optional[str] = None


class VehicleCreate(VehicleBase):
    pass


class VehicleUpdate(VehicleBase):
    status: VehicleStatus


class VehicleOut(_Out):
    id: int
    plate: str
    brand: str
    model: str
    year: int
    color: Optional[str]
    fuel_type: FuelType
    status: VehicleStatus
    current_km: int
    notes: Optional[str]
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
    vehicle_id: int
    driver_id: int
    start_date: date
    end_date: Optional[date] = None
    notes: Optional[str] = None


class ContractUpdate(ContractCreate):
    status: ContractStatus


class ContractOut(_Out):
    id: int
    vehicle_id: int
    driver_id: int
    start_date: date
    end_date: Optional[date]
    status: ContractStatus
    notes: Optional[str]
    created_at: datetime
    vehicle: Optional[VehicleOut] = None
    driver: Optional[UserOut] = None
    created_by: Optional[UserOut] = None


# ---------------------------------------------------------------------------
# Dashboard
# ---------------------------------------------------------------------------

class DashboardStats(BaseModel):
    total_vehicles: int
    available: int
    in_use: int
    in_maintenance: int
    active_contracts: int
    recent_maintenance: list[MaintenanceOut]
