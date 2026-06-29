"""Shared customer helpers used across quote / lead intake paths."""
from __future__ import annotations

import uuid
from datetime import datetime, timezone
from core.state import db


async def _resolve_owner_for_tenant(tenant_id: str) -> str:
    """For unauthenticated intake paths (public quote wizard, partner pages),
    derive the owner_id by looking up the first admin user whose `tenant_ids`
    list contains this tenant. Falls back to an empty string if not found."""
    if not tenant_id:
        return ""
    u = await db.users.find_one(
        {"role": {"$in": ["owner", "admin"]}, "tenant_ids": tenant_id},
        {"_id": 0, "id": 1},
    )
    return (u or {}).get("id") or ""


async def ensure_customer_for_lead(
    *,
    customer_id: str,
    name: str,
    email: str,
    phone: str,
    street: str = "",
    city: str = "",
    postal: str = "",
    notes: str = "",
    tenant_id: str,
    owner_id: str = "",
    source: str = "lead",
    kind: str = "residential",
    business_name: str = "",
) -> str:
    """Resolve (or create) a Customer record for any lead source.

    1. If `customer_id` is already provided, reuse it.
    2. Else dedupe within the same tenant by phone-digits or email.
    3. Else create a new Customer with the captured info and tag `source`.
    Returns the resolved customer_id (always non-empty on success).
    """
    if customer_id:
        return customer_id

    # Public intake paths don't carry owner_id — derive it from the tenant.
    if not owner_id:
        owner_id = await _resolve_owner_for_tenant(tenant_id)

    phone_norm = "".join(ch for ch in (phone or "") if ch.isdigit())
    base_q: dict = {"tenant_id": tenant_id}
    if owner_id:
        base_q["owner_id"] = owner_id
    or_clauses = []
    if phone_norm:
        or_clauses.append({"phone": {"$regex": phone_norm}})
    if email:
        or_clauses.append({"email": email})
    if or_clauses:
        existing = await db.customers.find_one({**base_q, "$or": or_clauses}, {"_id": 0})
        if existing and existing.get("id"):
            return existing["id"]

    new_id = str(uuid.uuid4())
    doc = {
        "id": new_id,
        "name": name or (email or phone or "Unknown"),
        "email": email or "",
        "phone": phone or "",
        "address": ", ".join([p for p in [street, city, postal] if p]),
        "billing_address": {
            "street": street or "",
            "city": city or "",
            "province": "ON",
            "postal_code": postal or "",
        },
        "service_addresses": [],
        "additional_contacts": [],
        "kind": kind,
        "business_name": business_name or "",
        "notes": notes or "",
        "tenant_id": tenant_id,
        "owner_id": owner_id,
        "created_at": datetime.now(timezone.utc).isoformat(),
        "source": source,
    }
    await db.customers.insert_one(doc)
    return new_id
