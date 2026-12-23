"""Tiện ích hash mật khẩu và xác thực JWT."""

from __future__ import annotations

import os
from datetime import datetime, timedelta, timezone

import bcrypt
from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from jose import JWTError, jwt
from sqlalchemy.orm import Session

from .database import get_db
from .models import NguoiDung

JWT_ALGORITHM = os.getenv("JWT_ALGORITHM", "HS256")
JWT_EXPIRE_MINUTES = int(os.getenv("JWT_EXPIRE_MINUTES", "1440"))
JWT_SECRET_KEY = os.getenv("JWT_SECRET_KEY", "change-this-development-secret")

oauth2_scheme = OAuth2PasswordBearer(
    tokenUrl="/api/auth/google",
    auto_error=False,
)


def hash_password(password: str) -> str:
    raw = password.encode("utf-8")[:72]
    return bcrypt.hashpw(raw, bcrypt.gensalt()).decode("utf-8")


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return bcrypt.checkpw(
            password.encode("utf-8")[:72],
            password_hash.encode("utf-8"),
        )
    except ValueError:
        return False


def create_access_token(
    user: NguoiDung,
    expires_minutes: int | None = None,
) -> str:
    expires_at = datetime.now(timezone.utc) + timedelta(
        minutes=expires_minutes or JWT_EXPIRE_MINUTES
    )
    payload = {
        "sub": str(user.MaNguoiDung),
        "user_id": user.MaNguoiDung,
        "email": user.Email,
        "role": user.VaiTro.value,
        "exp": expires_at,
    }
    return jwt.encode(payload, JWT_SECRET_KEY, algorithm=JWT_ALGORITHM)


def get_current_user(
    token: str | None = Depends(oauth2_scheme),
    db: Session = Depends(get_db),
) -> NguoiDung | None:
    """Trả user hiện tại; token rỗng được phép cho các API hỗ trợ Guest."""
    if not token:
        return None

    credentials_error = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Token không hợp lệ hoặc đã hết hạn.",
        headers={"WWW-Authenticate": "Bearer"},
    )
    try:
        payload = jwt.decode(token, JWT_SECRET_KEY, algorithms=[JWT_ALGORITHM])
        subject = payload.get("sub")
        user_id = int(subject) if subject is not None else 0
    except (JWTError, TypeError, ValueError) as exc:
        raise credentials_error from exc

    user = db.get(NguoiDung, user_id)
    if user is None:
        raise credentials_error
    return user
