"""Staff CRUD — for techs with an email, also mints/updates a linked `users`
record so the same person can log into the Field Tech PWA at `/tech/login`.

This is how it works:
- Staff has role "Tech" (case-insensitive) + an email → a user account is needed.
- On create: a password is generated (or provided) and a `users` doc is upserted
  with the hashed password, role="tech", and the owner's tenants.
- On update: if a new password is provided (via the Reset Password modal),
  the user's hash is updated. Email changes propagate too.
- On delete: the linked user is NOT deleted (preserves audit trail and timesheets);
  it's just deactivated by clearing `tenant_ids`.
"""
import secrets
import string
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException

from core.state import db
from core.security import get_current_user, _scope, hash_password
from tenant import DEFAULT_TENANT_ID
from models import StaffIn


router = APIRouter()


def _is_tech_role(role: str) -> bool:
    return (role or "").strip().lower() in ("tech", "field tech", "technician")


def _gen_password(length: int = 10) -> str:
    """Friendly, easy-to-read temp password — no ambiguous chars."""
    alphabet = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    return "".join(secrets.choice(alphabet) for _ in range(length))


async def _upsert_tech_user(staff: dict, owner: dict, password: str) -> None:
    """Create or update the `users` record linked to a Tech staff email so they
    can sign into /tech/login. Password is hashed; never stored in plaintext."""
    email = (staff.get("email") or "").strip().lower()
    if not email:
        return
    tenant_ids = owner.get("tenant_ids") or [owner.get("active_tenant_id") or DEFAULT_TENANT_ID]
    existing = await db.users.find_one({"email": email})
    if existing:
        update = {
            "name": staff.get("name") or existing.get("name") or "",
            "role": "tech",
            "tenant_ids": tenant_ids,
            "active_tenant_id": existing.get("active_tenant_id") or tenant_ids[0],
        }
        if password:
            update["password_hash"] = hash_password(password)
        await db.users.update_one({"id": existing["id"]}, {"$set": update})
    else:
        await db.users.insert_one({
            "id": str(uuid.uuid4()),
            "email": email,
            "name": staff.get("name") or "",
            "password_hash": hash_password(password or _gen_password()),
            "role": "tech",
            "plan": "core",
            "tenant_ids": tenant_ids,
            "active_tenant_id": tenant_ids[0],
            "created_at": datetime.now(timezone.utc).isoformat(),
        })


@router.get("/staff")
async def list_staff(user: dict = Depends(get_current_user)):
    docs = await db.staff.find(_scope(user), {"_id": 0}).sort("name", 1).to_list(500)
    return docs


@router.post("/staff")
async def create_staff(body: StaffIn, user: dict = Depends(get_current_user)):
    payload = body.model_dump()
    raw_password = payload.pop("password", None) or None
    doc = payload
    doc["id"] = str(uuid.uuid4())
    doc["owner_id"] = user["id"]
    doc["tenant_id"] = user.get("active_tenant_id") or DEFAULT_TENANT_ID
    doc["created_at"] = datetime.now(timezone.utc).isoformat()
    await db.staff.insert_one(doc)
    doc.pop("_id", None)

    # If this is a tech with an email, mint a login. Return the plaintext
    # password ONCE so the admin can share it with the tech.
    out = dict(doc)
    if _is_tech_role(doc.get("role")) and (doc.get("email") or "").strip():
        pw = raw_password or _gen_password()
        await _upsert_tech_user(doc, user, pw)
        out["login"] = {
            "email": doc["email"],
            "password": pw,
            "url": "/tech/login",
            "note": "Share with the tech — this is the only time the password is shown.",
        }
    return out


@router.put("/staff/{sid}")
async def update_staff(sid: str, body: StaffIn, user: dict = Depends(get_current_user)):
    payload = body.model_dump()
    raw_password = payload.pop("password", None) or None
    existing = await db.staff.find_one({"id": sid, "owner_id": user["id"]})
    if not existing:
        raise HTTPException(status_code=404, detail="Not found")
    await db.staff.update_one({"id": sid, "owner_id": user["id"]}, {"$set": payload})
    updated = await db.staff.find_one({"id": sid}, {"_id": 0})

    out = dict(updated)
    # Keep the linked tech user in sync (rename / role flip / email change).
    if _is_tech_role(updated.get("role")) and (updated.get("email") or "").strip():
        if raw_password or (existing.get("email") != updated.get("email")):
            pw = raw_password or _gen_password()
            await _upsert_tech_user(updated, user, pw if raw_password else "")
            if raw_password:
                out["login"] = {
                    "email": updated["email"],
                    "password": raw_password,
                    "url": "/tech/login",
                    "note": "Password reset — share with the tech.",
                }
        else:
            # Sync name only (no password change)
            await _upsert_tech_user(updated, user, "")
    return out


@router.post("/staff/{sid}/reset-password")
async def reset_staff_password(sid: str, body: dict = None, user: dict = Depends(get_current_user)):
    """Generate (or set) a new tech-app password for an existing staff member.
    Returns the plaintext password ONCE so the admin can deliver it.
    """
    staff = await db.staff.find_one({"id": sid, "owner_id": user["id"]})
    if not staff:
        raise HTTPException(status_code=404, detail="Not found")
    if not _is_tech_role(staff.get("role")):
        raise HTTPException(status_code=400, detail="Only Tech staff can be given a tech-app login")
    email = (staff.get("email") or "").strip()
    if not email:
        raise HTTPException(status_code=400, detail="Staff has no email on file — add one first")
    pw = ((body or {}).get("password") or "").strip() or _gen_password()
    await _upsert_tech_user(staff, user, pw)
    return {
        "ok": True,
        "login": {
            "email": email,
            "password": pw,
            "url": "/tech/login",
        },
    }


@router.delete("/staff/{sid}")
async def delete_staff(sid: str, user: dict = Depends(get_current_user)):
    staff = await db.staff.find_one({"id": sid, "owner_id": user["id"]})
    if not staff:
        raise HTTPException(status_code=404, detail="Not found")
    await db.staff.delete_one({"id": sid, "owner_id": user["id"]})
    # Soft-deactivate the linked user (don't delete — preserves audit trail).
    if (staff.get("email") or "").strip():
        await db.users.update_one(
            {"email": staff["email"].strip().lower()},
            {"$set": {"tenant_ids": [], "active_tenant_id": None}},
        )
    return {"ok": True}
