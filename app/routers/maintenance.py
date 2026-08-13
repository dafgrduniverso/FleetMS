"""
Maintenance record API.
"""

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.auth import require_roles
from app.database import get_db
from app.models import MaintenanceRecord, Role, User, Vehicle
from app.schemas import MaintenanceCreate, MaintenanceOut, MaintenanceUpdate

router = APIRouter(prefix="/api/maintenance", tags=["maintenance"])

MANAGERS = (Role.ADMIN, Role.FLEET_MANAGER)


def _get_or_404(record_id: int, db: Session) -> MaintenanceRecord:
    record = db.query(MaintenanceRecord).filter(MaintenanceRecord.id == record_id).first()
    if not record:
        raise HTTPException(status_code=404, detail="Maintenance record not found.")
    return record


def _require_vehicle(vehicle_id: int, db: Session) -> None:
    if not db.query(Vehicle).filter(Vehicle.id == vehicle_id).first():
        raise HTTPException(status_code=404, detail="Vehicle not found.")


@router.get("", response_model=list[MaintenanceOut])
def list_maintenance(
    current_user: User = Depends(require_roles(*MANAGERS, Role.FINANCE)),
    db: Session = Depends(get_db),
):
    return db.query(MaintenanceRecord).order_by(MaintenanceRecord.date.desc()).all()


@router.post("", response_model=MaintenanceOut, status_code=status.HTTP_201_CREATED)
def create_maintenance(
    payload: MaintenanceCreate,
    current_user: User = Depends(require_roles(*MANAGERS)),
    db: Session = Depends(get_db),
):
    _require_vehicle(payload.vehicle_id, db)
    record = MaintenanceRecord(**payload.model_dump())
    db.add(record)
    db.commit()
    db.refresh(record)
    return record


@router.put("/{record_id}", response_model=MaintenanceOut)
def update_maintenance(
    record_id: int,
    payload: MaintenanceUpdate,
    current_user: User = Depends(require_roles(*MANAGERS)),
    db: Session = Depends(get_db),
):
    record = _get_or_404(record_id, db)
    _require_vehicle(payload.vehicle_id, db)

    for field, value in payload.model_dump().items():
        setattr(record, field, value)

    db.commit()
    db.refresh(record)
    return record


@router.delete("/{record_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_maintenance(
    record_id: int,
    current_user: User = Depends(require_roles(*MANAGERS)),
    db: Session = Depends(get_db),
):
    record = _get_or_404(record_id, db)
    db.delete(record)
    db.commit()
