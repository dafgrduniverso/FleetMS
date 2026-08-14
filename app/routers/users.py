"""
User management API (Admin only), plus the self-service profile endpoints
available to every signed-in user.
"""

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.auth import get_current_user, hash_password, require_roles, verify_password
from app.database import get_db
from app.models import Role, User
from app.schemas import ChangePasswordRequest, UserCreate, UserOut, UserUpdate

router = APIRouter(prefix="/api/users", tags=["users"])


def _get_or_404(user_id: int, db: Session) -> User:
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")
    return user


@router.get("", response_model=list[UserOut])
def list_users(
    current_user: User = Depends(require_roles(Role.ADMIN)),
    db: Session = Depends(get_db),
):
    return db.query(User).order_by(User.name).all()


@router.get("/assignable", response_model=list[UserOut])
def list_assignable_users(
    current_user: User = Depends(require_roles(Role.ADMIN, Role.FLEET_MANAGER)),
    db: Session = Depends(get_db),
):
    """
    Everyone a contract can be raised for. Fleet managers need this to
    start a contract, but have no business with the full user admin list.
    """
    return db.query(User).filter(User.is_active == True).order_by(User.name).all()


@router.post("", response_model=UserOut, status_code=status.HTTP_201_CREATED)
def create_user(
    payload: UserCreate,
    current_user: User = Depends(require_roles(Role.ADMIN)),
    db: Session = Depends(get_db),
):
    if db.query(User).filter(User.email == payload.email).first():
        raise HTTPException(status_code=400, detail="A user with that email already exists.")

    user = User(
        name=payload.name,
        email=payload.email,
        hashed_password=hash_password(payload.password),
        role=payload.role,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


@router.put("/{user_id}", response_model=UserOut)
def update_user(
    user_id: int,
    payload: UserUpdate,
    current_user: User = Depends(require_roles(Role.ADMIN)),
    db: Session = Depends(get_db),
):
    user = _get_or_404(user_id, db)

    clash = db.query(User).filter(User.email == payload.email, User.id != user_id).first()
    if clash:
        raise HTTPException(status_code=400, detail="A user with that email already exists.")

    # Don't let an admin lock themselves out of their own account
    if user.id == current_user.id and (not payload.is_active or payload.role != Role.ADMIN):
        raise HTTPException(
            status_code=400,
            detail="You cannot remove your own admin access.",
        )

    user.name = payload.name
    user.email = payload.email
    user.role = payload.role
    user.is_active = payload.is_active

    db.commit()
    db.refresh(user)
    return user


@router.post("/profile/change-password", status_code=status.HTTP_204_NO_CONTENT)
def change_password(
    payload: ChangePasswordRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not verify_password(payload.current_password, current_user.hashed_password):
        raise HTTPException(status_code=400, detail="Current password is incorrect.")

    current_user.hashed_password = hash_password(payload.new_password)
    db.commit()
