"""
Authentication routes: login, logout, current user, dashboard stats.

The JWT lives in an httpOnly cookie rather than being handed to the
frontend, so JavaScript can never read it. The browser attaches it
automatically on same-origin requests.
"""

from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy.orm import Session

from app.auth import (
    ACCESS_TOKEN_EXPIRE_MINUTES,
    COOKIE_NAME,
    COOKIE_SECURE,
    create_access_token,
    get_current_user,
    verify_password,
)
from app.database import get_db
from app.models import Contract, ContractStatus, MaintenanceRecord, User, Vehicle, VehicleStatus
from app.schemas import DashboardStats, LoginRequest, UserOut

router = APIRouter(prefix="/api", tags=["auth"])


@router.post("/login", response_model=UserOut)
def login(payload: LoginRequest, response: Response, db: Session = Depends(get_db)):
    user = (
        db.query(User)
        .filter(User.email == payload.email, User.is_active == True)
        .first()
    )
    if not user or not verify_password(payload.password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )

    token = create_access_token(
        {"sub": str(user.id)},
        expires_delta=timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES),
    )
    response.set_cookie(
        key=COOKIE_NAME,
        value=token,
        httponly=True,
        secure=COOKIE_SECURE,
        max_age=ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        samesite="lax",
    )
    return user


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(response: Response):
    response.delete_cookie(COOKIE_NAME)


@router.get("/me", response_model=UserOut)
def me(current_user: User = Depends(get_current_user)):
    return current_user


@router.get("/dashboard", response_model=DashboardStats)
def dashboard(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    recent = (
        db.query(MaintenanceRecord)
        .order_by(MaintenanceRecord.created_at.desc())
        .limit(5)
        .all()
    )
    def contracts_in(contract_status: ContractStatus) -> int:
        return db.query(Contract).filter(Contract.status == contract_status).count()

    return DashboardStats(
        total_vehicles=db.query(Vehicle).count(),
        available=db.query(Vehicle).filter(Vehicle.status == VehicleStatus.AVAILABLE).count(),
        in_use=db.query(Vehicle).filter(Vehicle.status == VehicleStatus.IN_USE).count(),
        in_maintenance=db.query(Vehicle).filter(Vehicle.status == VehicleStatus.MAINTENANCE).count(),
        active_contracts=contracts_in(ContractStatus.ACTIVE),
        awaiting_selection=contracts_in(ContractStatus.AWAITING_SELECTION),
        pending_approval=contracts_in(ContractStatus.PENDING_APPROVAL),
        recent_maintenance=recent,
    )
