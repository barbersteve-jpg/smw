"""Items (services / products) CRUD + sync from pricing config."""
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException

from core.state import db
from core.security import get_current_user, require_admin, _scope
from tenant import DEFAULT_TENANT_ID
from models import ItemIn


router = APIRouter()


@router.get("/items")
async def list_items(user: dict = Depends(get_current_user)):
    return await db.items.find(_scope(user), {"_id": 0}).sort("name", 1).to_list(2000)


@router.post("/items/sync-from-pricing")
async def sync_items_from_pricing(user: dict = Depends(require_admin)):
    """Mirror the active tenant's pricing-config services into the items catalog
    so they can be picked when building Estimates.

    Idempotent: items previously sourced from a pricing service (`source_service_key`
    set) are updated in place; items added manually are left untouched. Each service
    becomes one item with `type='service'`, `price=fixed_price` (or `min_price`),
    and the tenant's default tax rate."""
    tid = user.get("active_tenant_id") or DEFAULT_TENANT_ID
    cfg = await db.pricing_config.find_one({"id": "default"}, {"_id": 0}) or {}
    services = cfg.get("services") or []
    tax_pct = float(cfg.get("tax_rate", 0.13)) * 100
    added = 0
    updated = 0
    now = datetime.now(timezone.utc).isoformat()
    for s in services:
        key = s.get("key")
        if not key:
            continue
        price = s.get("fixed_price") or s.get("min_price") or 0
        existing = await db.items.find_one({
            "owner_id": user["id"],
            "tenant_id": tid,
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
                "owner_id": user["id"],
                "tenant_id": tid,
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
    return {"ok": True, "added": added, "updated": updated, "total_services": len(services)}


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
