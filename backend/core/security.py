"""Authentication helpers: password hashing, JWT, cookies, dependency injectors.

Routes import `get_current_user`, `require_admin`, `_scope` from here."""
from datetime import datetime, timezone, timedelta
from typing import Optional

import bcrypt
import jwt
from fastapi import Depends, HTTPException, Request, Response

from .state import JWT_ALGORITHM, JWT_SECRET, db
from tenant import DEFAULT_TENANT_ID


# ---------------------------- Password ----------------------------
def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_password(plain: str, hashed: str) -> bool:
    return bcrypt.checkpw(plain.encode("utf-8"), hashed.encode("utf-8"))


# ---------------------------- JWT ----------------------------
def create_access_token(user_id: str, email: str) -> str:
    payload = {
        "sub": user_id,
        "email": email,
        "exp": datetime.now(timezone.utc) + timedelta(minutes=60 * 12),
        "type": "access",
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)


def create_refresh_token(user_id: str) -> str:
    payload = {
        "sub": user_id,
        "exp": datetime.now(timezone.utc) + timedelta(days=7),
        "type": "refresh",
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)


# ---------------------------- Cookies ----------------------------
def set_auth_cookies(response: Response, access: str, refresh: str):
    response.set_cookie("access_token", access, httponly=True, secure=True, samesite="none", max_age=60 * 60 * 12, path="/")
    response.set_cookie("refresh_token", refresh, httponly=True, secure=True, samesite="none", max_age=60 * 60 * 24 * 7, path="/")


def clear_auth_cookies(response: Response):
    response.delete_cookie("access_token", path="/")
    response.delete_cookie("refresh_token", path="/")


# ---------------------------- Serializers ----------------------------
def serialize_user(doc: dict) -> dict:
    return {
        "id": doc["id"],
        "email": doc["email"],
        "name": doc.get("name", ""),
        "role": doc.get("role", "user"),
        "business_name": doc.get("business_name", ""),
        "plan": doc.get("plan", "core"),
        "created_at": doc.get("created_at"),
    }


# ---------------------------- Dependency injectors ----------------------------
async def get_current_user(request: Request) -> dict:
    token = request.cookies.get("access_token")
    if not token:
        auth = request.headers.get("Authorization", "")
        if auth.startswith("Bearer "):
            token = auth[7:]
    if not token:
        raise HTTPException(status_code=401, detail="Not authenticated")
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
        if payload.get("type") != "access":
            raise HTTPException(status_code=401, detail="Invalid token type")
        user = await db.users.find_one({"id": payload["sub"]}, {"_id": 0})
        if not user:
            raise HTTPException(status_code=401, detail="User not found")
        # Resolve active tenant — prefer X-Tenant-Id header, then user.active_tenant_id,
        # then DEFAULT_TENANT_ID. Reject if user lacks access.
        header_tid = request.headers.get("X-Tenant-Id", "").strip()
        allowed = user.get("tenant_ids") or [DEFAULT_TENANT_ID]
        if header_tid and header_tid in allowed:
            user["active_tenant_id"] = header_tid
        else:
            user["active_tenant_id"] = user.get("active_tenant_id") or allowed[0] or DEFAULT_TENANT_ID
        return user
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="Token expired")
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=401, detail="Invalid token")


async def require_admin(user: dict = Depends(get_current_user)) -> dict:
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin only")
    return user


def _scope(user: dict, extra: Optional[dict] = None) -> dict:
    """Build a Mongo filter that scopes by both owner_id and active tenant.
    Use this for tenant-aware LIST queries."""
    f = {"owner_id": user["id"], "tenant_id": user.get("active_tenant_id") or DEFAULT_TENANT_ID}
    if extra:
        f.update(extra)
    return f
