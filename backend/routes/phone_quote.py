"""Admin "Phone Quote" — lets the office build a quote on a customer call.

These endpoints mirror the public quote endpoints (`/public/quote/residential`
and `/public/demo-request`) but:
  • require an authenticated admin/staff user
  • stamp the lead with `source: "phone_call"` so admin pills the lead apart
  • make `email` optional (falls back to SMS-only when the customer didn't share email)
  • respect the user's active tenant (so SMW vs Scoop It quotes go to the right pool)
"""
import logging
import os
import uuid
import secrets
from datetime import datetime, timezone
from typing import Optional, List, Dict, Any

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from pydantic import BaseModel

from core.state import db
from core.security import get_current_user
from core.email_branding import _send_customer_email, _send_owner_email
from notifications import send_sms_safe
from tenant import DEFAULT_TENANT_ID



async def _ensure_customer_for_phone_quote(
    *,
    customer_id: str,
    name: str,
    email: str,
    phone: str,
    street: str,
    city: str,
    postal: str,
    notes: str,
    tenant_id: str,
    owner_id: str,
) -> str:
    """Make sure every phone-quote lead is tied to a real Customer record.

    1. If the rep picked an existing customer (customer_id present), return it.
    2. Else try to match by phone/email within the same tenant to avoid dupes.
    3. Else create a fresh Customer with the full info captured on the call.
    Returns the resolved customer_id (always non-empty on success).
    """
    if customer_id:
        return customer_id
    # De-dupe: same tenant + same phone (normalised) or same email.
    phone_norm = "".join(ch for ch in (phone or "") if ch.isdigit())
    candidates_q = {"tenant_id": tenant_id, "owner_id": owner_id}
    or_clauses = []
    if phone_norm:
        or_clauses.append({"phone": {"$regex": phone_norm}})
    if email:
        or_clauses.append({"email": email})
    if or_clauses:
        candidates_q["$or"] = or_clauses
        existing = await db.customers.find_one(candidates_q, {"_id": 0})
        if existing and existing.get("id"):
            return existing["id"]
    # Create a brand-new Customer.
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
        "kind": "residential",
        "business_name": "",
        "notes": notes or "",
        "tenant_id": tenant_id,
        "owner_id": owner_id,
        "created_at": datetime.now(timezone.utc).isoformat(),
        "source": "phone_quote",
    }
    await db.customers.insert_one(doc)
    return new_id


router = APIRouter()


# ---------------- Models ----------------
class PhoneQuoteSMWIn(BaseModel):
    first_name: str = ""
    last_name: str = ""
    email: Optional[str] = ""
    phone: str  # required
    street_address: Optional[str] = ""
    city: Optional[str] = ""
    postal_code: Optional[str] = ""
    services: List[str] = []
    measurements: Dict[str, int] = {}
    sqft: Optional[int] = 0
    bundle_key: Optional[str] = ""
    notes: Optional[str] = ""
    customer_id: Optional[str] = ""  # if admin picked an existing customer


class PhoneQuoteScoopitIn(BaseModel):
    first_name: str = ""
    last_name: str = ""
    email: Optional[str] = ""
    phone: str  # required
    address: Optional[str] = ""
    dogs: int = 1
    frequency: str = "weekly"  # "weekly" | "biweekly" | "onetime"
    deodorize: bool = False
    take_away: bool = False
    billing_preference: str = "monthly"  # "monthly" | "per_visit"
    notes: Optional[str] = ""
    customer_id: Optional[str] = ""


def _full_name(first: str, last: str) -> str:
    return f"{(first or '').strip()} {(last or '').strip()}".strip()


# ---------------- SMW Phone Quote (instant pricing) ----------------
def _smw_compute_quote(req: "PhoneQuoteSMWIn", pricing: dict):
    """Shared math used by both /preview and /smw — returns the line items,
    totals, bundle discount, and a normalized measurements map."""
    from server import compute_service_price, find_bundle, apply_bundle_discount
    services_by_key = {s["key"]: s for s in pricing.get("services", [])}
    measurements = dict(req.measurements or {})
    legacy_sqft = int(req.sqft or 0)
    line_items = []
    measurements_out: Dict[str, int] = {}
    for k in req.services:
        s = services_by_key.get(k)
        if not s:
            continue
        unit = s.get("unit", "sqft")
        qty = 0 if unit == "none" else int(measurements.get(k) or 0)
        if qty == 0 and unit == "sqft" and legacy_sqft:
            qty = legacy_sqft
        price = compute_service_price(s, qty)
        line_items.append({"key": k, "label": s["label"], "unit": unit, "qty": qty, "price": round(price, 2)})
        measurements_out[k] = qty

    subtotal = sum(li["price"] for li in line_items)
    if line_items:
        subtotal = max(subtotal, float(pricing.get("min_quote") or 0))

    bundle = find_bundle(pricing, req.bundle_key) if req.bundle_key else None
    bundle_valid = False
    discount = 0.0
    if bundle:
        needed = set(bundle.get("service_keys") or [])
        chosen = set(req.services)
        if needed.issubset(chosen) and needed:
            bundle_valid = True
            discount, subtotal = apply_bundle_discount(subtotal, bundle)

    tax = round(subtotal * float(pricing.get("tax_rate") or 0), 2)
    total = round(subtotal + tax, 2)
    return {
        "line_items": line_items,
        "measurements": measurements_out,
        "subtotal": round(subtotal, 2),
        "tax": tax,
        "total": total,
        "discount": round(discount, 2),
        "bundle": bundle if bundle_valid else None,
        "currency": pricing.get("currency", "CAD"),
    }


@router.post("/admin/phone-quote/smw/preview")
async def admin_phone_quote_smw_preview(req: PhoneQuoteSMWIn, user: dict = Depends(get_current_user)):
    """Render the exact email HTML + SMS body the customer would receive,
    without persisting the lead or firing any notifications. Used by the
    Phone Quote screen so the admin can review before sending."""
    if not (req.phone or "").strip():
        raise HTTPException(status_code=400, detail="Phone number is required")
    from server import get_pricing_doc, _customer_quote_html
    pricing = await get_pricing_doc()
    quote = _smw_compute_quote(req, pricing)
    # Generate a placeholder approve URL (the lead doesn't exist yet) so the
    # button in the previewed email still looks real.
    frontend = os.environ.get("FRONTEND_URL", "").rstrip("/")
    placeholder_id = "PREVIEW"
    placeholder_token = "preview"
    email_html = _customer_quote_html(
        first_name=req.first_name or "there",
        lead_id=placeholder_id,
        approve_token=placeholder_token,
        line_items=quote["line_items"],
        subtotal=quote["subtotal"],
        tax=quote["tax"],
        total=quote["total"],
        bundle_label=(quote["bundle"] or {}).get("label"),
        discount=quote["discount"],
        currency=quote["currency"],
    )
    sms_body = (
        f"Simcoe Mobile Wash: Hi {req.first_name or 'there'}, your quote is "
        f"${quote['total']:.2f} {quote['currency']}. "
        + (f"Approve: {frontend}/quote/approve/PREVIEW?token=preview" if frontend else "We'll follow up shortly.")
    )
    return {
        "ok": True,
        "email_html": email_html,
        "email_subject": f"Your Simcoe Mobile Wash quote — ${quote['total']:.2f}",
        "sms_body": sms_body,
        "line_items": quote["line_items"],
        "subtotal": quote["subtotal"],
        "tax": quote["tax"],
        "total": quote["total"],
        "currency": quote["currency"],
        "would_send_email": bool((req.email or "").strip()),
        "would_send_sms": True,
    }


# ---------------- SMW Phone Quote (instant pricing) ----------------
@router.post("/admin/phone-quote/smw")
async def admin_phone_quote_smw(req: PhoneQuoteSMWIn, background: BackgroundTasks, user: dict = Depends(get_current_user)):
    """Build a residential SMW quote on behalf of a calling customer.

    Reuses the same pricing engine as the public residential quote endpoint, then
    fires the same customer email + SMS. Tagged `source: phone_call` and
    `created_by_user_id` so the Leads dashboard can show an "Admin-built" pill.
    """
    if not (req.phone or "").strip():
        raise HTTPException(status_code=400, detail="Phone number is required to send the quote")

    # Local imports to avoid the routes ⇄ server.py circular at module load time.
    from server import (
        get_pricing_doc,
        compute_service_price,
        find_bundle,
        apply_bundle_discount,
        _build_lead_pdf_bytes,
        _customer_quote_html,
        _quote_html,
        _sms_safe_for_lead,
    )

    pricing = await get_pricing_doc()
    services_by_key = {s["key"]: s for s in pricing.get("services", [])}
    measurements = dict(req.measurements or {})
    legacy_sqft = int(req.sqft or 0)

    line_items = []
    measurements_out: Dict[str, int] = {}
    for k in req.services:
        s = services_by_key.get(k)
        if not s:
            continue
        unit = s.get("unit", "sqft")
        qty = 0 if unit == "none" else int(measurements.get(k) or 0)
        if qty == 0 and unit == "sqft" and legacy_sqft:
            qty = legacy_sqft
        price = compute_service_price(s, qty)
        line_items.append({"key": k, "label": s["label"], "unit": unit, "qty": qty, "price": round(price, 2)})
        measurements_out[k] = qty

    subtotal = sum(li["price"] for li in line_items)
    if line_items:
        subtotal = max(subtotal, float(pricing.get("min_quote") or 0))

    bundle = find_bundle(pricing, req.bundle_key) if req.bundle_key else None
    bundle_valid = False
    discount = 0.0
    if bundle:
        needed = set(bundle.get("service_keys") or [])
        chosen = set(req.services)
        if needed.issubset(chosen) and needed:
            bundle_valid = True
            discount, subtotal = apply_bundle_discount(subtotal, bundle)

    tax = round(subtotal * float(pricing.get("tax_rate") or 0), 2)
    total = round(subtotal + tax, 2)

    tenant_id = user.get("active_tenant_id") or DEFAULT_TENANT_ID

    # Resolve / create the Customer record so every phone estimate is tied to a
    # real customer record with full info captured.
    resolved_customer_id = await _ensure_customer_for_phone_quote(
        customer_id=req.customer_id or "",
        name=_full_name(req.first_name, req.last_name),
        email=(req.email or "").strip(),
        phone=req.phone.strip(),
        street=req.street_address or "",
        city=req.city or "",
        postal=req.postal_code or "",
        notes=req.notes or "",
        tenant_id=tenant_id,
        owner_id=user["id"],
    )

    lead_doc = {
        "id": str(uuid.uuid4()),
        "type": "residential",
        "status": "new",
        "approve_token": secrets.token_urlsafe(24),
        "name": _full_name(req.first_name, req.last_name),
        "first_name": req.first_name,
        "email": (req.email or "").strip(),
        "phone": req.phone.strip(),
        "business_name": "",
        "address": ", ".join([p for p in [req.street_address, req.city, req.postal_code] if p]),
        "city": req.city or "",
        "sqft": legacy_sqft,
        "measurements": measurements_out,
        "services": req.services,
        "bundle_key": bundle.get("key") if bundle_valid else None,
        "bundle_label": bundle.get("label") if bundle_valid else None,
        "discount": round(discount, 2),
        "line_items": line_items,
        "subtotal": round(subtotal, 2),
        "tax": tax,
        "total": total,
        "currency": pricing.get("currency", "CAD"),
        "email_ok": bool((req.email or "").strip()),
        "message": req.notes or "",
        "referral_slug": "",
        "referral_name": "",
        "tenant_id": tenant_id,
        "source": "phone_call",
        "created_by_user_id": user["id"],
        "created_by_name": user.get("name") or user.get("email"),
        "customer_id": resolved_customer_id,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.demo_requests.insert_one(lead_doc)

    # Owner notification (so Steve has a paper trail of phone-quote activity)
    measurement_lines = ", ".join(
        f"{li['label']}: {li['qty']} {li['unit']}" for li in line_items if li.get("unit") != "none"
    ) or "—"
    fields = [
        ("Built by", lead_doc["created_by_name"]),
        ("Source", "Phone call"),
        ("Customer", lead_doc["name"] or "—"),
        ("Phone", lead_doc["phone"]),
        ("Email", lead_doc["email"] or "—"),
        ("Address", lead_doc["address"] or "—"),
        ("Measurements", measurement_lines),
        ("Notes", req.notes or "—"),
    ]
    background.add_task(
        _send_owner_email,
        f"Phone quote — ${total:.2f} ({lead_doc['name'] or lead_doc['phone']})",
        _quote_html("Phone quote built by office", fields, line_items, total),
    )

    # Customer email — only if they shared one
    if lead_doc["email"]:
        try:
            pdf_bytes = _build_lead_pdf_bytes(lead_doc)
        except Exception as e:
            logging.warning(f"Phone quote PDF generation failed: {e}")
            pdf_bytes = None
        background.add_task(
            _send_customer_email,
            lead_doc["email"],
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
            ),
            pdf_bytes,
            f"SimcoeMobileWash-Quote-{lead_doc['id'][:8].upper()}.pdf",
        )

    # SMS the approve link — always (phone is required)
    frontend = os.environ.get("FRONTEND_URL", "").rstrip("/")
    approve_url = f"{frontend}/quote/approve/{lead_doc['id']}?token={lead_doc['approve_token']}" if frontend else ""
    sms_body = (
        f"Simcoe Mobile Wash: Hi {req.first_name or 'there'}, your quote is "
        f"${total:.2f} {pricing.get('currency', 'CAD')}. "
        + (f"Approve: {approve_url}" if approve_url else "We'll follow up shortly.")
    )
    background.add_task(_sms_safe_for_lead, lead_doc, sms_body)

    # Auto-create draft estimate (EST-NNNN) so the phone quote shows up in /dashboard/estimates
    from server import _auto_create_estimate_from_quote_lead
    estimate = await _auto_create_estimate_from_quote_lead(
        lead_doc, line_items, tax_rate=float(pricing.get("tax_rate") or 0.13), job_name="Phone quote — residential wash"
    )

    return {
        "ok": True,
        "id": lead_doc["id"],
        "approve_token": lead_doc["approve_token"],
        "approve_url": approve_url,
        "line_items": line_items,
        "subtotal": round(subtotal, 2),
        "tax": tax,
        "total": total,
        "currency": pricing.get("currency", "CAD"),
        "email_sent": bool(lead_doc["email"]),
        "sms_sent": True,
        "estimate_no": (estimate or {}).get("estimate_no"),
        "estimate_id": (estimate or {}).get("id"),
    }


# ---------------- Scoop It Phone Quote ----------------
def _scoopit_compute_quote(req: "PhoneQuoteScoopitIn"):
    """Compute pricing for a Scoop It phone quote — mirrors the public
    ScoopitQuote.jsx calculator exactly. Used by both /preview and /scoopit."""
    base_per_visit = 25.0
    extra_dog_fee = 5.0
    deodorize_fee = 5.0
    take_away_fee = 5.0
    dogs = max(1, int(req.dogs or 1))
    per_visit = base_per_visit + (dogs - 1) * extra_dog_fee
    if req.deodorize:
        per_visit += deodorize_fee
    if req.take_away:
        per_visit += take_away_fee
    visits_per_month = {"weekly": 4, "biweekly": 2, "onetime": 1}.get(req.frequency, 4)
    monthly_total = round(per_visit * visits_per_month, 2)
    per_visit = round(per_visit, 2)
    billing_pref = req.billing_preference if req.frequency != "onetime" else "per_visit"
    headline = (
        f"${monthly_total:.0f}/month ({visits_per_month} visits)" if billing_pref == "monthly"
        else f"${per_visit:.0f}/visit"
    )
    return {
        "dogs": dogs,
        "visits_per_month": visits_per_month,
        "per_visit": per_visit,
        "monthly_total": monthly_total,
        "billing_preference": billing_pref,
        "headline": headline,
    }


def _scoopit_email_html(req: "PhoneQuoteScoopitIn", q: dict) -> str:
    """The exact email body the customer would get — kept here so /preview
    and /scoopit render the identical HTML."""
    return f"""
    <div style="font-family:-apple-system,Segoe UI,Arial,sans-serif;color:#0A192F;background:#F5F7FA;padding:24px">
      <div style="max-width:560px;margin:0 auto;background:#fff;border-radius:12px;overflow:hidden;border:1px solid #e5e7eb">
        <div style="background:#16a34a;padding:20px 28px;color:#fff">
          <div style="font-size:11px;letter-spacing:0.18em;text-transform:uppercase;opacity:.85">Scoop It</div>
          <h1 style="margin:6px 0 0;font-size:22px">Your yard cleaning quote</h1>
        </div>
        <div style="padding:24px 28px">
          <p style="margin:0 0 14px">Hi {req.first_name or 'there'}, thanks for the call! Here's the quote we just discussed:</p>
          <p style="margin:0 0 4px;color:#6B7280;font-size:12px;text-transform:uppercase;letter-spacing:0.12em;font-weight:700">Service</p>
          <p style="margin:0 0 14px;font-size:16px">
            {q['dogs']} dog{'s' if q['dogs'] != 1 else ''} · {req.frequency.replace('biweekly','bi-weekly')} pickups
            {' · deodorizer' if req.deodorize else ''}
            {' · we take the bags' if req.take_away else ''}
          </p>
          <p style="margin:0 0 4px;color:#6B7280;font-size:12px;text-transform:uppercase;letter-spacing:0.12em;font-weight:700">Price</p>
          <p style="margin:0 0 14px;font-size:24px;font-weight:800;color:#16a34a">{q['headline']}</p>
          <p style="margin:18px 0 0;color:#4B5563;font-size:13px">Reply to this email or call 705-408-2208 to lock in your start date.</p>
        </div>
      </div>
    </div>
    """


@router.post("/admin/phone-quote/scoopit/preview")
async def admin_phone_quote_scoopit_preview(req: PhoneQuoteScoopitIn, user: dict = Depends(get_current_user)):
    if not (req.phone or "").strip():
        raise HTTPException(status_code=400, detail="Phone number is required")
    q = _scoopit_compute_quote(req)
    sms_body = (
        f"Scoop It: Hi {req.first_name or 'there'}, your yard-cleaning quote is {q['headline']}. "
        f"We'll follow up to schedule. — 705-408-2208"
    )
    return {
        "ok": True,
        "email_html": _scoopit_email_html(req, q),
        "email_subject": "Your Scoop It quote",
        "sms_body": sms_body,
        "per_visit": q["per_visit"],
        "monthly_total": q["monthly_total"],
        "billing_preference": q["billing_preference"],
        "headline": q["headline"],
        "would_send_email": bool((req.email or "").strip()),
        "would_send_sms": True,
    }


# ---------------- Scoop It Phone Quote ----------------
@router.post("/admin/phone-quote/scoopit")
async def admin_phone_quote_scoopit(req: PhoneQuoteScoopitIn, background: BackgroundTasks, user: dict = Depends(get_current_user)):
    """Capture a Scoop It pet-waste quote built on a phone call.

    Scoop It pricing is simpler than SMW (flat $25/visit + $5/extra dog + add-ons),
    so we compute it inline here rather than going through the SMW pricing engine.
    """
    if not (req.phone or "").strip():
        raise HTTPException(status_code=400, detail="Phone number is required to send the quote")

    q = _scoopit_compute_quote(req)
    dogs = q["dogs"]
    per_visit = q["per_visit"]
    monthly_total = q["monthly_total"]
    billing_pref = q["billing_preference"]
    headline = q["headline"]

    # Resolve tenant: phone-quote for Scoop It uses the scoopit tenant regardless
    # of the admin's currently-active one (so leads don't end up in the SMW pool).
    tenant_id = "scoopit"

    resolved_customer_id = await _ensure_customer_for_phone_quote(
        customer_id=req.customer_id or "",
        name=_full_name(req.first_name, req.last_name),
        email=(req.email or "").strip(),
        phone=req.phone.strip(),
        street=req.address or "",
        city="",
        postal="",
        notes=req.notes or "",
        tenant_id=tenant_id,
        owner_id=user["id"],
    )

    lead_doc = {
        "id": str(uuid.uuid4()),
        "type": "pet_waste",
        "status": "new",
        "name": _full_name(req.first_name, req.last_name),
        "first_name": req.first_name,
        "email": (req.email or "").strip(),
        "phone": req.phone.strip(),
        "address": req.address or "",
        "dogs": dogs,
        "frequency": req.frequency,
        "deodorize": bool(req.deodorize),
        "take_away": bool(req.take_away),
        "billing_preference": billing_pref,
        "per_visit_price": per_visit,
        "monthly_total": monthly_total,
        "notes": req.notes or "",
        "tenant_id": tenant_id,
        "source": "phone_call",
        "created_by_user_id": user["id"],
        "created_by_name": user.get("name") or user.get("email"),
        "customer_id": resolved_customer_id,
        "referral_slug": "",
        "referral_name": "",
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.demo_requests.insert_one(lead_doc)

    sms_body = (
        f"Scoop It: Hi {req.first_name or 'there'}, your yard-cleaning quote is {headline}. "
        f"We'll follow up to schedule. — 705-408-2208"
    )
    background.add_task(send_sms_safe, lead_doc["phone"], sms_body)

    if lead_doc["email"]:
        background.add_task(_send_customer_email, lead_doc["email"], "Your Scoop It quote", _scoopit_email_html(req, q), None, "")

    # Owner email
    fields = [
        ("Built by", lead_doc["created_by_name"]),
        ("Source", "Phone call"),
        ("Customer", lead_doc["name"] or "—"),
        ("Phone", lead_doc["phone"]),
        ("Email", lead_doc["email"] or "—"),
        ("Address", lead_doc["address"] or "—"),
        ("Dogs", str(dogs)),
        ("Frequency", req.frequency),
        ("Billing", billing_pref),
        ("Per-visit", f"${per_visit:.2f}"),
        ("Monthly", f"${monthly_total:.2f}"),
        ("Notes", req.notes or "—"),
    ]
    # Mini quote_html — owner email helper exists in server.py but is templated for SMW;
    # just send a plain field list.
    body_html = "<div style='font-family:Segoe UI,Arial,sans-serif;padding:16px'>"
    body_html += f"<h2 style='margin:0 0 12px'>New Scoop It phone quote — {headline}</h2><table style='border-collapse:collapse'>"
    for k, v in fields:
        body_html += f"<tr><td style='padding:4px 14px 4px 0;color:#666'>{k}</td><td style='padding:4px 0;font-weight:600'>{v}</td></tr>"
    body_html += "</table></div>"
    background.add_task(_send_owner_email, f"Phone quote (Scoop It) — {headline}", body_html)

    # Auto-create draft estimate so this Scoop It quote also shows up under /dashboard/estimates.
    from server import _auto_create_estimate_from_quote_lead
    extras = []
    if req.deodorize:
        extras.append("deodorizer")
    if req.take_away:
        extras.append("we take the bags")
    extras_str = (" + " + ", ".join(extras)) if extras else ""
    if billing_pref == "monthly" and req.frequency != "onetime":
        line_label = f"Pet waste removal — {dogs} dog{'s' if dogs != 1 else ''} · {req.frequency.replace('biweekly', 'bi-weekly')}{extras_str} (monthly, {q['visits_per_month']} visits)"
        line_price = monthly_total
    else:
        line_label = f"Pet waste removal — {dogs} dog{'s' if dogs != 1 else ''} · {req.frequency.replace('biweekly', 'bi-weekly')}{extras_str} (per visit)"
        line_price = per_visit
    est_line_items = [{"label": line_label, "price": line_price, "unit": "none", "qty": 1}]
    estimate = await _auto_create_estimate_from_quote_lead(
        lead_doc, est_line_items, tax_rate=0.13, job_name=f"Phone quote — Scoop It {headline}"
    )

    return {
        "ok": True,
        "id": lead_doc["id"],
        "per_visit": per_visit,
        "monthly_total": monthly_total,
        "billing_preference": billing_pref,
        "headline": headline,
        "email_sent": bool(lead_doc["email"]),
        "sms_sent": True,
        "estimate_no": (estimate or {}).get("estimate_no"),
        "estimate_id": (estimate or {}).get("id"),
    }
