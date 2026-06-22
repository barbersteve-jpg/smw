"""Items (services / products) CRUD + sync from pricing config."""
import uuid
from datetime import datetime, timezone
from typing import Iterable

from fastapi import APIRouter, Depends, HTTPException

from core.state import db
from core.security import get_current_user, require_admin, _scope
from tenant import DEFAULT_TENANT_ID
from models import ItemIn


router = APIRouter()


async def sync_items_from_pricing_for_tenant(owner_id: str, tenant_id: str) -> dict:
    """Mirror the singleton pricing-config services into the items catalog for
    a given (owner, tenant). Idempotent — items previously sourced from a
    pricing service (`source_service_key` set) are updated; items added manually
    are left untouched. Returns counts."""
    cfg = await db.pricing_config.find_one({"id": "default"}, {"_id": 0}) or {}
    services = cfg.get("services") or []
    tax_pct = float(cfg.get("tax_rate", 0.13)) * 100
    added = 0
    updated = 0
    now = datetime.now(timezone.utc).isoformat()
    seen_keys = set()
    for s in services:
        key = s.get("key")
        if not key:
            continue
        seen_keys.add(key)
        price = s.get("fixed_price") or s.get("min_price") or 0
        existing = await db.items.find_one({
            "owner_id": owner_id,
            "tenant_id": tenant_id,
            "source_service_key": key,
        })
        if existing:
            await db.items.update_one(
                {"_id": existing["_id"]},
                {"$set": {
                    "name": s.get("label", key),
                    "price": float(price),
                    "tax_percent": tax_pct,
                    "active": True,
                    "updated_at": now,
                }},
            )
            updated += 1
        else:
            await db.items.insert_one({
                "id": str(uuid.uuid4()),
                "owner_id": owner_id,
                "tenant_id": tenant_id,
                "name": s.get("label", key),
                "description": f"Auto-synced from pricing config (key: {key})",
                "type": "service",
                "price": float(price),
                "tax_percent": tax_pct,
                "discount_percent": 0.0,
                "cost": 0.0,
                "vendor": "",
                "customer_group": "",
                "active": True,
                "source_service_key": key,
                "created_at": now,
                "updated_at": now,
            })
            added += 1
    # Mark items whose source service was removed from the pricing config as inactive
    deactivated = 0
    if seen_keys:
        res = await db.items.update_many(
            {
                "owner_id": owner_id,
                "tenant_id": tenant_id,
                "source_service_key": {"$exists": True, "$ne": None, "$nin": list(seen_keys)},
                "active": True,
            },
            {"$set": {"active": False, "updated_at": now}},
        )
        deactivated = res.modified_count
    return {"added": added, "updated": updated, "deactivated": deactivated, "total_services": len(services)}


async def sync_items_for_all_user_tenants(user: dict) -> list:
    """Run the pricing→items sync across every tenant this user has access to.
    Used by the pricing-config save hook so a single save propagates across companies."""
    allowed: Iterable[str] = user.get("tenant_ids") or [DEFAULT_TENANT_ID]
    out = []
    for tid in allowed:
        res = await sync_items_from_pricing_for_tenant(user["id"], tid)
        out.append({"tenant_id": tid, **res})
    return out


@router.get("/items")
async def list_items(user: dict = Depends(get_current_user)):
    return await db.items.find(_scope(user), {"_id": 0}).sort("name", 1).to_list(2000)


@router.post("/items/sync-from-pricing")
async def sync_items_from_pricing(user: dict = Depends(require_admin)):
    """Manual trigger of the pricing→items sync for the active tenant only."""
    tid = user.get("active_tenant_id") or DEFAULT_TENANT_ID
    res = await sync_items_from_pricing_for_tenant(user["id"], tid)
    return {"ok": True, **res}


@router.post("/items")
async def create_item(body: ItemIn, user: dict = Depends(get_current_user)):
    doc = body.model_dump()
    doc["id"] = str(uuid.uuid4())
    doc["owner_id"] = user["id"]
    doc["tenant_id"] = user.get("active_tenant_id") or DEFAULT_TENANT_ID
    doc["created_at"] = datetime.now(timezone.utc).isoformat()
    await db.items.insert_one(doc)
    doc.pop("_id", None)
    return doc


@router.put("/items/{iid}")
async def update_item(iid: str, body: ItemIn, user: dict = Depends(get_current_user)):
    res = await db.items.update_one({"id": iid, "owner_id": user["id"]}, {"$set": body.model_dump()})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Not found")
    return await db.items.find_one({"id": iid}, {"_id": 0})


@router.delete("/items/{iid}")
async def delete_item(iid: str, user: dict = Depends(get_current_user)):
    res = await db.items.delete_one({"id": iid, "owner_id": user["id"]})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Not found")
    return {"ok": True}
