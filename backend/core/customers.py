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


async def _find_existing_customer(tenant_id: str, email_norm: str, phone_norm: str) -> str:
    """Dedupe lookup: email exact match first, then phone-digits via $expr.

    Phone-digits matching tolerates legacy formatted entries like
    "(705) 999-0001" by computing digits-only on the stored doc via
    `$regexFindAll` + reduce-concat."""
    if email_norm:
        existing = await db.customers.find_one(
            {"tenant_id": tenant_id, "email": {"$regex": f"^{email_norm}$", "$options": "i"}},
            {"_id": 0, "id": 1},
        )
        if existing and existing.get("id"):
            return existing["id"]

    if phone_norm and len(phone_norm) >= 7:
        existing = await db.customers.find_one(
            {
                "tenant_id": tenant_id,
                "$expr": {
                    "$eq": [
                        {
                            "$reduce": {
                                "input": {
                                    "$regexFindAll": {
                                        "input": {"$ifNull": ["$phone", ""]},
                                        "regex": "[0-9]",
                                    }
                                },
                                "initialValue": "",
                                "in": {"$concat": ["$$value", "$$this.match"]},
                            }
                        },
                        phone_norm,
                    ]
                },
            },
            {"_id": 0, "id": 1},
        )
        if existing and existing.get("id"):
            return existing["id"]
    return ""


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
    2. Else dedupe within the same tenant by email OR phone-digits.
       Phone-digits matching tolerates legacy formatted entries like
       "(705) 999-0001" by computing a digits-only `phone_digits` on the
       stored doc via `$expr` + `$regexFindAll`.
    3. Else create a new Customer with the captured info and tag `source`.
    Returns the resolved customer_id (always non-empty on success).
    """
    if customer_id:
        return customer_id

    # Public intake paths don't carry owner_id — derive it from the tenant.
    if not owner_id:
        owner_id = await _resolve_owner_for_tenant(tenant_id)

    phone_norm = "".join(ch for ch in (phone or "") if ch.isdigit())
    email_norm = (email or "").strip().lower()

    existing_id = await _find_existing_customer(tenant_id, email_norm, phone_norm)
    if existing_id:
        return existing_id

    new_id = str(uuid.uuid4())
    doc = {
        "id": new_id,
        "name": name or (email or phone or "Unknown"),
        "email": email or "",
        "phone": phone or "",
        # Store the normalised digits-only phone alongside the original so future
        # dedupe lookups and search-by-phone screens stay fast.
        "phone_digits": phone_norm,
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
