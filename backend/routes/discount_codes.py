"""Discount code (promo code) CRUD + validation.

Data model — `discount_codes` collection:
    id, owner_id, tenant_id
    code (uppercased, unique per (owner_id, tenant_id))
    description
    discount_type ("percent" | "amount")
    discount_value (float — 10 = 10% OR $10)
    expiry_date (ISO "YYYY-MM-DD" | None)
    max_uses (int | None, None = unlimited)
    used_count (int, incremented on convert-to-invoice)
    active (bool)
    created_at / updated_at (ISO UTC)

Applied on Estimates as a snapshot (discount_code, discount_code_type,
discount_code_value, discount_code_amount). The `discount_code_amount` is the
dollar reduction computed against the pre-tax subtotal (after markup, before
tax) — it's frozen at time of application so mutating the code later never
retroactively changes an estimate/invoice.
"""
from __future__ import annotations

import re
import uuid
from datetime import datetime, timezone, date
from typing import Optional, Dict, Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from core.state import db
from core.security import get_current_user


router = APIRouter()

_CODE_RE = re.compile(r"^[A-Z0-9_-]{2,32}$")


class DiscountCodeIn(BaseModel):
    code: str = Field(..., min_length=2, max_length=32)
    description: Optional[str] = ""
    discount_type: str = "percent"           # "percent" | "amount"
    discount_value: float = 0.0
    expiry_date: Optional[str] = None        # "YYYY-MM-DD" or None (no expiry)
    max_uses: Optional[int] = None           # None = unlimited
    active: bool = True


def _normalize_code(raw: str) -> str:
    s = (raw or "").strip().upper().replace(" ", "")
    if not _CODE_RE.match(s):
        raise HTTPException(status_code=400, detail="Code must be 2–32 chars, letters/numbers/_/-")
    return s


def _validate_shape(body: DiscountCodeIn) -> None:
    if body.discount_type not in ("percent", "amount"):
        raise HTTPException(status_code=400, detail="discount_type must be 'percent' or 'amount'")
    if float(body.discount_value) <= 0:
        raise HTTPException(status_code=400, detail="discount_value must be greater than 0")
    if body.discount_type == "percent" and float(body.discount_value) > 100:
        raise HTTPException(status_code=400, detail="Percent discount cannot exceed 100")
    if body.expiry_date:
        try:
            date.fromisoformat(body.expiry_date)
        except ValueError:
            raise HTTPException(status_code=400, detail="expiry_date must be YYYY-MM-DD")
    if body.max_uses is not None and int(body.max_uses) < 1:
        raise HTTPException(status_code=400, detail="max_uses must be >= 1 or omitted")


def _tenant_of(user: dict) -> str:
    return user.get("active_tenant_id") or "smw"


def _serialize(d: dict) -> dict:
    d.pop("_id", None)
    return d


# --------------------------- CRUD ----------------------------------------
@router.get("/discount-codes")
async def list_codes(user: dict = Depends(get_current_user)):
    tid = _tenant_of(user)
    docs = await db.discount_codes.find(
        {"owner_id": user["id"], "tenant_id": tid},
        {"_id": 0},
    ).sort("created_at", -1).to_list(500)
    return docs


@router.post("/discount-codes")
async def create_code(body: DiscountCodeIn, user: dict = Depends(get_current_user)):
    _validate_shape(body)
    tid = _tenant_of(user)
    code = _normalize_code(body.code)
    dup = await db.discount_codes.find_one(
        {"owner_id": user["id"], "tenant_id": tid, "code": code},
        {"_id": 0, "id": 1},
    )
    if dup:
        raise HTTPException(status_code=409, detail=f"Code '{code}' already exists")
    now = datetime.now(timezone.utc).isoformat()
    doc = body.model_dump()
    doc.update({
        "id": str(uuid.uuid4()),
        "owner_id": user["id"],
        "tenant_id": tid,
        "code": code,
        "used_count": 0,
        "created_at": now,
        "updated_at": now,
    })
    await db.discount_codes.insert_one(doc)
    return _serialize(doc)


@router.put("/discount-codes/{cid}")
async def update_code(cid: str, body: DiscountCodeIn, user: dict = Depends(get_current_user)):
    _validate_shape(body)
    existing = await db.discount_codes.find_one({"id": cid, "owner_id": user["id"]}, {"_id": 0})
    if not existing:
        raise HTTPException(status_code=404, detail="Code not found")
    new_code = _normalize_code(body.code)
    if new_code != existing["code"]:
        dup = await db.discount_codes.find_one(
            {"owner_id": user["id"], "tenant_id": existing["tenant_id"], "code": new_code, "id": {"$ne": cid}},
            {"_id": 0, "id": 1},
        )
        if dup:
            raise HTTPException(status_code=409, detail=f"Code '{new_code}' already exists")
    upd = body.model_dump()
    upd["code"] = new_code
    upd["updated_at"] = datetime.now(timezone.utc).isoformat()
    await db.discount_codes.update_one({"id": cid}, {"$set": upd})
    return {"ok": True, **existing, **upd}


@router.delete("/discount-codes/{cid}")
async def delete_code(cid: str, user: dict = Depends(get_current_user)):
    res = await db.discount_codes.delete_one({"id": cid, "owner_id": user["id"]})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Code not found")
    return {"ok": True}


# --------------------------- Validate ------------------------------------
class ValidateIn(BaseModel):
    code: str


@router.post("/discount-codes/validate")
async def validate_code(body: ValidateIn, user: dict = Depends(get_current_user)):
    """Return the discount metadata + status. Used by the Estimate editor when
    the admin types a code in and clicks Apply. Returns `valid=false` with a
    human-readable `reason` when the code fails so the UI can surface it."""
    tid = _tenant_of(user)
    try:
        code = _normalize_code(body.code)
    except HTTPException:
        return {"valid": False, "reason": "invalid"}
    doc = await db.discount_codes.find_one(
        {"owner_id": user["id"], "tenant_id": tid, "code": code},
        {"_id": 0},
    )
    if not doc:
        return {"valid": False, "reason": "unknown"}
    if not doc.get("active", True):
        return {"valid": False, "reason": "inactive", "code": code}
    if doc.get("expiry_date"):
        try:
            if date.fromisoformat(doc["expiry_date"]) < date.today():
                return {"valid": False, "reason": "expired", "code": code, "expiry_date": doc["expiry_date"]}
        except Exception:
            pass
    max_uses = doc.get("max_uses")
    if max_uses is not None and int(doc.get("used_count", 0)) >= int(max_uses):
        return {"valid": False, "reason": "maxed", "code": code}
    return {
        "valid": True,
        "id": doc["id"],
        "code": doc["code"],
        "description": doc.get("description", ""),
        "discount_type": doc["discount_type"],
        "discount_value": float(doc["discount_value"]),
        "expiry_date": doc.get("expiry_date"),
    }


# --------------------------- Helpers used by other routers ---------------
def compute_discount_amount(subtotal_pre_tax: float, discount_type: str, discount_value: float) -> float:
    """Convert a percent-or-amount code into a concrete dollar reduction against
    `subtotal_pre_tax`. Never returns more than the subtotal (no negative totals)
    and never returns negative values."""
    if subtotal_pre_tax <= 0:
        return 0.0
    dv = float(discount_value or 0)
    if discount_type == "percent":
        raw = subtotal_pre_tax * (dv / 100.0)
    else:
        raw = dv
    return round(max(0.0, min(raw, subtotal_pre_tax)), 2)


async def bump_code_usage(owner_id: str, tenant_id: str, code: str) -> None:
    """Increment used_count for a code. Best-effort — silently ignores if the
    code was deleted between application and conversion."""
    if not code:
        return
    await db.discount_codes.update_one(
        {"owner_id": owner_id, "tenant_id": tenant_id, "code": code},
        {"$inc": {"used_count": 1}, "$set": {"last_used_at": datetime.now(timezone.utc).isoformat()}},
    )
