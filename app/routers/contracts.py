"""
Contract API.

A contract assigns a vehicle to a driver. Creating one puts the vehicle
in use; closing one frees it again.
"""

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.auth import get_current_user, require_roles
from app.database import get_db
from app.models import Contract, ContractStatus, Driver, Role, User, Vehicle, VehicleStatus
from app.schemas import ContractCreate, ContractOut, ContractUpdate

router = APIRouter(prefix="/api/contracts", tags=["contracts"])

MANAGERS = (Role.ADMIN, Role.FLEET_MANAGER)


def _get_or_404(contract_id: int, db: Session) -> Contract:
    contract = db.query(Contract).filter(Contract.id == contract_id).first()
    if not contract:
        raise HTTPException(status_code=404, detail="Contract not found.")
    return contract


def _validate_parties(vehicle_id: int, driver_id: int, db: Session) -> None:
    if not db.query(Vehicle).filter(Vehicle.id == vehicle_id).first():
        raise HTTPException(status_code=404, detail="Vehicle not found.")
    if not db.query(User).filter(User.id == driver_id).first():
        raise HTTPException(status_code=404, detail="Driver not found.")


@router.get("", response_model=list[ContractOut])
def list_contracts(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    query = db.query(Contract)
    if current_user.role not in MANAGERS and current_user.role != Role.FINANCE:
        query = query.filter(Contract.driver_id == current_user.id)
    return query.order_by(Contract.start_date.desc()).all()


@router.get("/{contract_id}", response_model=ContractOut)
def get_contract(
    contract_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    contract = _get_or_404(contract_id, db)
    if current_user.role == Role.EMPLOYEE and contract.driver_id != current_user.id:
        raise HTTPException(status_code=403, detail="You cannot view this contract.")
    return contract


@router.post("", response_model=ContractOut, status_code=status.HTTP_201_CREATED)
def create_contract(
    payload: ContractCreate,
    current_user: User = Depends(require_roles(*MANAGERS)),
    db: Session = Depends(get_db),
):
    _validate_parties(payload.vehicle_id, payload.driver_id, db)

    if payload.end_date and payload.end_date < payload.start_date:
        raise HTTPException(status_code=400, detail="End date cannot be before the start date.")

    driver_profile = db.query(Driver).filter(Driver.user_id == payload.driver_id).first()
    contract = Contract(
        **payload.model_dump(),
        driver_profile_id=driver_profile.id if driver_profile else None,
        created_by_id=current_user.id,
    )
    db.add(contract)

    vehicle = db.query(Vehicle).filter(Vehicle.id == payload.vehicle_id).first()
    if vehicle:
        vehicle.status = VehicleStatus.IN_USE

    db.commit()
    db.refresh(contract)
    return contract


@router.put("/{contract_id}", response_model=ContractOut)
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

    old_vehicle_id = contract.vehicle_id

    driver_profile = db.query(Driver).filter(Driver.user_id == payload.driver_id).first()
    for field, value in payload.model_dump().items():
        setattr(contract, field, value)
    contract.driver_profile_id = driver_profile.id if driver_profile else None

    # Free the previous vehicle if it is no longer held by this contract
    if old_vehicle_id != contract.vehicle_id:
        previous = db.query(Vehicle).filter(Vehicle.id == old_vehicle_id).first()
        if previous and previous.status == VehicleStatus.IN_USE:
            previous.status = VehicleStatus.AVAILABLE

    current_vehicle = db.query(Vehicle).filter(Vehicle.id == contract.vehicle_id).first()
    if current_vehicle:
        if contract.status == ContractStatus.ACTIVE:
            current_vehicle.status = VehicleStatus.IN_USE
        elif current_vehicle.status == VehicleStatus.IN_USE:
            current_vehicle.status = VehicleStatus.AVAILABLE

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

    vehicle = db.query(Vehicle).filter(Vehicle.id == contract.vehicle_id).first()
    if vehicle and vehicle.status == VehicleStatus.IN_USE:
        vehicle.status = VehicleStatus.AVAILABLE

    db.delete(contract)
    db.commit()
