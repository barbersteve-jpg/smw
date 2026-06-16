"""
Tenant model + helpers for multi-tenant operation.

Phase 1: this module is plumbing only. The app continues to behave as
single-tenant from the UI's perspective. Every write now stamps a
`tenant_id` so future tenants can be onboarded cleanly.

Public surface:
    DEFAULT_TENANT_ID = "smw"
    async def ensure_default_tenant(db) -> None
    async def get_active_tenant(db, user) -> dict          (always returns SMW today)
    async def get_tenant_by_id(db, tenant_id) -> dict|None
    async def stamp_existing_records(db) -> dict[str, int]  (idempotent migration)
    async def render_branding(db, tenant_id) -> dict        (PDF / email branding)
"""
from __future__ import annotations

import logging
import os
from datetime import datetime, timezone
from typing import Any, Optional

from fastapi import HTTPException

DEFAULT_TENANT_ID = "smw"

# Collections that gain a tenant_id field. Each entry maps the field used to
# select records (so we can stamp existing data) to the collection name.
TENANTED_COLLECTIONS = [
    "customers",
    "jobs",
    "invoices",
    "quotes",
    "estimates",
    "items",
    "staff",
    "partners",
    "demo_requests",       # lead pipeline
    "form_templates",
    "form_submissions",
    "pricing_config",
    "zoho_connections",
    "zoho_sync_log",
]

# Hardcoded seed for the default SMW tenant. Loaded on startup if the
# `tenants` collection is empty. Branding values mirror the legacy hardcoded
# strings from invoice_pdf.py / estimate_pdf.py / server._email_signature.
DEFAULT_SMW_TENANT: dict = {
    "id": DEFAULT_TENANT_ID,
    "slug": "smw",
    "name": "Simcoe Mobile Wash",
    "business_name": "Simcoe Mobile Wash",
    "tagline": "Hot & Cold Water Power Washing",
    "brand_color": "#FF6611",
    "brand_color_secondary": "#0A192F",
    "logo_url": "https://customer-assets.emergentagent.com/job_service-dispatch-50/artifacts/8uvslvfw_SMW%20trunk%20sm-Photoroom.png",
    "phone": "705-431-6653",
    "phone_e164": "+17054316653",
    "email": "info@simcoemobilewash.com",
    "address_l1": "Simcoe County, Muskoka & York Region",
    "address_l2": "Barrie, ON",
    "website": "https://www.simcoemobilewash.com",
    "serving_since": "2012",
    "hst_number": "",
    "currency": "CAD",
    # Per-tenant integration credentials. Each block is optional and falls
    # back to the global env vars when empty (preserves current SMW behavior).
    "integrations": {
        "stripe": {"secret_key": "", "webhook_secret": ""},
        "twilio": {"account_sid": "", "auth_token": "", "from": ""},
        "ms_graph": {"tenant_id": "", "client_id": "", "client_secret": "", "from_address": ""},
        "zoho": {"region": "ca"},
    },
    "created_at": datetime.now(timezone.utc).isoformat(),
}


async def ensure_default_tenant(db) -> dict:
    """Idempotently create the default SMW tenant. Returns the doc."""
    existing = await db.tenants.find_one({"id": DEFAULT_TENANT_ID}, {"_id": 0})
    if existing:
        return existing
    # Pull the live HST number from pricing_config if already set
    pricing = await db.pricing_config.find_one({"id": "default"}, {"hst_number": 1}) or {}
    doc = {**DEFAULT_SMW_TENANT, "hst_number": (pricing.get("hst_number") or "").strip()}
    await db.tenants.insert_one(doc)
    logging.info("Created default tenant '%s'", DEFAULT_TENANT_ID)
    return doc


async def stamp_existing_records(db) -> dict[str, int]:
    """One-time migration: stamp every existing record in the tenanted
    collections with tenant_id = DEFAULT_TENANT_ID. Safe to re-run."""
    counts: dict[str, int] = {}
    for coll in TENANTED_COLLECTIONS:
        try:
            result = await db[coll].update_many(
                {"tenant_id": {"$in": [None, ""]}},
                {"$set": {"tenant_id": DEFAULT_TENANT_ID}},
            )
            counts[coll] = result.modified_count
        except Exception as e:
            logging.warning("Tenant stamp on %s failed: %s", coll, e)
            counts[coll] = -1
    # Also stamp existing user docs with default tenant access
    try:
        await db.users.update_many(
            {"tenant_ids": {"$exists": False}},
            {"$set": {"tenant_ids": [DEFAULT_TENANT_ID], "active_tenant_id": DEFAULT_TENANT_ID}},
        )
    except Exception as e:
        logging.warning("Tenant stamp on users failed: %s", e)
    return counts


async def get_tenant_by_id(db, tenant_id: str) -> Optional[dict]:
    if not tenant_id:
        return None
    return await db.tenants.find_one({"id": tenant_id}, {"_id": 0})


async def get_active_tenant(db, user: Optional[dict] = None) -> dict:
    """Resolve the tenant for the current request.

    Phase 1: always returns the SMW tenant. Phase 2 will look at
    `user.active_tenant_id` and the `X-Tenant-Id` header.
    """
    if user is not None:
        active = user.get("active_tenant_id") or DEFAULT_TENANT_ID
    else:
        active = DEFAULT_TENANT_ID
    doc = await get_tenant_by_id(db, active)
    if not doc:
        doc = await get_tenant_by_id(db, DEFAULT_TENANT_ID)
    if not doc:
        # Last resort — return the in-memory default so PDFs/emails never blow up
        return DEFAULT_SMW_TENANT
    return doc


async def render_branding(db, tenant_id: Optional[str] = None) -> dict:
    """Returns the branding payload used by PDF builders and email signature.
    Keys match the legacy SMW dicts so callers need minimal changes."""
    t = await get_tenant_by_id(db, tenant_id or DEFAULT_TENANT_ID) or DEFAULT_SMW_TENANT
    return {
        "name": t.get("business_name") or t.get("name") or "",
        "tagline": t.get("tagline") or "",
        "logo_url": t.get("logo_url") or "",
        "brand_color": t.get("brand_color") or "#FF6611",
        "address_l1": t.get("address_l1") or "",
        "address_l2": t.get("address_l2") or "",
        "email": t.get("email") or "",
        "phone": t.get("phone") or "",
        "phone_e164": t.get("phone_e164") or "",
        "website": t.get("website") or "",
        "serving_since": t.get("serving_since") or "",
        "hst_number": t.get("hst_number") or "",
        "currency": t.get("currency") or "CAD",
    }


# ----------------------------- routes -------------------------------------
def register_routes(api, get_current_user, require_admin, db, on_tenant_changed=None) -> None:  # noqa: ANN001
    """Mount /api/tenants endpoints. Tenant switching is read-only in Phase 1.

    `on_tenant_changed(tenant_id)` is called whenever a tenant is created/edited
    so callers can refresh in-memory branding caches.
    """
    from fastapi import APIRouter, Depends

    async def _notify(tid: str) -> None:
        if on_tenant_changed:
            try:
                await on_tenant_changed(tid)
            except Exception as e:  # noqa: BLE001
                logging.warning("on_tenant_changed failed for %s: %s", tid, e)

    router = APIRouter(prefix="/tenants", tags=["tenants"])

    @router.get("")
    async def list_tenants(user: dict = Depends(get_current_user)):
        allowed = user.get("tenant_ids") or [DEFAULT_TENANT_ID]
        cur = db.tenants.find({"id": {"$in": allowed}}, {"_id": 0}).sort("name", 1)
        return await cur.to_list(length=20)

    @router.get("/active")
    async def get_active(user: dict = Depends(get_current_user)):
        t = await get_active_tenant(db, user)
        return t

    @router.post("")
    async def create_tenant(payload: dict, user: dict = Depends(require_admin)):
        slug = (payload.get("slug") or "").strip().lower().replace(" ", "-")
        name = (payload.get("name") or "").strip()
        if not slug or not name:
            raise HTTPException(status_code=400, detail="slug and name are required")
        if await db.tenants.find_one({"id": slug}):
            raise HTTPException(status_code=409, detail=f"Tenant '{slug}' already exists")
        doc = {
            **DEFAULT_SMW_TENANT,
            **payload,
            "id": slug,
            "slug": slug,
            "created_at": datetime.now(timezone.utc).isoformat(),
        }
        await db.tenants.insert_one(doc)
        # Grant the creating user access
        await db.users.update_one(
            {"id": user["id"]},
            {"$addToSet": {"tenant_ids": slug}},
        )
        doc.pop("_id", None)
        await _notify(slug)
        return doc

    @router.put("/{tenant_id}")
    async def update_tenant(tenant_id: str, payload: dict, user: dict = Depends(require_admin)):
        # Only allow updating fields the admin is supposed to manage
        allowed_keys = {
            "name", "business_name", "tagline", "brand_color", "brand_color_secondary",
            "logo_url", "phone", "phone_e164", "email", "address_l1", "address_l2",
            "website", "serving_since", "hst_number", "currency", "integrations",
        }
        update = {k: v for k, v in payload.items() if k in allowed_keys}
        if not update:
            raise HTTPException(status_code=400, detail="No editable fields in payload")
        res = await db.tenants.update_one({"id": tenant_id}, {"$set": update})
        if res.matched_count == 0:
            raise HTTPException(status_code=404, detail="Tenant not found")
        await _notify(tenant_id)
        return await db.tenants.find_one({"id": tenant_id}, {"_id": 0})

    api.include_router(router)
