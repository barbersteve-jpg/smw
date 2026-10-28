from dotenv import load_dotenv
from pathlib import Path

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

import os
import uuid
import logging
import re
import secrets
import httpx
from datetime import datetime, timezone, timedelta, date
import asyncio
from typing import List, Optional, Dict, Any

from fastapi import FastAPI, APIRouter, Request, Response, HTTPException, Depends, BackgroundTasks, UploadFile, File, Form
from fastapi.responses import JSONResponse, Response as FastAPIResponse
from starlette.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field, EmailStr

from emergentintegrations.payments.stripe.checkout import (
    StripeCheckout,
    CheckoutSessionResponse,
    CheckoutStatusResponse,
    CheckoutSessionRequest,
)

from quote_pdf import build_quote_pdf
from estimate_pdf import build_estimate_pdf
from form_pdf import build_form_submission_pdf
from invoice_pdf import build_invoice_pdf
import base64
import json
from square_payments import square_enabled, create_invoice_payment_link, get_order_payment_state
from work_order_pdf import build_work_order_pdf
from notifications import send_sms_safe, send_email_with_attachment
from zoho_integration import (
    register_routes as register_zoho_routes,
    schedule_customer_sync,
    schedule_invoice_sync,
    schedule_payment_sync,
)
from tenant import (
    DEFAULT_TENANT_ID,
    ensure_default_tenant,
    stamp_existing_records,
    get_active_tenant,
    render_branding,
    register_routes as register_tenant_routes,
)

# Shared infrastructure (extracted from this file in 2026-06-16 refactor)
from core.state import (
    db,
    client,
    JWT_ALGORITHM,
    JWT_SECRET,
    STRIPE_API_KEY,
    SMW_LOGO_URL,
    _HST_CACHE,
    _BRANDING_CACHE,
    PRICING_PLANS,
)
from core.security import (
    hash_password,
    verify_password,
    create_access_token,
    create_refresh_token,
    set_auth_cookies,
    clear_auth_cookies,
    serialize_user,
    get_current_user,
    require_admin,
    _scope,
)
from core.email_branding import (
    _email_signature,
    _branding_for,
    _with_signature,
    _ms_graph_token,
    _send_owner_email,
    _send_customer_email,
)
from core.customers import ensure_customer_for_lead
from models import (
    RegisterRequest,
    LoginRequest,
    Address,
    ContactPerson,
    CustomerIn,
    FormField,
    FormSection,
    FormTemplateIn,
    FormSubmissionIn,
    ItemIn,
    EstimateLineItem,
    EstimateIn,
    EstimateApproveIn,
    JobIn,
    StaffIn,
    InvoiceIn,
    InvoiceSendOut,
    InvoicePayIn,
    PaymentRequestIn,
    DemoRequestIn,
    LeadStartIn,
    ResidentialQuoteIn,
    CommercialQuoteIn,
    ApproveQuoteIn,
    CheckoutRequest,
    SmsRequest,
    EmailRequest,
    PartnerIn,
    ExternalCustomerIn,
    ExternalApprovedQuoteIn,
)


# ---------------------------- App ----------------------------
app = FastAPI(title="Simcoe Mobile Wash API")
api = APIRouter(prefix="/api")


async def _set_active_tenant_route(payload: dict, user: dict) -> dict:
    """Persist the user's active tenant. Called by /api/users/me/active-tenant."""
    target = (payload or {}).get("tenant_id") or ""
    allowed = user.get("tenant_ids") or [DEFAULT_TENANT_ID]
    if target not in allowed:
        raise HTTPException(status_code=403, detail="No access to that tenant")
    await db.users.update_one({"id": user["id"]}, {"$set": {"active_tenant_id": target}})
    return {"ok": True, "active_tenant_id": target}

# ---------------------------- Health ----------------------------
@api.get("/")
async def root():
    return {"message": "Simcoe Mobile Wash API"}

# ---------------------------- Customers CRUD ----------------------------
@api.get("/customers")
async def list_customers(user: dict = Depends(get_current_user)):
    # Slim projection: exclude heavy fields (form data, notes, per-address access
    # codes/notes) that the list view never renders. Drops the payload from
    # ~1.5 MB to ~250 KB for 2000 customers, which unfreezes the browser.
    projection = {
        "_id": 0,
        "id": 1,
        "name": 1,
        "first_name": 1,
        "last_name": 1,
        "business_name": 1,
        "kind": 1,
        "email": 1,
        "phone": 1,
        "phone_alt": 1,
        "group": 1,
        "address": 1,
        "billing_address.city": 1,
        "additional_contacts.name": 1,
        "additional_contacts.email": 1,
        "service_addresses_count": {"$size": {"$ifNull": ["$service_addresses", []]}},
        "created_at": 1,
    }
    pipeline = [
        {"$match": _scope(user)},
        {"$sort": {"created_at": -1}},
        {"$project": projection},
    ]
    docs = await db.customers.aggregate(pipeline).to_list(20000)
    return docs


@api.get("/customers/all-tenants")
async def list_customers_all_tenants(user: dict = Depends(get_current_user)):
    """Customers across every tenant this user owns, decorated with tenant
    name + brand color. Used by surfaces that need to span workspaces — e.g.
    the Forms screen, where fleet/commercial customers live in SMW but the
    admin may be on the Scoop It workspace."""
    allowed = user.get("tenant_ids") or [DEFAULT_TENANT_ID]
    docs = await db.customers.find(
        {"owner_id": user["id"], "tenant_id": {"$in": allowed}},
        {"_id": 0},
    ).sort("created_at", -1).to_list(20000)
    tenants = await db.tenants.find({"id": {"$in": allowed}}, {"_id": 0}).to_list(20)
    tmap = {t["id"]: t for t in tenants}
    default_color = "#FF6611"
    for c in docs:
        tid = c.get("tenant_id") or DEFAULT_TENANT_ID
        t = tmap.get(tid) or {}
        c["tenant_name"] = t.get("name") or t.get("business_name") or tid
        c["tenant_brand_color"] = t.get("brand_color") or default_color
    return docs


@api.get("/customers/{customer_id}")
async def get_customer(customer_id: str, user: dict = Depends(get_current_user)):
    """Customer profile fetch. Scoped by the tenants this user has access to
    so a SMW customer is visible from the Scoop It workspace (the user owns
    both). Also includes records with empty `owner_id` (created by public-quote
    intake before a tenant owner could be resolved) — without this fallback
    those customers would be invisible to the profile page."""
    allowed_tenants = user.get("tenant_ids") or []
    if user.get("active_tenant_id") and user["active_tenant_id"] not in allowed_tenants:
        allowed_tenants = allowed_tenants + [user["active_tenant_id"]]
    if not allowed_tenants:
        allowed_tenants = [DEFAULT_TENANT_ID]
    doc = await db.customers.find_one(
        {
            "id": customer_id,
            "$or": [
                {"owner_id": user["id"]},
                {"tenant_id": {"$in": allowed_tenants}},
            ],
        },
        {"_id": 0},
    )
    if not doc:
        raise HTTPException(status_code=404, detail="Customer not found")
    return doc

def _normalize_customer_payload(doc: dict) -> dict:
    """Derive legacy fields so older surfaces (jobs, invoices) keep working."""
    fn = (doc.get("first_name") or "").strip()
    ln = (doc.get("last_name") or "").strip()
    combined = (fn + " " + ln).strip()
    if not doc.get("name") and combined:
        doc["name"] = combined
    elif doc.get("name") and not (fn or ln):
        # split a "First Last" name into parts for nicer editing later
        parts = doc["name"].split(" ", 1)
        if not doc.get("first_name"):
            doc["first_name"] = parts[0]
        if len(parts) > 1 and not doc.get("last_name"):
            doc["last_name"] = parts[1]
    billing = doc.get("billing_address") or {}
    if billing and not doc.get("address"):
        bits = [billing.get("street", ""), billing.get("city", ""), billing.get("province", ""), billing.get("postal_code", "")]
        doc["address"] = ", ".join([b for b in bits if b])
    return doc


@api.post("/customers")
async def create_customer(body: CustomerIn, background: BackgroundTasks, user: dict = Depends(get_current_user)):
    doc = body.model_dump()
    doc = _normalize_customer_payload(doc)
    doc["id"] = str(uuid.uuid4())
    doc["owner_id"] = user["id"]
    doc["tenant_id"] = user.get("active_tenant_id") or DEFAULT_TENANT_ID
    doc["created_at"] = datetime.now(timezone.utc).isoformat()
    await db.customers.insert_one(doc)
    doc.pop("_id", None)
    schedule_customer_sync(background, db, user["id"], doc["id"])
    return doc

@api.put("/customers/{customer_id}")
async def update_customer(customer_id: str, body: CustomerIn, background: BackgroundTasks, user: dict = Depends(get_current_user)):
    # exclude_unset: only update fields the caller actually sent. Prevents
    # partial updates (e.g. Forms page saving form_recipient_email) from
    # resetting billing_address / service_addresses to model defaults.
    payload = _normalize_customer_payload(body.model_dump(exclude_unset=True))
    res = await db.customers.update_one(
        {"id": customer_id, "owner_id": user["id"]},
        {"$set": payload},
    )
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Not found")
    doc = await db.customers.find_one({"id": customer_id}, {"_id": 0})
    schedule_customer_sync(background, db, user["id"], customer_id)
    return doc

@api.delete("/customers/{customer_id}")
async def delete_customer(customer_id: str, user: dict = Depends(get_current_user)):
    res = await db.customers.delete_one({"id": customer_id, "owner_id": user["id"]})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Not found")
    return {"ok": True}


@api.post("/customers/merge")
async def merge_customers(body: dict, user: dict = Depends(get_current_user)):
    """Merge two customer profiles into one.
    Body: {keeper_id, loser_id}
    - Fills blank fields on the keeper from the loser (keeper values always win).
    - Reassigns every record that referenced the loser (jobs, estimates, invoices,
      leads, form submissions, doc views) to the keeper.
    - Appends an audit note on the keeper ("Merged from <name> (<id[:8]>) on <date>").
    - Hard-deletes the loser.
    Idempotent per (keeper, loser) since the second call finds no loser and 404s."""
    keeper_id = (body or {}).get("keeper_id")
    loser_id = (body or {}).get("loser_id")
    if not keeper_id or not loser_id:
        raise HTTPException(status_code=400, detail="keeper_id and loser_id are required")
    if keeper_id == loser_id:
        raise HTTPException(status_code=400, detail="keeper and loser cannot be the same customer")

    keeper = await db.customers.find_one({"id": keeper_id, **_scope(user)}, {"_id": 0})
    loser = await db.customers.find_one({"id": loser_id, **_scope(user)}, {"_id": 0})
    if not keeper or not loser:
        raise HTTPException(status_code=404, detail="One or both customers not found")
    # Prevent cross-tenant merges — data integrity + billing correctness
    if (keeper.get("tenant_id") or DEFAULT_TENANT_ID) != (loser.get("tenant_id") or DEFAULT_TENANT_ID):
        raise HTTPException(status_code=400, detail="Cannot merge customers from different workspaces")

    # Fill blanks on keeper from loser (keeper values always win)
    mergeable_fields = (
        "first_name", "last_name", "name", "email", "phone", "phone_e164",
        "street_address", "address_l1", "address_l2", "city", "province", "state",
        "postal_code", "postal", "country", "company_name", "notes",
        "customer_since", "referral_source", "tags", "email_ok", "sms_ok",
        # Nested Markate-style structures
        "billing_address", "service_addresses", "additional_contacts",
        "kind", "group", "phone_alt", "address",
    )
    def _is_blank(v) -> bool:
        """True for None/''/empty containers AND for structurally-empty nested
        dicts (e.g. an Address with all-blank fields — Pydantic defaults keys
        to '', so `{} == v` is False but the dict is still functionally empty)."""
        if v in (None, "", [], {}):
            return True
        if isinstance(v, dict):
            return not any(v.values())
        if isinstance(v, list):
            return len(v) == 0
        return False

    fill: dict = {}
    for f in mergeable_fields:
        keeper_val = keeper.get(f)
        loser_val = loser.get(f)
        if _is_blank(keeper_val) and not _is_blank(loser_val):
            fill[f] = loser_val

    # Reassign every dependent record from loser → keeper
    reassigns = {
        "jobs": await db.jobs.update_many({"customer_id": loser_id}, {"$set": {"customer_id": keeper_id}}),
        "estimates": await db.estimates.update_many({"customer_id": loser_id}, {"$set": {"customer_id": keeper_id}}),
        "invoices": await db.invoices.update_many({"customer_id": loser_id}, {"$set": {"customer_id": keeper_id}}),
        "leads": await db.leads.update_many({"customer_id": loser_id}, {"$set": {"customer_id": keeper_id}}),
        "form_submissions": await db.form_submissions.update_many(
            {"target_type": "customer", "target_id": loser_id},
            {"$set": {"target_id": keeper_id}},
        ),
        "doc_views": await db.doc_views.update_many(
            {"customer_id": loser_id},
            {"$set": {"customer_id": keeper_id}},
        ),
    }
    moved = {k: v.modified_count for k, v in reassigns.items()}

    # Audit note on keeper — human-readable so office staff know what happened
    loser_label = (loser.get("name") or (f"{loser.get('first_name','')} {loser.get('last_name','')}").strip() or loser_id[:8])
    today = datetime.now(timezone.utc).strftime("%b %d, %Y")
    audit_line = f"Merged from {loser_label} ({loser_id[:8]}) on {today}"
    prior_notes = (keeper.get("notes") or "").rstrip()
    merged_notes = (prior_notes + ("\n\n" if prior_notes else "") + audit_line) if audit_line else prior_notes
    fill["notes"] = merged_notes
    fill["updated_at"] = datetime.now(timezone.utc).isoformat()
    await db.customers.update_one({"id": keeper_id}, {"$set": fill})

    # Hard-delete the loser
    await db.customers.delete_one({"id": loser_id})

    return {"ok": True, "keeper_id": keeper_id, "moved": moved}


# ---------------------------- External API (API-key access) ----------------------------
# Lets outside programs (e.g. nexelautomation.com) create customers via a
# per-workspace secret key sent in the X-API-Key header. Keys are managed
# from Settings → API Access.

def _digits_only(s: Optional[str]) -> str:
    return "".join(ch for ch in (s or "") if ch.isdigit())


@api.get("/settings/api-keys")
async def list_api_keys(user: dict = Depends(require_admin)):
    allowed = user.get("tenant_ids") or [DEFAULT_TENANT_ID]
    return await db.api_keys.find(
        {"owner_id": user["id"], "tenant_id": {"$in": allowed}}, {"_id": 0}
    ).to_list(50)


@api.post("/settings/api-keys/{tenant_id}/regenerate")
async def regenerate_api_key(tenant_id: str, user: dict = Depends(require_admin)):
    allowed = user.get("tenant_ids") or [DEFAULT_TENANT_ID]
    if tenant_id not in allowed:
        raise HTTPException(status_code=403, detail="No access to that tenant")
    now = datetime.now(timezone.utc).isoformat()
    key = f"{tenant_id}_live_{secrets.token_urlsafe(32)}"
    existing = await db.api_keys.find_one({"owner_id": user["id"], "tenant_id": tenant_id})
    if existing:
        await db.api_keys.update_one({"id": existing["id"]}, {"$set": {"key": key, "rotated_at": now}})
    else:
        await db.api_keys.insert_one({
            "id": str(uuid.uuid4()), "owner_id": user["id"], "tenant_id": tenant_id,
            "key": key, "created_at": now, "rotated_at": None, "last_used_at": None,
        })
    return await db.api_keys.find_one({"owner_id": user["id"], "tenant_id": tenant_id}, {"_id": 0})


@api.delete("/settings/api-keys/{tenant_id}")
async def revoke_api_key(tenant_id: str, user: dict = Depends(require_admin)):
    res = await db.api_keys.delete_one({"owner_id": user["id"], "tenant_id": tenant_id})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="No API key for that workspace")
    return {"ok": True}


async def _require_api_key(request: Request) -> dict:
    key = (request.headers.get("X-API-Key") or "").strip()
    if not key:
        raise HTTPException(status_code=401, detail="Missing X-API-Key header")
    rec = await db.api_keys.find_one({"key": key}, {"_id": 0})
    if not rec:
        raise HTTPException(status_code=401, detail="Invalid API key")
    await db.api_keys.update_one(
        {"key": key}, {"$set": {"last_used_at": datetime.now(timezone.utc).isoformat()}}
    )
    return rec


async def _find_duplicate_customer(tenant_id: str, email: str, phone: str) -> Optional[str]:
    """Match by email (case-insensitive) or phone (last 10 digits) within a tenant."""
    email = (email or "").strip().lower()
    pd = _digits_only(phone)[-10:]
    if not email and not pd:
        return None
    cur = db.customers.find(
        {"tenant_id": tenant_id},
        {"_id": 0, "id": 1, "email": 1, "phone": 1, "phone_alt": 1},
    )
    async for c in cur:
        if email and (c.get("email") or "").strip().lower() == email:
            return c["id"]
        if pd and pd in (_digits_only(c.get("phone"))[-10:], _digits_only(c.get("phone_alt"))[-10:]):
            return c["id"]
    return None


@api.post("/external/customers")
async def external_create_customer(body: ExternalCustomerIn, request: Request, background: BackgroundTasks):
    rec = await _require_api_key(request)
    doc = body.model_dump()
    name = (doc.get("name") or "").strip() \
        or f"{(doc.get('first_name') or '').strip()} {(doc.get('last_name') or '').strip()}".strip() \
        or (doc.get("business_name") or "").strip()
    if not name:
        raise HTTPException(status_code=400, detail="Provide name, first_name/last_name, or business_name")
    dup_id = await _find_duplicate_customer(rec["tenant_id"], doc.get("email"), doc.get("phone"))
    if dup_id:
        existing = await db.customers.find_one({"id": dup_id}, {"_id": 0})
        return {"ok": True, "created": False, "customer_id": dup_id, "customer": existing}
    doc["name"] = name
    doc = _normalize_customer_payload(doc)
    doc["id"] = str(uuid.uuid4())
    doc["owner_id"] = rec["owner_id"]
    doc["tenant_id"] = rec["tenant_id"]
    doc["source"] = (doc.get("source") or "").strip() or "api"
    doc["created_at"] = datetime.now(timezone.utc).isoformat()
    await db.customers.insert_one(doc)
    doc.pop("_id", None)
    schedule_customer_sync(background, db, rec["owner_id"], doc["id"])
    return {"ok": True, "created": True, "customer_id": doc["id"], "customer": doc}


@api.post("/external/scoopit/approved-quote")
async def external_approved_quote(body: ExternalApprovedQuoteIn, request: Request, background: BackgroundTasks):
    """Nexel webhook: client with an APPROVED quote → Customer + Lead + unscheduled Work Order."""
    rec = await _require_api_key(request)
    tid = rec["tenant_id"]
    d = body.model_dump()
    name = (d.get("name") or "").strip() \
        or f"{(d.get('first_name') or '').strip()} {(d.get('last_name') or '').strip()}".strip()
    if not name:
        raise HTTPException(status_code=400, detail="Provide name or first_name/last_name")
    price = next((float(v) for v in (d.get("pricing"), d.get("price"), d.get("total"), d.get("monthly_total")) if v is not None), 0.0)
    notes = next((v.strip() for v in (d.get("notes"), d.get("note"), d.get("message")) if (v or "").strip()), "")
    d["notes"] = notes
    freq = (d.get("frequency") or "").strip().lower()
    dogs = d.get("dogs")
    now = datetime.now(timezone.utc).isoformat()

    # 1) Customer (deduped on email/phone)
    customer_id = await ensure_customer_for_lead(
        customer_id="", name=name,
        email=d.get("email") or "", phone=d.get("phone") or "",
        street=d.get("address") or "", city=d.get("city") or "",
        postal=d.get("postal_code") or "",
        notes=d.get("notes") or "",
        tenant_id=tid, source="nexel", kind="residential",
    )

    # 2) Lead in the pipeline — already approved, no GHL echo (it came FROM Nexel)
    lead = {
        "id": str(uuid.uuid4()),
        "tenant_id": tid,
        "type": "pet_waste" if (dogs or freq) else "general",
        "status": "approved",
        "source": "nexel",
        "name": name,
        "email": d.get("email") or "",
        "phone": d.get("phone") or "",
        "address": d.get("address") or "",
        "city": d.get("city") or "",
        "dogs": dogs,
        "frequency": freq,
        "message": d.get("notes") or "",
        "total": price,
        "customer_id": customer_id,
        "created_at": now,
    }
    await db.demo_requests.insert_one(dict(lead))

    # 3) Unscheduled Work Order attached to the customer & lead
    freq_label = {"weekly": "Weekly", "biweekly": "Bi-weekly", "onetime": "One-time"}.get(freq, freq.title() if freq else "")
    desc_bits = [b for b in [f"{dogs} dog{'s' if dogs and int(dogs) != 1 else ''}" if dogs else "", freq_label] if b]
    job = {
        "id": str(uuid.uuid4()),
        "owner_id": rec["owner_id"],
        "tenant_id": tid,
        "lead_id": lead["id"],
        "customer_id": customer_id,
        "customer_name": name,
        "customer_email": d.get("email") or "",
        "customer_phone": d.get("phone") or "",
        "title": ("Dog waste removal" if tid == "scoopit" else "Service") + (f" — {freq_label}" if freq_label else ""),
        "description": d.get("notes") or "",
        "address": ", ".join(x for x in [d.get("address") or "", d.get("city") or ""] if x),
        "price": round(price, 2),
        "subtotal": round(price, 2),
        "tax": 0.0,
        "discount": 0.0,
        "discount_label": "",
        "line_items": [{
            "name": "Dog waste removal" if tid == "scoopit" else "Service",
            "description": " · ".join(desc_bits),
            "qty": 1.0,
            "price": round(price, 2),
            "line_total": round(price, 2),
        }],
        "staff_ids": [],
        "scheduled_at": None,
        "status": "unscheduled",
        "recurrence": freq if freq in ("weekly", "biweekly") else "none",
        "recurrence_until": None,
        "parent_job_id": None,
        "source": "nexel",
        "created_at": now,
    }
    job["work_order_no"] = await _next_work_order_no(tid)
    await db.jobs.insert_one(job)

    schedule_customer_sync(background, db, rec["owner_id"], customer_id)
    return {
        "ok": True,
        "customer_id": customer_id,
        "lead_id": lead["id"],
        "job_id": job["id"],
        "work_order_no": job["work_order_no"],
        "status": "unscheduled",
    }



# ---------------------------- Customer CSV import (Markate-compatible) ----------------------------
def _parse_additional_contacts(raw: str) -> List[dict]:
    """Markate exports contacts as newline-separated lines: 'Name, email, mobile, phone' ('-' = empty)."""
    out = []
    for line in (raw or "").splitlines():
        parts = [p.strip() for p in line.split(",")]
        if len(parts) < 2:
            continue
        if len(parts) > 4:  # name itself contained commas
            parts = [",".join(parts[:-3]).strip()] + parts[-3:]
        while len(parts) < 4:
            parts.append("")
        name, email, mobile, phone = [("" if p == "-" else p) for p in parts[:4]]
        if not (name or email or mobile or phone):
            continue
        out.append({"name": name, "role": "", "email": email, "phone": mobile or phone})
    return out


def _row_to_customer(row: Dict[str, str], owner_id: str) -> dict:
    def g(k):
        return (row.get(k) or "").strip()
    company = g("Company")
    group = g("Group")
    first, last = g("First Name"), g("Last Name")
    display = g("Display Name") or company or f"{first} {last}".strip()
    if "fleet" in group.lower():
        kind = "fleet"
    elif company:
        kind = "commercial"
    else:
        kind = "residential"
    email, mobile, phone = g("Email"), g("Mobile"), g("Phone")

    def addr(prefix: str, label: str = "") -> Optional[dict]:
        street = g(f"{prefix} Street")
        if not street:
            return None
        return {
            "label": label, "street": street, "suite": g(f"{prefix} Suite/Unit"),
            "city": g(f"{prefix} City"), "province": g(f"{prefix} State"),
            "postal_code": g(f"{prefix} Zip"), "access_code": "", "notes": "",
        }

    service_addresses = []
    for i in range(1, 17):
        a = addr(f"Address-{i}", label=f"Location #{i}")
        if a:
            service_addresses.append(a)

    doc = {
        "id": str(uuid.uuid4()),
        "owner_id": owner_id,
        "name": display,
        "first_name": first,
        "last_name": last,
        "business_name": company,
        "email": email,
        "phone": mobile,
        "phone_alt": phone,
        "kind": kind,
        "group": group,
        "notes": g("Notes"),
        "notify_email": bool(email),
        "notify_sms": bool(mobile),
        "form_recipient_email": "",
        "additional_contacts": _parse_additional_contacts(row.get("Additional Contacts") or ""),
        "billing_address": addr("Address"),
        "service_addresses": service_addresses,
        "source": "csv_import",
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    return _normalize_customer_payload(doc)


@api.post("/customers/import")
async def import_customers(file: UploadFile = File(...), user: dict = Depends(get_current_user)):
    """Import customers from a CSV (Markate export format). Residential & commercial supported;
    commercial rows keep all their additional contacts. Duplicates (same email or same name) are skipped."""
    import csv as _csv
    import io as _io
    content = await file.read()
    try:
        text = content.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = content.decode("latin-1")
    reader = _csv.DictReader(_io.StringIO(text))
    if not reader.fieldnames or "Display Name" not in reader.fieldnames:
        raise HTTPException(status_code=400, detail="Unrecognized CSV format — expected a Markate customer export with a 'Display Name' column.")

    existing = await db.customers.find(_scope(user), {"_id": 0, "email": 1, "name": 1}).to_list(20000)
    seen_emails = {(c.get("email") or "").strip().lower() for c in existing if (c.get("email") or "").strip()}
    seen_names = {(c.get("name") or "").strip().lower() for c in existing if (c.get("name") or "").strip()}

    created, skipped, errors = 0, 0, []
    batch = []
    for idx, row in enumerate(reader, start=2):
        try:
            doc = _row_to_customer(row, user["id"])
            if not doc.get("name"):
                skipped += 1
                continue
            email_key = (doc.get("email") or "").strip().lower()
            name_key = doc["name"].strip().lower()
            if (email_key and email_key in seen_emails) or name_key in seen_names:
                skipped += 1
                continue
            if email_key:
                seen_emails.add(email_key)
            seen_names.add(name_key)
            batch.append(doc)
            created += 1
        except Exception as e:
            errors.append(f"Row {idx}: {e}")
    if batch:
        await db.customers.insert_many(batch)
    return {"total_rows": created + skipped + len(errors), "created": created, "skipped_duplicates": skipped, "errors": errors[:20]}


# ---------------------------- Customer-attached form templates ----------------------------
@api.put("/customers/{customer_id}/form")
async def upsert_customer_form(customer_id: str, body: FormTemplateIn, user: dict = Depends(get_current_user)):
    """Save/update the form template embedded inside a customer record."""
    customer = await db.customers.find_one({"id": customer_id, "owner_id": user["id"]})
    if not customer:
        raise HTTPException(status_code=404, detail="Customer not found")
    form_doc = body.model_dump()
    form_doc["updated_at"] = datetime.now(timezone.utc).isoformat()
    await db.customers.update_one({"id": customer_id, "owner_id": user["id"]}, {"$set": {"form": form_doc}})
    return form_doc


@api.delete("/customers/{customer_id}/form")
async def delete_customer_form(customer_id: str, user: dict = Depends(get_current_user)):
    res = await db.customers.update_one(
        {"id": customer_id, "owner_id": user["id"]},
        {"$unset": {"form": ""}},
    )
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Customer not found")
    return {"ok": True}


# ---------------------------- Public Form Filler ----------------------------
@api.get("/public/forms/customers")
async def list_form_customers():
    """Customers that have an active form template — used by the public form picker."""
    docs = await db.customers.find(
        {"form.active": {"$ne": False}, "form.sections": {"$exists": True, "$ne": []}},
        {"_id": 0, "id": 1, "name": 1, "form.title": 1, "form.description": 1, "form.active": 1, "kind": 1},
    ).sort("name", 1).to_list(500)
    out = []
    for d in docs:
        if d.get("form") and d["form"].get("active") is False:
            continue
        out.append({
            "id": d.get("id"),
            "name": d.get("name", ""),
            "form_title": (d.get("form") or {}).get("title", ""),
        })
    return out


@api.get("/public/forms/customers/{customer_id}")
async def get_public_customer_form(customer_id: str):
    customer = await db.customers.find_one({"id": customer_id}, {"_id": 0})
    if not customer or not customer.get("form") or not customer["form"].get("sections"):
        raise HTTPException(status_code=404, detail="Form not found")
    if customer["form"].get("active") is False:
        raise HTTPException(status_code=404, detail="Form not available")
    return {
        "customer_id": customer["id"],
        "customer_name": customer.get("name", ""),
        "form": customer["form"],
    }


@api.post("/public/forms/customers/{customer_id}/submit")
async def submit_public_form(customer_id: str, body: FormSubmissionIn, background: BackgroundTasks):
    customer = await db.customers.find_one({"id": customer_id})
    if not customer or not customer.get("form") or not customer["form"].get("sections"):
        raise HTTPException(status_code=404, detail="Form not found")
    template = customer["form"]
    if template.get("active") is False:
        raise HTTPException(status_code=403, detail="Form is no longer active")

    submission = {
        "id": str(uuid.uuid4()),
        "customer_id": customer_id,
        "customer_name": customer.get("name", ""),
        "owner_id": customer.get("owner_id"),
        "form_snapshot": template,  # capture so historical submissions stay accurate
        "form_title": template.get("title") or "Form",
        "tech_name": (body.tech_name or "").strip(),
        "tech_email": (body.tech_email or "").strip(),
        "data": body.data or {},
        "submitted_at": datetime.now(timezone.utc).isoformat(),
        "tenant_id": DEFAULT_TENANT_ID,
    }
    await db.form_submissions.insert_one(submission)
    submission.pop("_id", None)

    # Render PDF + email to forms@simcoemobilewash.com AND the client's stored recipient.
    try:
        pdf_bytes = build_form_submission_pdf(
            customer_name=submission["customer_name"],
            form_title=submission["form_title"],
            submission_id=submission["id"],
            tech_name=submission["tech_name"],
            tech_email=submission["tech_email"],
            submitted_at=submission["submitted_at"],
            sections=template.get("sections") or [],
            data=submission["data"],
        )
    except Exception as e:
        logging.warning(f"Form PDF build failed: {e}")
        pdf_bytes = None

    inbox = os.environ.get("FORMS_INBOX", "forms@simcoemobilewash.com")
    pdf_name = f"SMW-Form-{submission['id'][:8].upper()}.pdf"
    subj = f"{template.get('title') or 'Form'} — {submission['customer_name']} ({submission['submitted_at'][:10]})"

    html_body = _form_submission_email_html(submission)

    # Always to forms@ ; CC the client's stored recipient if set (or the tech's entered email)
    client_recipient = (customer.get("form_recipient_email") or "").strip()
    tech_recipient = submission["tech_email"]
    cc_list = [a for a in {client_recipient, tech_recipient} if a]

    background.add_task(
        send_email_with_attachment,
        to=inbox,
        subject=subj,
        html_body=_with_signature(html_body),
        attachment_bytes=pdf_bytes,
        attachment_name=pdf_name,
        cc=cc_list,
    )

    return {"ok": True, "submission_id": submission["id"]}


def _form_submission_email_html(submission: dict) -> str:
    title = submission.get("form_title") or "Form"
    return f"""
    <div style="font-family:-apple-system,Segoe UI,Arial,sans-serif;color:#0A192F;background:#F5F7FA;padding:24px">
      <div style="max-width:560px;margin:0 auto;background:#FFFFFF;border-radius:12px;overflow:hidden;border:1px solid #E5E7EB">
        <div style="background:#0A192F;padding:20px 28px;color:#FFFFFF">
          <div style="font-size:11px;letter-spacing:0.18em;text-transform:uppercase;color:rgba(255,255,255,0.7)">New form submission</div>
          <h1 style="margin:6px 0 0;font-size:22px">{title}</h1>
        </div>
        <div style="padding:24px 28px">
          <p style="margin:0 0 4px;color:#6B7280;font-size:12px;text-transform:uppercase;letter-spacing:0.12em;font-weight:700">Customer</p>
          <p style="margin:0 0 14px;font-size:16px;font-weight:700">{submission.get('customer_name','')}</p>
          <p style="margin:0 0 4px;color:#6B7280;font-size:12px;text-transform:uppercase;letter-spacing:0.12em;font-weight:700">Submitted by</p>
          <p style="margin:0 0 14px">{submission.get('tech_name','—')}{' · ' + submission.get('tech_email') if submission.get('tech_email') else ''}</p>
          <p style="margin:0 0 4px;color:#6B7280;font-size:12px;text-transform:uppercase;letter-spacing:0.12em;font-weight:700">Submitted at</p>
          <p style="margin:0 0 14px">{submission.get('submitted_at','')[:19].replace('T', ' ')} UTC</p>
          <p style="margin:18px 0 0;color:#4B5563;font-size:13px">A printable PDF copy is attached.</p>
        </div>
      </div>
    </div>
    """


# ---------------------------- Admin: form submissions ----------------------------
@api.get("/form-submissions")
async def list_form_submissions(user: dict = Depends(get_current_user), customer_id: Optional[str] = None):
    q = _scope(user)
    if customer_id:
        q["customer_id"] = customer_id
    docs = await db.form_submissions.find(q, {"_id": 0, "form_snapshot": 0}).sort("submitted_at", -1).to_list(500)
    return docs


@api.get("/form-submissions/wash-report")
async def wash_report(
    user: dict = Depends(get_current_user),
    start: Optional[str] = None,
    end: Optional[str] = None,
    customer_id: Optional[str] = None,
):
    """Flatten form submissions into one row per cleaned unit.

    For each submission in the date range:
      - walk every section of the embedded `form_snapshot`
      - for each `toggle_grid` field, iterate the options the tech actually
        TICKED (``submission.data[field_id]``) — options NOT in the array
        are skipped per the user's requirement ("do not include those not
        cleaned").

    Section ``title`` is the vehicle TYPE (e.g. "Straight Trucks"); the
    toggle_grid option is the unit NUMBER. The field ``f_date`` is used as
    the service date when present (falls back to ``submitted_at``).
    """
    q = _scope(user)
    if customer_id:
        q["customer_id"] = customer_id
    # Date filtering happens on service date below (not submitted_at), so we
    # fetch broadly and filter in Python. For typical fleet log volumes this
    # stays well under 10k rows.
    subs = await db.form_submissions.find(q, {"_id": 0}).sort("submitted_at", -1).to_list(5000)

    rows: List[Dict[str, Any]] = []
    for s in subs:
        data = s.get("data") or {}
        snap = s.get("form_snapshot") or {}
        # Pick service date: prefer any field whose id starts with "f_date" or type=="date",
        # fall back to submitted_at (date part).
        service_date = ""
        for sec in snap.get("sections") or []:
            for f in sec.get("fields") or []:
                if f.get("type") == "date":
                    v = data.get(f.get("id"))
                    if v:
                        service_date = str(v)[:10]
                        break
            if service_date:
                break
        if not service_date:
            service_date = (s.get("submitted_at") or "")[:10]
        if start and service_date < start:
            continue
        if end and service_date > end:
            continue

        # Aggregate every notes/text field across the whole form so each cleaned-unit row
        # carries the tech's comments for the visit. Format "<Field label>: <value>" and
        # join with " · " to keep CSV rows single-line.
        notes_parts: List[str] = []
        for sec_n in snap.get("sections") or []:
            for f_n in sec_n.get("fields") or []:
                if f_n.get("type") in ("text", "textarea"):
                    v = data.get(f_n.get("id"))
                    if v is None or (isinstance(v, str) and not v.strip()):
                        continue
                    lbl = (f_n.get("label") or "").strip()
                    val = str(v).strip().replace("\n", " ").replace("\r", " ")
                    notes_parts.append(f"{lbl}: {val}" if lbl else val)
        notes_combined = " · ".join(notes_parts)


        for sec in snap.get("sections") or []:
            vehicle_type = (sec.get("title") or "").strip() or "Other"
            fields = sec.get("fields") or []
            # Count checkbox fields in this section. A single standalone checkbox is
            # almost always a confirmation ("Arrived on time ✓"), NOT a unit. A section
            # with 2+ checkbox fields is the one-checkbox-per-unit pattern (FK Machinery,
            # some Barrie Welding variants) — in that case each ticked checkbox LABEL is
            # a cleaned unit. This mirrors FormFiller.jsx's grouping heuristic.
            checkbox_count = sum(1 for f in fields if f.get("type") == "checkbox")
            treat_checkbox_as_unit = checkbox_count >= 2
            for f in fields:
                ftype = f.get("type")
                field_label = (f.get("label") or "").strip()
                fid = f.get("id")

                if ftype == "toggle_grid":
                    cleaned_values = data.get(fid) or []
                    if not isinstance(cleaned_values, list):
                        continue
                    for unit in cleaned_values:
                        unit_str = str(unit).strip()
                        if not unit_str:
                            continue
                        rows.append({
                            "service_date": service_date,
                            "submission_id": s.get("id"),
                            "customer_id": s.get("customer_id"),
                            "customer_name": s.get("customer_name") or "",
                            "tech_name": s.get("tech_name") or "",
                            "vehicle_type": vehicle_type,
                            "field_label": field_label,
                            "unit": unit_str,
                            "form_title": s.get("form_title") or snap.get("title") or "",
                            "notes": notes_combined,
                        })

                elif ftype == "checkbox":
                    # One-checkbox-per-unit style: the checkbox LABEL is the unit identifier.
                    # Skip when NOT ticked ("do not include those not cleaned") and skip
                    # standalone confirmation checkboxes (section has only 1 checkbox).
                    if not treat_checkbox_as_unit:
                        continue
                    val = data.get(fid)
                    if not val:
                        continue
                    unit_str = field_label or "✓"
                    rows.append({
                        "service_date": service_date,
                        "submission_id": s.get("id"),
                        "customer_id": s.get("customer_id"),
                        "customer_name": s.get("customer_name") or "",
                        "tech_name": s.get("tech_name") or "",
                        "vehicle_type": vehicle_type,
                        "field_label": field_label,
                        "unit": unit_str,
                        "form_title": s.get("form_title") or snap.get("title") or "",
                        "notes": notes_combined,
                    })
    # Sort newest service date first, then by type/unit for stability
    rows.sort(key=lambda r: (r["service_date"], r["vehicle_type"], r["unit"]), reverse=True)

    # Build a type → count summary so the UI can show "Straight Trucks: 42" chips
    summary: Dict[str, int] = {}
    for r in rows:
        summary[r["vehicle_type"]] = summary.get(r["vehicle_type"], 0) + 1
    summary_sorted = sorted(
        [{"vehicle_type": k, "count": v} for k, v in summary.items()],
        key=lambda x: x["count"],
        reverse=True,
    )

    return {
        "rows": rows,
        "summary": summary_sorted,
        "total": len(rows),
        "start": start,
        "end": end,
    }


@api.get("/form-submissions/{sid}")
async def get_form_submission(sid: str, user: dict = Depends(get_current_user)):
    doc = await db.form_submissions.find_one({"id": sid, "owner_id": user["id"]}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Submission not found")
    return doc


@api.delete("/form-submissions/{sid}")
async def delete_form_submission(sid: str, user: dict = Depends(get_current_user)):
    res = await db.form_submissions.delete_one({"id": sid, "owner_id": user["id"]})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Submission not found")
    return {"ok": True}


@api.get("/form-submissions/{sid}/pdf")
async def download_form_submission_pdf(sid: str, user: dict = Depends(get_current_user)):
    doc = await db.form_submissions.find_one({"id": sid, "owner_id": user["id"]}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Submission not found")
    pdf_bytes = build_form_submission_pdf(
        customer_name=doc.get("customer_name", ""),
        form_title=doc.get("form_title", "Form"),
        submission_id=doc["id"],
        tech_name=doc.get("tech_name", ""),
        tech_email=doc.get("tech_email", ""),
        submitted_at=doc.get("submitted_at", ""),
        sections=(doc.get("form_snapshot") or {}).get("sections") or [],
        data=doc.get("data") or {},
    )
    return FastAPIResponse(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="SMW-Form-{sid[:8].upper()}.pdf"'},
    )

# ---------------------------- Staff (Resources) ----------------------------
# ---------------------------- Jobs (Work Orders) CRUD ----------------------------
RECURRENCE_DAYS = {"weekly": 7, "bi-weekly": 14, "monthly": 30}

def _expand_recurrence(base: dict) -> List[dict]:
    """Generate child occurrences for a recurring work order. Returns list of child docs (parent kept as-is)."""
    if base.get("recurrence") in (None, "", "none"):
        return []
    step_days = RECURRENCE_DAYS.get(base["recurrence"])
    if not step_days or not base.get("scheduled_at"):
        return []
    try:
        start = datetime.fromisoformat(base["scheduled_at"].replace("Z", "+00:00"))
    except Exception:
        return []
    until = None
    if base.get("recurrence_until"):
        try:
            until = datetime.fromisoformat(base["recurrence_until"].replace("Z", "+00:00"))
        except Exception:
            until = None
    if not until:
        until = start + timedelta(days=180)
    children = []
    next_dt = start + timedelta(days=step_days)
    max_count = 52  # safety cap
    while next_dt <= until and len(children) < max_count:
        child = dict(base)
        child.pop("_id", None)
        child["id"] = str(uuid.uuid4())
        child["scheduled_at"] = next_dt.isoformat()
        child["parent_job_id"] = base["id"]
        child["status"] = "scheduled"
        children.append(child)
        next_dt = next_dt + timedelta(days=step_days)
    return children

async def _purge_future_children(parent_id: str, owner_id: str):
    """Delete future children of a recurring parent (used on update)."""
    await db.jobs.delete_many({
        "owner_id": owner_id,
        "parent_job_id": parent_id,
        "status": {"$in": ["scheduled"]},
    })

@api.get("/jobs")
async def list_jobs(user: dict = Depends(get_current_user)):
    docs = await db.jobs.find(_scope(user), {"_id": 0}).sort("scheduled_at", 1).to_list(2000)
    return docs


@api.get("/jobs/all-tenants")
async def list_jobs_all_tenants(user: dict = Depends(get_current_user)):
    """Return jobs across every tenant this user has access to, each decorated with
    tenant name + brand color so the Schedule overlay can color-code by company.
    Used by the shared 'All Schedules' view."""
    allowed = user.get("tenant_ids") or [DEFAULT_TENANT_ID]
    # Pull jobs scoped by owner_id across all allowed tenants
    cur = db.jobs.find(
        {"owner_id": user["id"], "tenant_id": {"$in": allowed}},
        {"_id": 0},
    ).sort("scheduled_at", 1)
    jobs = await cur.to_list(5000)
    # Tenant lookup (one query)
    tenants = await db.tenants.find({"id": {"$in": allowed}}, {"_id": 0}).to_list(20)
    tmap = {t["id"]: t for t in tenants}
    default_color = "#FF6611"
    for j in jobs:
        tid = j.get("tenant_id") or DEFAULT_TENANT_ID
        t = tmap.get(tid) or {}
        j["tenant_name"] = t.get("name") or t.get("business_name") or tid
        j["tenant_brand_color"] = t.get("brand_color") or default_color
    return jobs

def _format_job_address(job: dict) -> str:
    """One-line address string for SMS / display. Prefers the snapshotted service_address."""
    sa = job.get("service_address") or {}
    if sa.get("street") or sa.get("city"):
        bits = [sa.get("street", ""), sa.get("suite", ""), sa.get("city", ""), sa.get("province", ""), sa.get("postal_code", "")]
        return ", ".join([b for b in bits if b])
    return job.get("address", "") or ""


def _validate_job_lines(doc: dict) -> None:
    """Work orders (Jobs) must have at least one priced line item so they can
    cleanly convert to an invoice with real amounts. Raises HTTP 400 otherwise.

    A line item counts as "priced" when it has a non-empty label/name AND a
    positive computed total (either an explicit `line_total`, or `qty * price`).

    Backward compat: legacy work orders that only set the flat `price` field
    (no `line_items` array — e.g. programmatic recurring jobs, older lead
    approvals) are still accepted. The invariant "items required" is enforced
    at the point where the UI actively builds a line-items array.
    """
    items = doc.get("line_items") or []
    if not items:
        # Legacy path: allow a flat non-zero price with no itemized breakdown.
        try:
            flat_price = float(doc.get("price") or 0)
        except (TypeError, ValueError):
            flat_price = 0.0
        if flat_price > 0:
            return
        raise HTTPException(
            status_code=400,
            detail="Please add at least one line item with a description and a price before saving. Work orders must have priced items so they can convert into invoices later.",
        )
    priced = []
    for li in items:
        label = str(li.get("label") or li.get("name") or "").strip()
        try:
            qty = float(li.get("qty") or 0)
        except (TypeError, ValueError):
            qty = 0.0
        try:
            price = float(li.get("price") or 0)
        except (TypeError, ValueError):
            price = 0.0
        try:
            line_total = float(li.get("line_total")) if li.get("line_total") is not None else qty * price
        except (TypeError, ValueError):
            line_total = qty * price
        if label and line_total > 0:
            priced.append(li)
    if not priced:
        raise HTTPException(
            status_code=400,
            detail="Please add at least one line item with a description and a price before saving. Work orders must have priced items so they can convert into invoices later.",
        )


def _normalize_job_address(doc: dict, customer: Optional[dict]) -> dict:
    """Sync the flat `address` field with the chosen service location.

    Resolution:
      service_address_key == "billing" → customer.billing_address
      service_address_key == "<idx>"   → customer.service_addresses[idx]
      service_address provided inline  → use as-is
    """
    if customer:
        key = doc.get("service_address_key") or ""
        chosen = None
        if key == "billing":
            chosen = customer.get("billing_address") or {}
        elif key.isdigit():
            idx = int(key)
            sa_list = customer.get("service_addresses") or []
            if 0 <= idx < len(sa_list):
                chosen = sa_list[idx]
        if chosen:
            doc["service_address"] = {**chosen}
    sa = doc.get("service_address") or {}
    if sa and (sa.get("street") or sa.get("city")):
        bits = [sa.get("street", ""), sa.get("city", ""), sa.get("province", ""), sa.get("postal_code", "")]
        doc["address"] = ", ".join([b for b in bits if b])
    return doc


async def _notify_customer_job_scheduled(
    job: dict,
    background: BackgroundTasks,
    customer: Optional[dict] = None,
) -> None:
    """Send the customer the "your service is scheduled for {date}" SMS + email.

    Called from both `POST /jobs` (Book Now / create-with-date) and the
    update endpoint when `scheduled_at` changes. Idempotent at the call-site
    level — caller decides whether transition warrants notifying. Skips
    silently if customer has no contact info on file.
    """
    if not job or not job.get("scheduled_at") or job.get("status") == "completed":
        return
    # Resolve customer contact: prefer customer record, fall back to lead
    cust = customer
    if not cust and job.get("customer_id"):
        cust = await db.customers.find_one({"id": job["customer_id"]}, {"_id": 0})
    phone = (cust or {}).get("phone") or ""
    email = (cust or {}).get("email") or ""
    first_name = ""
    if cust:
        first_name = cust.get("first_name") or (cust.get("name", "").split(" ")[0] if cust.get("name") else "")
    if (not phone or not first_name) and job.get("lead_id"):
        lead = await db.demo_requests.find_one({"id": job["lead_id"]}, {"_id": 0})
        if lead:
            phone = phone or lead.get("phone") or ""
            email = email or lead.get("email") or ""
            if not first_name:
                first_name = lead.get("first_name") or (lead.get("name", "").split(" ")[0] if lead.get("name") else "")

    if not phone and not email:
        return

    # Format scheduled date/time — always in the business's local timezone
    # so the customer sees "8:30 AM" instead of the raw UTC "12:30 PM".
    from core.timefmt import to_local
    when_dt = to_local(job["scheduled_at"])
    if when_dt is not None:
        when_date = when_dt.strftime("%a %b %d, %Y")
        when_time = when_dt.strftime("%-I:%M %p") if when_dt.hour or when_dt.minute else ""
    else:
        when_date = str(job["scheduled_at"])[:10]
        when_time = ""
    when_str = f"{when_date}{(' at ' + when_time) if when_time else ''}"

    address_str = _format_job_address(job)
    sa = job.get("service_address") or {}
    access = sa.get("access_code") or ""

    # Branding (tenant-aware: SMW vs Scoop It)
    branding = await _branding_for(job)
    biz_name = branding.get("name") or "Simcoe Mobile Wash"
    biz_phone = branding.get("phone") or "705-431-6653"
    brand_color = branding.get("brand_color") or "#FF6611"

    # ---- SMS ----
    if phone:
        extras = []
        if address_str:
            extras.append(f"Location: {address_str}")
        if access:
            extras.append(f"Access: {access}")
        extras_str = (" " + " · ".join(extras)) if extras else ""
        sms_body = (
            f"{biz_name}: Hi{(' ' + first_name) if first_name else ''}, your service is scheduled for {when_str}."
            f"{extras_str} Reply or call {biz_phone} to change."
        )
        background.add_task(send_sms_safe, phone, sms_body)

    # ---- Email ----
    if email:
        title_line = job.get("title") or "Power washing service"
        services_html = ""
        line_items = job.get("line_items") or []
        if line_items:
            rows = "".join(
                f'<tr><td style="padding:6px 0;color:#0A192F">{li.get("label","")}</td></tr>'
                for li in line_items
            )
            services_html = f'<table style="border-collapse:collapse;margin-top:8px">{rows}</table>'

        html = f"""
        <div style="font-family:-apple-system,Segoe UI,Arial,sans-serif;color:#0A192F;background:#F5F7FA;padding:24px">
          <div style="max-width:560px;margin:0 auto;background:#fff;border-radius:12px;overflow:hidden;border:1px solid #e5e7eb">
            <div style="background:{brand_color};padding:20px 28px;color:#fff">
              <div style="font-size:11px;letter-spacing:0.18em;text-transform:uppercase;opacity:.85">{biz_name}</div>
              <h1 style="margin:6px 0 0;font-size:22px">Your appointment is booked</h1>
            </div>
            <div style="padding:24px 28px">
              <p style="margin:0 0 14px">Hi {first_name or 'there'}, thanks for choosing {biz_name}. Here are the details:</p>
              <p style="margin:0 0 4px;color:#6B7280;font-size:12px;text-transform:uppercase;letter-spacing:0.12em;font-weight:700">When</p>
              <p style="margin:0 0 14px;font-size:18px;font-weight:700;color:{brand_color}">{when_str}</p>
              {f'<p style="margin:0 0 4px;color:#6B7280;font-size:12px;text-transform:uppercase;letter-spacing:0.12em;font-weight:700">Where</p><p style="margin:0 0 14px">{address_str}</p>' if address_str else ''}
              {f'<p style="margin:0 0 4px;color:#6B7280;font-size:12px;text-transform:uppercase;letter-spacing:0.12em;font-weight:700">Access</p><p style="margin:0 0 14px">{access}</p>' if access else ''}
              <p style="margin:0 0 4px;color:#6B7280;font-size:12px;text-transform:uppercase;letter-spacing:0.12em;font-weight:700">Service</p>
              <p style="margin:0 0 6px;font-size:15px">{title_line}</p>
              {services_html}
              <p style="margin:22px 0 0;color:#4B5563;font-size:13px">Need to reschedule or have questions? Reply to this email or call <a href="tel:{biz_phone}" style="color:{brand_color};font-weight:600">{biz_phone}</a>. We'll send a reminder closer to the day.</p>
            </div>
          </div>
          {_email_signature((job.get('tenant_id') or DEFAULT_TENANT_ID))}
        </div>
        """
        background.add_task(
            _send_customer_email,
            email,
            f"{biz_name} — Your appointment is booked for {when_date}",
            html,
            None,
            "",
        )


@api.post("/jobs")
async def create_job(body: JobIn, notify: bool = True, user: dict = Depends(get_current_user), background: BackgroundTasks = None):
    doc = body.model_dump()
    _validate_job_lines(doc)
    customer = await db.customers.find_one({"id": doc.get("customer_id"), "owner_id": user["id"]}) if doc.get("customer_id") else None
    doc = _normalize_job_address(doc, customer)
    doc["id"] = str(uuid.uuid4())
    doc["owner_id"] = user["id"]
    doc["tenant_id"] = user.get("active_tenant_id") or DEFAULT_TENANT_ID
    doc["created_at"] = datetime.now(timezone.utc).isoformat()
    doc["parent_job_id"] = None
    doc["work_order_no"] = await _next_work_order_no(doc["tenant_id"])
    await db.jobs.insert_one(doc)
    # Expand recurrence
    children = _expand_recurrence(doc)
    if children:
        for c in children:
            c["owner_id"] = user["id"]
            c["tenant_id"] = doc["tenant_id"]
            c["created_at"] = datetime.now(timezone.utc).isoformat()
            c["work_order_no"] = doc["work_order_no"]  # children share parent's WO#
        await db.jobs.insert_many(children)
    doc.pop("_id", None)
    # Notify the customer if this job was created with a scheduled date.
    # Only sends the first (parent) instance for recurring series — recurring
    # children will trigger their own reminders via the 24h pre-job SMS job later.
    if notify and background is not None:
        await _notify_customer_job_scheduled(doc, background, customer)
    return {**doc, "children_created": len(children)}

@api.put("/jobs/{job_id}")
async def update_job(job_id: str, body: JobIn, notify: bool = True, user: dict = Depends(get_current_user), background: BackgroundTasks = None):
    existing = await db.jobs.find_one({"id": job_id, "owner_id": user["id"]})
    if not existing:
        raise HTTPException(status_code=404, detail="Not found")
    new_data = body.model_dump()
    _validate_job_lines(new_data)
    customer = await db.customers.find_one({"id": new_data.get("customer_id"), "owner_id": user["id"]}) if new_data.get("customer_id") else None
    new_data = _normalize_job_address(new_data, customer)
    # Auto-flip "unscheduled" → "scheduled" as soon as the admin drops a date in,
    # and back to "unscheduled" if they clear the date (unless it was already
    # completed/cancelled — those stay).
    if new_data.get("scheduled_at") and existing.get("status") == "unscheduled" and new_data.get("status") in (None, "unscheduled"):
        new_data["status"] = "scheduled"
    elif not new_data.get("scheduled_at") and new_data.get("status") == "scheduled":
        new_data["status"] = "unscheduled"
    # If recurrence/scheduled changed AND this is a parent (not a child), regenerate future children
    is_parent = not existing.get("parent_job_id")
    recurrence_changed = existing.get("recurrence") != new_data.get("recurrence") or existing.get("scheduled_at") != new_data.get("scheduled_at") or existing.get("recurrence_until") != new_data.get("recurrence_until")
    await db.jobs.update_one({"id": job_id, "owner_id": user["id"]}, {"$set": new_data})
    # If scheduled_at moved, allow a fresh reminder to fire 24h before the new date.
    if existing.get("scheduled_at") != new_data.get("scheduled_at"):
        await db.jobs.update_one({"id": job_id, "owner_id": user["id"]}, {"$set": {"reminder_sent_at": None}})
    updated = await db.jobs.find_one({"id": job_id}, {"_id": 0})
    if is_parent and recurrence_changed:
        await _purge_future_children(job_id, user["id"])
        children = _expand_recurrence(updated)
        if children:
            for c in children:
                c["owner_id"] = user["id"]
                c["tenant_id"] = updated.get("tenant_id") or DEFAULT_TENANT_ID
                c["created_at"] = datetime.now(timezone.utc).isoformat()
                c["work_order_no"] = updated.get("work_order_no") or ""
            await db.jobs.insert_many(children)

    # ---- Customer notifications on key transitions ----
    if notify and background is not None:
        old_when = existing.get("scheduled_at")
        new_when = new_data.get("scheduled_at")
        new_status = new_data.get("status")

        # 1) scheduled_at set/changed → send the "booked for {date}" SMS + email
        if new_when and old_when != new_when and new_status in (None, "scheduled"):
            await _notify_customer_job_scheduled(updated, background, customer)

        # 2) Status moved to completed → auto-create Draft Invoice + thank-you SMS
        if existing.get("status") != "completed" and new_status == "completed":
            # Auto-create Draft Invoice (Stage 4 best practice — no manual re-entry)
            try:
                await _create_draft_invoice_from_job(updated, source="admin_complete")
            except Exception as e:
                logging.warning(f"Auto-draft invoice failed for job {job_id}: {e}")
            phone = (customer or {}).get("phone") or ""
            first_name = ""
            if customer:
                first_name = (customer.get("first_name") or "") or (customer.get("name", "").split(" ")[0] if customer.get("name") else "")
            if not phone:
                lead = await db.demo_requests.find_one({"id": updated.get("lead_id")}, {"_id": 0}) if updated.get("lead_id") else None
                phone = (lead or {}).get("phone") or ""
                if not first_name:
                    first_name = (lead or {}).get("first_name") or ((lead or {}).get("name", "").split(" ")[0] if (lead or {}).get("name") else "")
            if phone:
                msg = (
                    f"Simcoe Mobile Wash: All done{(' ' + first_name) if first_name else ''}! "
                    f"Thanks for choosing us. We'd love a quick review — 705-431-6653."
                )
                background.add_task(send_sms_safe, phone, msg)

    return updated

@api.delete("/jobs/{job_id}")
async def delete_job(job_id: str, user: dict = Depends(get_current_user)):
    # Also delete all children if this is a parent
    await db.jobs.delete_many({"owner_id": user["id"], "parent_job_id": job_id})
    res = await db.jobs.delete_one({"id": job_id, "owner_id": user["id"]})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Not found")
    return {"ok": True}


@api.get("/jobs/{job_id}/pdf")
async def admin_work_order_pdf(job_id: str, user: dict = Depends(get_current_user)):
    """Printable work-order sheet for a single job. Includes WO#, scheduled
    time, customer/site, assigned staff and the line-items. Cross-tenant lookup
    so cross-tenant assignments (Scoop It tech on a SMW job) can also print."""
    job = await db.jobs.find_one({"id": job_id}, {"_id": 0})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    # Authorize: owner of the job OR the active workspace admin
    is_owner = job.get("owner_id") == user["id"]
    is_active_tenant = job.get("tenant_id") == (user.get("active_tenant_id") or DEFAULT_TENANT_ID)
    if not (is_owner or is_active_tenant):
        raise HTTPException(status_code=403, detail="Not allowed")
    # Hydrate cross-doc refs (EST# of the originating estimate, if any)
    if job.get("estimate_id"):
        est = await db.estimates.find_one({"id": job["estimate_id"]}, {"_id": 0, "estimate_no": 1})
        if est and est.get("estimate_no"):
            job["estimate_no"] = est["estimate_no"]
    # Resolve assigned staff
    staff_docs: List[dict] = []
    for sid in (job.get("staff_ids") or []):
        s = await db.staff.find_one({"id": sid}, {"_id": 0, "name": 1, "phone": 1, "role": 1})
        if s:
            staff_docs.append(s)
    branding = await _branding_for(job)
    try:
        pdf_bytes = build_work_order_pdf(job, staff=staff_docs, branding=branding)
    except Exception as e:
        logging.exception(f"Work order PDF build failed for {job_id}: {e}")
        raise HTTPException(status_code=500, detail="Could not build PDF")
    wo_no = job.get("work_order_no") or job_id[:8]
    brand = await _doc_brand_slug(job)
    return FastAPIResponse(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="{brand}-Work-Order-{wo_no}.pdf"'},
    )


async def _create_work_order_from_lead(lead: dict, owner_id: str, scheduled_at: Optional[str] = None, staff_ids: Optional[List[str]] = None, notify: bool = True, background: Optional[BackgroundTasks] = None, recurrence: Optional[str] = None, recurrence_until: Optional[str] = None) -> Optional[dict]:
    """Idempotently create a scheduled work order from an approved lead.

    When `scheduled_at` / `staff_ids` are provided (e.g. the admin booked the job
    directly from the lead card mid-call), they're stamped on the new job and
    triggers the same notify-tech SMS path as the regular job-create flow.

    Quote-shape line items (`{label, unit, qty, price=line_total}`) are normalized
    into invoice-shape lines (`{name, description, qty=1, price, line_total}`)
    so the Work Order PDF renders correct amounts (previously `qty * price`
    inflated line totals — e.g. 1850 sqft × $370 = $684,500). Any promo/bundle
    discount is appended as an explicit line so the WO PDF matches the quote
    the customer saw.
    """
    if not lead:
        return None
    existing = await db.jobs.find_one({"lead_id": lead["id"], "owner_id": owner_id, "parent_job_id": None})
    if existing:
        return existing
    now = datetime.now(timezone.utc)
    raw_lines = lead.get("line_items") or []
    services_summary = ", ".join(li.get("label", "") for li in raw_lines)
    # Normalize each quote line into invoice-shape so downstream WO / Invoice
    # PDFs use one canonical field set.
    normalized_lines: List[Dict[str, Any]] = []
    for li in raw_lines:
        unit = li.get("unit") or "none"
        try:
            qty = float(li.get("qty") or 0)
        except (TypeError, ValueError):
            qty = 0.0
        try:
            line_total = float(li.get("price") or 0)  # Quote shape stores line total in `price`
        except (TypeError, ValueError):
            line_total = 0.0
        desc_bits = []
        if unit != "none" and qty > 0:
            unit_lbl = "sqft" if unit == "sqft" else ("linear ft" if unit == "linear_ft" else unit)
            desc_bits.append(f"{int(qty):,} {unit_lbl}")
        normalized_lines.append({
            "name": li.get("label") or li.get("name") or "Service",
            "description": " · ".join(desc_bits),
            "qty": 1.0,
            "price": round(line_total, 2),
            "line_total": round(line_total, 2),
        })
    # Carry any promo/bundle discount as its own line item (negative amount)
    disc_amt = float(lead.get("discount") or 0)
    if disc_amt > 0:
        disc_label = lead.get("discount_label") or (
            f"Bundle: {lead.get('bundle_label')}" if lead.get("bundle_label")
            else (f"Promo {lead.get('promo_code')}" if lead.get("promo_code") else "Discount")
        )
        normalized_lines.append({
            "name": disc_label,
            "description": "",
            "qty": 1.0,
            "price": -round(disc_amt, 2),
            "line_total": -round(disc_amt, 2),
        })
    job = {
        "id": str(uuid.uuid4()),
        "owner_id": owner_id,
        "tenant_id": lead.get("tenant_id") or DEFAULT_TENANT_ID,
        "lead_id": lead["id"],
        "customer_id": lead.get("customer_id") or "",
        "customer_name": lead.get("name") or "",
        "title": services_summary or "Power washing service",
        "description": lead.get("message") or lead.get("notes") or "",
        "address": lead.get("address") or "",
        "price": float(lead.get("total") or lead.get("monthly_total") or lead.get("per_visit_price") or 0),
        "subtotal": float(lead.get("subtotal") or 0),
        "tax": float(lead.get("tax") or 0),
        "discount": disc_amt,
        "discount_label": lead.get("discount_label") or "",
        "line_items": normalized_lines,
        "staff_ids": staff_ids or [],
        "scheduled_at": scheduled_at,
        # Approved-but-not-yet-dated work orders start as "unscheduled" so the
        # office sees a clear "needs a date" pill in the WO list. Once the
        # admin fills in a scheduled_at, the PUT /jobs handler flips it to
        # "scheduled".
        "status": "scheduled" if scheduled_at else "unscheduled",
        "recurrence": recurrence or "none",
        "recurrence_until": recurrence_until,
        "parent_job_id": None,
        "created_at": now.isoformat(),
    }
    job["work_order_no"] = await _next_work_order_no(job["tenant_id"])
    await db.jobs.insert_one(job)
    job.pop("_id", None)
    # Expand recurrence (e.g. "weekly for 6 months" → up to 26 child occurrences)
    children = _expand_recurrence(job)
    if children:
        for c in children:
            c["owner_id"] = owner_id
            c["tenant_id"] = job.get("tenant_id") or DEFAULT_TENANT_ID
            c["created_at"] = datetime.now(timezone.utc).isoformat()
            c["work_order_no"] = job["work_order_no"]
        await db.jobs.insert_many(children)
        job["children_created"] = len(children)
    # Notify the customer if the lead came in with contact details and a date.
    if notify and background is not None and scheduled_at:
        await _notify_customer_job_scheduled(job, background, None)
    return job

async def _create_work_order_from_estimate(est: dict) -> Optional[dict]:
    """Idempotently create a 'scheduled' (unscheduled-yet) work order from an approved estimate."""
    if not est:
        return None
    existing = await db.jobs.find_one({"estimate_id": est["id"], "owner_id": est.get("owner_id"), "parent_job_id": None})
    if existing:
        return existing
    snap = est.get("customer_snapshot") or {}
    services_summary = ", ".join(li.get("name", "") for li in (est.get("line_items") or []))
    addr = est.get("service_address") or snap.get("billing_address") or {}
    flat_addr = ", ".join([x for x in [addr.get("street", ""), addr.get("city", ""), addr.get("province", ""), addr.get("postal_code", "")] if x])
    job = {
        "id": str(uuid.uuid4()),
        "owner_id": est.get("owner_id"),
        "tenant_id": est.get("tenant_id") or DEFAULT_TENANT_ID,
        "lead_id": est.get("lead_id") or "",
        "estimate_id": est["id"],
        "customer_id": est.get("customer_id") or "",
        "customer_name": snap.get("name") or est.get("customer_name") or "",
        "title": est.get("job_name") or services_summary or "Power washing service",
        "description": est.get("notes") or "",
        "address": flat_addr,
        "service_address": est.get("service_address") or None,
        "service_address_key": est.get("service_address_key") or "",
        "price": float(est.get("grand_total") or 0),
        "line_items": est.get("line_items") or [],
        "staff_ids": [],
        "scheduled_at": None,
        # Estimates approved without a date go to "unscheduled" so the office
        # can filter them out of the "actually booked" list at a glance.
        "status": "unscheduled",
        "recurrence": "none",
        "recurrence_until": None,
        "parent_job_id": None,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    job["work_order_no"] = await _next_work_order_no(job["tenant_id"])
    await db.jobs.insert_one(job)
    job.pop("_id", None)
    return job


# Owner-side: approve a lead → flips status + auto-creates work order
@api.post("/leads/{lead_id}/approve")
async def owner_approve_lead(lead_id: str, payload: Optional[dict] = None, user: dict = Depends(require_admin), background: BackgroundTasks = None):
    """Approve a lead. If the body includes `scheduled_at` / `staff_ids`, the
    auto-created work order is stamped with them — this is the "Book now" path
    the admin uses mid-call after a Phone Quote, so the job is fully scheduled
    in two taps without needing to bounce through the customer Approve email."""
    lead = await db.demo_requests.find_one({"id": lead_id})
    if not lead:
        raise HTTPException(status_code=404, detail="Lead not found")
    now_iso = datetime.now(timezone.utc).isoformat()
    if lead.get("status") != "booked":
        await db.demo_requests.update_one({"id": lead_id}, {"$set": {"status": "booked", "approved_at": now_iso}})
        lead["status"] = "booked"
        lead["approved_at"] = now_iso
    body = payload or {}
    job = await _create_work_order_from_lead(
        lead, user["id"],
        scheduled_at=(body.get("scheduled_at") or None),
        staff_ids=(body.get("staff_ids") or []),
        notify=bool(body.get("notify", True)),
        background=background,
        recurrence=(body.get("recurrence") or None),
        recurrence_until=(body.get("recurrence_until") or None),
    )
    return {"ok": True, "lead_id": lead_id, "work_order_id": job["id"] if job else None, "children_created": (job or {}).get("children_created", 0)}

# ---------------------------- Quotes ----------------------------
@api.get("/quotes")
async def list_quotes_deprecated(user: dict = Depends(get_current_user)):
    """DEPRECATED — Quotes were replaced by Estimates (which have full PDF, approve,
    work-order auto-creation flow). Returns 410 Gone. Use /api/estimates instead."""
    raise HTTPException(status_code=410, detail="Quotes have been replaced by Estimates. Use /api/estimates.")


# ---------------------------- Invoices ----------------------------
async def _tenant_starting_floor(tenant_id: str, kind: str, fallback: int) -> int:
    """Return the admin-configured starting number for (tenant, kind), else fallback.
    `kind` is one of: estimate | work_order | invoice."""
    t = await db.tenants.find_one({"id": tenant_id or DEFAULT_TENANT_ID}, {"_id": 0, "starting_numbers": 1})
    sn = (t or {}).get("starting_numbers") or {}
    try:
        v = int(sn.get(kind) or 0)
        return v if v > 0 else fallback
    except Exception:
        return fallback


async def _max_trailing_int(collection, field: str, tenant_id: str, prefix_regex: str) -> int:
    """Return the largest trailing integer of `field` across docs in `collection`
    that match `prefix_regex` for this tenant. Returns 0 if none."""
    pipeline = [
        {"$match": {"tenant_id": tenant_id, field: {"$regex": prefix_regex}}},
        {"$project": {"n": {"$toInt": {"$arrayElemAt": [{"$split": ["$" + field, "-"]}, -1]}}}},
        {"$sort": {"n": -1}},
        {"$limit": 1},
    ]
    try:
        res = await collection.aggregate(pipeline).to_list(1)
        return int(res[0]["n"]) if res else 0
    except Exception:
        return 0


async def _next_invoice_no(tenant_id: str = DEFAULT_TENANT_ID) -> str:
    """Generate the next human-friendly invoice number ({TENANT}-YYYY-####).
    Sequence is per-tenant so each company has its own numbering. Honors the
    admin-set `starting_numbers.invoice` floor (e.g. starting at 1500 for a
    company migrating from prior tooling)."""
    tid = tenant_id or DEFAULT_TENANT_ID
    year = datetime.now(timezone.utc).year
    prefix = f"{tid.upper()}-{year}-"
    floor = await _tenant_starting_floor(tid, "invoice", 1)
    last_n = await _max_trailing_int(db.invoices, "invoice_no", tid, f"^{prefix}")
    n = max(floor, last_n + 1)
    return f"{prefix}{n:04d}"


@api.get("/invoices")
async def list_invoices(user: dict = Depends(get_current_user)):
    return await db.invoices.find(_scope(user), {"_id": 0}).sort("created_at", -1).to_list(1000)


@api.get("/invoices/{iid}")
async def get_invoice(iid: str, user: dict = Depends(get_current_user)):
    inv = await db.invoices.find_one({"id": iid, **_scope(user)}, {"_id": 0})
    if not inv:
        raise HTTPException(status_code=404, detail="Not found")
    return inv


@api.post("/invoices")
async def create_invoice(body: InvoiceIn, background: BackgroundTasks, user: dict = Depends(get_current_user)):
    doc = body.model_dump()
    doc["id"] = str(uuid.uuid4())
    doc["owner_id"] = user["id"]
    doc["tenant_id"] = user.get("active_tenant_id") or DEFAULT_TENANT_ID
    doc["public_token"] = secrets.token_urlsafe(24)
    doc["invoice_no"] = await _next_invoice_no(doc["tenant_id"])
    doc["created_at"] = datetime.now(timezone.utc).isoformat()
    # Backfill customer fields from related customer/lead if missing
    if doc.get("customer_id") and not doc.get("customer_name"):
        c = await db.customers.find_one({"id": doc["customer_id"], "owner_id": user["id"]})
        if c:
            doc["customer_name"] = c.get("name", "")
            doc["customer_email"] = doc.get("customer_email") or c.get("email", "")
            doc["customer_phone"] = doc.get("customer_phone") or c.get("phone", "")
    if doc.get("lead_id") and not doc.get("customer_name"):
        lead = await db.demo_requests.find_one({"id": doc["lead_id"]})
        if lead:
            doc["customer_name"] = lead.get("name", "")
            doc["customer_email"] = doc.get("customer_email") or lead.get("email", "")
            doc["customer_phone"] = doc.get("customer_phone") or lead.get("phone", "")
    await db.invoices.insert_one(doc)
    doc.pop("_id", None)
    schedule_invoice_sync(background, db, user["id"], doc["id"])
    return doc

@api.put("/invoices/{iid}")
async def update_invoice(iid: str, body: InvoiceIn, background: BackgroundTasks, user: dict = Depends(get_current_user)):
    existing = await db.invoices.find_one({"id": iid, "owner_id": user["id"]})
    if not existing:
        raise HTTPException(status_code=404, detail="Not found")
    data = body.model_dump()
    # Preserve immutable fields
    for k in ("public_token", "invoice_no", "stripe_session_id", "paid_at"):
        if existing.get(k) is not None:
            data[k] = existing[k]
    res = await db.invoices.update_one({"id": iid, "owner_id": user["id"]}, {"$set": data})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Not found")
    schedule_invoice_sync(background, db, user["id"], iid)
    return await db.invoices.find_one({"id": iid}, {"_id": 0})

async def _create_draft_invoice_from_job(job: dict, *, source: str = "tech_complete") -> Optional[dict]:
    """When a job is marked completed, auto-generate a DRAFT invoice the owner
    can review and send. Idempotent: if an invoice already references this job
    (job_id link OR via the source estimate's `invoice_id`), do nothing and
    return None. Per Best Practices doc Stage 4 — billing data carries over
    automatically so no manual re-entry is needed."""
    if not job:
        return None
    if (job.get("status") or "").lower() != "completed":
        return None
    jid = job.get("id")
    # Idempotency check 1: any invoice already linked to this job
    existing = await db.invoices.find_one({"job_id": jid}, {"_id": 0, "id": 1})
    if existing:
        return None
    # Idempotency check 2: estimate→invoice already converted
    eid = job.get("estimate_id")
    if eid:
        est = await db.estimates.find_one({"id": eid}, {"_id": 0, "invoice_id": 1})
        if est and est.get("invoice_id"):
            return None

    tenant_id = job.get("tenant_id") or DEFAULT_TENANT_ID
    line_items = list(job.get("line_items") or [])
    amount = float(job.get("price") or sum(float(li.get("line_total") or (float(li.get("qty") or 1) * float(li.get("price") or 0))) for li in line_items))
    invoice_no = await _next_invoice_no(tenant_id)
    now_iso = datetime.now(timezone.utc).isoformat()
    invoice = {
        "id": str(uuid.uuid4()),
        "owner_id": job.get("owner_id"),
        "tenant_id": tenant_id,
        "invoice_no": invoice_no,
        "public_token": secrets.token_urlsafe(24),
        "kind": "standard",
        "status": "draft",
        "customer_id": job.get("customer_id") or "",
        "customer_name": job.get("customer_name") or "",
        "customer_email": job.get("customer_email") or "",
        "customer_phone": job.get("customer_phone") or "",
        "lead_id": job.get("lead_id") or "",
        "job_id": jid,
        "estimate_id": eid or "",
        "line_items": line_items,
        "amount": round(amount, 2),
        "currency": "CAD",
        "due_date": None,
        "notes": f"Auto-created from completed work order {job.get('work_order_no','')}",
        "created_at": now_iso,
        "auto_created_at": now_iso,
        "auto_created_source": source,
    }
    await db.invoices.insert_one(invoice)
    invoice.pop("_id", None)
    return invoice


@api.delete("/invoices/{iid}")
async def delete_invoice(iid: str, user: dict = Depends(get_current_user)):
    res = await db.invoices.delete_one({"id": iid, "owner_id": user["id"]})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Not found")
    return {"ok": True}


# ---------------------------- Invoice: send / payment request ----------------------------
# Per-brand Interac e-Transfer inbox shown on invoices and payment emails.
ETRANSFER_EMAILS = {"smw": "etransfer@simcoemobilewash.com", "scoopit": "etransfer@scoopit.dog"}


def _etransfer_email_for(doc: dict) -> str:
    return ETRANSFER_EMAILS.get((doc or {}).get("tenant_id") or DEFAULT_TENANT_ID, ETRANSFER_EMAILS["smw"])


async def _enrich_invoice_for_pdf(inv: dict) -> dict:
    """Pull full contact info from the linked customer / work order / estimate
    so the PDF shows billing address + service location even for older invoices."""
    inv = dict(inv)
    if inv.get("customer_id"):
        c = await db.customers.find_one({"id": inv["customer_id"]},
                                        {"_id": 0, "email": 1, "phone": 1, "billing_address": 1})
        if c:
            inv["customer_email"] = inv.get("customer_email") or c.get("email") or ""
            inv["customer_phone"] = inv.get("customer_phone") or c.get("phone") or ""
            inv["billing_address"] = c.get("billing_address") or {}
    if inv.get("job_id"):
        j = await db.jobs.find_one({"id": inv["job_id"]},
                                   {"_id": 0, "work_order_no": 1, "address": 1, "service_address": 1})
        if j:
            inv["work_order_no"] = j.get("work_order_no") or ""
            inv["service_address"] = j.get("service_address") or j.get("address") or ""
    if not inv.get("service_address") and inv.get("estimate_id"):
        est = await db.estimates.find_one({"id": inv["estimate_id"]}, {"_id": 0, "service_address": 1})
        if est:
            inv["service_address"] = est.get("service_address") or ""
    return inv


async def _hst_for_doc(doc: dict) -> str:
    """SMW's GST/HST number belongs only on SMW-tenant documents."""
    if (doc.get("tenant_id") or DEFAULT_TENANT_ID) != DEFAULT_TENANT_ID:
        return ""
    pricing = await get_pricing_doc()
    return (pricing.get("hst_number") or "").strip()


def _customer_invoice_html(*, invoice: dict, pay_url: str) -> str:
    kind = invoice.get("kind", "standard")
    title_map = {
        "deposit": "Deposit invoice",
        "prepay": "Prepayment invoice",
        "standard": "Invoice",
    }
    headline_map = {
        "deposit": "Deposit required to lock in your booking",
        "prepay": "Prepayment to confirm your service",
        "standard": "Your invoice is ready",
    }
    title = title_map.get(kind, "Invoice")
    headline = headline_map.get(kind, "Your invoice is ready")
    name = invoice.get("customer_name") or "there"
    first = name.split(" ")[0] if name else "there"
    line_items_html = ""
    for li in invoice.get("line_items") or []:
        qty = li.get("qty") or 0
        unit = li.get("unit") or ""
        qty_html = ""
        if unit and unit != "none" and qty:
            unit_lbl = "sqft" if unit == "sqft" else ("lin ft" if unit == "linear_ft" else "")
            qty_html = f"<span style='color:#6B7280;font-size:12px;margin-left:6px'>({int(qty):,} {unit_lbl})</span>"
        line_items_html += (
            f"<tr><td style='padding:8px 0;border-bottom:1px solid #E5E7EB;color:#0A192F;font-weight:600'>"
            f"{li.get('label','')}{qty_html}</td>"
            f"<td style='padding:8px 0;border-bottom:1px solid #E5E7EB;text-align:right;color:#0A192F;font-weight:600'>"
            f"${float(li.get('price') or 0):.2f}</td></tr>"
        )
    return f"""
    <div style="font-family:-apple-system,Segoe UI,Arial,sans-serif;color:#0A192F;background:#F5F7FA;padding:24px">
      <div style="max-width:560px;margin:0 auto;background:#FFFFFF;border-radius:12px;overflow:hidden;border:1px solid #E5E7EB">
        <div style="background:#0A192F;padding:24px 28px;text-align:center">
          <img src="https://customer-assets.emergentagent.com/job_service-dispatch-50/artifacts/8uvslvfw_SMW%20trunk%20sm-Photoroom.png" alt="Simcoe Mobile Wash" width="120" height="120" style="display:inline-block;border-radius:12px">
          <div style="color:rgba(255,255,255,0.75);font-size:12px;letter-spacing:0.12em;text-transform:uppercase;margin-top:10px">{title} · {invoice.get('invoice_no','')}</div>
        </div>
        <div style="padding:28px">
          <h1 style="margin:0 0 6px;font-size:22px;color:#0A192F">Hi {first}, {headline.lower()}.</h1>
          <p style="margin:0 0 18px;color:#4B5563;line-height:1.5">Tap <strong>Pay now</strong> to settle securely online — credit card, Apple Pay, or Google Pay accepted.</p>
          <table style="width:100%;border-collapse:collapse;margin-top:8px">
            {line_items_html or '<tr><td style="padding:8px 0;color:#0A192F">' + (invoice.get('notes') or 'Service charge') + '</td><td></td></tr>'}
            <tr><td style='padding:14px 0 0;border-top:2px solid #0A192F;font-size:18px;font-weight:700;color:#0A192F'>Amount due</td><td style='padding:14px 0 0;border-top:2px solid #0A192F;text-align:right;font-size:22px;font-weight:800;color:#FF7139'>${float(invoice.get('amount') or 0):.2f} {invoice.get('currency','CAD')}</td></tr>
          </table>
          <div style="margin-top:28px;text-align:center">
            <a href="{pay_url}" style="display:inline-block;background:#FF7139;color:#FFFFFF;text-decoration:none;font-weight:800;padding:14px 28px;border-radius:8px;font-size:16px">Pay now &rarr;</a>
          </div>
          <p style="margin:18px 0 0;color:#6B7280;font-size:12px;text-align:center">Prefer Interac e-Transfer? Send to <a href="mailto:{_etransfer_email_for(invoice)}" style="color:#0060DF;font-weight:700">{_etransfer_email_for(invoice)}</a></p>
          <p style="margin:10px 0 0;color:#6B7280;font-size:12px;text-align:center">Or call us at <a href="tel:+17054316653" style="color:#0060DF">705-431-6653</a>.</p>
        </div>
        <div style="padding:18px 28px;background:#F9FAFB;color:#9CA3AF;font-size:11px;text-align:center">
          Simcoe Mobile Wash · Serving Simcoe County, Muskoka &amp; York Region since 2012
        </div>
      </div>
    </div>
    """


async def _doc_brand_slug(doc: dict) -> str:
    """Return a clean brand prefix for PDF filenames. Short slugs (e.g. 'smw')
    are upper-cased to acronyms ('SMW'). Longer slugs use the display name with
    non-alphanumerics stripped (e.g. 'Scoop It' → 'ScoopIt'). Fallback: 'SMW'."""
    try:
        tid = (doc or {}).get("tenant_id") or DEFAULT_TENANT_ID
        t = await db.tenants.find_one({"id": tid}, {"_id": 0, "slug": 1, "name": 1})
        slug = ((t or {}).get("slug") or "").strip()
        if slug and len(slug) <= 4:
            return slug.upper()
        nm = ((t or {}).get("name") or "").strip()
        clean = "".join(ch for ch in nm if ch.isalnum())
        return clean or slug.upper() or "SMW"
    except Exception:
        return "SMW"


async def _attach_doc_refs(doc: dict, kind: str) -> dict:
    """Mutate doc in-place to add cross-document reference numbers for PDFs:
    WO# (from linked job) and EST# (from linked estimate). Safe to call on any
    dict; missing/invalid refs are silently skipped. `kind` ∈ {'invoice','estimate'}."""
    if not isinstance(doc, dict):
        return doc
    try:
        if kind == "invoice":
            jid = doc.get("job_id")
            if jid and not doc.get("work_order_no"):
                job = await db.jobs.find_one({"id": jid}, {"_id": 0, "work_order_no": 1})
                if job and job.get("work_order_no"):
                    doc["work_order_no"] = job["work_order_no"]
            eid = doc.get("estimate_id")
            if eid and not doc.get("ref_estimate_no"):
                est = await db.estimates.find_one({"id": eid}, {"_id": 0, "estimate_no": 1})
                if est and est.get("estimate_no"):
                    doc["ref_estimate_no"] = est["estimate_no"]
        elif kind == "estimate":
            if not doc.get("ref_work_order_no"):
                job = await db.jobs.find_one(
                    {"estimate_id": doc.get("id"), "parent_job_id": None},
                    {"_id": 0, "work_order_no": 1},
                )
                if job and job.get("work_order_no"):
                    doc["ref_work_order_no"] = job["work_order_no"]
    except Exception as _e:
        logging.warning(f"_attach_doc_refs({kind}) failed: {_e}")
    return doc


_ACCOUNT_INFO_PDF_CACHE: dict = {"bytes": None, "url": None}


async def _fetch_account_info_pdf() -> Optional[bytes]:
    """Fetch and process-lifetime-cache the SMW Account Info PDF referenced by
    the ACCOUNT_INFO_PDF_URL env var. Returns None if the env var is unset or
    the fetch fails — caller must handle."""
    url = (os.environ.get("ACCOUNT_INFO_PDF_URL") or "").strip()
    if not url:
        return None
    if _ACCOUNT_INFO_PDF_CACHE.get("bytes") and _ACCOUNT_INFO_PDF_CACHE.get("url") == url:
        return _ACCOUNT_INFO_PDF_CACHE["bytes"]
    try:
        import httpx as _httpx
        async with _httpx.AsyncClient(timeout=20) as cx:
            r = await cx.get(url)
            r.raise_for_status()
            _ACCOUNT_INFO_PDF_CACHE["bytes"] = r.content
            _ACCOUNT_INFO_PDF_CACHE["url"] = url
            return r.content
    except Exception as e:
        logging.warning(f"Account info PDF fetch failed: {e}")
        return None


async def _dispatch_invoice(invoice: dict, background: BackgroundTasks, *, attach_account_info: bool = False) -> dict:
    """Email + SMS the customer with the public Pay-now link. Best-effort."""
    frontend = os.environ.get("FRONTEND_URL", "").rstrip("/")
    pay_url = f"{frontend}/invoice/{invoice['id']}?token={invoice['public_token']}" if frontend else ""
    subj = f"Simcoe Mobile Wash {('Deposit ' if invoice.get('kind')=='deposit' else 'Prepayment ' if invoice.get('kind')=='prepay' else '')}invoice {invoice.get('invoice_no','')} — ${float(invoice.get('amount') or 0):.2f}"
    hst_no = await _hst_for_doc(invoice)
    branding = await _branding_for(invoice)
    await _attach_doc_refs(invoice, "invoice")
    try:
        pdf_bytes = build_invoice_pdf(await _enrich_invoice_for_pdf(invoice), pay_url=pay_url, hst_number=hst_no, branding=branding, etransfer_email=_etransfer_email_for(invoice))
    except Exception as e:
        logging.warning(f"Invoice PDF build failed: {e}")
        pdf_bytes = None
    pdf_name = f"SMW-Invoice-{invoice.get('invoice_no','').replace('/', '-')}.pdf"
    # Optionally attach the SMW Account Info PDF for new customers who need
    # the mailing address / e-Transfer setup docs alongside their first invoice.
    extras: list = []
    if attach_account_info:
        acct_pdf = await _fetch_account_info_pdf()
        if acct_pdf:
            extras.append({
                "name": "Simcoe Mobile Wash — Account Info.pdf",
                "mime": "application/pdf",
                "bytes": acct_pdf,
            })
    if invoice.get("customer_email"):
        background.add_task(
            _send_customer_email,
            invoice["customer_email"],
            subj,
            _customer_invoice_html(invoice=invoice, pay_url=pay_url),
            pdf_bytes,
            pdf_name,
            extras or None,
        )
    if invoice.get("customer_phone"):
        kind = invoice.get("kind", "standard")
        kind_word = {"deposit": "Deposit", "prepay": "Prepayment", "standard": "Invoice"}.get(kind, "Invoice")
        et = _etransfer_email_for(invoice)
        brand = "Scoop It" if (invoice.get("tenant_id") == "scoopit") else "Simcoe Mobile Wash"
        sms_msg = f"{brand}: {kind_word} ${float(invoice.get('amount') or 0):.2f} {invoice.get('currency','CAD')}. Pay: {pay_url} or e-Transfer: {et}" if pay_url else f"{brand}: Your {kind_word.lower()} of ${float(invoice.get('amount') or 0):.2f} is ready. Pay by e-Transfer to {et} or use the secure link in your email."
        background.add_task(send_sms_safe, invoice["customer_phone"], sms_msg)
    return {"pay_url": pay_url}


@api.get("/invoices/{iid}/pdf")
async def admin_invoice_pdf(iid: str, user: dict = Depends(get_current_user)):
    inv = await db.invoices.find_one({"id": iid, "owner_id": user["id"]}, {"_id": 0})
    if not inv:
        raise HTTPException(status_code=404, detail="Invoice not found")
    frontend = os.environ.get("FRONTEND_URL", "").rstrip("/")
    pay_url = f"{frontend}/invoice/{iid}?token={inv.get('public_token','')}" if (frontend and inv.get("public_token")) else ""
    await _attach_doc_refs(inv, "invoice")
    pdf_bytes = build_invoice_pdf(await _enrich_invoice_for_pdf(inv), pay_url=pay_url, hst_number=await _hst_for_doc(inv),
                                  branding=await _branding_for(inv), etransfer_email=_etransfer_email_for(inv))
    brand = await _doc_brand_slug(inv)
    return FastAPIResponse(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="{brand}-Invoice-{inv.get("invoice_no","")}.pdf"'},
    )


@api.get("/public/invoice/{iid}/pdf")
async def public_invoice_pdf(iid: str, token: str):
    inv = await db.invoices.find_one({"id": iid}, {"_id": 0})
    if not inv or inv.get("public_token") != token:
        raise HTTPException(status_code=404, detail="Invoice not found")
    frontend = os.environ.get("FRONTEND_URL", "").rstrip("/")
    pay_url = f"{frontend}/invoice/{iid}?token={token}" if frontend else ""
    await _attach_doc_refs(inv, "invoice")
    pdf_bytes = build_invoice_pdf(await _enrich_invoice_for_pdf(inv), pay_url=pay_url, hst_number=await _hst_for_doc(inv),
                                  branding=await _branding_for(inv), etransfer_email=_etransfer_email_for(inv))
    brand = await _doc_brand_slug(inv)
    return FastAPIResponse(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="{brand}-Invoice-{inv.get("invoice_no","")}.pdf"'},
    )


@api.post("/invoices/{iid}/send")
async def send_invoice(iid: str, background: BackgroundTasks, attach_account_info: bool = False, user: dict = Depends(get_current_user)):
    inv = await db.invoices.find_one({"id": iid, "owner_id": user["id"]}, {"_id": 0})
    if not inv:
        raise HTTPException(status_code=404, detail="Invoice not found")
    if not (inv.get("customer_email") or inv.get("customer_phone")):
        # Backfill from the linked customer record (or an exact name match) —
        # many invoices only carry a name while contact info lives on the profile.
        cust = None
        if inv.get("customer_id"):
            cust = await db.customers.find_one({"id": inv["customer_id"]}, {"_id": 0, "email": 1, "phone": 1})
        if not cust and (inv.get("customer_name") or "").strip():
            matches = await db.customers.find(
                {"tenant_id": inv.get("tenant_id") or DEFAULT_TENANT_ID,
                 "name": {"$regex": f"^{re.escape(inv['customer_name'].strip())}$", "$options": "i"}},
                {"_id": 0, "id": 1, "email": 1, "phone": 1},
            ).to_list(2)
            if len(matches) == 1:
                cust = matches[0]
                inv["customer_id"] = cust["id"]
        if cust and (cust.get("email") or cust.get("phone")):
            upd = {"customer_id": inv.get("customer_id")}
            if cust.get("email"):
                upd["customer_email"] = cust["email"]
            if cust.get("phone"):
                upd["customer_phone"] = cust["phone"]
            await db.invoices.update_one({"id": iid}, {"$set": upd})
            inv.update(upd)
    if not (inv.get("customer_email") or inv.get("customer_phone")):
        raise HTTPException(status_code=400, detail="Customer has no email or phone on this invoice — edit it and add contact info first")
    if not inv.get("public_token"):
        # backfill for any legacy invoice
        inv["public_token"] = secrets.token_urlsafe(24)
        await db.invoices.update_one({"id": iid}, {"$set": {"public_token": inv["public_token"]}})
    out = await _dispatch_invoice(inv, background, attach_account_info=attach_account_info)
    # Mirror estimates: flip draft/unpaid → sent and stamp sent_at
    upd = {"sent_at": datetime.now(timezone.utc).isoformat()}
    if (inv.get("status") or "").lower() in ("draft", "unpaid"):
        upd["status"] = "sent"
    await db.invoices.update_one({"id": iid}, {"$set": upd})
    return {"ok": True, **out}


# ---------------------------- Customer statement ----------------------------
class StatementIn(BaseModel):
    start: Optional[str] = None
    end: Optional[str] = None
    outstanding_only: bool = False
    to: Optional[str] = None  # optional override recipient (defaults to customer.email)


async def _get_customer_scoped(cid: str, user: dict) -> dict:
    """Return the customer visible to this user (same rules as GET /customers/{cid})."""
    allowed = user.get("tenant_ids") or []
    if user.get("active_tenant_id") and user["active_tenant_id"] not in allowed:
        allowed = allowed + [user["active_tenant_id"]]
    if not allowed:
        allowed = [DEFAULT_TENANT_ID]
    c = await db.customers.find_one(
        {"id": cid, "$or": [{"owner_id": user["id"]}, {"tenant_id": {"$in": allowed}}]},
        {"_id": 0},
    )
    if not c:
        raise HTTPException(status_code=404, detail="Customer not found")
    return c


def _in_range(inv: dict, start: Optional[str], end: Optional[str]) -> bool:
    """Filter invoices by created_at date (ISO string). Inclusive on both ends."""
    d = (inv.get("created_at") or "")[:10]
    if not d:
        return True
    if start and d < start:
        return False
    if end and d > end:
        return False
    return True


async def _fetch_statement_invoices(customer: dict, start: Optional[str], end: Optional[str], outstanding_only: bool) -> list:
    q = {"customer_id": customer["id"]}
    invs = await db.invoices.find(q, {"_id": 0}).to_list(1000)
    invs = [i for i in invs if _in_range(i, start, end)]
    if outstanding_only:
        invs = [i for i in invs if (i.get("status") or "").lower() != "paid"]
    invs.sort(key=lambda x: (x.get("created_at") or ""))
    return invs


def _statement_html(*, customer: dict, invoices: list, period_label: str, brand_name: str, outstanding_only: bool) -> str:
    name = customer.get("business_name") or customer.get("name") or "there"
    first = str(name).split(" ")[0] if name else "there"
    total = sum(float(i.get("amount") or 0) for i in invoices)
    paid = sum(float(i.get("amount") or 0) for i in invoices if (i.get("status") or "").lower() == "paid")
    balance = round(total - paid, 2)
    rows_html = ""
    for i in invoices[:12]:  # keep the email compact; PDF has the full list
        status = (i.get("status") or "draft").lower()
        rows_html += (
            f"<tr>"
            f"<td style='padding:6px 8px;border-bottom:1px solid #E5E7EB;color:#0A192F'>#{i.get('invoice_no') or (i.get('id') or '')[:6]}</td>"
            f"<td style='padding:6px 8px;border-bottom:1px solid #E5E7EB;color:#6B7280;font-size:12px'>{(i.get('created_at') or '')[:10] or '—'}</td>"
            f"<td style='padding:6px 8px;border-bottom:1px solid #E5E7EB;color:#0A192F;font-weight:600;text-transform:uppercase;font-size:11px'>{status}</td>"
            f"<td style='padding:6px 8px;border-bottom:1px solid #E5E7EB;text-align:right;color:#0A192F;font-weight:700'>${float(i.get('amount') or 0):,.2f}</td>"
            f"</tr>"
        )
    if not invoices:
        rows_html = "<tr><td colspan='4' style='padding:16px;text-align:center;color:#6B7280'>No invoices in this period.</td></tr>"
    extra_row = ""
    if len(invoices) > 12:
        extra_row = f"<tr><td colspan='4' style='padding:8px;text-align:center;color:#6B7280;font-size:12px'>+ {len(invoices) - 12} more — see attached PDF for the full list</td></tr>"
    scope_line = "Outstanding invoices only" if outstanding_only else "All invoices"
    return f"""
    <div style="font-family:-apple-system,Segoe UI,Arial,sans-serif;color:#0A192F;background:#F5F7FA;padding:24px">
      <div style="max-width:600px;margin:0 auto;background:#FFFFFF;border-radius:12px;overflow:hidden;border:1px solid #E5E7EB">
        <div style="background:#0A192F;padding:24px 28px;color:#FFFFFF">
          <div style="color:rgba(255,255,255,0.7);font-size:11px;letter-spacing:0.14em;text-transform:uppercase">Account Statement</div>
          <div style="font-size:18px;font-weight:700;margin-top:4px">{brand_name}</div>
          <div style="color:rgba(255,255,255,0.7);font-size:12px;margin-top:6px">{period_label} · {scope_line}</div>
        </div>
        <div style="padding:24px 28px">
          <p style="margin:0 0 6px;font-size:16px">Hi {first},</p>
          <p style="margin:0 0 16px;color:#4B5563;line-height:1.5">Please find your account statement below. A branded PDF copy is attached for your records.</p>
          <table style="width:100%;border-collapse:collapse;margin-top:8px;font-size:13px">
            <thead>
              <tr style="background:#F9FAFB">
                <th style="text-align:left;padding:8px;color:#6B7280;font-weight:700;font-size:11px;letter-spacing:0.06em;text-transform:uppercase">Invoice</th>
                <th style="text-align:left;padding:8px;color:#6B7280;font-weight:700;font-size:11px;letter-spacing:0.06em;text-transform:uppercase">Date</th>
                <th style="text-align:left;padding:8px;color:#6B7280;font-weight:700;font-size:11px;letter-spacing:0.06em;text-transform:uppercase">Status</th>
                <th style="text-align:right;padding:8px;color:#6B7280;font-weight:700;font-size:11px;letter-spacing:0.06em;text-transform:uppercase">Amount</th>
              </tr>
            </thead>
            <tbody>{rows_html}{extra_row}</tbody>
          </table>
          <table style="width:100%;border-collapse:collapse;margin-top:18px">
            <tr><td style="padding:4px 8px;color:#6B7280">Billed</td><td style="padding:4px 8px;text-align:right;color:#0A192F;font-weight:600">${total:,.2f}</td></tr>
            <tr><td style="padding:4px 8px;color:#6B7280">Paid</td><td style="padding:4px 8px;text-align:right;color:#16A34A;font-weight:600">${paid:,.2f}</td></tr>
            <tr><td style="padding:10px 8px;border-top:2px solid #0A192F;font-size:15px;font-weight:800">Balance due</td><td style="padding:10px 8px;border-top:2px solid #0A192F;text-align:right;font-size:20px;font-weight:800;color:#FF7139">${balance:,.2f}</td></tr>
          </table>
          <p style="margin:18px 0 0;color:#6B7280;font-size:12px">Questions about this statement? Just reply to this email — we'll sort it out fast.</p>
        </div>
      </div>
    </div>
    """


@api.get("/customers/{cid}/statement/pdf")
async def customer_statement_pdf(
    cid: str,
    start: Optional[str] = None,
    end: Optional[str] = None,
    outstanding_only: bool = False,
    user: dict = Depends(get_current_user),
):
    """Admin preview: render the customer statement as an inline PDF."""
    from statement_pdf import build_statement_pdf as _build_stmt
    customer = await _get_customer_scoped(cid, user)
    invoices = await _fetch_statement_invoices(customer, start, end, outstanding_only)
    hst_no = await _hst_for_doc({"tenant_id": customer.get("tenant_id") or DEFAULT_TENANT_ID})
    branding = await _branding_for({"tenant_id": customer.get("tenant_id") or DEFAULT_TENANT_ID})
    pdf_bytes = _build_stmt(
        customer=customer, invoices=invoices,
        period_start=start, period_end=end,
        hst_number=hst_no, branding=branding,
        outstanding_only=outstanding_only,
    )
    brand = await _doc_brand_slug({"tenant_id": customer.get("tenant_id") or DEFAULT_TENANT_ID})
    safe_name = "".join(ch for ch in (customer.get("name") or "customer") if ch.isalnum() or ch in "-_") or "customer"
    return FastAPIResponse(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="{brand}-Statement-{safe_name}.pdf"'},
    )


@api.post("/customers/{cid}/statement/send")
async def send_customer_statement(cid: str, body: StatementIn, background: BackgroundTasks, user: dict = Depends(get_current_user)):
    """Email the customer a branded statement (PDF attached, HTML summary in body)."""
    from statement_pdf import build_statement_pdf as _build_stmt
    customer = await _get_customer_scoped(cid, user)
    to_addr = (body.to or customer.get("email") or "").strip()
    if not to_addr:
        raise HTTPException(status_code=400, detail="Customer has no email on file — add one or pass an override recipient")
    invoices = await _fetch_statement_invoices(customer, body.start, body.end, body.outstanding_only)
    tid = customer.get("tenant_id") or DEFAULT_TENANT_ID
    hst_no = await _hst_for_doc({"tenant_id": tid})
    branding = await _branding_for({"tenant_id": tid})
    brand_name = (branding or {}).get("name") or "Simcoe Mobile Wash"
    pdf_bytes = _build_stmt(
        customer=customer, invoices=invoices,
        period_start=body.start, period_end=body.end,
        hst_number=hst_no, branding=branding,
        outstanding_only=body.outstanding_only,
    )
    period_label = f"{(body.start or 'All time')} – {(body.end or 'today')}"
    subj = f"{brand_name} — Account statement ({period_label})"
    balance = round(sum(float(i.get("amount") or 0) for i in invoices if (i.get("status") or "").lower() != "paid"), 2)
    if balance > 0:
        subj = f"{brand_name} — Account statement: ${balance:,.2f} outstanding"
    brand_slug = await _doc_brand_slug({"tenant_id": tid})
    safe_name = "".join(ch for ch in (customer.get("name") or "customer") if ch.isalnum() or ch in "-_") or "customer"
    pdf_name = f"{brand_slug}-Statement-{safe_name}.pdf"
    html = _statement_html(
        customer=customer, invoices=invoices,
        period_label=period_label, brand_name=brand_name,
        outstanding_only=body.outstanding_only,
    )
    background.add_task(_send_customer_email, to_addr, subj, html, pdf_bytes, pdf_name, None)
    # Stamp customer with the last statement send timestamp for audit/UI.
    await db.customers.update_one(
        {"id": cid},
        {"$set": {"last_statement_sent_at": datetime.now(timezone.utc).isoformat(),
                  "last_statement_sent_to": to_addr}},
    )
    return {
        "ok": True,
        "to": to_addr,
        "invoice_count": len(invoices),
        "balance": balance,
        "period_start": body.start,
        "period_end": body.end,
    }


@api.post("/leads/{lead_id}/payment-request")
async def request_lead_payment(lead_id: str, body: PaymentRequestIn, background: BackgroundTasks, user: dict = Depends(require_admin)):
    """Admin asks the customer to prepay (full) or pay a deposit on an approved quote."""
    lead = await db.demo_requests.find_one({"id": lead_id})
    if not lead:
        raise HTTPException(status_code=404, detail="Lead not found")
    total = float(lead.get("total") or 0)
    if total <= 0:
        raise HTTPException(status_code=400, detail="Lead has no total; cannot request payment")
    kind = (body.kind or "deposit").lower()
    if kind == "prepay":
        amount = total
    else:
        pricing = await get_pricing_doc()
        pct = float(body.percent if body.percent is not None else (pricing.get("default_deposit_percent") or 25.0))
        pct = max(1.0, min(pct, 100.0))
        amount = round(total * pct / 100.0, 2)
    tid = lead.get("tenant_id") or user.get("active_tenant_id") or DEFAULT_TENANT_ID
    invoice = {
        "id": str(uuid.uuid4()),
        "owner_id": user["id"],
        "tenant_id": tid,
        "public_token": secrets.token_urlsafe(24),
        "invoice_no": await _next_invoice_no(tid),
        "customer_id": "",
        "customer_name": lead.get("name", ""),
        "customer_email": lead.get("email", ""),
        "customer_phone": lead.get("phone", ""),
        "lead_id": lead_id,
        "job_id": "",
        "amount": amount,
        "currency": lead.get("currency", "CAD"),
        "status": "unpaid",
        "kind": kind,
        "line_items": lead.get("line_items") or [],
        "due_date": None,
        "notes": body.notes or ("Deposit to lock in scheduling" if kind == "deposit" else "Prepayment for monthly/recurring service"),
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.invoices.insert_one(invoice)
    invoice.pop("_id", None)
    out = await _dispatch_invoice(invoice, background)
    return {"ok": True, "invoice": invoice, **out}




# ---------------------------- Items catalog ----------------------------
# ---------------------------- Estimates ----------------------------
async def _next_estimate_no(tenant_id: str = DEFAULT_TENANT_ID) -> str:
    """Sequential EST-#### per tenant. Honors `starting_numbers.estimate` floor
    so a new company can boot at EST-5000 (e.g. continuing prior tool numbering)."""
    tid = tenant_id or DEFAULT_TENANT_ID
    floor = await _tenant_starting_floor(tid, "estimate", 2470)
    last_n = await _max_trailing_int(db.estimates, "estimate_no", tid, r"^EST-\d+$")
    n = max(floor, last_n + 1)
    return f"EST-{n}"


async def _next_work_order_no(tenant_id: str = DEFAULT_TENANT_ID) -> str:
    """Sequential WO-#### per tenant for job/work-order numbering."""
    tid = tenant_id or DEFAULT_TENANT_ID
    floor = await _tenant_starting_floor(tid, "work_order", 1000)
    last_n = await _max_trailing_int(db.jobs, "work_order_no", tid, r"^WO-\d+$")
    n = max(floor, last_n + 1)
    return f"WO-{n}"


def _compute_estimate_totals(line_items: List[Dict[str, Any]], adjustment: float, markup_percent: float,
                             discount_code_type: str = "", discount_code_value: float = 0.0) -> Dict[str, float]:
    subtotal_pre_tax = 0.0
    tax_total = 0.0
    for li in line_items or []:
        qty = float(li.get("qty") or 0)
        price = float(li.get("price") or 0)
        discount = float(li.get("discount_amount") or 0)
        line_pre_tax = max(0.0, qty * price - discount)
        line_tax = round(line_pre_tax * float(li.get("tax_percent") or 0) / 100.0, 2)
        li["line_subtotal"] = round(line_pre_tax, 2)
        li["line_tax"] = line_tax
        li["line_total"] = round(line_pre_tax + line_tax, 2)
        subtotal_pre_tax += line_pre_tax
        tax_total += line_tax
    markup_amount = round(subtotal_pre_tax * float(markup_percent or 0) / 100.0, 2)
    subtotal_before_discount = round(subtotal_pre_tax + markup_amount, 2)
    # Promo code discount applies to the pre-tax subtotal AFTER markup so admins
    # get their markup while still honouring the promo.
    from routes.discount_codes import compute_discount_amount
    discount_code_amount = compute_discount_amount(
        subtotal_before_discount, (discount_code_type or "").lower(), float(discount_code_value or 0),
    )
    subtotal = round(subtotal_before_discount - discount_code_amount, 2)
    # Recompute tax on the discounted subtotal proportionally when a code is applied.
    if discount_code_amount > 0 and subtotal_before_discount > 0:
        tax_total = round(tax_total * (subtotal / subtotal_before_discount), 2)
    grand_total = round(subtotal + tax_total + float(adjustment or 0), 2)
    return {
        "subtotal": subtotal,
        "tax_total": round(tax_total, 2),
        "markup_amount": markup_amount,
        "discount_code_amount": discount_code_amount,
        "grand_total": grand_total,
    }


async def _build_estimate_doc(body: EstimateIn, user_id: str, existing: Optional[dict] = None, tenant_id: str = DEFAULT_TENANT_ID) -> Dict[str, Any]:
    doc = body.model_dump()
    line_items = [{**li} for li in doc.get("line_items") or []]
    totals = _compute_estimate_totals(line_items, doc.get("adjustment") or 0, doc.get("markup_percent") or 0)
    doc["line_items"] = line_items
    doc.update(totals)
    if doc.get("customer_id"):
        cust = await db.customers.find_one({"id": doc["customer_id"], "owner_id": user_id}, {"_id": 0})
        if cust:
            doc["customer_name"] = doc.get("customer_name") or cust.get("name", "")
            doc["customer_snapshot"] = {
                "name": cust.get("name", ""),
                "email": cust.get("email", ""),
                "phone": cust.get("phone", ""),
                "billing_address": cust.get("billing_address"),
            }
            key = doc.get("service_address_key") or ""
            if key == "billing":
                doc["service_address"] = cust.get("billing_address") or doc.get("service_address")
            elif key.isdigit():
                idx = int(key)
                sa_list = cust.get("service_addresses") or []
                if 0 <= idx < len(sa_list):
                    doc["service_address"] = sa_list[idx]
    if not doc.get("estimate_date"):
        doc["estimate_date"] = datetime.now(timezone.utc).date().isoformat()
    if not doc.get("expiry_date"):
        try:
            base = datetime.fromisoformat(doc["estimate_date"]).date()
        except Exception:
            base = datetime.now(timezone.utc).date()
        doc["expiry_date"] = (base + timedelta(days=28)).isoformat()
    if not existing:
        doc["id"] = str(uuid.uuid4())
        doc["owner_id"] = user_id
        doc["tenant_id"] = tenant_id
        doc["estimate_no"] = await _next_estimate_no(tenant_id)
        doc["public_token"] = secrets.token_urlsafe(24)
        doc["created_at"] = datetime.now(timezone.utc).isoformat()
    else:
        # preserve immutable fields + stamps set by other flows (public approve,
        # convert-to-invoice, lead auto-import) that the edit form never sends
        for k in ("id", "owner_id", "estimate_no", "public_token", "created_at",
                  "lead_id", "invoice_id", "approved_at", "signature_name",
                  "selected_tier_index", "selected_tier_label", "source", "sent_at"):
            if existing.get(k) is not None:
                doc[k] = existing[k]
    return doc


@api.get("/estimates")
async def list_estimates(user: dict = Depends(get_current_user)):
    return await db.estimates.find(_scope(user), {"_id": 0}).sort("created_at", -1).to_list(1000)


async def _auto_create_estimate_from_quote_lead(
    lead_doc: dict,
    line_items: List[Dict[str, Any]],
    tax_rate: float = 0.13,
    job_name: str = "Quote",
) -> Optional[dict]:
    """Auto-create a draft Estimate (with EST-NNNN number) from a quote lead so it
    surfaces under /dashboard/estimates regardless of channel (web or phone). Used
    by the public residential quote endpoint AND the admin Phone Quote endpoints,
    so both paths produce the same artifact."""
    try:
        admin = await db.users.find_one({"role": "admin"})
        if not admin:
            return None
        est_line_items = []
        for li in line_items or []:
            est_line_items.append({
                "item_id": li.get("service_id") or "",
                "name": li.get("label") or li.get("name") or "Service",
                "description": "",
                "type": "service",
                "qty": float(li.get("qty") or 1.0) if li.get("unit") == "none" else 1.0,
                "price": float(li.get("price") or 0),
                "discount_amount": 0.0,
                "tax_percent": float(tax_rate or 0.13) * 100.0,
            })
        addr = lead_doc.get("address") or ""
        # Try to split a flat "street, city, postal" address back into parts
        addr_parts = [p.strip() for p in addr.split(",")] if addr else []
        street = addr_parts[0] if addr_parts else ""
        city = addr_parts[1] if len(addr_parts) > 1 else (lead_doc.get("city") or "")
        postal = addr_parts[2] if len(addr_parts) > 2 else ""
        snapshot = {
            "name": lead_doc.get("name") or "",
            "email": lead_doc.get("email") or "",
            "phone": lead_doc.get("phone") or "",
            "billing_address": {"street": street, "city": city, "province": "ON", "postal_code": postal},
        }
        notes_prefix = "Auto-imported from phone quote" if lead_doc.get("source") == "phone_call" else "Auto-imported from public quote"
        # Carry the promo through so the office copy matches what the customer
        # saw (and so `used_count` bumps on conversion to invoice).
        promo_kwargs: Dict[str, Any] = {}
        if lead_doc.get("promo_applied") and lead_doc.get("promo_code"):
            promo_kwargs = {
                "discount_code": lead_doc.get("promo_code") or "",
                "discount_code_type": lead_doc.get("promo_discount_type") or "",
                "discount_code_value": float(lead_doc.get("promo_discount_value") or 0),
            }
        est_body = EstimateIn(
            customer_id=lead_doc.get("customer_id") or "",
            customer_name=lead_doc.get("name") or "",
            job_name=job_name,
            service_address={"street": street, "city": city, "province": "ON", "postal_code": postal},
            customer_snapshot=snapshot,
            line_items=est_line_items,
            status="draft",
            notes=f"{notes_prefix} {lead_doc['id'][:8].upper()}.",
            **promo_kwargs,
        )
        tid = lead_doc.get("tenant_id") or DEFAULT_TENANT_ID
        est_doc = await _build_estimate_doc(est_body, admin["id"], tenant_id=tid)
        est_doc["lead_id"] = lead_doc["id"]
        est_doc["tenant_id"] = tid
        if lead_doc.get("source"):
            est_doc["source"] = lead_doc["source"]  # propagate "phone_call" / "web"
        await db.estimates.insert_one(est_doc)
        return est_doc
    except Exception as e:
        logging.warning(f"Auto-draft estimate from lead failed: {e}")
        return None


@api.get("/estimates/{eid}")
async def get_estimate(eid: str, user: dict = Depends(get_current_user)):
    doc = await db.estimates.find_one({"id": eid, "owner_id": user["id"]}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Estimate not found")
    return doc


@api.post("/estimates")
async def create_estimate(body: EstimateIn, user: dict = Depends(get_current_user)):
    tid = user.get("active_tenant_id") or DEFAULT_TENANT_ID
    doc = await _build_estimate_doc(body, user["id"], tenant_id=tid)
    doc["tenant_id"] = tid
    if doc.get("status") == "approved" and not doc.get("approved_at"):
        doc["approved_at"] = datetime.now(timezone.utc).isoformat()
    await db.estimates.insert_one(doc)
    doc.pop("_id", None)
    if doc.get("status") == "approved":
        work_order = await _create_work_order_from_estimate(doc)
        if work_order:
            doc["work_order_id"] = work_order["id"]
            doc["work_order_no"] = work_order.get("work_order_no")
    return doc


@api.post("/estimates/{eid}/approve")
async def approve_estimate_admin(eid: str, user: dict = Depends(get_current_user)):
    """Admin-side one-click approve: marks the estimate approved and creates
    the unscheduled work order (idempotent — returns the existing WO if any)."""
    est = await db.estimates.find_one({"id": eid, "owner_id": user["id"]}, {"_id": 0})
    if not est:
        raise HTTPException(status_code=404, detail="Estimate not found")
    upd = {"status": "approved"}
    if not est.get("approved_at"):
        upd["approved_at"] = datetime.now(timezone.utc).isoformat()
    await db.estimates.update_one({"id": eid}, {"$set": upd})
    est.update(upd)
    work_order = await _create_work_order_from_estimate(est)
    return {
        "ok": True,
        "status": "approved",
        "work_order_id": (work_order or {}).get("id"),
        "work_order_no": (work_order or {}).get("work_order_no"),
    }


@api.put("/estimates/{eid}")
async def update_estimate(eid: str, body: EstimateIn, user: dict = Depends(get_current_user)):
    existing = await db.estimates.find_one({"id": eid, "owner_id": user["id"]})
    if not existing:
        raise HTTPException(status_code=404, detail="Estimate not found")
    tid = existing.get("tenant_id") or DEFAULT_TENANT_ID
    doc = await _build_estimate_doc(body, user["id"], existing=existing, tenant_id=tid)
    doc["tenant_id"] = tid
    newly_approved = doc.get("status") == "approved" and existing.get("status") != "approved"
    if newly_approved and not doc.get("approved_at"):
        doc["approved_at"] = datetime.now(timezone.utc).isoformat()
    await db.estimates.replace_one({"id": eid, "owner_id": user["id"]}, doc)
    saved = await db.estimates.find_one({"id": eid}, {"_id": 0})
    # Owner-side approval mirrors the customer's public approve flow: an
    # approved estimate always gets an unscheduled work order (idempotent).
    if saved.get("status") == "approved":
        work_order = await _create_work_order_from_estimate(saved)
        if work_order and newly_approved:
            saved["work_order_id"] = work_order["id"]
            saved["work_order_no"] = work_order.get("work_order_no")
    return saved


@api.delete("/estimates/{eid}")
async def delete_estimate(eid: str, user: dict = Depends(get_current_user)):
    res = await db.estimates.delete_one({"id": eid, "owner_id": user["id"]})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Estimate not found")
    return {"ok": True}


@api.post("/estimates/{eid}/send")
async def send_estimate(eid: str, background: BackgroundTasks, user: dict = Depends(get_current_user)):
    est = await db.estimates.find_one({"id": eid, "owner_id": user["id"]}, {"_id": 0})
    if not est:
        raise HTTPException(status_code=404, detail="Estimate not found")
    if not est.get("public_token"):
        est["public_token"] = secrets.token_urlsafe(24)
        await db.estimates.update_one({"id": eid}, {"$set": {"public_token": est["public_token"]}})
    frontend = os.environ.get("FRONTEND_URL", "").rstrip("/")
    approve_url = f"{frontend}/estimate/{eid}?token={est['public_token']}" if frontend else ""
    email = (est.get("customer_snapshot") or {}).get("email") or ""
    phone = (est.get("customer_snapshot") or {}).get("phone") or ""
    if not email and not phone:
        raise HTTPException(status_code=400, detail="Customer has no email or phone on file — add one to the estimate's customer info first")
    if email:
        try:
            await _attach_doc_refs(est, "estimate")
            est_branding = await _branding_for(est)
            pdf_bytes = build_estimate_pdf(est, hst_number=await _hst_for_doc(est),
                                           branding=est_branding, etransfer_email=_etransfer_email_for(est))
        except Exception as e:
            logging.warning(f"Estimate PDF generation failed: {e}")
            pdf_bytes = None
            est_branding = await _branding_for(est)
        brand_name = (est_branding.get("name") or "Simcoe Mobile Wash").strip()
        brand_slug = await _doc_brand_slug(est)
        background.add_task(
            _send_customer_email,
            email,
            f"Estimate {est.get('estimate_no','')} from {brand_name} — ${est.get('grand_total',0):.2f}",
            _customer_estimate_email_html(est, approve_url, branding=est_branding),
            pdf_bytes,
            f"{brand_slug}-Estimate-{est.get('estimate_no','')}.pdf",
        )
    if phone:
        brand_name = ((await _branding_for(est)).get("name") or "Simcoe Mobile Wash").strip()
        msg = f"{brand_name}: Your estimate {est.get('estimate_no','')} for ${est.get('grand_total',0):.2f} is ready. Review: {approve_url}" if approve_url else f"{brand_name}: Your estimate is ready. Check your email."
        background.add_task(send_sms_safe, phone, msg)
    await db.estimates.update_one({"id": eid}, {"$set": {"status": "sent", "sent_at": datetime.now(timezone.utc).isoformat()}})
    return {"ok": True, "approve_url": approve_url}


@api.get("/estimates/{eid}/pdf")
async def admin_estimate_pdf(eid: str, user: dict = Depends(get_current_user)):
    doc = await db.estimates.find_one({"id": eid, "owner_id": user["id"]}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Estimate not found")
    await _attach_doc_refs(doc, "estimate")
    pdf_bytes = build_estimate_pdf(doc, hst_number=await _hst_for_doc(doc),
                                   branding=await _branding_for(doc), etransfer_email=_etransfer_email_for(doc))
    brand = await _doc_brand_slug(doc)
    return FastAPIResponse(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="{brand}-Estimate-{doc.get("estimate_no","")}.pdf"'},
    )


def _customer_estimate_email_html(est: dict, approve_url: str, branding: Optional[dict] = None) -> str:
    no = est.get("estimate_no", "")
    name = (est.get("customer_snapshot") or {}).get("name") or est.get("customer_name") or ""
    first = (name.split(" ")[0] if name else "there")
    phone = ((branding or {}).get("phone") or "705-431-6653").strip()
    phone_e164 = ((branding or {}).get("phone_e164") or "+17054316653").strip()
    rows = ""
    for li in est.get("line_items") or []:
        rows += (
            f"<tr><td style='padding:8px 0;border-bottom:1px solid #E5E7EB;color:#0A192F'>"
            f"<strong>{li.get('name','')}</strong>"
            + (f"<div style='color:#6B7280;font-size:12px'>{li.get('description','')}</div>" if li.get('description') else "")
            + "</td>"
            f"<td style='padding:8px 0;border-bottom:1px solid #E5E7EB;text-align:right;color:#0A192F;font-weight:600'>"
            f"${float(li.get('line_total') or 0):.2f}</td></tr>"
        )
    return f"""
    <div style="font-family:-apple-system,Segoe UI,Arial,sans-serif;color:#0A192F;background:#F5F7FA;padding:24px">
      <div style="max-width:580px;margin:0 auto;background:#FFFFFF;border-radius:12px;overflow:hidden;border:1px solid #E5E7EB">
        <div style="background:#0A192F;padding:20px 28px;color:#FFFFFF">
          <div style="font-size:11px;letter-spacing:0.18em;text-transform:uppercase;color:rgba(255,255,255,0.7)">Estimate {no}</div>
          <h1 style="margin:6px 0 0;font-size:24px">Hi {first}, your estimate is ready</h1>
        </div>
        <div style="padding:24px 28px">
          <table style="width:100%;border-collapse:collapse">{rows}</table>
          <div style="margin-top:16px;text-align:right">
            <div style="color:#6B7280;font-size:12px;text-transform:uppercase;font-weight:700">Grand total</div>
            <div style="font-size:28px;font-weight:800;color:#FF7139">${float(est.get('grand_total') or 0):.2f} {est.get('currency','CAD')}</div>
          </div>
          {"<div style='margin-top:20px;text-align:center'><a href='" + approve_url + "' style='display:inline-block;background:#FF7139;color:#FFFFFF;text-decoration:none;font-weight:800;padding:14px 28px;border-radius:8px'>Approve Now &rarr;</a></div>" if approve_url else ""}
          <p style="margin:18px 0 0;color:#6B7280;font-size:12px">A printable PDF copy is attached. Questions? Call <a href='tel:{phone_e164}'>{phone}</a>.</p>
        </div>
      </div>
    </div>
    """


# ---------------------------- Public Estimate (view + approve + PDF) ----------------------------
@api.get("/public/estimate/{eid}")
async def get_public_estimate(eid: str, token: str):
    est = await db.estimates.find_one({"id": eid}, {"_id": 0})
    if not est or est.get("public_token") != token:
        raise HTTPException(status_code=404, detail="Estimate not found")
    # Embed tenant branding so the public approval page can render the right
    # logo / company name / phone for the customer (avoid showing SMW chrome on
    # a Scoop It estimate, etc.).
    est["branding"] = await _branding_for(est)
    return est


@api.get("/public/estimate/{eid}/pdf")
async def get_public_estimate_pdf(eid: str, token: str):
    est = await db.estimates.find_one({"id": eid}, {"_id": 0})
    if not est or est.get("public_token") != token:
        raise HTTPException(status_code=404, detail="Estimate not found")
    await _attach_doc_refs(est, "estimate")
    pdf_bytes = build_estimate_pdf(est, hst_number=await _hst_for_doc(est),
                                   branding=await _branding_for(est), etransfer_email=_etransfer_email_for(est))
    brand = await _doc_brand_slug(est)
    return FastAPIResponse(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="{brand}-Estimate-{est.get("estimate_no","")}.pdf"'},
    )


# ---------------------------- Public promo code application ------------
class ApplyPublicPromoIn(BaseModel):
    token: str
    code: str


@api.post("/public/estimate/{eid}/apply-promo")
async def apply_public_promo(eid: str, body: ApplyPublicPromoIn):
    """Customer-facing promo code apply. Validates against the estimate's own
    tenant + owner (no auth), and if valid, snapshots the code onto the
    estimate + recomputes totals so the customer sees the discounted grand
    total before they hit Approve."""
    est = await db.estimates.find_one({"id": eid})
    if not est or est.get("public_token") != body.token:
        raise HTTPException(status_code=404, detail="Estimate not found")
    if (est.get("status") or "").lower() in ("approved", "converted"):
        raise HTTPException(status_code=400, detail="This estimate is already approved and cannot be edited.")

    from routes.discount_codes import _normalize_code, compute_discount_amount
    try:
        code = _normalize_code(body.code)
    except HTTPException:
        return {"valid": False, "reason": "invalid"}

    doc = await db.discount_codes.find_one({
        "owner_id": est.get("owner_id"),
        "tenant_id": est.get("tenant_id") or DEFAULT_TENANT_ID,
        "code": code,
    }, {"_id": 0})
    if not doc:
        return {"valid": False, "reason": "unknown"}
    if not doc.get("active", True):
        return {"valid": False, "reason": "inactive"}
    if doc.get("expiry_date"):
        try:
            from datetime import date as _date
            if _date.fromisoformat(doc["expiry_date"]) < _date.today():
                return {"valid": False, "reason": "expired"}
        except Exception:
            pass
    if doc.get("max_uses") is not None and int(doc.get("used_count", 0)) >= int(doc["max_uses"]):
        return {"valid": False, "reason": "maxed"}

    # Recompute totals with the promo applied and persist the snapshot on the estimate.
    line_items = [{**li} for li in est.get("line_items") or []]
    totals = _compute_estimate_totals(
        line_items,
        float(est.get("adjustment") or 0),
        float(est.get("markup_percent") or 0),
        doc["discount_type"],
        float(doc["discount_value"]),
    )
    upd = {
        "discount_code": doc["code"],
        "discount_code_type": doc["discount_type"],
        "discount_code_value": float(doc["discount_value"]),
        "discount_code_amount": totals["discount_code_amount"],
        "subtotal": totals["subtotal"],
        "tax_total": totals["tax_total"],
        "markup_amount": totals["markup_amount"],
        "grand_total": totals["grand_total"],
        "line_items": line_items,
    }
    await db.estimates.update_one({"id": eid}, {"$set": upd})
    return {"valid": True, **upd}


@api.post("/public/estimate/{eid}/clear-promo")
async def clear_public_promo(eid: str, body: ApplyPublicPromoIn):
    """Let the customer remove a promo before approving (in case they mis-typed
    or added one they didn't actually receive). Ignores the `code` field."""
    est = await db.estimates.find_one({"id": eid})
    if not est or est.get("public_token") != body.token:
        raise HTTPException(status_code=404, detail="Estimate not found")
    if (est.get("status") or "").lower() in ("approved", "converted"):
        raise HTTPException(status_code=400, detail="Cannot edit an approved estimate")
    line_items = [{**li} for li in est.get("line_items") or []]
    totals = _compute_estimate_totals(
        line_items,
        float(est.get("adjustment") or 0),
        float(est.get("markup_percent") or 0),
        "", 0,
    )
    upd = {
        "discount_code": "",
        "discount_code_type": "",
        "discount_code_value": 0.0,
        "discount_code_amount": 0.0,
        "subtotal": totals["subtotal"],
        "tax_total": totals["tax_total"],
        "grand_total": totals["grand_total"],
        "line_items": line_items,
    }
    await db.estimates.update_one({"id": eid}, {"$set": upd})
    return {"ok": True, **upd}


class PublicValidatePromoIn(BaseModel):
    code: str
    tenant: Optional[str] = ""     # "smw" | "scoopit"


@api.post("/public/promo-codes/validate")
async def public_validate_promo(body: PublicValidatePromoIn, request: Request):
    """Public promo validation for the /quote form. Since public marketing
    pages have no logged-in owner, we look up by (tenant, code) and return the
    first active/valid match. Returns the same shape as the admin validate."""
    from routes.discount_codes import _normalize_code
    from datetime import date as _date
    try:
        code = _normalize_code(body.code)
    except HTTPException:
        return {"valid": False, "reason": "invalid"}
    tenant = (body.tenant or "").strip().lower()
    if tenant not in ("smw", "scoopit"):
        host = (request.headers.get("host") or "").lower()
        tenant = "scoopit" if "scoopit.dog" in host else DEFAULT_TENANT_ID
    doc = await db.discount_codes.find_one({"tenant_id": tenant, "code": code}, {"_id": 0})
    if not doc:
        return {"valid": False, "reason": "unknown"}
    if not doc.get("active", True):
        return {"valid": False, "reason": "inactive"}
    if doc.get("expiry_date"):
        try:
            if _date.fromisoformat(doc["expiry_date"]) < _date.today():
                return {"valid": False, "reason": "expired"}
        except Exception:
            pass
    if doc.get("max_uses") is not None and int(doc.get("used_count", 0)) >= int(doc["max_uses"]):
        return {"valid": False, "reason": "maxed"}
    return {
        "valid": True,
        "code": doc["code"],
        "discount_type": doc["discount_type"],
        "discount_value": float(doc["discount_value"]),
        "expiry_date": doc.get("expiry_date"),
    }


# ---------------------------------------------------------------------------
# Doc view tracking (estimates + invoices) — "did the customer open the link?"
# ---------------------------------------------------------------------------

_DEVICE_HINTS = (
    ("iPhone", "iPhone"), ("iPad", "iPad"), ("iPod", "iPod"),
    ("Android", "Android"), ("Windows", "Windows"), ("Macintosh", "Mac"),
    ("Linux", "Linux"), ("CrOS", "Chrome OS"),
)
_BROWSER_HINTS = (
    ("Edg/", "Edge"), ("OPR/", "Opera"), ("Chrome/", "Chrome"),
    ("Firefox/", "Firefox"), ("Safari/", "Safari"),
)


def _parse_ua(ua: str) -> dict:
    """Lightweight UA parser — returns {device, browser, label}.
    Avoids pulling in a UA-parsing library; the data is informational only
    (it's shown verbatim in the admin estimate timeline)."""
    ua = (ua or "")[:400]
    device = next((label for needle, label in _DEVICE_HINTS if needle in ua), "Unknown")
    browser = next((label for needle, label in _BROWSER_HINTS if needle in ua), "Browser")
    if device == "Macintosh" and "Mobile" in ua:
        device = "iOS"
    return {"device": device, "browser": browser, "label": f"{device} · {browser}"}


@api.post("/public/views")
async def record_public_view(req: Request, body: dict, background: BackgroundTasks):
    """Record a single public view of an estimate or invoice. Called fire-and-forget
    from the public approval / pay page on mount. Per privacy rules (user choice 5b)
    we DO NOT store IPs — only a coarse device/browser label and timestamp.

    Body: {doc_type: 'estimate'|'invoice', doc_id: str, token: str}
    Returns: {ok, first_view, view_count}
    """
    doc_type = (body or {}).get("doc_type")
    doc_id = (body or {}).get("doc_id")
    token = (body or {}).get("token")
    if doc_type not in ("estimate", "invoice") or not doc_id or not token:
        raise HTTPException(status_code=400, detail="Invalid view payload")

    collection = db.estimates if doc_type == "estimate" else db.invoices
    doc = await collection.find_one({"id": doc_id}, {"_id": 0})
    if not doc or doc.get("public_token") != token:
        raise HTTPException(status_code=404, detail="Document not found")

    ua_str = req.headers.get("user-agent", "") if req else ""
    ua = _parse_ua(ua_str)
    now = datetime.now(timezone.utc)
    now_iso = now.isoformat()

    # Treat repeat loads within 10 minutes as a single session (user choice 1b/c
    # blend — we always record a row, but the *count* is the de-duplicated value).
    last_view = await db.doc_views.find_one(
        {"doc_type": doc_type, "doc_id": doc_id, "device": ua["device"], "browser": ua["browser"]},
        sort=[("viewed_at", -1)],
    )
    is_dedup_session = False
    if last_view:
        try:
            last_dt = datetime.fromisoformat(str(last_view["viewed_at"]).replace("Z", "+00:00"))
            if (now - last_dt).total_seconds() < 600:
                is_dedup_session = True
        except Exception:
            pass

    view_row = {
        "id": str(uuid.uuid4()),
        "doc_type": doc_type,
        "doc_id": doc_id,
        "tenant_id": doc.get("tenant_id") or DEFAULT_TENANT_ID,
        "owner_id": doc.get("owner_id"),
        "device": ua["device"],
        "browser": ua["browser"],
        "ua": ua_str[:400],
        "viewed_at": now_iso,
        "dedup_session": is_dedup_session,
    }
    await db.doc_views.insert_one(view_row)

    inc = 0 if is_dedup_session else 1
    update: dict = {"$inc": {"view_count": inc}, "$set": {"last_viewed_at": now_iso}}
    if not doc.get("first_viewed_at"):
        update["$set"]["first_viewed_at"] = now_iso  # noqa: E501
    await collection.update_one({"id": doc_id}, update)

    fresh = await collection.find_one({"id": doc_id}, {"_id": 0, "view_count": 1, "first_viewed_at": 1, "estimate_no": 1, "invoice_no": 1, "customer_snapshot": 1, "customer_name": 1, "grand_total": 1, "amount": 1, "tenant_id": 1})
    is_first_view = (not doc.get("first_viewed_at")) and (not is_dedup_session)

    # Notify the owner (per user choice 3b — email only) on first ever view
    if is_first_view:
        no = fresh.get("estimate_no") or fresh.get("invoice_no") or doc_id[:8]
        amt = fresh.get("grand_total") if doc_type == "estimate" else fresh.get("amount")
        cust = (fresh.get("customer_snapshot") or {}).get("name") or fresh.get("customer_name") or "Customer"
        kind = "Estimate" if doc_type == "estimate" else "Invoice"
        background.add_task(
            _send_owner_email,
            f"{kind} {no} viewed by {cust}",
            (
                "<div style='font-family:Arial,sans-serif;color:#0A192F'>"
                f"<h2 style='color:#FF7139;margin:0 0 8px'>{cust} just opened {kind.lower()} {no}</h2>"
                + (f"<p>Value: <strong>${float(amt or 0):,.2f}</strong></p>" if amt else "")
                + f"<p style='color:#6B7280;font-size:13px'>Device: {ua['label']} · {now.strftime('%a %b %d, %I:%M %p UTC')}</p>"
                + "<p style='color:#6B7280;font-size:12px;margin-top:18px'>This is a one-time notice — you won't get another email for repeat views of this document.</p>"
                + "</div>"
            ),
        )

    return {"ok": True, "first_view": is_first_view, "view_count": (fresh.get("view_count") or 0)}


@api.get("/estimates/{eid}/views")
async def list_estimate_views(eid: str, user: dict = Depends(get_current_user)):
    """Chronological view history for the admin estimate detail UI."""
    est = await db.estimates.find_one({"id": eid, **_scope(user)}, {"_id": 0, "id": 1})
    if not est:
        raise HTTPException(status_code=404, detail="Estimate not found")
    rows = await db.doc_views.find(
        {"doc_type": "estimate", "doc_id": eid}, {"_id": 0}
    ).sort("viewed_at", -1).to_list(500)
    return rows


@api.get("/invoices/{iid}/views")
async def list_invoice_views(iid: str, user: dict = Depends(get_current_user)):
    """Chronological view history for the admin invoice detail UI."""
    inv = await db.invoices.find_one({"id": iid, **_scope(user)}, {"_id": 0, "id": 1})
    if not inv:
        raise HTTPException(status_code=404, detail="Invoice not found")
    rows = await db.doc_views.find(
        {"doc_type": "invoice", "doc_id": iid}, {"_id": 0}
    ).sort("viewed_at", -1).to_list(500)
    return rows


@api.post("/public/estimate/{eid}/approve")
async def approve_public_estimate(eid: str, body: EstimateApproveIn, background: BackgroundTasks):
    est = await db.estimates.find_one({"id": eid})
    if not est or est.get("public_token") != body.token:
        raise HTTPException(status_code=404, detail="Estimate not found")
    if est.get("status") == "approved":
        return {"ok": True, "status": "approved"}
    now_iso = datetime.now(timezone.utc).isoformat()

    # Good/Better/Best — if the estimate has tiers and the customer picked one,
    # lock that tier's line items into the main estimate so all downstream
    # documents (WO, invoice, PDFs) carry the chosen scope of work.
    tiers = est.get("tiers") or []
    sel_idx = body.selected_tier_index
    update_set: dict = {
        "status": "approved",
        "approved_at": now_iso,
        "signature_name": (body.signature_name or "").strip(),
    }
    if tiers and isinstance(sel_idx, int) and 0 <= sel_idx < len(tiers):
        tier = tiers[sel_idx]
        tier_items = [{**li} for li in (tier.get("line_items") or [])]
        # Recompute totals on the server (never trust client math). Reuse the
        # shared helper so any promo code on the estimate is applied here too.
        totals = _compute_estimate_totals(
            tier_items,
            float(est.get("adjustment") or 0),
            float(est.get("markup_percent") or 0),
            (est.get("discount_code_type") or ""),
            float(est.get("discount_code_value") or 0),
        )
        update_set.update({
            "line_items": tier_items,
            "selected_tier_index": sel_idx,
            "selected_tier_label": tier.get("label") or "",
            **totals,
        })
    elif tiers and sel_idx is None:
        raise HTTPException(status_code=400, detail="Please select an option before approving.")

    await db.estimates.update_one({"id": eid}, {"$set": update_set})
    # Re-fetch with the updated fields so the work order carries them
    est = await db.estimates.find_one({"id": eid}, {"_id": 0})
    work_order = await _create_work_order_from_estimate(est)
    background.add_task(
        _send_owner_email,
        f"Estimate APPROVED — {est.get('estimate_no','')} — ${float(est.get('grand_total',0)):.2f}",
        f"<div style='font-family:Arial,sans-serif;color:#0A192F'>"
        f"<h2 style='color:#16A34A;margin:0 0 8px'>Estimate approved — work order created</h2>"
        f"<p><strong>{(est.get('customer_snapshot') or {}).get('name','')}</strong> approved <strong>{est.get('estimate_no','')}</strong> for <strong>${float(est.get('grand_total',0)):.2f}</strong>.</p>"
        + (f"<p>Work order <strong>{work_order['id'][:8].upper()}</strong> is ready to schedule in the dashboard.</p>" if work_order else "")
        + "</div>",
    )
    return {"ok": True, "status": "approved", "approved_at": now_iso, "work_order_id": (work_order or {}).get("id")}


@api.post("/estimates/{eid}/convert-to-invoice")
async def convert_estimate_to_invoice(eid: str, background: BackgroundTasks, user: dict = Depends(get_current_user)):
    """One-click: clone an approved estimate's line items into a new standard invoice,
    email + SMS the customer the secure pay link, mark the estimate as 'converted'."""
    est = await db.estimates.find_one({"id": eid, "owner_id": user["id"]}, {"_id": 0})
    if not est:
        raise HTTPException(status_code=404, detail="Estimate not found")
    # Idempotent: if already converted, return the existing invoice
    if est.get("invoice_id"):
        existing = await db.invoices.find_one({"id": est["invoice_id"]}, {"_id": 0})
        if existing:
            return {"ok": True, "invoice": existing, "already_converted": True}
    if (est.get("status") or "").lower() not in ("approved", "sent", "draft"):
        raise HTTPException(status_code=400, detail=f"Cannot convert estimate in status '{est.get('status')}'")

    snap = est.get("customer_snapshot") or {}
    line_items_invoice: List[Dict[str, Any]] = []
    for li in est.get("line_items") or []:
        line_items_invoice.append({
            "name": li.get("name") or li.get("label") or "",
            "description": li.get("description") or "",
            "qty": float(li.get("qty") or 1),
            "price": float(li.get("price") or 0),
            "line_total": float(li.get("line_total") or 0),
            "tax_percent": float(li.get("tax_percent") or 0),
        })
    tid = est.get("tenant_id") or user.get("active_tenant_id") or DEFAULT_TENANT_ID
    invoice = {
        "id": str(uuid.uuid4()),
        "owner_id": user["id"],
        "tenant_id": tid,
        "public_token": secrets.token_urlsafe(24),
        "invoice_no": await _next_invoice_no(tid),
        "customer_id": est.get("customer_id") or "",
        "customer_name": snap.get("name") or est.get("customer_name") or "",
        "customer_email": snap.get("email") or "",
        "customer_phone": snap.get("phone") or "",
        "lead_id": est.get("lead_id") or "",
        "job_id": "",  # back-filled below from any work order created off this estimate
        "estimate_id": eid,
        "amount": float(est.get("grand_total") or 0),
        "currency": est.get("currency") or "CAD",
        "status": "unpaid",
        "kind": "standard",
        "line_items": line_items_invoice,
        "due_date": None,
        "notes": f"Converted from estimate {est.get('estimate_no','')}",
        "created_at": datetime.now(timezone.utc).isoformat(),
        # Carry promo code snapshot so the invoice PDF/email/UI can render it
        "discount_code": est.get("discount_code") or "",
        "discount_code_type": est.get("discount_code_type") or "",
        "discount_code_value": float(est.get("discount_code_value") or 0),
        "discount_code_amount": float(est.get("discount_code_amount") or 0),
    }
    # If a work order was created off this estimate, link it so the invoice PDF
    # surfaces the WO# cross-reference automatically.
    linked_job = await db.jobs.find_one(
        {"estimate_id": eid, "parent_job_id": None},
        {"_id": 0, "id": 1},
    )
    if linked_job and linked_job.get("id"):
        invoice["job_id"] = linked_job["id"]
    await db.invoices.insert_one(invoice)
    invoice.pop("_id", None)
    # Bump discount code usage counter now that a real conversion happened
    if invoice.get("discount_code"):
        try:
            from routes.discount_codes import bump_code_usage
            await bump_code_usage(user["id"], tid, invoice["discount_code"])
        except Exception:
            pass  # best-effort; never block the conversion
    # Stamp linkage + flip estimate to 'converted'
    await db.estimates.update_one(
        {"id": eid},
        {"$set": {"status": "converted", "converted_at": invoice["created_at"], "invoice_id": invoice["id"]}},
    )
    out = await _dispatch_invoice(invoice, background)
    return {"ok": True, "invoice": invoice, **out}

# ---------------------------- Public Invoice & Stripe payment ----------------------------
@api.get("/public/invoice/{iid}")
async def get_public_invoice(iid: str, token: str):
    inv = await db.invoices.find_one({"id": iid}, {"_id": 0})
    if not inv or inv.get("public_token") != token:
        raise HTTPException(status_code=404, detail="Invoice not found")
    return {
        "id": inv["id"],
        "invoice_no": inv.get("invoice_no"),
        "customer_name": inv.get("customer_name", ""),
        "customer_email": inv.get("customer_email", ""),
        "kind": inv.get("kind", "standard"),
        "amount": float(inv.get("amount") or 0),
        "currency": inv.get("currency", "CAD"),
        "status": inv.get("status", "unpaid"),
        "line_items": inv.get("line_items") or [],
        "etransfer_email": _etransfer_email_for(inv),
        "notes": inv.get("notes") or "",
        "due_date": inv.get("due_date"),
        "created_at": inv.get("created_at"),
        "paid_at": inv.get("paid_at"),
    }


@api.post("/public/invoice/{iid}/pay")
async def pay_public_invoice(iid: str, body: InvoicePayIn, request: Request):
    inv = await db.invoices.find_one({"id": iid})
    if not inv or inv.get("public_token") != body.token:
        raise HTTPException(status_code=404, detail="Invoice not found")
    if inv.get("status") == "paid":
        raise HTTPException(status_code=400, detail="Invoice already paid")
    amount = float(inv.get("amount") or 0)
    if amount <= 0:
        raise HTTPException(status_code=400, detail="Invoice amount must be positive")
    origin = body.origin_url.rstrip("/")

    # SMW invoices pay through Square hosted checkout; Scoop It keeps Stripe.
    tenant = inv.get("tenant_id") or DEFAULT_TENANT_ID
    if tenant == DEFAULT_TENANT_ID and square_enabled():
        redirect_url = f"{origin}/invoice/{iid}/success?provider=square&token={body.token}"
        try:
            link = await asyncio.get_event_loop().run_in_executor(
                None, lambda: create_invoice_payment_link(inv, redirect_url))
        except Exception as e:
            logger.error(f"Square payment link failed for invoice {iid}: {e}")
            raise HTTPException(status_code=502, detail="Could not start Square checkout")
        await db.payment_transactions.insert_one({
            "id": str(uuid.uuid4()),
            "provider": "square",
            "square_order_id": link["order_id"],
            "square_payment_link_id": link["payment_link_id"],
            "invoice_id": iid,
            "amount": amount,
            "currency": (inv.get("currency", "CAD") or "CAD").lower(),
            "status": "initiated",
            "payment_status": "pending",
            "created_at": datetime.now(timezone.utc).isoformat(),
        })
        await db.invoices.update_one({"id": iid}, {"$set": {
            "payment_provider": "square",
            "square_order_id": link["order_id"],
            "square_payment_link_id": link["payment_link_id"],
            "square_payment_link_url": link["url"],
        }})
        return {"url": link["url"], "provider": "square"}

    host_url = str(request.base_url).rstrip("/")
    webhook_url = f"{host_url}/api/webhook/stripe"
    sc = StripeCheckout(api_key=STRIPE_API_KEY, webhook_url=webhook_url)
    success_url = f"{origin}/invoice/{iid}/success?session_id={{CHECKOUT_SESSION_ID}}&token={body.token}"
    cancel_url = f"{origin}/invoice/{iid}?token={body.token}"
    ckreq = CheckoutSessionRequest(
        amount=amount,
        currency=(inv.get("currency", "CAD") or "CAD").lower(),
        success_url=success_url,
        cancel_url=cancel_url,
        metadata={"invoice_id": iid, "invoice_no": inv.get("invoice_no", ""), "kind": inv.get("kind", "standard")},
    )
    session: CheckoutSessionResponse = await sc.create_checkout_session(ckreq)
    await db.payment_transactions.insert_one({
        "id": str(uuid.uuid4()),
        "session_id": session.session_id,
        "invoice_id": iid,
        "amount": amount,
        "currency": (inv.get("currency", "CAD") or "CAD").lower(),
        "status": "initiated",
        "payment_status": "pending",
        "created_at": datetime.now(timezone.utc).isoformat(),
    })
    await db.invoices.update_one({"id": iid}, {"$set": {"stripe_session_id": session.session_id}})
    return {"url": session.url, "session_id": session.session_id}


async def _mark_invoice_paid(invoice: dict, background: Optional[BackgroundTasks] = None) -> dict:
    """Idempotently flip an invoice to paid and trigger notifications."""
    if invoice.get("status") == "paid":
        return invoice
    now_iso = datetime.now(timezone.utc).isoformat()
    await db.invoices.update_one({"id": invoice["id"]}, {"$set": {"status": "paid", "paid_at": now_iso}})
    invoice["status"] = "paid"
    invoice["paid_at"] = now_iso
    amt = float(invoice.get("amount") or 0)
    kind_word = {"deposit": "Deposit", "prepay": "Prepayment", "standard": "Invoice"}.get(invoice.get("kind", "standard"), "Invoice")
    # Customer SMS receipt
    if invoice.get("customer_phone"):
        msg = f"Simcoe Mobile Wash: {kind_word} ${amt:.2f} {invoice.get('currency','CAD')} received — thank you! (#{invoice.get('invoice_no','')})"
        if background is not None:
            background.add_task(send_sms_safe, invoice["customer_phone"], msg)
        else:
            try:
                send_sms_safe(invoice["customer_phone"], msg)
            except Exception:
                pass
    # Owner email
    html = (
        f"<div style='font-family:Arial,sans-serif;color:#0A192F'>"
        f"<h2 style='color:#16A34A;margin:0 0 8px'>Payment received</h2>"
        f"<p><strong>{invoice.get('customer_name','')}</strong> paid <strong>${amt:.2f}</strong> on invoice <strong>{invoice.get('invoice_no','')}</strong> ({kind_word.lower()}).</p>"
        f"</div>"
    )
    if background is not None:
        background.add_task(_send_owner_email, f"Payment received — ${amt:.2f} ({invoice.get('customer_name','')})", html)
    # Mirror to Zoho Books (if connected)
    owner_id = invoice.get("owner_id")
    if owner_id and background is not None:
        schedule_payment_sync(background, db, owner_id, invoice["id"])
    return invoice


@api.get("/public/invoice/{iid}/payment/status")
async def public_invoice_payment_status(iid: str, token: str, request: Request, background: BackgroundTasks,
                                        session_id: str = "", provider: str = ""):
    inv = await db.invoices.find_one({"id": iid})
    if not inv or inv.get("public_token") != token:
        raise HTTPException(status_code=404, detail="Invoice not found")

    # Square-paid invoices: check the order behind the payment link.
    if provider == "square" or (not session_id and inv.get("square_order_id")):
        order_id = inv.get("square_order_id")
        if not order_id:
            raise HTTPException(status_code=400, detail="No Square payment in progress for this invoice")
        try:
            state = await asyncio.get_event_loop().run_in_executor(
                None, lambda: get_order_payment_state(order_id))
        except Exception as e:
            logger.error(f"Square status check failed for invoice {iid}: {e}")
            raise HTTPException(status_code=502, detail="Could not check Square payment status")
        if state["paid"]:
            await db.payment_transactions.update_one(
                {"square_order_id": order_id},
                {"$set": {"payment_status": "paid", "status": "complete",
                          "square_payment_id": state.get("payment_id", "")}},
            )
            if state.get("payment_id"):
                await db.invoices.update_one(
                    {"id": iid}, {"$set": {"square_payment_id": state["payment_id"]}})
            await _mark_invoice_paid(inv, background)
        fresh = await db.invoices.find_one({"id": iid}, {"_id": 0, "status": 1})
        return {
            "status": state["state"].lower(),
            "payment_status": "paid" if state["paid"] else "pending",
            "invoice_status": fresh["status"],
        }

    if not session_id:
        raise HTTPException(status_code=400, detail="Missing payment session")
    host_url = str(request.base_url).rstrip("/")
    sc = StripeCheckout(api_key=STRIPE_API_KEY, webhook_url=f"{host_url}/api/webhook/stripe")
    status: CheckoutStatusResponse = await sc.get_checkout_status(session_id)
    # Persist transaction status
    txn = await db.payment_transactions.find_one({"session_id": session_id})
    if txn and txn.get("payment_status") != "paid" and status.payment_status == "paid":
        await db.payment_transactions.update_one(
            {"session_id": session_id},
            {"$set": {"payment_status": "paid", "status": "complete"}},
        )
    if status.payment_status == "paid":
        await _mark_invoice_paid(inv, background)
    return {
        "status": status.status,
        "payment_status": status.payment_status,
        "invoice_status": (await db.invoices.find_one({"id": iid}, {"_id": 0}))["status"],
    }

# ---------------------------- Dashboard ----------------------------
@api.get("/dashboard/overview")
async def dashboard_overview(user: dict = Depends(get_current_user)):
    base = _scope(user)
    customers = await db.customers.count_documents(base)
    jobs_total = await db.jobs.count_documents(_scope(user))
    jobs_upcoming = await db.jobs.count_documents(_scope(user, {"status": "scheduled"}))
    jobs_completed = await db.jobs.count_documents(_scope(user, {"status": "completed"}))

    invoices = await db.invoices.find(_scope(user), {"_id": 0}).to_list(2000)
    revenue_paid = sum(float(i.get("amount", 0)) for i in invoices if i.get("status") == "paid")
    revenue_outstanding = sum(float(i.get("amount", 0)) for i in invoices if i.get("status") in ("unpaid", "overdue", "sent"))

    # last 6 month revenue
    now = datetime.now(timezone.utc)
    series = []
    for i in range(5, -1, -1):
        month_start = (now.replace(day=1) - timedelta(days=30 * i)).replace(day=1)
        label = month_start.strftime("%b")
        amt = 0.0
        for inv in invoices:
            if inv.get("status") != "paid":
                continue
            ca = inv.get("created_at", "")
            if isinstance(ca, str) and ca.startswith(month_start.strftime("%Y-%m")):
                amt += float(inv.get("amount", 0))
        series.append({"month": label, "revenue": round(amt, 2)})

    upcoming = await db.jobs.find(
        _scope(user, {"status": "scheduled", "scheduled_at": {"$ne": None, "$gt": ""}}), {"_id": 0}
    ).sort("scheduled_at", 1).to_list(5)

    return {
        "stats": {
            "customers": customers,
            "jobs_total": jobs_total,
            "jobs_upcoming": jobs_upcoming,
            "jobs_completed": jobs_completed,
            "revenue_paid": round(revenue_paid, 2),
            "revenue_outstanding": round(revenue_outstanding, 2),
        },
        "revenue_series": series,
        "upcoming_jobs": upcoming,
    }

# ---------------------------- Pricing & Stripe ----------------------------
@api.get("/pricing/plans")
async def get_plans():
    return [{"id": k, **v} for k, v in PRICING_PLANS.items()]

@api.post("/payments/checkout")
async def create_checkout(req: CheckoutRequest, request: Request, user: dict = Depends(get_current_user)):
    if req.plan_id not in PRICING_PLANS:
        raise HTTPException(status_code=400, detail="Invalid plan")
    plan = PRICING_PLANS[req.plan_id]

    host_url = str(request.base_url).rstrip("/")
    webhook_url = f"{host_url}/api/webhook/stripe"
    sc = StripeCheckout(api_key=STRIPE_API_KEY, webhook_url=webhook_url)

    success_url = f"{req.origin_url.rstrip('/')}/dashboard/billing?session_id={{CHECKOUT_SESSION_ID}}"
    cancel_url = f"{req.origin_url.rstrip('/')}/dashboard/billing"

    ckreq = CheckoutSessionRequest(
        amount=float(plan["price"]),
        currency=plan["currency"],
        success_url=success_url,
        cancel_url=cancel_url,
        metadata={"user_id": user["id"], "plan_id": req.plan_id, "email": user["email"]},
    )
    session: CheckoutSessionResponse = await sc.create_checkout_session(ckreq)

    await db.payment_transactions.insert_one({
        "id": str(uuid.uuid4()),
        "session_id": session.session_id,
        "user_id": user["id"],
        "email": user["email"],
        "plan_id": req.plan_id,
        "amount": float(plan["price"]),
        "currency": plan["currency"],
        "status": "initiated",
        "payment_status": "pending",
        "created_at": datetime.now(timezone.utc).isoformat(),
    })

    return {"url": session.url, "session_id": session.session_id}

@api.get("/payments/status/{session_id}")
async def payment_status(session_id: str, request: Request, user: dict = Depends(get_current_user)):
    host_url = str(request.base_url).rstrip("/")
    sc = StripeCheckout(api_key=STRIPE_API_KEY, webhook_url=f"{host_url}/api/webhook/stripe")
    status: CheckoutStatusResponse = await sc.get_checkout_status(session_id)

    txn = await db.payment_transactions.find_one({"session_id": session_id})
    if txn and txn.get("payment_status") != "paid" and status.payment_status == "paid":
        await db.payment_transactions.update_one(
            {"session_id": session_id},
            {"$set": {"payment_status": status.payment_status, "status": status.status}},
        )
        # upgrade user plan
        plan_id = txn.get("plan_id")
        if plan_id in PRICING_PLANS:
            await db.users.update_one({"id": user["id"]}, {"$set": {"plan": plan_id}})

    return {
        "status": status.status,
        "payment_status": status.payment_status,
        "amount_total": status.amount_total,
        "currency": status.currency,
        "metadata": status.metadata,
    }

@api.post("/webhook/stripe")
async def stripe_webhook(request: Request, background: BackgroundTasks):
    body = await request.body()
    sc = StripeCheckout(api_key=STRIPE_API_KEY, webhook_url="")
    try:
        evt = await sc.handle_webhook(body, request.headers.get("Stripe-Signature"))
        if evt.payment_status == "paid":
            await db.payment_transactions.update_one(
                {"session_id": evt.session_id},
                {"$set": {"payment_status": "paid", "status": "complete"}},
            )
            # If the session was for a customer invoice, mark it paid + notify.
            inv = await db.invoices.find_one({"stripe_session_id": evt.session_id})
            if inv:
                await _mark_invoice_paid(inv, background)
    except Exception as e:
        logging.warning(f"Stripe webhook error: {e}")
    return JSONResponse({"received": True})

@api.post("/webhook/square")
async def square_webhook(request: Request, background: BackgroundTasks):
    """Square payment webhooks (payment.created / payment.updated).

    HMAC-SHA256 signature verification per Square docs. Requires
    SQUARE_WEBHOOK_SIGNATURE_KEY (+ SQUARE_WEBHOOK_NOTIFICATION_URL, the exact
    URL configured in the Square Developer Console subscription).
    """
    sig_key = os.environ.get("SQUARE_WEBHOOK_SIGNATURE_KEY", "")
    if not sig_key:
        raise HTTPException(status_code=503, detail="Square webhook not configured")
    body = await request.body()
    notification_url = os.environ.get("SQUARE_WEBHOOK_NOTIFICATION_URL", "") or str(request.url)
    import hmac as _hmac
    import hashlib as _hashlib
    expected = base64.b64encode(
        _hmac.new(sig_key.encode(), notification_url.encode() + body, _hashlib.sha256).digest()
    ).decode()
    header_sig = request.headers.get("x-square-hmacsha256-signature", "")
    if not _hmac.compare_digest(header_sig, expected):
        raise HTTPException(status_code=400, detail="Invalid signature")
    try:
        evt = json.loads(body)
        payment = ((evt.get("data") or {}).get("object") or {}).get("payment") or {}
        order_id = payment.get("order_id")
        pay_status = (payment.get("status") or "").upper()
        if order_id and pay_status == "COMPLETED":
            await db.payment_transactions.update_one(
                {"square_order_id": order_id},
                {"$set": {"payment_status": "paid", "status": "complete",
                          "square_payment_id": payment.get("id", "")}},
            )
            inv = await db.invoices.find_one({"square_order_id": order_id})
            if inv:
                await _mark_invoice_paid(inv, background)
    except Exception as e:
        logging.warning(f"Square webhook processing error: {e}")
    return JSONResponse({"received": True})

# ---------------------------- Twilio SMS ----------------------------
@api.post("/notifications/sms")
async def send_sms(req: SmsRequest, _user: dict = Depends(get_current_user)):
    sid = os.environ.get("TWILIO_ACCOUNT_SID", "")
    token = os.environ.get("TWILIO_AUTH_TOKEN", "")
    from_num = os.environ.get("TWILIO_FROM_NUMBER", "")
    if not (sid and token and from_num):
        return {"ok": False, "queued": True, "message": "Twilio not configured. Add TWILIO_* env vars to enable."}
    try:
        from twilio.rest import Client as TwilioClient
        tc = TwilioClient(sid, token)
        msg = tc.messages.create(body=req.message, from_=from_num, to=req.to)
        return {"ok": True, "sid": msg.sid}
    except Exception as e:
        logging.error(f"Twilio error: {e}")
        raise HTTPException(status_code=500, detail=f"SMS failed: {e}")

# ---------------------------- Office 365 Email ----------------------------
@api.post("/notifications/email")
async def send_email(req: EmailRequest, _user: dict = Depends(get_current_user)):
    from_addr = os.environ.get("MS_FROM_ADDRESS", "")
    token = await _ms_graph_token()
    if not (token and from_addr):
        return {"ok": False, "queued": True, "message": "Microsoft Graph not configured. Add MS_* env vars to enable."}
    try:
        async with httpx.AsyncClient(timeout=15) as cx:
            r = await cx.post(
                f"https://graph.microsoft.com/v1.0/users/{from_addr}/sendMail",
                headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
                json={
                    "message": {
                        "subject": req.subject,
                        "body": {"contentType": "HTML", "content": req.body},
                        "toRecipients": [{"emailAddress": {"address": req.to}}],
                    },
                    "saveToSentItems": False,
                },
            )
            r.raise_for_status()
        return {"ok": True}
    except Exception as e:
        logging.error(f"MS Graph email error: {e}")
        raise HTTPException(status_code=500, detail=f"Email failed: {e}")

# ---------------------------- Public: Demo request ----------------------------
# ---------------------------- Quote Pricing Config ----------------------------
# Each service has a `unit`: "sqft" | "linear_ft" | "none"
# Tiers use field `max_sqft` (legacy name) but semantically = "max value of unit".
DEFAULT_SERVICES: List[Dict[str, Any]] = [
    {"key": "house_washing",    "label": "House Washing",     "icon": "home",     "unit": "sqft",      "pricing_mode": "sqft", "price_per_sqft": 0.20, "fixed_price": 240.0, "min_price": 240.0, "tiers": []},
    {"key": "gutter_cleaning",  "label": "Gutter Cleaning",   "icon": "droplets", "unit": "linear_ft", "pricing_mode": "sqft", "price_per_sqft": 1.50, "fixed_price": 150.0, "min_price": 150.0, "tiers": []},
    {"key": "window_cleaning",  "label": "Window Cleaning",   "icon": "sparkles", "unit": "sqft",      "pricing_mode": "sqft", "price_per_sqft": 0.15, "fixed_price": 180.0, "min_price": 180.0, "tiers": []},
    {"key": "roof_cleaning",    "label": "Roof Cleaning",     "icon": "home",     "unit": "sqft",      "pricing_mode": "sqft", "price_per_sqft": 0.30, "fixed_price": 350.0, "min_price": 350.0, "tiers": []},
    {"key": "concrete_cleaning","label": "Concrete / Driveway","icon": "square",  "unit": "sqft",      "pricing_mode": "sqft", "price_per_sqft": 0.25, "fixed_price": 200.0, "min_price": 200.0, "tiers": []},
    {"key": "dryer_vent",       "label": "Dryer Vent Cleaning","icon": "wind",    "unit": "none",      "pricing_mode": "fixed", "price_per_sqft": 0.0,  "fixed_price": 89.0,  "min_price": 0.0,   "tiers": []},
    {"key": "deck_cleaning",    "label": "Deck Cleaning",     "icon": "trees",    "unit": "sqft",      "pricing_mode": "sqft", "price_per_sqft": 0.85, "fixed_price": 220.0, "min_price": 220.0, "tiers": []},
    {"key": "fence_cleaning",   "label": "Fence Cleaning",    "icon": "fence",    "unit": "linear_ft", "pricing_mode": "sqft", "price_per_sqft": 2.50, "fixed_price": 280.0, "min_price": 280.0, "tiers": []},
]

# Sensible unit fallbacks for migration of existing docs missing the field
SERVICE_UNIT_FALLBACKS = {s["key"]: s["unit"] for s in DEFAULT_SERVICES}

DEFAULT_BUNDLES: List[Dict[str, Any]] = [
    {"key": "house_window", "label": "House + Window Cleaning",
     "service_keys": ["house_washing", "window_cleaning"],
     "discount_type": "percent", "discount_value": 10.0, "badge": ""},
    {"key": "house_window_gutter", "label": "House, Window + Gutters",
     "service_keys": ["house_washing", "window_cleaning", "gutter_cleaning"],
     "discount_type": "percent", "discount_value": 12.0, "badge": "Most Popular"},
    {"key": "exterior_complete", "label": "Complete Exterior Package",
     "service_keys": ["house_washing", "window_cleaning", "gutter_cleaning", "dryer_vent"],
     "discount_type": "percent", "discount_value": 8.0, "badge": "Best Value"},
    {"key": "house_concrete", "label": "House + Concrete Refresh",
     "service_keys": ["house_washing", "concrete_cleaning"],
     "discount_type": "percent", "discount_value": 10.0, "badge": ""},
]

DEFAULT_PRICING_DOC = {
    "id": "default",
    "currency": "CAD",
    "tax_rate": 0.13,
    "hst_number": "",
    "min_quote": 240.0,
    "default_deposit_percent": 25.0,
    "services": DEFAULT_SERVICES,
    "bundles": DEFAULT_BUNDLES,
}

async def get_pricing_doc() -> Dict[str, Any]:
    doc = await db.pricing_config.find_one({"id": "default"}, {"_id": 0})
    if not doc:
        await db.pricing_config.insert_one(dict(DEFAULT_PRICING_DOC))
        return dict(DEFAULT_PRICING_DOC)
    # Migration: seed bundles if missing
    if "bundles" not in doc:
        await db.pricing_config.update_one(
            {"id": "default"},
            {"$set": {"bundles": DEFAULT_BUNDLES}},
        )
        doc["bundles"] = DEFAULT_BUNDLES
    # Migration: per-service units (schema v2). Triggers when 'unit' missing OR a linear_ft service has stale tiers OR any service still uses 'tiers' mode (schema v3 — per-unit only).
    services = doc.get("services") or []
    def _needs_lf_reseed(s):
        if s.get("unit") != "linear_ft":
            return False
        tiers = s.get("tiers") or []
        return (not tiers) or any(int(t.get("max_sqft") or 0) > 500 for t in tiers)

    needs_migration = bool(services) and (
        any("unit" not in s for s in services)
        or any(_needs_lf_reseed(s) for s in services)
        or any(s.get("pricing_mode") == "tiers" for s in services)
    )
    if needs_migration:
        default_by_key = {s["key"]: s for s in DEFAULT_SERVICES}
        for s in services:
            if "unit" not in s:
                s["unit"] = SERVICE_UNIT_FALLBACKS.get(s["key"], "sqft")
            if _needs_lf_reseed(s):
                fresh = default_by_key.get(s["key"])
                if fresh:
                    s["price_per_sqft"] = fresh.get("price_per_sqft", s.get("price_per_sqft", 0))
            # Schema v3: flip tiers → sqft per-unit. Ensure a sane per-unit rate is set.
            if s.get("pricing_mode") == "tiers":
                s["pricing_mode"] = "sqft" if s.get("unit") != "none" else "fixed"
                if (not s.get("price_per_sqft")) and s.get("unit") != "none":
                    fresh = default_by_key.get(s["key"])
                    if fresh:
                        s["price_per_sqft"] = fresh.get("price_per_sqft", 0.0)
            s["tiers"] = []  # tiers no longer used
        await db.pricing_config.update_one(
            {"id": "default"},
            {"$set": {"services": services}},
        )
        doc["services"] = services
    # Migration v4: add `min_price` to existing services (default to fixed_price for sqft-mode services, 0 otherwise)
    services = doc.get("services") or []
    needs_minprice_migration = bool(services) and any("min_price" not in s for s in services)
    if needs_minprice_migration:
        default_by_key = {s["key"]: s for s in DEFAULT_SERVICES}
        for s in services:
            if "min_price" not in s:
                seed = default_by_key.get(s["key"], {}).get("min_price")
                if seed is None:
                    # Fallback: use the service's own fixed_price as a sensible floor for sqft-mode services
                    seed = float(s.get("fixed_price") or 0) if s.get("pricing_mode") == "sqft" else 0.0
                s["min_price"] = float(seed)
        await db.pricing_config.update_one(
            {"id": "default"},
            {"$set": {"services": services}},
        )
        doc["services"] = services
    return doc

def compute_service_price(service: Dict[str, Any], qty: int) -> float:
    """qty = sqft or linear feet, depending on service.unit. Ignored for fixed-priced services.
    Per-service minimum (`min_price`) is enforced whenever the service is actually billed
    (i.e. fixed-priced OR sqft-mode with qty > 0).
    """
    mode = service.get("pricing_mode", "tiers")
    min_price = float(service.get("min_price") or 0)
    if mode == "fixed":
        return max(float(service.get("fixed_price") or 0), min_price)
    # For non-fixed services, qty == 0 means no measurement → no charge yet
    if qty <= 0:
        return 0.0
    if mode == "sqft":
        raw = float(service.get("price_per_sqft") or 0) * qty
        return round(max(raw, min_price), 2)
    # tiers — field name is `max_sqft` for legacy, but actually = max value of the service unit
    tiers = sorted(service.get("tiers") or [], key=lambda t: int(t.get("max_sqft") or 0))
    for t in tiers:
        if qty <= int(t.get("max_sqft", 0)):
            return max(float(t.get("price") or 0), min_price)
    if tiers:
        return max(float(tiers[-1].get("price") or 0), min_price)
    rate = float(service.get("price_per_sqft") or 0)
    return round(max(rate * qty, min_price), 2) if rate > 0 else 0.0

# ---------------------------- Scoop It pricing (editable) ----------------------------
# Monthly price formula (per owner): weekly = per-visit × 52 / 12, bi-weekly =
# per-visit × 26 / 12. Config stores visits_per_year; recurring plans are
# billed monthly only (no per-visit billing). Shared logic lives in
# core/scoopit_pricing.py (also used by the admin phone-quote calculator).
from core.scoopit_pricing import SCOOPIT_PRICING_DEFAULTS, get_scoopit_pricing_doc  # noqa: E402


def _num_or(v, fallback: float) -> float:
    try:
        n = float(v)
        return n if n >= 0 else fallback
    except (TypeError, ValueError):
        return fallback


@api.get("/public/scoopit/pricing")
async def get_scoopit_pricing():
    """Public — the scoopit.dog quote form reads live rates from here."""
    return await get_scoopit_pricing_doc()


@api.put("/scoopit/pricing")
async def update_scoopit_pricing(payload: Dict[str, Any], user: dict = Depends(require_admin)):
    cur = await get_scoopit_pricing_doc()
    freqs_in = payload.get("frequencies") or {}
    addons_in = payload.get("addons") or {}
    upd = {"frequencies": {}, "addons": {}}
    for k in ("weekly", "biweekly", "onetime"):
        cur_f = (cur.get("frequencies") or {}).get(k) or {}
        f = freqs_in.get(k) or {}
        upd["frequencies"][k] = {
            "base": _num_or(f.get("base"), cur_f.get("base", 0)),
            "per_extra_dog": _num_or(f.get("per_extra_dog"), cur_f.get("per_extra_dog", 0)),
            "visits_per_year": int(_num_or(f.get("visits_per_year"), cur_f.get("visits_per_year", 0))),
        }
    for k in ("deodorize", "takeaway"):
        upd["addons"][k] = _num_or(addons_in.get(k), (cur.get("addons") or {}).get(k, 0))
    await db.pricing_config.update_one({"id": "scoopit"}, {"$set": upd}, upsert=True)
    return await get_scoopit_pricing_doc()


@api.get("/pricing/config")
async def get_pricing_config():
    return await get_pricing_doc()

@api.put("/pricing/config")
async def update_pricing_config(payload: Dict[str, Any], user: dict = Depends(require_admin)):
    allowed = {k: v for k, v in payload.items() if k in {"currency", "tax_rate", "hst_number", "min_quote", "default_deposit_percent", "services", "bundles"}}

    # Validate bundle service_keys reference real services
    if "bundles" in allowed and allowed["bundles"]:
        services_list = allowed.get("services")
        if services_list is None:
            current = await db.pricing_config.find_one({"id": "default"}, {"services": 1}) or {}
            services_list = current.get("services", DEFAULT_SERVICES)
        valid_keys = {s["key"] for s in services_list}
        for b in allowed["bundles"]:
            unknown = [k for k in (b.get("service_keys") or []) if k not in valid_keys]
            if unknown:
                raise HTTPException(status_code=400, detail=f"Bundle '{b.get('label', b.get('key'))}' references unknown service keys: {unknown}")

    await db.pricing_config.update_one({"id": "default"}, {"$set": allowed}, upsert=True)
    if "hst_number" in allowed:
        _HST_CACHE["value"] = (allowed.get("hst_number") or "").strip()

    # Auto-sync the items catalog so Estimates stay in step with the pricing wizard
    # across every tenant the saving user has access to.
    try:
        from routes.items import sync_items_for_all_user_tenants
        await sync_items_for_all_user_tenants(user)
    except Exception as e:
        logging.warning(f"Auto-sync items from pricing failed: {e}")

    return await get_pricing_doc()


def apply_bundle_discount(subtotal: float, bundle: Optional[Dict[str, Any]]) -> tuple:
    """Returns (discount_amount, discounted_subtotal)."""
    if not bundle:
        return 0.0, subtotal
    dtype = (bundle.get("discount_type") or "percent").lower()
    value = float(bundle.get("discount_value") or 0)
    if dtype == "percent":
        disc = round(subtotal * (value / 100.0), 2)
    else:
        disc = round(value, 2)
    disc = min(disc, subtotal)
    return disc, round(subtotal - disc, 2)


async def _resolve_promo_for_public(tenant_id: str, code_raw: str, subtotal_pre_tax: float) -> Dict[str, Any]:
    """Look up a promo code on the public site (no logged-in owner). Returns
    a dict describing the resolved discount or an empty dict if the code is
    missing/invalid/expired/maxed/inactive. Used by /public/quote/residential
    to actually reduce the customer's total when a code was applied at contact
    step. Mirrors the shape of `public_validate_promo` so both endpoints agree.
    """
    from routes.discount_codes import _normalize_code, compute_discount_amount
    from datetime import date as _date
    empty = {"applied": False, "code": "", "amount": 0.0}
    if not code_raw:
        return empty
    try:
        code = _normalize_code(code_raw)
    except HTTPException:
        return empty
    doc = await db.discount_codes.find_one({"tenant_id": tenant_id, "code": code}, {"_id": 0})
    if not doc or not doc.get("active", True):
        return empty
    if doc.get("expiry_date"):
        try:
            if _date.fromisoformat(doc["expiry_date"]) < _date.today():
                return empty
        except Exception:
            pass
    if doc.get("max_uses") is not None and int(doc.get("used_count", 0)) >= int(doc["max_uses"]):
        return empty
    amount = compute_discount_amount(
        subtotal_pre_tax, doc["discount_type"], float(doc["discount_value"])
    )
    if amount <= 0:
        return empty
    return {
        "applied": True,
        "code": doc["code"],
        "discount_type": doc["discount_type"],
        "discount_value": float(doc["discount_value"]),
        "amount": amount,
        "owner_id": doc.get("owner_id"),
    }


def find_bundle(pricing: Dict[str, Any], key: Optional[str]) -> Optional[Dict[str, Any]]:
    if not key:
        return None
    for b in (pricing.get("bundles") or []):
        if b.get("key") == key:
            return b
    return None

# ---------------------------- Public Quote Submission ----------------------------
def _build_lead_pdf_bytes(lead: dict) -> bytes:
    """Render a branded one-page quote PDF for a stored lead."""
    return build_quote_pdf(
        lead_id=lead.get("id", ""),
        customer_name=lead.get("name", ""),
        customer_email=lead.get("email", ""),
        customer_phone=lead.get("phone", ""),
        address=lead.get("address", ""),
        line_items=lead.get("line_items") or [],
        subtotal=float(lead.get("subtotal") or 0),
        tax=float(lead.get("tax") or 0),
        total=float(lead.get("total") or 0),
        discount=float(lead.get("discount") or 0),
        bundle_label=lead.get("bundle_label"),
        discount_label=lead.get("discount_label"),
        currency=lead.get("currency", "CAD"),
        created_at=lead.get("created_at"),
    )


def _sms_safe_for_lead(lead: dict, message: str) -> None:
    """Fire-and-forget SMS to the lead's phone number. Logs result; never raises."""
    phone = (lead or {}).get("phone")
    if not phone:
        return
    result = send_sms_safe(phone, message)
    if not result.get("ok"):
        logging.info("SMS skipped/queued for %s: %s", phone, result.get("reason"))


def _notify_owner_new_lead(lead: dict) -> None:
    """Text the owner as soon as a new lead lands on a public form. Configurable
    via OWNER_ALERT_SMS env var (E.164, e.g. +17053335615). Silent no-op if unset
    or if Twilio isn't configured — never blocks the request path."""
    owner_phone = (os.environ.get("OWNER_ALERT_SMS") or "").strip()
    if not owner_phone:
        return
    brand = "Scoop It" if (lead or {}).get("tenant_id") == "scoopit" else "Simcoe Mobile Wash"
    name = (lead.get("name") or "").strip() or "Unnamed"
    phone = (lead.get("phone") or "").strip() or "no phone"
    email = (lead.get("email") or "").strip()
    addr = (lead.get("address") or "").strip()
    total = lead.get("total") or lead.get("monthly_total") or lead.get("per_visit_price")
    parts = [f"{brand}: NEW LEAD — {name}", phone]
    if email:
        parts.append(email)
    if addr:
        parts.append(addr)
    if total:
        try:
            parts.append(f"${float(total):.2f}")
        except Exception:
            pass
    # Twilio SMS body limit is ~1600 chars but keep it phone-friendly.
    body = " · ".join(parts)[:320]
    result = send_sms_safe(owner_phone, body)
    if not result.get("ok"):
        logging.info("Owner SMS skipped/queued for %s: %s", owner_phone, result.get("reason"))

def _customer_quote_html(first_name: str, lead_id: str, approve_token: str, line_items: list, subtotal: float, tax: float, total: float, bundle_label: Optional[str], discount: float, currency: str = "CAD", discount_label: Optional[str] = None) -> str:
    frontend = os.environ.get("FRONTEND_URL", "")
    approve_url = f"{frontend.rstrip('/')}/quote/approve/{lead_id}?token={approve_token}"
    rows = ""
    for li in line_items:
        qty_html = ""
        if li.get("unit") and li["unit"] != "none" and li.get("qty"):
            unit_label = "sqft" if li["unit"] == "sqft" else ("lin ft" if li["unit"] == "linear_ft" else "")
            qty_html = f"<span style='color:#6B7280;font-size:12px;margin-left:6px'>({int(li['qty']):,} {unit_label})</span>"
        rows += f"<tr><td style='padding:10px 0;border-bottom:1px solid #E5E7EB'><span style='color:#0A192F;font-weight:600'>{li['label']}</span>{qty_html}</td><td style='padding:10px 0;border-bottom:1px solid #E5E7EB;text-align:right;color:#0A192F;font-weight:600'>${li['price']:.2f}</td></tr>"
    bundle_row = ""
    if discount > 0:
        # Prefer an explicit label ("Promo NB2026" or "Homeowner combo") from
        # the caller; fall back to legacy bundle-only label + "Bundle applied"
        # prefix so existing call sites stay pixel-identical.
        if discount_label:
            _prefix = "" if discount_label.lower().startswith("promo") else "Bundle applied — "
            bundle_row = f"<tr><td style='padding:8px 0;color:#FF7139;font-weight:600'>{_prefix}{discount_label}</td><td style='padding:8px 0;text-align:right;color:#FF7139;font-weight:700'>− ${discount:.2f}</td></tr>"
        elif bundle_label:
            bundle_row = f"<tr><td style='padding:8px 0;color:#FF7139;font-weight:600'>Bundle applied — {bundle_label}</td><td style='padding:8px 0;text-align:right;color:#FF7139;font-weight:700'>− ${discount:.2f}</td></tr>"
    return f"""
    <div style="font-family:-apple-system,Segoe UI,Arial,sans-serif;color:#0A192F;background:#F5F7FA;padding:24px">
      <div style="max-width:560px;margin:0 auto;background:#FFFFFF;border-radius:12px;overflow:hidden;border:1px solid #E5E7EB">
        <div style="background:#0A192F;padding:24px 28px;text-align:center">
          <img src="https://customer-assets.emergentagent.com/job_service-dispatch-50/artifacts/8uvslvfw_SMW%20trunk%20sm-Photoroom.png" alt="Simcoe Mobile Wash" width="120" height="120" style="display:inline-block;border-radius:12px">
          <div style="color:rgba(255,255,255,0.7);font-size:12px;letter-spacing:0.12em;text-transform:uppercase;margin-top:10px">Your free quote</div>
        </div>
        <div style="padding:28px">
          <h1 style="margin:0 0 6px;font-size:22px;color:#0A192F">Hi {first_name}, thanks for your interest.</h1>
          <p style="margin:0 0 18px;color:#4B5563;line-height:1.5">Here&rsquo;s your estimate based on the measurements you provided. When you&rsquo;re ready to book, just click <strong>Approve Now</strong> below — no payment required, we&rsquo;ll reach out to schedule.</p>

          <table style="width:100%;border-collapse:collapse;margin-top:8px">
            {rows}
            {bundle_row}
            <tr><td style='padding:10px 0;color:#6B7280'>Subtotal</td><td style='padding:10px 0;text-align:right;color:#6B7280'>${subtotal:.2f}</td></tr>
            <tr><td style='padding:6px 0;color:#6B7280'>HST</td><td style='padding:6px 0;text-align:right;color:#6B7280'>${tax:.2f}</td></tr>
            <tr><td style='padding:14px 0 0;border-top:2px solid #0A192F;font-size:18px;font-weight:700;color:#0A192F'>Total</td><td style='padding:14px 0 0;border-top:2px solid #0A192F;text-align:right;font-size:22px;font-weight:800;color:#FF7139'>${total:.2f} {currency}</td></tr>
          </table>

          <div style="margin-top:28px;text-align:center">
            <a href="{approve_url}" style="display:inline-block;background:#FF7139;color:#FFFFFF;text-decoration:none;font-weight:800;padding:14px 28px;border-radius:8px;font-size:16px">Approve Now &rarr;</a>
          </div>
          <p style="margin:18px 0 0;color:#6B7280;font-size:12px;text-align:center">Or call us at <a href="tel:+17054316653" style="color:#0060DF">705-431-6653</a>. Quote valid for 30 days.</p>
        </div>
        <div style="padding:18px 28px;background:#F9FAFB;color:#9CA3AF;font-size:11px;text-align:center">
          Simcoe Mobile Wash · Serving Simcoe County, Muskoka &amp; York Region since 2012<br>
          You&rsquo;re receiving this because you requested a quote on our website.
        </div>
      </div>
    </div>
    """

def _quote_html(title: str, fields: List[tuple], line_items: Optional[List[Dict[str, Any]]] = None, total: Optional[float] = None) -> str:
    rows = "".join(f"<tr><td style='padding:6px 12px;color:#4B5563'>{k}</td><td style='padding:6px 12px;font-weight:600;color:#0A192F'>{v}</td></tr>" for k, v in fields)
    items_html = ""
    if line_items:
        items_html += "<h3 style='margin-top:24px;color:#0A192F'>Quoted services</h3><table style='border-collapse:collapse;width:100%'>"
        for it in line_items:
            items_html += f"<tr><td style='padding:6px 12px;border-top:1px solid #E2E8F0'>{it['label']}</td><td style='padding:6px 12px;border-top:1px solid #E2E8F0;text-align:right;font-weight:600'>${it['price']:.2f}</td></tr>"
        if total is not None:
            items_html += f"<tr><td style='padding:10px 12px;border-top:2px solid #0A192F;font-weight:700'>Estimated total (before tax)</td><td style='padding:10px 12px;border-top:2px solid #0A192F;text-align:right;font-weight:800;color:#FF7139'>${total:.2f}</td></tr>"
        items_html += "</table>"
    return f"""
    <div style="font-family:Arial,sans-serif;color:#0A192F">
      <h2 style="color:#FF7139;margin:0 0 8px">{title}</h2>
      <p style="color:#4B5563;margin:0 0 18px">New quote request from the Simcoe Mobile Wash website.</p>
      <table style="border-collapse:collapse">{rows}</table>
      {items_html}
    </div>
    """

@api.post("/public/quote/lead-start")
async def lead_start(req: LeadStartIn, background: BackgroundTasks):
    """Contact-first lead capture. Saves the visitor's name/address/phone/email
    as a lead with `status='contact_only'` before they've picked services, so
    the business always has their info even if they abandon the wizard. Returns
    `lead_id` which the frontend sends back on the final `/residential` submit
    to upgrade the same lead in place (no dupes)."""
    referral_slug = (req.referral_slug or "").strip().lower()
    referral_name = ""
    if referral_slug:
        try:
            p = await db.partners.find_one({"slug": referral_slug, "active": True}, {"_id": 0, "name": 1})
            if p:
                referral_name = p.get("name", "")
        except Exception:
            pass
    lead_doc = {
        "id": str(uuid.uuid4()),
        "type": "residential",
        "status": "contact_only",   # upgraded to "new" once the wizard is completed
        "approve_token": secrets.token_urlsafe(24),
        "name": f"{req.first_name} {req.last_name}".strip(),
        "first_name": req.first_name,
        "email": req.email,
        "phone": req.phone,
        "business_name": "",
        "address": f"{req.street_address}, {req.city}, {req.postal_code}",
        "city": req.city,
        "sqft": 0,
        "measurements": {},
        "services": [],
        "line_items": [],
        "subtotal": 0.0, "tax": 0.0, "total": 0.0, "discount": 0.0,
        "currency": "CAD",
        "email_ok": bool(req.email_ok),
        "message": req.notes or "",
        "referral_slug": referral_slug,
        "referral_name": referral_name,
        "tenant_id": DEFAULT_TENANT_ID,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    if req.analytics_session_id:
        lead_doc["analytics_session_id"] = req.analytics_session_id
    if req.promo_code:
        lead_doc["promo_code"] = req.promo_code.strip().upper()
    lead_doc["customer_id"] = await ensure_customer_for_lead(
        customer_id="", name=lead_doc["name"], email=req.email or "", phone=req.phone or "",
        street=req.street_address or "", city=req.city or "", postal=req.postal_code or "",
        notes=req.notes or "", tenant_id=DEFAULT_TENANT_ID, source="web_quote_contact_first",
        kind="residential",
    )
    await db.demo_requests.insert_one(lead_doc)

    # Fire-and-forget owner alert so the phone rings before the visitor even
    # finishes picking services.
    fields = [
        ("Name", lead_doc["name"]),
        ("Email", req.email),
        ("Phone", req.phone),
        ("Address", lead_doc["address"]),
        ("Status", "contact only — visitor still picking services"),
        ("Notes", req.notes or "—"),
    ]
    background.add_task(
        _send_owner_email,
        f"New lead started (contact only) — {lead_doc['name']}",
        _quote_html("Contact-first lead", fields, [], 0),
    )
    background.add_task(_notify_owner_new_lead, dict(lead_doc))
    return {"ok": True, "lead_id": lead_doc["id"]}


@api.post("/public/quote/residential")
async def submit_residential_quote(req: ResidentialQuoteIn, background: BackgroundTasks):
    pricing = await get_pricing_doc()
    services_by_key = {s["key"]: s for s in pricing.get("services", [])}
    measurements = dict(req.measurements or {})
    legacy_sqft = int(req.sqft) if req.sqft is not None else 0
    line_items = []
    measurements_out = {}
    for k in req.services:
        s = services_by_key.get(k)
        if not s:
            continue
        unit = s.get("unit", "sqft")
        if unit == "none":
            qty = 0
        else:
            qty = int(measurements.get(k) or 0)
            # Fallback to legacy global sqft for sqft-unit services if no per-service value was sent
            if qty == 0 and unit == "sqft" and legacy_sqft:
                qty = legacy_sqft
        price = compute_service_price(s, qty)
        line_items.append({"key": k, "label": s["label"], "unit": unit, "qty": qty, "price": round(price, 2)})
        measurements_out[k] = qty
    subtotal = sum(li["price"] for li in line_items)

    # Enforce minimum quote BEFORE discount so the saving is always real
    if line_items:
        subtotal = max(subtotal, float(pricing.get("min_quote") or 0))

    # ---- Compute bundle discount candidate ----
    bundle = find_bundle(pricing, req.bundle_key) if req.bundle_key else None
    bundle_valid = False
    bundle_discount_candidate = 0.0
    if bundle:
        needed = set(bundle.get("service_keys") or [])
        chosen = set(req.services)
        if needed.issubset(chosen) and needed:
            bundle_valid = True
            bundle_discount_candidate, _ = apply_bundle_discount(subtotal, bundle)

    # ---- Compute promo code candidate (public lookup, no auth) ----
    promo_info = await _resolve_promo_for_public(
        DEFAULT_TENANT_ID, (req.promo_code or "").strip(), subtotal
    )
    promo_discount_candidate = float(promo_info.get("amount") or 0.0)

    # ---- Only apply the larger of the two — never stack (per business rule) ----
    if promo_discount_candidate > bundle_discount_candidate and promo_discount_candidate > 0:
        discount = round(promo_discount_candidate, 2)
        subtotal = round(subtotal - discount, 2)
        applied_source = "promo"
        # Bundle offer wasn't taken because promo beat it
        bundle_valid = False
    elif bundle_valid and bundle_discount_candidate > 0:
        discount = round(bundle_discount_candidate, 2)
        subtotal = round(subtotal - discount, 2)
        applied_source = "bundle"
        # Promo wasn't applied — record it as "not applied" so the estimate
        # doesn't quietly ignore the customer's intent, and so the code isn't
        # marked used later.
        promo_info = {**promo_info, "applied": False, "amount": 0.0}
    else:
        discount = 0.0
        applied_source = ""

    tax = round(subtotal * float(pricing.get("tax_rate") or 0), 2)
    total = round(subtotal + tax, 2)

    # Resolve referral partner (snapshot name in case the partner is later renamed/deleted)
    referral_slug = (req.referral_slug or "").strip().lower()
    referral_name = ""
    if referral_slug:
        try:
            p = await db.partners.find_one({"slug": referral_slug, "active": True}, {"_id": 0, "name": 1})
            if p:
                referral_name = p.get("name", "")
        except Exception:
            pass

    lead_doc = {
        "id": str(uuid.uuid4()),
        "type": "residential",
        "status": "new",
        "approve_token": secrets.token_urlsafe(24),
        "name": f"{req.first_name} {req.last_name}".strip(),
        "first_name": req.first_name,
        "email": req.email,
        "phone": req.phone,
        "business_name": "",
        "address": f"{req.street_address}, {req.city}, {req.postal_code}",
        "city": req.city,
        "sqft": legacy_sqft,
        "measurements": measurements_out,
        "services": req.services,
        "bundle_key": bundle.get("key") if bundle_valid else None,
        "bundle_label": bundle.get("label") if bundle_valid else None,
        "discount": round(discount, 2),
        "discount_source": applied_source,   # "bundle" | "promo" | ""
        "discount_label": (
            (bundle.get("label") if bundle_valid else "")
            or (f"Promo {promo_info['code']}" if promo_info.get("applied") else "")
        ),
        "line_items": line_items,
        "subtotal": round(subtotal, 2),
        "tax": tax,
        "total": total,
        "currency": pricing.get("currency", "CAD"),
        "email_ok": req.email_ok,
        "message": req.notes or "",
        "referral_slug": referral_slug,
        "referral_name": referral_name,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    lead_doc["tenant_id"] = DEFAULT_TENANT_ID  # public marketing site is SMW-only
    if req.analytics_session_id:
        lead_doc["analytics_session_id"] = req.analytics_session_id
    if req.promo_code:
        lead_doc["promo_code"] = req.promo_code.strip().upper()
        # Snapshot the applied promo (only present if it actually reduced the total).
        if promo_info.get("applied"):
            lead_doc["promo_applied"] = True
            lead_doc["promo_amount"] = float(promo_info.get("amount") or 0)
            lead_doc["promo_discount_type"] = promo_info.get("discount_type")
            lead_doc["promo_discount_value"] = float(promo_info.get("discount_value") or 0)
        else:
            lead_doc["promo_applied"] = False
            lead_doc["promo_amount"] = 0.0

    # Ensure a Customer record exists and link it to the lead so every public
    # quote produces a CRM-ready profile from the moment of submission.
    lead_doc["customer_id"] = await ensure_customer_for_lead(
        customer_id="",
        name=lead_doc["name"],
        email=req.email or "",
        phone=req.phone or "",
        street=req.street_address or "",
        city=req.city or "",
        postal=req.postal_code or "",
        notes=req.notes or "",
        tenant_id=DEFAULT_TENANT_ID,
        source="web_quote_residential",
        kind="residential",
    )
    # If the visitor did a contact-first lead-start, upgrade THAT lead in place
    # instead of creating a duplicate. Preserves the lead_id so partner /
    # analytics attribution links survive.
    if req.lead_id:
        existing = await db.demo_requests.find_one({"id": req.lead_id}, {"_id": 0, "id": 1, "approve_token": 1, "created_at": 1, "customer_id": 1})
        if existing:
            lead_doc["id"] = existing["id"]
            lead_doc["approve_token"] = existing.get("approve_token") or lead_doc["approve_token"]
            lead_doc["created_at"] = existing.get("created_at") or lead_doc["created_at"]
            if existing.get("customer_id"):
                lead_doc["customer_id"] = existing["customer_id"]
            await db.demo_requests.replace_one({"id": existing["id"]}, lead_doc)
        else:
            await db.demo_requests.insert_one(lead_doc)
    else:
        await db.demo_requests.insert_one(lead_doc)

    # fire-and-forget owner email
    measurement_lines = ", ".join(
        f"{li['label']}: {li['qty']} {li['unit']}" for li in line_items if li.get("unit") != "none"
    ) or "—"
    fields = [
        ("Name", lead_doc["name"]),
        ("Email", req.email),
        ("Phone", req.phone),
        ("Address", lead_doc["address"]),
        ("Measurements", measurement_lines),
        ("Email consent", "Yes" if req.email_ok else "No"),
        ("Notes", req.notes or "—"),
    ]
    background.add_task(
        _send_owner_email,
        f"New residential quote — ${total:.2f} ({lead_doc['name']})",
        _quote_html("Residential quote request", fields, line_items, total),
    )

    # Send the customer their branded quote with an Approve Now CTA (if consent given)
    if req.email_ok:
        try:
            pdf_bytes = _build_lead_pdf_bytes(lead_doc)
        except Exception as e:
            logging.warning(f"Quote PDF generation failed: {e}")
            pdf_bytes = None
        background.add_task(
            _send_customer_email,
            req.email,
            f"Your Simcoe Mobile Wash quote — ${total:.2f}",
            _customer_quote_html(
                first_name=req.first_name,
                lead_id=lead_doc["id"],
                approve_token=lead_doc["approve_token"],
                line_items=line_items,
                subtotal=round(subtotal, 2),
                tax=tax,
                total=total,
                bundle_label=lead_doc["bundle_label"],
                discount=lead_doc["discount"],
                currency=pricing.get("currency", "CAD"),
                discount_label=lead_doc.get("discount_label"),
            ),
            pdf_bytes,
            f"SimcoeMobileWash-Quote-{lead_doc['id'][:8].upper()}.pdf",
        )

    # Send the customer an SMS confirming their quote (best-effort, no-op if Twilio unconfigured)
    frontend = os.environ.get("FRONTEND_URL", "").rstrip("/")
    approve_url = f"{frontend}/quote/approve/{lead_doc['id']}?token={lead_doc['approve_token']}" if frontend else ""
    sms_body = (
        f"Simcoe Mobile Wash: Hi {req.first_name}, your quote is ${total:.2f} {pricing.get('currency', 'CAD')}. "
        + (f"Approve: {approve_url}" if approve_url else "Check your email to approve.")
    )
    background.add_task(_sms_safe_for_lead, lead_doc, sms_body)

    # Owner alert — text the business owner about every new residential quote
    background.add_task(_notify_owner_new_lead, dict({**lead_doc, "total": total}))

    # Auto-create a Draft Estimate so the office can polish & re-issue from the new flow
    await _auto_create_estimate_from_quote_lead(
        lead_doc, line_items, tax_rate=float(pricing.get("tax_rate") or 0.13), job_name="Residential wash quote"
    )

    return {
        "ok": True,
        "id": lead_doc["id"],
        "approve_token": lead_doc["approve_token"],
        "line_items": line_items,
        "measurements": measurements_out,
        "bundle_key": lead_doc["bundle_key"],
        "bundle_label": lead_doc["bundle_label"],
        "discount": lead_doc["discount"],
        "discount_source": lead_doc.get("discount_source", ""),
        "discount_label": lead_doc.get("discount_label", ""),
        "promo_code": lead_doc.get("promo_code", "") if lead_doc.get("promo_applied") else "",
        "promo_amount": float(lead_doc.get("promo_amount") or 0),
        "subtotal": round(subtotal, 2),
        "tax": tax,
        "total": total,
        "currency": pricing.get("currency", "CAD"),
    }

@api.post("/public/quote/commercial")
async def submit_commercial_quote(req: CommercialQuoteIn, background: BackgroundTasks):
    pricing = await get_pricing_doc()
    services_labels = {s["key"]: s["label"] for s in pricing.get("services", [])}
    selected_labels = [services_labels.get(k, k) for k in req.services]
    referral_slug = (req.referral_slug or "").strip().lower()
    referral_name = ""
    if referral_slug:
        try:
            p = await db.partners.find_one({"slug": referral_slug, "active": True}, {"_id": 0, "name": 1})
            if p:
                referral_name = p.get("name", "")
        except Exception:
            pass
    lead_doc = {
        "id": str(uuid.uuid4()),
        "type": "commercial",
        "status": "new",
        "name": f"{req.first_name} {req.last_name}".strip(),
        "email": req.email,
        "phone": req.phone,
        "business_name": req.company_name,
        "address": f"{req.street_address}, {req.city}, {req.postal_code}",
        "city": req.city,
        "building_sqft": req.building_sqft or 0,
        "measurements": req.measurements or {},
        "fleet_types": req.fleet_types or [],
        "frequency": req.frequency,
        "services": req.services,
        "service_labels": selected_labels,
        "message": req.notes or "",
        "referral_slug": referral_slug,
        "referral_name": referral_name,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    lead_doc["tenant_id"] = DEFAULT_TENANT_ID  # public marketing site is SMW-only
    if req.analytics_session_id:
        lead_doc["analytics_session_id"] = req.analytics_session_id
    if req.promo_code:
        lead_doc["promo_code"] = req.promo_code.strip().upper()
    lead_doc["customer_id"] = await ensure_customer_for_lead(
        customer_id="",
        name=lead_doc["name"],
        email=req.email or "",
        phone=req.phone or "",
        street=req.street_address or "",
        city=req.city or "",
        postal=req.postal_code or "",
        notes=req.notes or "",
        tenant_id=DEFAULT_TENANT_ID,
        source="web_quote_commercial",
        kind="commercial",
        business_name=req.company_name or "",
    )
    await db.demo_requests.insert_one(lead_doc)

    # Pretty-print measurements for the owner email
    measurements_lines = []
    units = {
        "building": ("Building", "sqft"),
        "windows": ("Windows", "panes"),
        "walkway": ("Walkway/Sidewalk", "sqft"),
        "fleet": ("Fleet", "vehicles"),
    }
    for k, (label, unit) in units.items():
        v = (req.measurements or {}).get(k)
        if v:
            measurements_lines.append(f"{label}: {v} {unit}")
    measurements_str = " · ".join(measurements_lines) or "—"
    fleet_types_str = ", ".join(req.fleet_types or []) or "—"

    fields = [
        ("Company", req.company_name),
        ("Contact", lead_doc["name"]),
        ("Email", req.email),
        ("Phone", req.phone),
        ("Address", lead_doc["address"]),
        ("Services", ", ".join(selected_labels) or "—"),
        ("Measurements", measurements_str),
        ("Fleet types", fleet_types_str if "fleet" in (req.services or []) else "—"),
        ("Frequency", req.frequency or "—"),
        ("Notes", req.notes or "—"),
    ]
    background.add_task(
        _send_owner_email,
        f"New commercial quote request — {req.company_name}",
        _quote_html("Commercial quote request", fields),
    )

    # Auto-responder: confirm receipt to the customer immediately so they know
    # we got it (per Best Practices doc, Stage 1 — Capture & Qualify).
    if req.email and req.email_ok:
        background.add_task(
            _send_customer_email,
            req.email,
            f"We received your quote request — {req.company_name}",
            (
                "<div style='font-family:Arial,sans-serif;color:#0A192F;max-width:560px;margin:auto'>"
                f"<h2 style='color:#FF7139;margin:0 0 12px'>Thanks {req.first_name} — we&apos;ve got your request</h2>"
                f"<p>We received your commercial quote request for <strong>{req.company_name}</strong> and will be in touch within 24 business hours with your estimate.</p>"
                "<p style='color:#6B7280;font-size:13px'>Need to update anything? Just reply to this email.</p>"
                f"<p style='margin-top:24px;color:#6B7280;font-size:12px'>— Simcoe Mobile Wash · 705-431-6653</p>"
                "</div>"
            ),
            None,
            None,
        )
    if req.phone:
        background.add_task(
            _sms_safe_for_lead,
            lead_doc,
            f"Simcoe Mobile Wash: Hi {req.first_name}, we received your quote request for {req.company_name}. We'll be in touch within 24h with your estimate.",
        )

    # Owner alert — text the business owner about every new commercial lead
    background.add_task(_notify_owner_new_lead, dict(lead_doc))

    return {"ok": True, "id": lead_doc["id"]}

# ---------------------------- Public: View & Approve quote ----------------------------
@api.get("/public/quote/{lead_id}")
async def get_public_quote(lead_id: str, token: str):
    lead = await db.demo_requests.find_one({"id": lead_id}, {"_id": 0})
    if not lead or lead.get("approve_token") != token:
        raise HTTPException(status_code=404, detail="Quote not found")
    return {
        "id": lead["id"],
        "first_name": lead.get("first_name") or (lead.get("name", "").split(" ")[0] if lead.get("name") else ""),
        "name": lead.get("name"),
        "email": lead.get("email"),
        "address": lead.get("address"),
        "line_items": lead.get("line_items") or [],
        "subtotal": lead.get("subtotal", 0),
        "tax": lead.get("tax", 0),
        "total": lead.get("total", 0),
        "currency": lead.get("currency", "CAD"),
        "bundle_label": lead.get("bundle_label"),
        "discount": lead.get("discount", 0),
        "status": lead.get("status", "new"),
        "approved_at": lead.get("approved_at"),
        "created_at": lead.get("created_at"),
    }

@api.post("/public/quote/{lead_id}/approve")
async def approve_public_quote(lead_id: str, payload: ApproveQuoteIn, background: BackgroundTasks):
    lead = await db.demo_requests.find_one({"id": lead_id})
    if not lead or lead.get("approve_token") != payload.token:
        raise HTTPException(status_code=404, detail="Quote not found")
    if lead.get("status") == "booked":
        return {"ok": True, "status": "booked", "approved_at": lead.get("approved_at")}
    now_iso = datetime.now(timezone.utc).isoformat()
    await db.demo_requests.update_one(
        {"id": lead_id},
        {"$set": {"status": "booked", "approved_at": now_iso}},
    )
    lead["status"] = "booked"
    lead["approved_at"] = now_iso
    # Auto-create the work order under the admin's account
    admin = await db.users.find_one({"role": "admin"})
    if admin:
        await _create_work_order_from_lead(lead, admin["id"])
    # Notify owner of approval
    background.add_task(
        _send_owner_email,
        f"Quote APPROVED — ${float(lead.get('total', 0)):.2f} ({lead.get('name','')})",
        f"""
        <div style="font-family:Arial,sans-serif;color:#0A192F">
          <h2 style="color:#16A34A;margin:0 0 8px">Quote approved by the customer</h2>
          <p>{lead.get('name','')} just approved their quote of <strong>${float(lead.get('total',0)):.2f}</strong>.</p>
          <p><strong>Email:</strong> {lead.get('email','')}<br>
             <strong>Phone:</strong> {lead.get('phone','')}<br>
             <strong>Address:</strong> {lead.get('address','')}</p>
          <p>Open the dashboard to schedule the job.</p>
        </div>
        """,
    )
    # Confirm to the customer by SMS (no-op if Twilio missing)
    first_name = lead.get("first_name") or (lead.get("name", "").split(" ")[0] if lead.get("name") else "")
    background.add_task(
        _sms_safe_for_lead,
        lead,
        f"Simcoe Mobile Wash: Thanks{(' ' + first_name) if first_name else ''}! Your quote is approved. We'll be in touch to schedule. Call 705-431-6653 with questions.",
    )
    return {"ok": True, "status": "booked", "approved_at": now_iso}

@api.get("/public/quote/{lead_id}/pdf")
async def get_public_quote_pdf(lead_id: str, token: str):
    """Public, token-gated quote PDF download (used in the approval page)."""
    lead = await db.demo_requests.find_one({"id": lead_id}, {"_id": 0})
    if not lead or lead.get("approve_token") != token:
        raise HTTPException(status_code=404, detail="Quote not found")
    try:
        pdf_bytes = _build_lead_pdf_bytes(lead)
    except Exception as e:
        logging.error(f"Quote PDF generation failed: {e}")
        raise HTTPException(status_code=500, detail="PDF generation failed")
    filename = f"SimcoeMobileWash-Quote-{lead_id[:8].upper()}.pdf"
    return FastAPIResponse(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="{filename}"'},
    )


@api.get("/leads/{lead_id}/pdf")
async def get_lead_pdf(lead_id: str, user: dict = Depends(get_current_user)):
    """Admin-side quote PDF download."""
    lead = await db.demo_requests.find_one({"id": lead_id}, {"_id": 0})
    if not lead:
        raise HTTPException(status_code=404, detail="Lead not found")
    try:
        pdf_bytes = _build_lead_pdf_bytes(lead)
    except Exception as e:
        logging.error(f"Quote PDF generation failed: {e}")
        raise HTTPException(status_code=500, detail="PDF generation failed")
    filename = f"SimcoeMobileWash-Quote-{lead_id[:8].upper()}.pdf"
    return FastAPIResponse(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="{filename}"'},
    )


# Scoop It leads are mirrored to GoHighLevel via this inbound webhook so the
# user's GHL automations fire on every website form submission.
GHL_SCOOPIT_WEBHOOK_URL = os.environ.get("GHL_SCOOPIT_WEBHOOK_URL", "")


async def _forward_scoopit_lead_to_ghl(doc: dict) -> None:
    """Fire-and-forget mirror of a Scoop It website form submission to GHL.
    Never raises — a GHL outage must not affect the customer-facing form."""
    if not GHL_SCOOPIT_WEBHOOK_URL:
        return
    full_name = (doc.get("name") or f"{doc.get('first_name', '')} {doc.get('last_name', '')}").strip()
    payload = {
        "lead_id": doc.get("id"),
        "source": "scoopit.dog website form",
        "created_at": doc.get("created_at"),
        "first_name": doc.get("first_name") or (full_name.split(" ")[0] if full_name else ""),
        "last_name": doc.get("last_name") or (" ".join(full_name.split(" ")[1:]) if full_name else ""),
        "name": full_name,
        "email": doc.get("email") or "",
        "phone": doc.get("phone") or "",
        "address": doc.get("address") or "",
        "city": doc.get("city") or "",
        "postal_code": doc.get("postal_code") or "",
        "dogs": doc.get("dogs"),
        "frequency": doc.get("frequency") or "",
        "deodorize": bool(doc.get("deodorize")),
        "billing_preference": doc.get("billing_preference") or "",
        "message": doc.get("message") or "",
        "promo_code": doc.get("promo_code") or "",
        "referral_slug": doc.get("referral_slug") or "",
    }
    try:
        async with httpx.AsyncClient(timeout=15) as client:
            r = await client.post(GHL_SCOOPIT_WEBHOOK_URL, json=payload)
        ok = 200 <= r.status_code < 300
        await db.demo_requests.update_one({"id": doc.get("id")}, {"$set": {"ghl_forwarded": ok, "ghl_status_code": r.status_code}})
        logging.getLogger(__name__).info("GHL forward lead=%s status=%s", doc.get("id"), r.status_code)
    except Exception as e:
        await db.demo_requests.update_one({"id": doc.get("id")}, {"$set": {"ghl_forwarded": False, "ghl_error": str(e)[:300]}})
        logging.getLogger(__name__).warning("GHL forward failed lead=%s err=%s", doc.get("id"), e)


@api.post("/public/quote-photo")
async def upload_quote_photo(
    file: UploadFile = File(...),
    tenant_slug: str = Form("smw"),
):
    """Public endpoint — accepts up to ~8 MB image uploads from the quote form.

    Stores the bytes in Emergent Object Storage and returns a `photo_id` + a
    proxy URL that the frontend echoes back inside the demo-request payload.
    Photos live under a per-tenant path so scoopit + smw stay isolated.
    """
    ct = (file.content_type or "").lower()
    if not ct.startswith("image/"):
        raise HTTPException(status_code=415, detail="Only image uploads are allowed.")
    raw = await file.read()
    if len(raw) > 8 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="Image too large (max 8 MB).")
    if not raw:
        raise HTTPException(status_code=400, detail="Empty file.")

    ext = (file.filename or "img.jpg").rsplit(".", 1)[-1].lower()
    if ext not in {"jpg", "jpeg", "png", "webp", "heic", "heif", "gif"}:
        ext = "jpg"
    tid = (tenant_slug or "smw").strip().lower() or "smw"
    photo_id = str(uuid.uuid4())
    path = f"smw-dispatch/quote-photos/{tid}/{photo_id}.{ext}"

    try:
        import storage as _storage
        result = _storage.put_object(path, raw, ct or "image/jpeg")
    except Exception as e:
        logging.exception("Quote photo upload failed")
        raise HTTPException(status_code=502, detail=f"Storage upload failed: {e}")

    doc = {
        "id": photo_id,
        "storage_path": result.get("path") or path,
        "content_type": ct or "image/jpeg",
        "size": len(raw),
        "original_filename": (file.filename or f"{photo_id}.{ext}")[:200],
        "tenant_id": tid,
        "created_at": datetime.now(timezone.utc).isoformat(),
        "is_deleted": False,
    }
    await db.quote_photos.insert_one(doc)
    doc.pop("_id", None)
    return {"ok": True, "photo_id": photo_id, "url": f"/api/public/quote-photo/{photo_id}"}


@api.get("/public/quote-photo/{photo_id}")
async def get_quote_photo(photo_id: str):
    """Serve a quote photo by id. Photos referenced from customer submissions
    are meant to be shared with the admin via email + Leads dashboard, so this
    endpoint is intentionally public (id acts as an unguessable UUID token)."""
    doc = await db.quote_photos.find_one({"id": photo_id, "is_deleted": False}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Not found")
    try:
        import storage as _storage
        content, ct = _storage.get_object(doc["storage_path"])
    except Exception as e:
        logging.exception("Quote photo fetch failed")
        raise HTTPException(status_code=502, detail=f"Storage read failed: {e}")
    return Response(
        content=content,
        media_type=doc.get("content_type") or ct,
        headers={"Cache-Control": "public, max-age=86400"},
    )


@api.post("/public/demo-request")
async def demo_request(body: DemoRequestIn, background: BackgroundTasks):
    doc = body.model_dump()
    doc["id"] = str(uuid.uuid4())
    doc["created_at"] = datetime.now(timezone.utc).isoformat()
    doc["status"] = "new"
    # Tenant resolution: trust client-provided tenant_slug only if it maps to a real tenant.
    requested_tid = (doc.pop("tenant_slug", "") or "").strip().lower()
    tid = DEFAULT_TENANT_ID
    if requested_tid:
        t = await db.tenants.find_one({"id": requested_tid}, {"_id": 0, "id": 1})
        if t:
            tid = t["id"]
    doc["tenant_id"] = tid
    # Auto-derive a type from quote shape so the Leads dashboard groups Scoop It properly.
    if not doc.get("type"):
        if doc.get("dogs") or doc.get("frequency"):
            doc["type"] = "pet_waste"
        else:
            doc["type"] = "general"
    # Resolve referral partner snapshot
    rslug = (doc.get("referral_slug") or "").strip().lower()
    doc["referral_slug"] = rslug
    doc["referral_name"] = ""
    if rslug:
        try:
            p = await db.partners.find_one({"slug": rslug, "active": True}, {"_id": 0, "name": 1})
            if p:
                doc["referral_name"] = p.get("name", "")
        except Exception:
            pass

    # Ensure a Customer record exists and link it to the lead so every public
    # Scoop It quote produces a CRM-ready profile immediately.
    if doc.get("analytics_session_id"):
        # keep only the string, defensively
        doc["analytics_session_id"] = str(doc["analytics_session_id"])
    full_name = (doc.get("name") or f"{doc.get('first_name','')} {doc.get('last_name','')}").strip() or ""
    doc["customer_id"] = await ensure_customer_for_lead(
        customer_id=doc.get("customer_id") or "",
        name=full_name,
        email=doc.get("email") or "",
        phone=doc.get("phone") or "",
        street=doc.get("address") or "",
        city=doc.get("city") or "",
        postal=doc.get("postal_code") or "",
        notes=doc.get("notes") or doc.get("message") or "",
        tenant_id=tid,
        source="web_quote_scoopit",
        kind="residential",
    )

    await db.demo_requests.insert_one(doc)
    doc.pop("_id", None)
    # Cap uploaded photo references at 3 and enrich the doc for the Leads UI.
    photo_ids = [str(p) for p in (doc.get("photo_ids") or []) if p][:3]
    if photo_ids:
        await db.demo_requests.update_one({"id": doc["id"]}, {"$set": {"photo_ids": photo_ids}})
        doc["photo_ids"] = photo_ids
    # Mirror Scoop It website form submissions to GoHighLevel (fire-and-forget)
    if tid == "scoopit":
        background.add_task(_forward_scoopit_lead_to_ghl, dict(doc))
    # Owner alert — text the business owner about every new lead
    background.add_task(_notify_owner_new_lead, dict(doc))
    # Owner email — plain-language summary of the lead so Steve gets it in his inbox
    brand_name = "Scoop It" if tid == "scoopit" else "Simcoe Mobile Wash"
    email_rows = [
        ("Name", doc.get("name") or ""),
        ("Phone", doc.get("phone") or ""),
        ("Email", doc.get("email") or ""),
        ("Address", doc.get("address") or ""),
        ("Message", (doc.get("message") or "").replace("\n", "<br>")),
    ]
    email_html = "<h2 style='margin:0 0 12px'>New " + brand_name + " lead</h2><table cellpadding='6' style='border-collapse:collapse;font-family:Arial,sans-serif;font-size:14px'>"
    for label, val in email_rows:
        if val:
            email_html += f"<tr><td style='color:#666'><b>{label}</b></td><td>{val}</td></tr>"
    email_html += "</table>"
    # Photo attachments — show inline thumbnails linking to the full-size proxy URL
    if photo_ids:
        pub_base = (os.environ.get("PUBLIC_APP_URL") or "").rstrip("/")
        email_html += "<h3 style='margin:20px 0 8px;font-family:Arial,sans-serif;font-size:14px'>Photos from customer</h3>"
        for pid in photo_ids:
            url = f"{pub_base}/api/public/quote-photo/{pid}" if pub_base else f"/api/public/quote-photo/{pid}"
            email_html += (
                f"<a href='{url}' target='_blank' style='display:inline-block;margin:4px'>"
                f"<img src='{url}' alt='customer photo' style='width:220px;height:auto;border:1px solid #ddd;border-radius:6px'/>"
                f"</a>"
            )
    background.add_task(
        _send_owner_email,
        f"New {brand_name} lead — {doc.get('name') or 'Unnamed'}",
        email_html,
    )
    return {"ok": True, "id": doc["id"]}

# ---------------------------- Admin: Leads ----------------------------
@api.get("/leads")
async def list_leads(user: dict = Depends(get_current_user)):
    docs = await db.demo_requests.find(
        {"tenant_id": user.get("active_tenant_id") or DEFAULT_TENANT_ID},
        {"_id": 0}
    ).sort("created_at", -1).to_list(2000)
    return docs

@api.patch("/leads/{lead_id}")
async def update_lead(lead_id: str, payload: Dict[str, Any], user: dict = Depends(get_current_user)):
    allowed = {k: v for k, v in payload.items() if k in {"status", "notes"}}
    res = await db.demo_requests.update_one({"id": lead_id}, {"$set": allowed})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Lead not found")
    return await db.demo_requests.find_one({"id": lead_id}, {"_id": 0})

@api.delete("/leads/{lead_id}")
async def delete_lead(lead_id: str, user: dict = Depends(get_current_user)):
    res = await db.demo_requests.delete_one({"id": lead_id})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Lead not found")
    return {"ok": True}

# ---------------------------- Include router & CORS ----------------------------
async def _refresh_tenant_branding_cache(tenant_id: str) -> None:
    _BRANDING_CACHE[tenant_id] = await render_branding(db, tenant_id)


register_zoho_routes(api, get_current_user, db)
register_tenant_routes(api, get_current_user, require_admin, db,
                       on_tenant_changed=_refresh_tenant_branding_cache)

# Bind this module into the late-bound registry so route modules can resolve
# shared helpers at call time (breaks the routes ⇄ server circular dependency).
import sys as _sys
from core import registry as _registry
_registry.bind(_sys.modules[__name__])

# Mount extracted route modules (refactor 2026-06-16)
from routes.auth import router as auth_router
from routes.items import router as items_router
from routes.staff import router as staff_router
from routes.partners import router as partners_router
from routes.tech import router as tech_router
from routes.phone_quote import router as phone_quote_router
from routes.analytics import router as analytics_router
from routes.discount_codes import router as discount_codes_router
from routes.subscriptions import router as subscriptions_router
from routes.marketing import router as marketing_router, public_router as marketing_public_router
api.include_router(auth_router)
api.include_router(items_router)
api.include_router(staff_router)
api.include_router(partners_router)
api.include_router(tech_router)
api.include_router(phone_quote_router)
api.include_router(analytics_router)
api.include_router(discount_codes_router)
api.include_router(subscriptions_router)
api.include_router(marketing_router)
api.include_router(marketing_public_router)


@api.put("/users/me/active-tenant")
async def set_active_tenant(payload: dict, user: dict = Depends(get_current_user)):
    return await _set_active_tenant_route(payload, user)


@api.post("/jobs/_run-reminders-now")
async def run_reminders_now(user: dict = Depends(require_admin)):
    """Admin-only manual trigger — useful for QA and one-off catch-up runs."""
    now = datetime.now(timezone.utc)
    lo = (now + timedelta(hours=23, minutes=45)).isoformat()
    hi = (now + timedelta(hours=24, minutes=15)).isoformat()
    cursor = db.jobs.find({
        "scheduled_at": {"$gte": lo, "$lte": hi},
        "status": {"$in": ["scheduled", None]},
        "reminder_sent_at": {"$in": [None, ""]},
        "reminder_opt_out": {"$ne": True},
    }, {"_id": 0})
    sent = 0
    skipped = 0
    job_ids = []
    async for job in cursor:
        ok = await _send_24h_reminder(job)
        if ok:
            await db.jobs.update_one(
                {"id": job["id"]},
                {"$set": {"reminder_sent_at": datetime.now(timezone.utc).isoformat()}},
            )
            sent += 1
            job_ids.append(job["id"])
        else:
            skipped += 1
    return {"ok": True, "sent": sent, "skipped_no_contact": skipped, "job_ids": job_ids}


app.include_router(api)

app.add_middleware(
    CORSMiddleware,
    allow_origins=(
        ["*"]
        if os.environ.get("CORS_ORIGINS", "*").strip() == "*"
        else [o.strip() for o in os.environ.get("CORS_ORIGINS", "").split(",") if o.strip()]
    ),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

logging.basicConfig(level=logging.INFO, format="%(asctime)s - %(name)s - %(levelname)s - %(message)s")
logger = logging.getLogger(__name__)

# ---------------------------- Startup ----------------------------
@app.on_event("startup")
async def startup():
    await db.users.create_index("email", unique=True)
    await db.customers.create_index([("owner_id", 1)])
    await db.customers.create_index([("tenant_id", 1), ("owner_id", 1), ("created_at", -1)], name="tenant_owner_created")
    await db.customers.create_index([("id", 1)], name="customer_id_1")
    await db.jobs.create_index([("owner_id", 1)])
    await db.quotes.create_index([("owner_id", 1)])
    await db.invoices.create_index([("owner_id", 1)])
    await db.quote_photos.create_index([("id", 1)], name="quote_photo_id")

    # Warm the object-storage session so the first quote-photo upload is snappy
    try:
        import storage as _storage
        _storage.init_storage()
    except Exception as e:
        logging.warning(f"Object storage init failed (uploads will retry lazily): {e}")

    # Hydrate HST cache so email signatures include the right number
    try:
        cfg = await db.pricing_config.find_one({"id": "default"}, {"hst_number": 1}) or {}
        _HST_CACHE["value"] = (cfg.get("hst_number") or "").strip()
    except Exception as e:
        logging.warning(f"HST cache hydrate failed: {e}")

    # ---- Multi-tenancy (Phase 1) ----
    # Seed default SMW tenant + stamp existing records with tenant_id
    try:
        await ensure_default_tenant(db)
        counts = await stamp_existing_records(db)
        non_zero = {k: v for k, v in counts.items() if v}
        if non_zero:
            logging.info("Tenant migration stamped: %s", non_zero)
        # Hydrate branding cache for every known tenant
        async for tenant in db.tenants.find({}, {"_id": 0}):
            _BRANDING_CACHE[tenant["id"]] = await render_branding(db, tenant["id"])
        logging.info("Branding cache hydrated for %d tenant(s)", len(_BRANDING_CACHE))
    except Exception as e:
        logging.warning(f"Tenant migration skipped: {e}")

    admin_email = os.environ.get("ADMIN_EMAIL", "admin@bluecollariq.com")
    admin_password = os.environ.get("ADMIN_PASSWORD", "Admin@12345")

    # Migrate any existing admin to current ADMIN_EMAIL (rename + reset password)
    other_admin = await db.users.find_one({"role": "admin", "email": {"$ne": admin_email}})
    if other_admin:
        try:
            await db.users.update_one(
                {"id": other_admin["id"]},
                {"$set": {"email": admin_email, "password_hash": hash_password(admin_password)}},
            )
        except Exception as e:
            logging.warning(f"Admin email migration skipped: {e}")

    existing = await db.users.find_one({"email": admin_email})
    if not existing:
        await db.users.insert_one({
            "id": str(uuid.uuid4()),
            "email": admin_email,
            "password_hash": hash_password(admin_password),
            "name": "Owner",
            "business_name": "Simcoe Mobile Wash",
            "role": "admin",
            "plan": "grow",
            "created_at": datetime.now(timezone.utc).isoformat(),
        })
    elif not verify_password(admin_password, existing["password_hash"]):
        await db.users.update_one(
            {"email": admin_email},
            {"$set": {"password_hash": hash_password(admin_password)}},
        )
    # Keep admin profile fields in sync with current brand
    await db.users.update_one(
        {"email": admin_email},
        {"$set": {"name": "Owner", "business_name": "Simcoe Mobile Wash", "role": "admin"}},
    )

    # Start the 24h reminder loop (one task per worker)
    app.state.reminder_task = asyncio.create_task(_reminder_loop())
    logging.info("24h reminder loop started")

@app.on_event("shutdown")
async def shutdown():
    # Cancel the reminder loop cleanly so supervisor restarts are graceful.
    task = getattr(app.state, "reminder_task", None)
    if task and not task.done():
        task.cancel()
    client.close()


# ----------------------------------------------------------------
# 24-hour pre-job SMS reminder loop
# ----------------------------------------------------------------
async def _send_24h_reminder(job: dict) -> bool:
    """Send a single 24h reminder for a job. Returns True if SMS dispatched."""
    # Resolve phone + first name (customer first, lead fallback) — mirrors the
    # logic in `_notify_customer_job_scheduled` so behavior is consistent.
    phone = ""
    first_name = ""
    if job.get("customer_id"):
        cust = await db.customers.find_one({"id": job["customer_id"]}, {"_id": 0})
        if cust:
            phone = cust.get("phone") or ""
            first_name = cust.get("first_name") or (cust.get("name", "").split(" ")[0] if cust.get("name") else "")
    if (not phone or not first_name) and job.get("lead_id"):
        lead = await db.demo_requests.find_one({"id": job["lead_id"]}, {"_id": 0})
        if lead:
            phone = phone or lead.get("phone") or ""
            if not first_name:
                first_name = lead.get("first_name") or (lead.get("name", "").split(" ")[0] if lead.get("name") else "")
    if not phone:
        return False

    try:
        from core.timefmt import fmt_local
        when_str = fmt_local(job["scheduled_at"], "%a %b %d at %-I:%M %p", fallback=str(job["scheduled_at"])[:10])
    except Exception:
        when_str = str(job["scheduled_at"])[:10]

    branding = await _branding_for(job)
    biz_name = branding.get("name") or "Simcoe Mobile Wash"
    biz_phone = branding.get("phone") or "705-431-6653"
    address = _format_job_address(job)
    sa = job.get("service_address") or {}
    access = sa.get("access_code") or ""

    extras = []
    if address:
        extras.append(address)
    if access:
        extras.append(f"Access: {access}")
    extras_str = (" — " + " · ".join(extras)) if extras else ""

    msg = (
        f"{biz_name}: Reminder{(' ' + first_name) if first_name else ''}, your service is tomorrow ({when_str}).{extras_str} "
        f"Reply or call {biz_phone} if you need to reschedule."
    )
    # send_sms_safe is sync — wrap it in a thread so it doesn't block the loop
    await asyncio.get_event_loop().run_in_executor(None, send_sms_safe, phone, msg)
    return True


async def _reminder_loop():
    """Background task: every 15 min, find jobs scheduled ~24h away and SMS the customer.

    Window: scheduled_at within [now+23h45m, now+24h15m]. Each job is reminded
    exactly once — we mark `reminder_sent_at` to make the loop idempotent across
    restarts. Skipped silently for jobs without a contactable customer."""
    await asyncio.sleep(20)  # let startup migrations + tenant hydration finish first
    while True:
        try:
            now = datetime.now(timezone.utc)
            lo = (now + timedelta(hours=23, minutes=45)).isoformat()
            hi = (now + timedelta(hours=24, minutes=15)).isoformat()
            cursor = db.jobs.find({
                "scheduled_at": {"$gte": lo, "$lte": hi},
                "status": {"$in": ["scheduled", None]},
                "reminder_sent_at": {"$in": [None, ""]},
                "reminder_opt_out": {"$ne": True},
            }, {"_id": 0})
            sent = 0
            async for job in cursor:
                try:
                    ok = await _send_24h_reminder(job)
                    if ok:
                        await db.jobs.update_one(
                            {"id": job["id"]},
                            {"$set": {"reminder_sent_at": datetime.now(timezone.utc).isoformat()}},
                        )
                        sent += 1
                except Exception as e:
                    logging.warning(f"Reminder send failed for job {job.get('id')}: {e}")
            if sent:
                logging.info(f"24h reminder loop dispatched {sent} SMS")
        except Exception as e:
            logging.warning(f"Reminder loop iteration failed: {e}")
        try:
            await _process_invoice_payment_reminders()
        except Exception as e:
            logging.warning(f"Invoice reminder loop failed: {e}")
        # Poll every 15 minutes. The 30-min window above means each job has 2
        # passes worth of catch-up if the worker hiccups.
        await asyncio.sleep(15 * 60)


async def _process_invoice_payment_reminders():
    """Stage 4 — Best Practices: automated dunning. For each unpaid/overdue
    invoice with a `due_date`, send an email + SMS reminder once at +3 days
    overdue and again at +7 days overdue. Each step is idempotent via
    `reminder_3d_sent_at` / `reminder_7d_sent_at` flags on the invoice."""
    now = datetime.now(timezone.utc)
    today = now.date()

    async def _due_date(inv) -> Optional[date]:
        dd = inv.get("due_date")
        if not dd:
            return None
        try:
            return datetime.fromisoformat(str(dd).replace("Z", "+00:00")).date()
        except Exception:
            try:
                return datetime.strptime(str(dd)[:10], "%Y-%m-%d").date()
            except Exception:
                return None

    cursor = db.invoices.find(
        {"status": {"$in": ["unpaid", "overdue", "sent"]}, "due_date": {"$nin": [None, ""]}},
        {"_id": 0},
    )
    sent = 0
    async for inv in cursor:
        due = await _due_date(inv)
        if not due:
            continue
        days_overdue = (today - due).days
        flag_key = None
        if days_overdue >= 7 and not inv.get("reminder_7d_sent_at"):
            flag_key = "reminder_7d_sent_at"
            stage = 7
        elif days_overdue >= 3 and not inv.get("reminder_3d_sent_at"):
            flag_key = "reminder_3d_sent_at"
            stage = 3
        if not flag_key:
            continue
        try:
            await _send_invoice_payment_reminder(inv, stage_days=stage)
            await db.invoices.update_one({"id": inv["id"]}, {"$set": {flag_key: now.isoformat()}})
            sent += 1
        except Exception as e:
            logging.warning(f"Payment reminder failed for invoice {inv.get('id')}: {e}")
    if sent:
        logging.info(f"Invoice reminder loop dispatched {sent} reminder(s)")


async def _send_invoice_payment_reminder(invoice: dict, *, stage_days: int) -> None:
    """Email + SMS one payment-reminder nudge. Honors tenant branding."""
    iid = invoice["id"]
    token = invoice.get("public_token") or ""
    frontend = os.environ.get("FRONTEND_URL", "").rstrip("/")
    pay_url = f"{frontend}/invoice/{iid}?token={token}" if (frontend and token) else ""
    branding = await _branding_for(invoice)
    biz_name = (branding.get("name") or "Simcoe Mobile Wash").strip()
    biz_phone = (branding.get("phone") or "").strip()
    no = invoice.get("invoice_no") or iid[:8]
    amt = float(invoice.get("amount") or 0)
    cust_first = (invoice.get("customer_name") or "").split(" ")[0] if invoice.get("customer_name") else ""
    headline = (
        f"Just a friendly reminder — invoice {no} is {stage_days} days overdue."
        if stage_days == 3 else
        f"Second notice — invoice {no} is now {stage_days}+ days overdue."
    )
    if invoice.get("customer_email"):
        html = (
            "<div style='font-family:Arial,sans-serif;color:#0A192F;max-width:560px;margin:auto'>"
            f"<h2 style='color:#FF7139;margin:0 0 10px'>Hi {cust_first or 'there'},</h2>"
            f"<p>{headline}</p>"
            f"<p>Balance due: <strong>${amt:,.2f} {invoice.get('currency') or 'CAD'}</strong></p>"
            + (f"<p style='margin:18px 0'><a href='{pay_url}' style='background:#FF7139;color:#fff;padding:11px 22px;border-radius:8px;text-decoration:none;font-weight:700'>Pay invoice now</a></p>" if pay_url else "")
            + (f"<p style='color:#6B7280;font-size:13px'>Questions? Call <a href='tel:{biz_phone.replace(' ','')}'>{biz_phone}</a>.</p>" if biz_phone else "")
            + f"<p style='color:#9CA3AF;font-size:11px;margin-top:24px'>— {biz_name}</p>"
            "</div>"
        )
        # Fire-and-forget — _send_customer_email returns coroutine; we await directly.
        try:
            await _send_customer_email(invoice["customer_email"], f"Reminder: invoice {no} — ${amt:,.2f}", html, None, None)
        except Exception as e:
            logging.warning(f"Reminder email send failed: {e}")
    if invoice.get("customer_phone"):
        msg = (
            f"{biz_name}: Hi {cust_first or ''}, friendly reminder — invoice {no} (${amt:,.2f}) is overdue. "
            + (f"Pay here: {pay_url}" if pay_url else "Please reach out to settle up.")
        )
        try:
            await asyncio.get_running_loop().run_in_executor(None, send_sms_safe, invoice["customer_phone"], msg)
        except Exception as e:
            logging.warning(f"Reminder SMS send failed: {e}")
