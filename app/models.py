"""
Database models — every table in the system is defined here.
SQLAlchemy maps these Python classes to actual database tables.
"""

import enum
from datetime import datetime

from sqlalchemy import (
    Boolean, Column, Date, DateTime, Enum, Float,
    ForeignKey, Integer, LargeBinary, String, Table, Text
)
from sqlalchemy.orm import declarative_base, relationship

Base = declarative_base()


# ---------------------------------------------------------------------------
# Enumerations (controlled vocabularies)
# ---------------------------------------------------------------------------

class Role(str, enum.Enum):
    ADMIN = "ADMIN"
    FLEET_MANAGER = "FLEET_MANAGER"
    EMPLOYEE = "EMPLOYEE"
    FINANCE = "FINANCE"


class VehicleStatus(str, enum.Enum):
    AVAILABLE = "AVAILABLE"
    IN_USE = "IN_USE"
    MAINTENANCE = "MAINTENANCE"
    DECOMMISSIONED = "DECOMMISSIONED"


class FuelType(str, enum.Enum):
    PETROL = "PETROL"
    DIESEL = "DIESEL"
    ELECTRIC = "ELECTRIC"
    HYBRID = "HYBRID"


class MaintenanceType(str, enum.Enum):
    SCHEDULED = "SCHEDULED"
    REPAIR = "REPAIR"
    INSPECTION = "INSPECTION"
    TIRE = "TIRE"
    OTHER = "OTHER"


class ContractStatus(str, enum.Enum):
    """
    The stages a contract moves through, in order.

        DRAFT ──send invitation──▶ AWAITING_SELECTION ──driver picks a car──▶
        PENDING_APPROVAL ──manager approves──▶ ACTIVE ──closed──▶ EXPIRED

    A rejected selection returns the contract to AWAITING_SELECTION; the
    driver may DECLINE the offer outright, and a manager may CANCEL from
    any stage before the contract ends.
    """
    DRAFT = "DRAFT"
    AWAITING_SELECTION = "AWAITING_SELECTION"
    PENDING_APPROVAL = "PENDING_APPROVAL"
    ACTIVE = "ACTIVE"
    EXPIRED = "EXPIRED"
    DECLINED = "DECLINED"
    CANCELLED = "CANCELLED"


#: Stages where the contract is finished and no longer holds a vehicle.
CLOSED_CONTRACT_STATUSES = (
    ContractStatus.EXPIRED,
    ContractStatus.DECLINED,
    ContractStatus.CANCELLED,
)


class ContractEventType(str, enum.Enum):
    """Every entry that can appear on a contract's timeline."""
    CREATED = "CREATED"
    UPDATED = "UPDATED"
    INVITATION_SENT = "INVITATION_SENT"
    INVITATION_FAILED = "INVITATION_FAILED"
    OFFER_VIEWED = "OFFER_VIEWED"
    VEHICLE_SELECTED = "VEHICLE_SELECTED"
    APPROVED = "APPROVED"
    REJECTED = "REJECTED"
    DECLINED = "DECLINED"
    CANCELLED = "CANCELLED"
    COMPLETED = "COMPLETED"
    ATTACHMENT_ADDED = "ATTACHMENT_ADDED"
    ATTACHMENT_REMOVED = "ATTACHMENT_REMOVED"
    NOTE = "NOTE"


# ---------------------------------------------------------------------------
# Tables
# ---------------------------------------------------------------------------

class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(100), nullable=False)
    email = Column(String(150), unique=True, nullable=False, index=True)
    hashed_password = Column(String(200), nullable=False)
    role = Column(Enum(Role), nullable=False, default=Role.EMPLOYEE)
    is_active = Column(Boolean, default=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    # An employee may have a driver profile
    driver_profile = relationship("Driver", back_populates="user", uselist=False)
    # Contracts where this user is the assigned driver
    contracts = relationship("Contract", foreign_keys="Contract.driver_id", back_populates="driver")
    # Contracts this user created
    contracts_created = relationship("Contract", foreign_keys="Contract.created_by_id", back_populates="created_by")


class Driver(Base):
    """Extended profile for users who drive company vehicles."""
    __tablename__ = "drivers"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), unique=True, nullable=False)
    license_number = Column(String(50), unique=True, nullable=False)
    license_expiry = Column(Date, nullable=False)
    notes = Column(Text, nullable=True)

    user = relationship("User", back_populates="driver_profile")
    contracts = relationship("Contract", back_populates="driver_profile")


class VehicleSource(str, enum.Enum):
    """Where a vehicle profile came from."""
    CONTRACT = "CONTRACT"    # named on a contract form
    DOCUMENT = "DOCUMENT"    # read out of an uploaded contract PDF
    MANUAL = "MANUAL"        # created by hand, before profiles were derived


class Vehicle(Base):
    """
    A car's profile.

    Profiles are not maintained by hand: one appears the first time a
    contract names a plate the system has not seen, whether that plate was
    typed into the contract form or read out of the contract PDF. The
    fields a contract does not state stay empty rather than being guessed.
    """
    __tablename__ = "vehicles"

    id = Column(Integer, primary_key=True, index=True)
    plate = Column(String(20), unique=True, nullable=False, index=True)
    brand = Column(String(50), nullable=False)
    model = Column(String(50), nullable=False)
    vin = Column(String(32), nullable=True, index=True)
    year = Column(Integer, nullable=True)
    color = Column(String(30), nullable=True)
    fuel_type = Column(Enum(FuelType), nullable=True)
    status = Column(Enum(VehicleStatus), nullable=False, default=VehicleStatus.AVAILABLE)
    current_km = Column(Integer, default=0)
    notes = Column(Text, nullable=True)
    source = Column(Enum(VehicleSource), nullable=False, default=VehicleSource.CONTRACT)
    created_at = Column(DateTime, default=datetime.utcnow)

    maintenance_records = relationship("MaintenanceRecord", back_populates="vehicle")
    contracts = relationship("Contract", back_populates="vehicle")


class MaintenanceRecord(Base):
    __tablename__ = "maintenance_records"

    id = Column(Integer, primary_key=True, index=True)
    vehicle_id = Column(Integer, ForeignKey("vehicles.id"), nullable=False)
    maintenance_type = Column(Enum(MaintenanceType), nullable=False)
    date = Column(Date, nullable=False)
    cost = Column(Float, nullable=True)
    km_at_service = Column(Integer, nullable=True)
    next_service_km = Column(Integer, nullable=True)
    description = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    vehicle = relationship("Vehicle", back_populates="maintenance_records")


#: The shortlist of vehicles a driver may choose from. When a contract has
#: no rows here, every AVAILABLE vehicle is on offer.
contract_offered_vehicles = Table(
    "contract_offered_vehicles",
    Base.metadata,
    Column("contract_id", Integer, ForeignKey("contracts.id", ondelete="CASCADE"), primary_key=True),
    Column("vehicle_id", Integer, ForeignKey("vehicles.id", ondelete="CASCADE"), primary_key=True),
)


class Contract(Base):
    __tablename__ = "contracts"

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String(120), nullable=True)
    # Empty until the driver picks a car — a contract starts life without one.
    vehicle_id = Column(Integer, ForeignKey("vehicles.id"), nullable=True)
    driver_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    driver_profile_id = Column(Integer, ForeignKey("drivers.id"), nullable=True)
    start_date = Column(Date, nullable=False)
    end_date = Column(Date, nullable=True)
    status = Column(Enum(ContractStatus), nullable=False, default=ContractStatus.DRAFT)
    notes = Column(Text, nullable=True)
    created_by_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow)

    # --- Selection invitation -------------------------------------------
    # The token is the secret in the emailed link. It is cleared once the
    # offer is settled, so an old email can never reopen a closed contract.
    selection_token = Column(String(64), unique=True, index=True, nullable=True)
    selection_token_expires_at = Column(DateTime, nullable=True)
    selection_deadline = Column(Date, nullable=True)
    invitation_sent_at = Column(DateTime, nullable=True)
    invitation_email = Column(String(150), nullable=True)
    selected_at = Column(DateTime, nullable=True)

    # --- Manager decision ------------------------------------------------
    decided_at = Column(DateTime, nullable=True)
    decided_by_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    decision_comment = Column(Text, nullable=True)
    closed_at = Column(DateTime, nullable=True)

    vehicle = relationship("Vehicle", back_populates="contracts")
    driver = relationship("User", foreign_keys=[driver_id], back_populates="contracts")
    driver_profile = relationship("Driver", back_populates="contracts")
    created_by = relationship("User", foreign_keys=[created_by_id], back_populates="contracts_created")
    decided_by = relationship("User", foreign_keys=[decided_by_id])
    offered_vehicles = relationship("Vehicle", secondary=contract_offered_vehicles)
    attachments = relationship(
        "ContractAttachment",
        back_populates="contract",
        cascade="all, delete-orphan",
        order_by="ContractAttachment.uploaded_at",
    )
    events = relationship(
        "ContractEvent",
        back_populates="contract",
        cascade="all, delete-orphan",
        order_by="ContractEvent.created_at",
    )


class ContractAttachment(Base):
    """
    A file filed against a contract — the signed PDF, an insurance
    certificate, a handover checklist.

    The bytes live in the database rather than on disk: the container
    filesystem is replaced on every deploy, and a contract that loses its
    paperwork is worse than useless.
    """
    __tablename__ = "contract_attachments"

    id = Column(Integer, primary_key=True, index=True)
    contract_id = Column(Integer, ForeignKey("contracts.id"), nullable=False, index=True)
    filename = Column(String(255), nullable=False)
    content_type = Column(String(100), nullable=False)
    size_bytes = Column(Integer, nullable=False)
    description = Column(String(255), nullable=True)
    data = Column(LargeBinary, nullable=False)
    uploaded_by_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    uploaded_at = Column(DateTime, default=datetime.utcnow)

    contract = relationship("Contract", back_populates="attachments")
    uploaded_by = relationship("User", foreign_keys=[uploaded_by_id])


class ContractEvent(Base):
    """
    One line of a contract's history. Together these form the end-to-end
    audit trail: who started it, when the email went out, which car was
    picked, who approved it and when it closed.
    """
    __tablename__ = "contract_events"

    id = Column(Integer, primary_key=True, index=True)
    contract_id = Column(Integer, ForeignKey("contracts.id"), nullable=False, index=True)
    event_type = Column(Enum(ContractEventType), nullable=False)
    message = Column(Text, nullable=True)
    # Null when the actor is the driver following an emailed link — they
    # are not signed in, so the contract's driver is the implied author.
    actor_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    actor_label = Column(String(150), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    contract = relationship("Contract", back_populates="events")
    actor = relationship("User", foreign_keys=[actor_id])
