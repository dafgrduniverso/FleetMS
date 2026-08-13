"""
Driver API.

A driver profile extends a user account with licence details.
"""

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.auth import require_roles
from app.database import get_db
from app.models import Driver, Role, User
from app.schemas import DriverCreate, DriverOut, DriverUpdate, UserOut

router = APIRouter(prefix="/api/drivers", tags=["drivers"])

MANAGERS = (Role.ADMIN, Role.FLEET_MANAGER)


def _get_or_404(driver_id: int, db: Session) -> Driver:
    driver = db.query(Driver).filter(Driver.id == driver_id).first()
    if not driver:
        raise HTTPException(status_code=404, detail="Driver not found.")
    return driver


@router.get("", response_model=list[DriverOut])
def list_drivers(
    current_user: User = Depends(require_roles(*MANAGERS, Role.FINANCE)),
    db: Session = Depends(get_db),
):
    return (
        db.query(Driver)
        .join(User, Driver.user_id == User.id)
        .order_by(User.name)
        .all()
    )


@router.get("/eligible-users", response_model=list[UserOut])
def eligible_users(
    current_user: User = Depends(require_roles(*MANAGERS)),
    db: Session = Depends(get_db),
):
    """Active users who don't already have a driver profile."""
    taken = {d.user_id for d in db.query(Driver).all()}
    query = db.query(User).filter(User.is_active == True)
    if taken:
        query = query.filter(~User.id.in_(taken))
    return query.order_by(User.name).all()


@router.post("", response_model=DriverOut, status_code=status.HTTP_201_CREATED)
def create_driver(
    payload: DriverCreate,
    current_user: User = Depends(require_roles(*MANAGERS)),
    db: Session = Depends(get_db),
):
    if not db.query(User).filter(User.id == payload.user_id).first():
        raise HTTPException(status_code=404, detail="User not found.")
    if db.query(Driver).filter(Driver.user_id == payload.user_id).first():
        raise HTTPException(status_code=400, detail="That user already has a driver profile.")

    licence = payload.license_number.strip()
    if db.query(Driver).filter(Driver.license_number == licence).first():
        raise HTTPException(status_code=400, detail="That licence number is already registered.")

    driver = Driver(**{**payload.model_dump(), "license_number": licence})
    db.add(driver)
    db.commit()
    db.refresh(driver)
    return driver


@router.put("/{driver_id}", response_model=DriverOut)
def update_driver(
    driver_id: int,
    payload: DriverUpdate,
    current_user: User = Depends(require_roles(*MANAGERS)),
    db: Session = Depends(get_db),
):
    driver = _get_or_404(driver_id, db)
    licence = payload.license_number.strip()

    clash = (
        db.query(Driver)
        .filter(Driver.license_number == licence, Driver.id != driver_id)
        .first()
    )
    if clash:
        raise HTTPException(status_code=400, detail="That licence number is already registered.")

    driver.license_number = licence
    driver.license_expiry = payload.license_expiry
    driver.notes = payload.notes

    db.commit()
    db.refresh(driver)
    return driver


@router.delete("/{driver_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_driver(
    driver_id: int,
    current_user: User = Depends(require_roles(Role.ADMIN)),
    db: Session = Depends(get_db),
):
    driver = _get_or_404(driver_id, db)
    if driver.contracts:
        raise HTTPException(
            status_code=400,
            detail="Remove this driver's contracts first.",
        )
    db.delete(driver)
    db.commit()
