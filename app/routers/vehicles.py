"""
Vehicle API.

Admin and Fleet Manager manage the fleet; Finance has read access;
Employees only ever see the vehicle assigned to them by an active contract.
"""

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.auth import get_current_user, require_roles
from app.database import get_db
from app.models import (
    Contract, ContractStatus, Role, User, Vehicle, contract_offered_vehicles
)
from app.schemas import VehicleCreate, VehicleOut, VehicleUpdate

router = APIRouter(prefix="/api/vehicles", tags=["vehicles"])

MANAGERS = (Role.ADMIN, Role.FLEET_MANAGER)


def _get_or_404(vehicle_id: int, db: Session) -> Vehicle:
    vehicle = db.query(Vehicle).filter(Vehicle.id == vehicle_id).first()
    if not vehicle:
        raise HTTPException(status_code=404, detail="Vehicle not found.")
    return vehicle


@router.get("", response_model=list[VehicleOut])
def list_vehicles(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if current_user.role in MANAGERS or current_user.role == Role.FINANCE:
        return db.query(Vehicle).order_by(Vehicle.brand, Vehicle.model).all()

    contracts = (
        db.query(Contract)
        .filter(
            Contract.driver_id == current_user.id,
            Contract.status == ContractStatus.ACTIVE,
        )
        .all()
    )
    # A contract only holds a vehicle once its choice has been approved.
    return [contract.vehicle for contract in contracts if contract.vehicle]


@router.get("/{vehicle_id}", response_model=VehicleOut)
def get_vehicle(
    vehicle_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return _get_or_404(vehicle_id, db)


@router.post("", response_model=VehicleOut, status_code=status.HTTP_201_CREATED)
def create_vehicle(
    payload: VehicleCreate,
    current_user: User = Depends(require_roles(*MANAGERS)),
    db: Session = Depends(get_db),
):
    plate = payload.plate.upper().strip()
    if db.query(Vehicle).filter(Vehicle.plate == plate).first():
        raise HTTPException(status_code=400, detail="A vehicle with that plate already exists.")

    vehicle = Vehicle(**{**payload.model_dump(), "plate": plate})
    db.add(vehicle)
    db.commit()
    db.refresh(vehicle)
    return vehicle


@router.put("/{vehicle_id}", response_model=VehicleOut)
def update_vehicle(
    vehicle_id: int,
    payload: VehicleUpdate,
    current_user: User = Depends(require_roles(*MANAGERS)),
    db: Session = Depends(get_db),
):
    vehicle = _get_or_404(vehicle_id, db)
    plate = payload.plate.upper().strip()

    clash = db.query(Vehicle).filter(Vehicle.plate == plate, Vehicle.id != vehicle_id).first()
    if clash:
        raise HTTPException(status_code=400, detail="A vehicle with that plate already exists.")

    for field, value in payload.model_dump().items():
        setattr(vehicle, field, value)
    vehicle.plate = plate

    db.commit()
    db.refresh(vehicle)
    return vehicle


@router.delete("/{vehicle_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_vehicle(
    vehicle_id: int,
    current_user: User = Depends(require_roles(Role.ADMIN)),
    db: Session = Depends(get_db),
):
    vehicle = _get_or_404(vehicle_id, db)
    if vehicle.contracts or vehicle.maintenance_records:
        raise HTTPException(
            status_code=400,
            detail="Remove this vehicle's contracts and maintenance records first.",
        )

    # The vehicle may still sit on a contract's shortlist of options; those
    # rows have to go or the delete trips the foreign key.
    db.execute(
        contract_offered_vehicles.delete().where(
            contract_offered_vehicles.c.vehicle_id == vehicle.id
        )
    )
    db.delete(vehicle)
    db.commit()
