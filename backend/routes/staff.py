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
import os
import secrets
import uuid
from datetime import datetime, timezone
from typing import Any, Dict

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException

from core.state import db
from core.security import get_current_user, _scope, hash_password
from core.email_branding import _send_customer_email
from notifications import send_sms_safe
from tenant import DEFAULT_TENANT_ID
from models import StaffIn


router = APIRouter()


def _is_tech_role(role: str) -> bool:
    return (role or "").strip().lower() in ("tech", "field tech", "technician")


def _gen_password(length: int = 10) -> str:
    """Friendly, easy-to-read temp password — no ambiguous chars."""
    alphabet = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    return "".join(secrets.choice(alphabet) for _ in range(length))


def _tech_login_url() -> str:
    base = os.environ.get("FRONTEND_URL", "").rstrip("/")
    return f"{base}/tech/login" if base else "/tech/login"


def _send_tech_welcome(staff: dict, password: str, background: BackgroundTasks, kind: str = "welcome") -> None:
    """Dispatch the tech's login credentials by SMS (and email if on file).

    `kind`: "welcome" (newly minted) or "reset" (password reset).
    """
    if not background:
        return
    email = (staff.get("email") or "").strip()
    phone = (staff.get("phone") or "").strip()
    name = (staff.get("name") or "").strip()
    first = name.split(" ")[0] if name else "there"
    login_url = _tech_login_url()
    headline = "Welcome to the Simcoe Mobile Wash crew!" if kind == "welcome" else "Your Field App password was reset"

    if phone:
        sms = (
            f"Simcoe Mobile Wash: Hi {first}, "
            + ("you're set up on the Field App. " if kind == "welcome" else "your password was just reset. ")
            + f"Log in at {login_url}  ·  email: {email}  ·  password: {password}"
        )
        background.add_task(send_sms_safe, phone, sms)

    if email:
        html = f"""
        <div style="font-family:-apple-system,Segoe UI,Arial,sans-serif;color:#0A192F;background:#F5F7FA;padding:24px">
          <div style="max-width:520px;margin:0 auto;background:#fff;border-radius:12px;overflow:hidden;border:1px solid #e5e7eb">
            <div style="background:#FF6611;padding:20px 28px;color:#fff">
              <div style="font-size:11px;letter-spacing:0.18em;text-transform:uppercase;opacity:.85">Simcoe Mobile Wash · Field App</div>
              <h1 style="margin:6px 0 0;font-size:22px">{headline}</h1>
            </div>
            <div style="padding:24px 28px">
              <p style="margin:0 0 12px">Hi {first}, here are your Field App credentials:</p>
              <table style="width:100%;border-collapse:collapse;margin:14px 0">
                <tr><td style="padding:8px 0;color:#6B7280;font-size:12px;text-transform:uppercase;letter-spacing:0.12em;font-weight:700">URL</td></tr>
                <tr><td style="padding:0 0 12px"><a href="{login_url}" style="color:#FF6611;font-weight:600">{login_url}</a></td></tr>
                <tr><td style="padding:8px 0;color:#6B7280;font-size:12px;text-transform:uppercase;letter-spacing:0.12em;font-weight:700">Email</td></tr>
                <tr><td style="padding:0 0 12px;font-family:Menlo,Consolas,monospace">{email}</td></tr>
                <tr><td style="padding:8px 0;color:#6B7280;font-size:12px;text-transform:uppercase;letter-spacing:0.12em;font-weight:700">Password</td></tr>
                <tr><td style="padding:0 0 12px;font-family:Menlo,Consolas,monospace;font-size:18px;background:#FFF7ED;border-radius:6px;padding:10px 12px;display:inline-block">{password}</td></tr>
              </table>
              <p style="margin:12px 0;font-size:13px;color:#4B5563">Open the URL on your phone, log in, and tap "Add to Home Screen" so it works like an app. Once you're in, you'll see today's jobs, clock in/out, and the on-site checklist.</p>
              <p style="margin:18px 0 0;font-size:12px;color:#9CA3AF">If you didn't expect this, ignore the message and ping the office.</p>
            </div>
          </div>
        </div>
        """
        background.add_task(_send_customer_email, email, f"{headline} — Field App credentials", html, None, "")


async def _upsert_tech_user(staff: dict, owner: dict, password: str) -> Dict[str, Any]:
    """Create or update the `users` record linked to a Tech staff email so they
    can sign into /tech/login. Password is hashed; never stored in plaintext.

    Returns metadata about what happened so callers can adapt the welcome flow:
      {"created": bool, "is_owner": bool, "role": str}
    For admins/owners: the user record is left untouched (they keep their admin
    password). We just need the staff row to exist so the tech routes can find
    them via email match — they log into /tech/login using their existing
    admin credentials.
    """
    email = (staff.get("email") or "").strip().lower()
    if not email:
        return {"created": False, "is_owner": False, "role": None}
    tenant_ids = owner.get("tenant_ids") or [owner.get("active_tenant_id") or DEFAULT_TENANT_ID]
    existing = await db.users.find_one({"email": email})
    if existing:
        # If this is the admin/owner themselves — leave their user record alone.
        # They'll log into the Field App using their existing admin password.
        if existing.get("role") == "admin":
            return {"created": False, "is_owner": True, "role": "admin"}
        update = {
            "name": staff.get("name") or existing.get("name") or "",
            "role": "tech",
            "tenant_ids": tenant_ids,
            "active_tenant_id": existing.get("active_tenant_id") or tenant_ids[0],
        }
        if password:
            update["password_hash"] = hash_password(password)
        await db.users.update_one({"id": existing["id"]}, {"$set": update})
        return {"created": False, "is_owner": False, "role": "tech"}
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
    return {"created": True, "is_owner": False, "role": "tech"}


@router.get("/staff")
async def list_staff(user: dict = Depends(get_current_user)):
    docs = await db.staff.find(_scope(user), {"_id": 0}).sort("name", 1).to_list(500)
    return docs


@router.get("/staff/all-tenants")
async def list_staff_all_tenants(user: dict = Depends(get_current_user)):
    """Staff across every tenant this user owns, decorated with tenant_name +
    brand color. Used by the 'All Schedules' view so a job from tenant A can
    still be assigned to its own crew from tenant B's workspace context."""
    allowed = user.get("tenant_ids") or [DEFAULT_TENANT_ID]
    docs = await db.staff.find(
        {"owner_id": user["id"], "tenant_id": {"$in": allowed}},
        {"_id": 0},
    ).sort("name", 1).to_list(1000)
    tenants = await db.tenants.find({"id": {"$in": allowed}}, {"_id": 0}).to_list(20)
    tmap = {t["id"]: t for t in tenants}
    default_color = "#FF6611"
    for s in docs:
        tid = s.get("tenant_id") or DEFAULT_TENANT_ID
        t = tmap.get(tid) or {}
        s["tenant_name"] = t.get("name") or t.get("business_name") or tid
        s["tenant_brand_color"] = t.get("brand_color") or default_color
    return docs


@router.post("/staff")
async def create_staff(body: StaffIn, background: BackgroundTasks, user: dict = Depends(get_current_user)):
    payload = body.model_dump()
    raw_password = payload.pop("password", None) or None
    doc = payload
    doc["id"] = str(uuid.uuid4())
    doc["owner_id"] = user["id"]
    doc["tenant_id"] = user.get("active_tenant_id") or DEFAULT_TENANT_ID
    doc["created_at"] = datetime.now(timezone.utc).isoformat()
    await db.staff.insert_one(doc)
    doc.pop("_id", None)

    out = dict(doc)
    if _is_tech_role(doc.get("role")) and (doc.get("email") or "").strip():
        pw = raw_password or _gen_password()
        meta = await _upsert_tech_user(doc, user, pw)
        if meta.get("is_owner"):
            # Owner adding themselves as a Tech — they already have an admin
            # login. Don't dispatch a temp password; tell the modal to show
            # the "use your owner password" message instead.
            out["login"] = {
                "email": doc["email"],
                "password": None,
                "url": _tech_login_url(),
                "is_owner": True,
                "note": "You can sign into the Field App with your existing owner login.",
                "sms_sent": False,
                "email_sent": False,
            }
        else:
            _send_tech_welcome(doc, pw, background, kind="welcome")
            out["login"] = {
                "email": doc["email"],
                "password": pw,
                "url": _tech_login_url(),
                "note": "Welcome SMS sent to the tech (and email if on file). The password won't be shown again.",
                "sms_sent": bool((doc.get("phone") or "").strip()),
                "email_sent": True,
            }
    return out


@router.put("/staff/{sid}")
async def update_staff(sid: str, body: StaffIn, background: BackgroundTasks, user: dict = Depends(get_current_user)):
    payload = body.model_dump()
    raw_password = payload.pop("password", None) or None
    existing = await db.staff.find_one({"id": sid, "owner_id": user["id"]})
    if not existing:
        raise HTTPException(status_code=404, detail="Not found")
    await db.staff.update_one({"id": sid, "owner_id": user["id"]}, {"$set": payload})
    updated = await db.staff.find_one({"id": sid}, {"_id": 0})

    out = dict(updated)
    if _is_tech_role(updated.get("role")) and (updated.get("email") or "").strip():
        was_provisioned = _is_tech_role(existing.get("role")) and (existing.get("email") or "").strip()
        if raw_password or not was_provisioned:
            pw = raw_password or _gen_password()
            meta = await _upsert_tech_user(updated, user, pw)
            if meta.get("is_owner"):
                out["login"] = {
                    "email": updated["email"], "password": None,
                    "url": _tech_login_url(), "is_owner": True,
                    "note": "Use your existing owner login on the Field App.",
                    "sms_sent": False, "email_sent": False,
                }
            else:
                _send_tech_welcome(updated, pw, background, kind="welcome" if not was_provisioned else "reset")
                out["login"] = {
                    "email": updated["email"], "password": pw,
                    "url": _tech_login_url(),
                    "sms_sent": bool((updated.get("phone") or "").strip()),
                    "email_sent": True,
                }
        else:
            await _upsert_tech_user(updated, user, "")
    return out


@router.post("/staff/{sid}/reset-password")
async def reset_staff_password(sid: str, background: BackgroundTasks, body: dict = None, user: dict = Depends(get_current_user)):
    """Generate (or set) a new tech-app password for an existing staff member.
    Returns the plaintext password ONCE so the admin can deliver it, and also
    fires an SMS + email to the tech with the new credentials.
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
    meta = await _upsert_tech_user(staff, user, pw)
    if meta.get("is_owner"):
        raise HTTPException(
            status_code=400,
            detail="This staff is the owner — sign into the Field App with your existing owner password instead.",
        )
    _send_tech_welcome(staff, pw, background, kind="reset")
    return {
        "ok": True,
        "login": {
            "email": email,
            "password": pw,
            "url": _tech_login_url(),
            "sms_sent": bool((staff.get("phone") or "").strip()),
            "email_sent": True,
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
