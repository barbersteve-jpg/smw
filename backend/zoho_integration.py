"""
Zoho Books integration — one-way sync of customers, invoices, and payments
from this dashboard into Zoho Books.

OAuth 2.0 (authorization-code grant + offline refresh tokens). Tokens stored
per-owner in MongoDB collection `zoho_connections`. Sync attempts logged to
`zoho_sync_log` for visibility.

Public surface used by server.py:
    - register_routes(api, get_current_user, db)            → mounts /api/zoho/*
    - schedule_customer_sync(background, owner_id, customer_id)
    - schedule_invoice_sync(background, owner_id, invoice_id)
    - schedule_payment_sync(background, owner_id, invoice_id)
"""
from __future__ import annotations

import os
import logging
import secrets
import asyncio
from datetime import datetime, timezone, timedelta
from typing import Any, Dict, List, Optional
from urllib.parse import urlencode

import httpx
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, Response
from fastapi.responses import RedirectResponse

# ----------------------------- config -------------------------------------
ZOHO_CLIENT_ID = os.environ.get("ZOHO_CLIENT_ID", "")
ZOHO_CLIENT_SECRET = os.environ.get("ZOHO_CLIENT_SECRET", "")
ZOHO_REDIRECT_URI = os.environ.get("ZOHO_REDIRECT_URI", "")
ZOHO_REGION = (os.environ.get("ZOHO_REGION") or "com").lower().lstrip(".")
ZOHO_ACCOUNTS_BASE = os.environ.get("ZOHO_ACCOUNTS_BASE", "https://accounts.zoho.com").rstrip("/")
ZOHO_SCOPES = (
    "ZohoBooks.contacts.ALL "
    "ZohoBooks.invoices.ALL "
    "ZohoBooks.customerpayments.CREATE "
    "ZohoBooks.settings.READ"
)

# Ontario HST default
HST_RATE = 13.0
STATE_COOKIE = "zoho_oauth_state"


def _books_base(region: str) -> str:
    r = (region or "com").lower().lstrip(".")
    if r == "au":
        return "https://www.zohoapis.com.au/books/v3"
    return f"https://www.zohoapis.{r}/books/v3"


def _now() -> datetime:
    return datetime.now(timezone.utc)


# ----------------------------- DB helpers ---------------------------------
async def _log(db, *, owner_id: str, entity_type: str, entity_id: str, operation: str,
               status: str, error: Optional[str] = None, details: Optional[dict] = None) -> None:
    await db.zoho_sync_log.insert_one({
        "id": secrets.token_hex(8),
        "owner_id": owner_id,
        "entity_type": entity_type,
        "entity_id": entity_id,
        "operation": operation,
        "status": status,
        "error": (error or "")[:1000],
        "details": details or {},
        "attempted_at": _now().isoformat(),
    })


async def _get_conn(db, owner_id: str) -> Optional[dict]:
    return await db.zoho_connections.find_one({"owner_id": owner_id})


def _is_zoho_contact_missing(e: "HTTPException") -> bool:
    """True when Zoho says the contact id is no longer valid (deleted on their
    side). Our stored `zoho_contact_id` is stale and must be re-created."""
    detail = str(getattr(e, "detail", "")).lower()
    return (
        getattr(e, "status_code", 0) in (404, 502)
        and ("not accessible" in detail or "deleted" in detail or '"code":1002' in detail)
    )


# Only SMW customers/invoices sync to Zoho. Scoop It runs on separate accounting
# and must never push into the SMW Zoho org. Centralised here so every entry
# point (BG task, on-demand retry, backfill, sweep) honours the same rule.
ZOHO_TENANT = "smw"


async def _tenant_allowed(db, collection: str, doc_id: str) -> bool:
    coll = getattr(db, collection)
    doc = await coll.find_one({"id": doc_id}, {"_id": 0, "tenant_id": 1})
    if not doc:
        return False
    return (doc.get("tenant_id") or "smw") == ZOHO_TENANT


async def _get_or_fetch_hst_tax_id(db, owner_id: str) -> Optional[str]:
    """Look up (and cache per-owner) the Zoho HST `tax_id` so invoice line items
    can reference the organization's configured tax by id. Using `tax_id` is
    required for Canadian orgs — passing `tax_percentage` alone triggers the
    "Tax information is required" error when the contact has no tax_treatment.

    Match strategy: find a tax whose name contains "HST"/"GST" at the
    configured rate (``HST_RATE``). Cached on the ``zoho_connections`` doc as
    ``hst_tax_id`` so we only hit /settings/taxes once per owner.
    """
    conn = await _get_conn(db, owner_id)
    if not conn:
        return None
    cached = conn.get("hst_tax_id")
    if cached:
        return cached
    try:
        client = ZohoClient(db, owner_id)
        resp = await client.request("GET", "/settings/taxes")
        taxes = resp.get("taxes") or []
        # Prefer exact-rate HST, then any HST/GST at the rate, then first taxable entry at the rate.
        candidates = [t for t in taxes if float(t.get("tax_percentage") or 0) == HST_RATE]
        hst = next((t for t in candidates if "HST" in (t.get("tax_name") or "").upper()), None)
        if not hst:
            hst = next((t for t in candidates if any(x in (t.get("tax_name") or "").upper() for x in ("HST", "GST"))), None)
        if not hst and candidates:
            hst = candidates[0]
        tax_id = (hst or {}).get("tax_id")
        if tax_id:
            await db.zoho_connections.update_one(
                {"owner_id": owner_id},
                {"$set": {"hst_tax_id": tax_id, "hst_tax_name": hst.get("tax_name")}},
            )
        return tax_id
    except Exception as e:  # noqa: BLE001
        logging.warning(f"Could not fetch HST tax_id from Zoho: {e}")
        return None


# ----------------------------- OAuth client -------------------------------
class ZohoClient:
    """Thin async wrapper over Zoho Books — handles base URL, header injection,
    automatic refresh-on-401, single retry. Not multi-threaded — instantiate per request."""

    def __init__(self, db, owner_id: str):
        self.db = db
        self.owner_id = owner_id
        self._conn: Optional[dict] = None

    async def _conn_or_die(self) -> dict:
        if self._conn is None:
            self._conn = await _get_conn(self.db, self.owner_id)
        if not self._conn:
            raise HTTPException(status_code=400, detail="Zoho Books not connected. Connect from Settings → Integrations.")
        return self._conn

    async def _refresh(self) -> dict:
        conn = await self._conn_or_die()
        refresh_token = conn.get("refresh_token")
        if not refresh_token:
            raise HTTPException(status_code=400, detail="Zoho refresh token missing — please reconnect.")
        data = {
            "grant_type": "refresh_token",
            "refresh_token": refresh_token,
            "client_id": ZOHO_CLIENT_ID,
            "client_secret": ZOHO_CLIENT_SECRET,
        }
        async with httpx.AsyncClient(timeout=30.0) as c:
            r = await c.post(f"{ZOHO_ACCOUNTS_BASE}/oauth/v2/token", data=data)
        if r.status_code != 200:
            raise HTTPException(status_code=400, detail=f"Zoho token refresh failed: {r.text[:300]}")
        td = r.json()
        if "access_token" not in td:
            raise HTTPException(status_code=400, detail=f"Zoho refresh response missing access_token: {td}")
        new_access = td["access_token"]
        expires_at = (_now() + timedelta(seconds=int(td.get("expires_in") or 3600))).isoformat()
        await self.db.zoho_connections.update_one(
            {"owner_id": self.owner_id},
            {"$set": {"access_token": new_access, "expires_at": expires_at, "updated_at": _now().isoformat()}},
        )
        self._conn["access_token"] = new_access
        self._conn["expires_at"] = expires_at
        return self._conn

    async def request(self, method: str, path: str, *, params: Optional[dict] = None,
                      json: Optional[dict] = None) -> dict:
        conn = await self._conn_or_die()
        url = f"{_books_base(conn.get('region') or ZOHO_REGION)}{path}"
        params = {**(params or {}), "organization_id": conn["organization_id"]}
        headers = {"Authorization": f"Zoho-oauthtoken {conn['access_token']}"}

        async with httpx.AsyncClient(timeout=45.0) as c:
            r = await c.request(method, url, params=params, json=json, headers=headers)
            if r.status_code == 401:
                conn = await self._refresh()
                headers["Authorization"] = f"Zoho-oauthtoken {conn['access_token']}"
                r = await c.request(method, url, params=params, json=json, headers=headers)
        if r.status_code >= 400:
            raise HTTPException(status_code=r.status_code, detail=f"Zoho {method} {path} → {r.status_code}: {r.text[:400]}")
        try:
            return r.json()
        except Exception:
            return {}


# ----------------------------- mapping ------------------------------------
def _split_name(c: dict) -> tuple[str, str]:
    f = (c.get("first_name") or "").strip()
    last = (c.get("last_name") or "").strip()
    if f or last:
        return f, last
    parts = (c.get("name") or "").strip().split(" ", 1)
    return (parts[0] if parts else ""), (parts[1] if len(parts) > 1 else "")


def build_contact_payload(c: dict, *, hst_tax_id: Optional[str] = None) -> dict:
    kind = (c.get("kind") or "residential").lower()
    is_com = kind in ("commercial", "fleet")
    biz = (c.get("business_name") or "").strip()
    display = (c.get("name") or "").strip() or biz or "Customer"
    first, last = _split_name(c)
    addr = c.get("billing_address") or {}
    billing = {
        "address": (addr.get("street") or addr.get("street_address") or "")[:500],
        "street2": (addr.get("suite") or "")[:200],
        "city": addr.get("city") or "",
        "state": addr.get("province") or addr.get("state") or "ON",
        "zip": addr.get("postal_code") or addr.get("zip") or "",
        "country": addr.get("country") or "Canada",
    }
    contact_persons: List[dict] = []
    if first or last or c.get("email") or c.get("phone"):
        contact_persons.append({
            "first_name": first or display,
            "last_name": last or "",
            "email": c.get("email") or "",
            "phone": c.get("phone") or "",
            "is_primary_contact": True,
        })
    for ac in (c.get("additional_contacts") or [])[:10]:
        nm = (ac.get("name") or "").strip()
        if not (nm or ac.get("email")):
            continue
        ps = nm.split(" ", 1)
        contact_persons.append({
            "first_name": ps[0] if ps else "",
            "last_name": ps[1] if len(ps) > 1 else "",
            "email": ac.get("email") or "",
            "phone": ac.get("phone") or "",
            "designation": ac.get("role") or "",
            "is_primary_contact": False,
        })
    payload = {
        "contact_name": biz if is_com and biz else display,
        "company_name": biz or (display if is_com else ""),
        "contact_type": "customer",
        "customer_sub_type": "business" if is_com else "individual",
        "billing_address": billing,
        "shipping_address": billing,
        "contact_persons": contact_persons,
        # Zoho Canada rejects invoices for contacts that don't have a default tax
        # attached (error 110818). Associate the org's configured HST so every
        # new/updated contact can be invoiced immediately.
        "is_taxable": True,
    }
    if hst_tax_id:
        payload["tax_id"] = hst_tax_id
    if c.get("notes"):
        payload["notes"] = c["notes"][:500]
    return {k: v for k, v in payload.items() if v not in (None, "", [])}


def build_invoice_payload(inv: dict, *, zoho_contact_id: str, hst_tax_id: Optional[str] = None) -> dict:
    """Convert our invoice doc → Zoho Books invoice payload. Our invoices are
    single-amount (no line items in the model), so we represent them as a single
    line. HST is 13% in Ontario (zoho will split tax + subtotal).

    When ``hst_tax_id`` is provided we reference Zoho's configured HST by id —
    required for Canadian organizations whose contacts don't have a tax_treatment
    field set (Zoho error 110818). Falls back to ``tax_percentage`` when the
    lookup failed, matching the pre-fix behavior for backward-compat with any
    non-CA org that happens to connect."""
    amount = float(inv.get("amount") or 0)
    # Our `amount` is the gross. Zoho wants pre-tax `rate` + a tax reference.
    # Subtotal = amount / 1.13, rounded to 2 dp.
    rate = round(amount / (1 + HST_RATE / 100.0), 2) if amount > 0 else 0.0
    desc = (
        inv.get("title")
        or inv.get("description")
        or f"{(inv.get('kind') or 'standard').title()} invoice"
        or "Power washing service"
    )
    line: Dict[str, Any] = {
        "name": desc[:100],
        "description": desc[:500],
        "quantity": 1,
        "rate": rate,
    }
    if hst_tax_id:
        line["tax_id"] = hst_tax_id
    else:
        line["tax_percentage"] = HST_RATE
    line_items = [line]
    payload: Dict[str, Any] = {
        "customer_id": zoho_contact_id,
        "line_items": line_items,
        # Send our internal invoice number as Zoho's `invoice_number` so the user
        # can find the invoice in Zoho by the same SMW-YYYY-#### id they see in
        # the dashboard. `reference_number` stays as a searchable secondary field.
        "invoice_number": inv.get("invoice_no") or "",
        "reference_number": inv.get("invoice_no") or "",
    }
    if inv.get("due_date"):
        payload["due_date"] = inv["due_date"]
    if inv.get("created_at"):
        payload["date"] = inv["created_at"][:10]
    if inv.get("notes"):
        payload["notes"] = inv["notes"][:500]
    return payload


# ----------------------------- sync actions -------------------------------
async def _ensure_customer_synced(db, owner_id: str, customer: dict) -> str:
    """Get-or-create Zoho contact for the given customer. Returns Zoho contact_id."""
    if customer.get("zoho_contact_id"):
        return customer["zoho_contact_id"]
    hst_tax_id = await _get_or_fetch_hst_tax_id(db, owner_id)
    client = ZohoClient(db, owner_id)
    resp = await client.request("POST", "/contacts", json=build_contact_payload(customer, hst_tax_id=hst_tax_id))
    cid = (resp.get("contact") or {}).get("contact_id", "")
    if not cid:
        raise HTTPException(status_code=502, detail=f"Zoho create contact returned no id: {resp}")
    await db.customers.update_one({"id": customer["id"]}, {"$set": {"zoho_contact_id": cid}})
    await _log(db, owner_id=owner_id, entity_type="customer", entity_id=customer["id"],
               operation="create", status="success", details={"zoho_contact_id": cid})
    return cid


async def sync_customer(db, owner_id: str, customer_id: str) -> bool:
    """Push a customer to Zoho. Returns True on success (contact_id stamped),
    False on skip/failure. Never raises — safe for both background tasks and
    the backfill loop, which uses the return value to increment its done/failed
    counters accurately."""
    if not await _get_conn(db, owner_id):
        return False  # silently skip if not connected
    c = await db.customers.find_one({"id": customer_id, "owner_id": owner_id})
    if not c:
        return False
    if (c.get("tenant_id") or "smw") != ZOHO_TENANT:
        return False  # Zoho sync is SMW-only
    client = ZohoClient(db, owner_id)
    hst_tax_id = await _get_or_fetch_hst_tax_id(db, owner_id)
    try:
        if c.get("zoho_contact_id"):
            try:
                await client.request("PUT", f"/contacts/{c['zoho_contact_id']}",
                                     json=build_contact_payload(c, hst_tax_id=hst_tax_id))
                await _log(db, owner_id=owner_id, entity_type="customer", entity_id=customer_id,
                           operation="update", status="success")
                return True
            except HTTPException as e:
                # Stale Zoho contact id (deleted on their side): clear the local
                # pointer and fall through to the create branch so the sync
                # self-heals instead of failing forever.
                if not _is_zoho_contact_missing(e):
                    raise
                await db.customers.update_one(
                    {"id": customer_id}, {"$unset": {"zoho_contact_id": ""}}
                )
                c = {**c, "zoho_contact_id": None}
        resp = await client.request("POST", "/contacts", json=build_contact_payload(c, hst_tax_id=hst_tax_id))
        cid = (resp.get("contact") or {}).get("contact_id") or (resp.get("contact_id") or "")
        if not cid:
            await _log(db, owner_id=owner_id, entity_type="customer", entity_id=customer_id,
                       operation="create", status="failed",
                       error=f"Zoho create contact returned no id (shape: {list(resp.keys())})")
            return False
        await db.customers.update_one({"id": customer_id}, {"$set": {"zoho_contact_id": cid}})
        await _log(db, owner_id=owner_id, entity_type="customer", entity_id=customer_id,
                   operation="create", status="success", details={"zoho_contact_id": cid})
        return True
    except HTTPException as e:
        await _log(db, owner_id=owner_id, entity_type="customer", entity_id=customer_id,
                   operation="upsert", status="failed", error=str(e.detail))
        return False
    except Exception as e:  # noqa: BLE001
        await _log(db, owner_id=owner_id, entity_type="customer", entity_id=customer_id,
                   operation="upsert", status="failed", error=f"{type(e).__name__}: {e}")
        return False


async def sync_invoice(db, owner_id: str, invoice_id: str) -> bool:
    """Push an invoice to Zoho. Returns True on success (zoho_invoice_id
    stamped or updated cleanly), False on skip/failure. The backfill loop uses
    the return value to increment its done/failed counters accurately; the
    schedule_invoice_sync background task callers ignore it."""
    if not await _get_conn(db, owner_id):
        return False
    inv = await db.invoices.find_one({"id": invoice_id, "owner_id": owner_id})
    if not inv:
        return False
    if (inv.get("tenant_id") or "smw") != ZOHO_TENANT:
        return False  # Zoho sync is SMW-only
    try:
        # Find or sync the customer first
        customer = None
        if inv.get("customer_id"):
            customer = await db.customers.find_one({"id": inv["customer_id"], "owner_id": owner_id})
        if not customer:
            # Create a lightweight customer doc just-in-time so Zoho has a contact
            customer = {
                "id": f"adhoc-{invoice_id}",
                "owner_id": owner_id,
                "name": inv.get("customer_name") or "Unknown",
                "email": inv.get("customer_email") or "",
                "phone": inv.get("customer_phone") or "",
                "kind": "residential",
                "billing_address": {},
            }
        zoho_contact_id = await _ensure_customer_synced(db, owner_id, customer)
        hst_tax_id = await _get_or_fetch_hst_tax_id(db, owner_id)
        # Belt-and-braces for Zoho CA: ensure the existing contact has the HST
        # tax_id attached. Contacts created before this fix was shipped have
        # `tax_id: ""` and cause error 110818 even when the invoice line item
        # already references `tax_id`. One PUT per invoice sync is cheap.
        if hst_tax_id and customer.get("id") and not str(customer.get("id", "")).startswith("adhoc-"):
            try:
                tmp_client = ZohoClient(db, owner_id)
                await tmp_client.request(
                    "PUT",
                    f"/contacts/{zoho_contact_id}",
                    json=build_contact_payload(customer, hst_tax_id=hst_tax_id),
                )
            except HTTPException as e:
                # 404 "Contact not accessible / deleted" — our zoho_contact_id
                # is stale (the contact was removed from Zoho). Wipe the
                # stale id and re-create the contact fresh.
                if _is_zoho_contact_missing(e):
                    await db.customers.update_one(
                        {"id": customer["id"]},
                        {"$unset": {"zoho_contact_id": ""}},
                    )
                    customer = {**customer, "zoho_contact_id": None}
                    zoho_contact_id = await _ensure_customer_synced(db, owner_id, customer)
                else:
                    logging.warning(f"Could not patch Zoho contact tax_id: {e.detail}")
            except Exception as e:  # noqa: BLE001
                logging.warning(f"Could not patch Zoho contact tax_id: {e}")
        client = ZohoClient(db, owner_id)
        payload = build_invoice_payload(inv, zoho_contact_id=zoho_contact_id, hst_tax_id=hst_tax_id)
        # `ignore_auto_number_generation=true` tells Zoho to accept the
        # `invoice_number` we send even if the org is on auto-generate mode,
        # so the SMW-YYYY-#### id sticks end-to-end.
        params = {"ignore_auto_number_generation": "true"}
        if inv.get("zoho_invoice_id"):
            # Zoho locks sent/paid/overdue invoices from content edits (error
            # 110701 "Please enter the reason for updating a sent invoice.").
            # When our local status has already moved past draft, trust that
            # the line items are correct and only run the status transition.
            local_status = (inv.get("status") or "draft").lower()
            if local_status == "draft":
                await client.request(
                    "PUT",
                    f"/invoices/{inv['zoho_invoice_id']}",
                    json=payload,
                    params=params,
                )
            op = "update"
        else:
            resp = await client.request("POST", "/invoices", json=payload, params=params)
            # Zoho's shape can be `{"invoice": {...}}` or occasionally flatter on
            # certain endpoints — try both so we never silently drop the id.
            invoice_obj = resp.get("invoice") if isinstance(resp.get("invoice"), dict) else resp
            zid = (invoice_obj or {}).get("invoice_id") or (invoice_obj or {}).get("id") or ""
            if not zid:
                # 2xx without an invoice_id is an integration-level failure — raise
                # so the chip flips red instead of staying grey (and the backfill
                # counter increments `failed` instead of `done`).
                raise HTTPException(status_code=502, detail=f"Zoho create returned no invoice_id (shape: {list(resp.keys())})")
            await db.invoices.update_one({"id": invoice_id}, {"$set": {"zoho_invoice_id": zid}})
            op = "create"
        # Stamp success markers on the invoice so the dashboard chip can render
        # a green ✓ without cross-collection lookups. Clears any prior error.
        await db.invoices.update_one(
            {"id": invoice_id},
            {"$set": {"zoho_last_sync_at": _now().isoformat()},
             "$unset": {"zoho_sync_error": ""}},
        )
        # Push the invoice status (draft / sent / overdue / paid / void) to Zoho
        # so the two systems stay in lock-step after every edit.
        await _sync_invoice_status(db, owner_id, invoice_id)
        await _log(db, owner_id=owner_id, entity_type="invoice", entity_id=invoice_id,
                   operation=op, status="success")
        return True
    except HTTPException as e:
        await db.invoices.update_one(
            {"id": invoice_id},
            {"$set": {"zoho_sync_error": str(e.detail)[:300],
                      "zoho_last_sync_at": _now().isoformat()}},
        )
        await _log(db, owner_id=owner_id, entity_type="invoice", entity_id=invoice_id,
                   operation="upsert", status="failed", error=str(e.detail))
        return False
    except Exception as e:  # noqa: BLE001
        await db.invoices.update_one(
            {"id": invoice_id},
            {"$set": {"zoho_sync_error": f"{type(e).__name__}: {e}"[:300],
                      "zoho_last_sync_at": _now().isoformat()}},
        )
        await _log(db, owner_id=owner_id, entity_type="invoice", entity_id=invoice_id,
                   operation="upsert", status="failed", error=f"{type(e).__name__}: {e}")
        return False


async def _sync_invoice_status(db, owner_id: str, invoice_id: str) -> None:
    """Transition the Zoho invoice into the state that matches our local status.

    Map:
      - ``draft``                    → leave as draft (no API call)
      - ``sent``/``unpaid``/``overdue`` → POST /invoices/{id}/status/sent
      - ``paid``                     → mark sent (if still draft) + record a full
                                       payment via sync_payment
      - ``void``                     → POST /invoices/{id}/status/void

    Every call is best-effort: a transition failure is logged and swallowed so
    it never masks the primary invoice upsert success.
    """
    inv = await db.invoices.find_one(
        {"id": invoice_id, "owner_id": owner_id},
        {"_id": 0, "zoho_invoice_id": 1, "status": 1, "zoho_last_status_pushed": 1},
    )
    if not inv or not inv.get("zoho_invoice_id"):
        return
    status = (inv.get("status") or "draft").lower()
    client = ZohoClient(db, owner_id)
    try:
        # Zoho auto-flags invoices as overdue based on the due date — we still
        # transition "overdue" to "sent" so Zoho picks up the state and recomputes.
        if status in ("sent", "unpaid", "overdue", "paid"):
            await client.request("POST", f"/invoices/{inv['zoho_invoice_id']}/status/sent")
        elif status == "void":
            await client.request("POST", f"/invoices/{inv['zoho_invoice_id']}/status/void")
        # else draft → do nothing, Zoho keeps it as draft
    except Exception as e:  # noqa: BLE001
        # Zoho returns 400 if the invoice is already in the requested state —
        # that's fine, log at debug level and move on.
        msg = str(e)
        if "already" not in msg.lower():
            logging.warning(f"Zoho status transition failed for {invoice_id}: {e}")

    # Record what we pushed regardless of whether Zoho "already in state" fired,
    # so the next sync for a different state can transition correctly.
    await db.invoices.update_one(
        {"id": invoice_id},
        {"$set": {"zoho_last_status_pushed": status,
                  "zoho_last_status_pushed_at": _now().isoformat()}},
    )

    # If we just marked paid locally, record the payment in Zoho too so the
    # Zoho invoice balance goes to zero. Guard against double-recording on
    # rapid paid → unpaid → paid flips by comparing against the last pushed stamp.
    if status == "paid":
        prev_stamp = (inv.get("zoho_last_status_pushed") or "")
        if prev_stamp != "paid":
            await sync_payment(db, owner_id, invoice_id)


async def sync_payment(db, owner_id: str, invoice_id: str) -> None:
    """When an invoice is marked paid here, create a `customerpayments` record in
    Zoho applied against the corresponding invoice."""
    if not await _get_conn(db, owner_id):
        return
    inv = await db.invoices.find_one({"id": invoice_id, "owner_id": owner_id})
    if not inv:
        return
    if not inv.get("zoho_invoice_id"):
        # Push the invoice first, then come back for the payment.
        await sync_invoice(db, owner_id, invoice_id)
        inv = await db.invoices.find_one({"id": invoice_id, "owner_id": owner_id}) or inv
    if not inv.get("zoho_invoice_id"):
        await _log(db, owner_id=owner_id, entity_type="payment", entity_id=invoice_id,
                   operation="mark_paid", status="skipped",
                   error="Invoice has no zoho_invoice_id after sync attempt")
        return
    customer = None
    if inv.get("customer_id"):
        customer = await db.customers.find_one({"id": inv["customer_id"]})
    contact_id = (customer or {}).get("zoho_contact_id")
    if not contact_id:
        await _log(db, owner_id=owner_id, entity_type="payment", entity_id=invoice_id,
                   operation="mark_paid", status="skipped", error="No Zoho contact id")
        return
    amount = float(inv.get("amount") or 0)
    date = (inv.get("paid_at") or inv.get("created_at") or _now().isoformat())[:10]
    payload = {
        "customer_id": contact_id,
        "payment_mode": "stripe" if inv.get("stripe_session_id") else "cash",
        "amount": amount,
        "date": date,
        "invoices": [{"invoice_id": inv["zoho_invoice_id"], "amount_applied": amount}],
    }
    try:
        client = ZohoClient(db, owner_id)
        await client.request("POST", "/customerpayments", json=payload)
        await _log(db, owner_id=owner_id, entity_type="payment", entity_id=invoice_id,
                   operation="mark_paid", status="success")
    except HTTPException as e:
        await _log(db, owner_id=owner_id, entity_type="payment", entity_id=invoice_id,
                   operation="mark_paid", status="failed", error=str(e.detail))
    except Exception as e:  # noqa: BLE001
        await _log(db, owner_id=owner_id, entity_type="payment", entity_id=invoice_id,
                   operation="mark_paid", status="failed", error=f"{type(e).__name__}: {e}")


# Helpers used by server.py to schedule from inside request handlers.
def schedule_customer_sync(background: BackgroundTasks, db, owner_id: str, customer_id: str) -> None:
    if not ZOHO_CLIENT_ID:
        return
    background.add_task(sync_customer, db, owner_id, customer_id)


def schedule_invoice_sync(background: BackgroundTasks, db, owner_id: str, invoice_id: str) -> None:
    if not ZOHO_CLIENT_ID:
        return
    background.add_task(sync_invoice, db, owner_id, invoice_id)


def schedule_payment_sync(background: BackgroundTasks, db, owner_id: str, invoice_id: str) -> None:
    if not ZOHO_CLIENT_ID:
        return
    background.add_task(sync_payment, db, owner_id, invoice_id)


# ----------------------------- routes -------------------------------------
def register_routes(api, get_current_user, db):  # noqa: ANN001
    router = APIRouter(prefix="/zoho", tags=["zoho"])

    @router.get("/status")
    async def status(user: dict = Depends(get_current_user)):
        conn = await _get_conn(db, user["id"])
        if not conn:
            return {"connected": False, "region": ZOHO_REGION}
        last = await db.zoho_sync_log.find_one(
            {"owner_id": user["id"]}, sort=[("attempted_at", -1)], projection={"_id": 0}
        )
        # Counts of success/failed in last 24h
        cutoff = (_now() - timedelta(hours=24)).isoformat()
        success = await db.zoho_sync_log.count_documents({"owner_id": user["id"], "status": "success", "attempted_at": {"$gte": cutoff}})
        failed = await db.zoho_sync_log.count_documents({"owner_id": user["id"], "status": "failed", "attempted_at": {"$gte": cutoff}})
        return {
            "connected": True,
            "organization_id": conn.get("organization_id"),
            "region": conn.get("region") or ZOHO_REGION,
            "expires_at": conn.get("expires_at"),
            "connected_at": conn.get("created_at"),
            "last_sync": last,
            "last_24h": {"success": success, "failed": failed},
        }

    @router.get("/logs")
    async def logs(user: dict = Depends(get_current_user), limit: int = 50):
        cur = db.zoho_sync_log.find({"owner_id": user["id"]}).sort("attempted_at", -1).limit(min(limit, 200))
        return [{**d, "_id": None} for d in await cur.to_list(length=200) if (d.pop("_id", None) or True)]

    @router.get("/oauth/start")
    async def oauth_start(response: Response, user: dict = Depends(get_current_user)):
        if not ZOHO_CLIENT_ID or not ZOHO_REDIRECT_URI:
            raise HTTPException(status_code=400, detail="Zoho is not configured on this server (missing ZOHO_CLIENT_ID).")
        state = secrets.token_urlsafe(24)
        # Persist state on user (single-owner — store on the user doc)
        await db.users.update_one({"id": user["id"]}, {"$set": {"zoho_oauth_state": state}})
        params = {
            "response_type": "code",
            "client_id": ZOHO_CLIENT_ID,
            "scope": ZOHO_SCOPES,
            "redirect_uri": ZOHO_REDIRECT_URI,
            "access_type": "offline",
            "prompt": "consent",
            "state": state,
        }
        return {"auth_url": f"{ZOHO_ACCOUNTS_BASE}/oauth/v2/auth?{urlencode(params)}"}

    @router.get("/oauth/callback")
    async def oauth_callback(request: Request, code: Optional[str] = None,
                             state: Optional[str] = None, error: Optional[str] = None):
        # Zoho hits this URL via browser redirect — we can't auth via session here
        # (browser cookie auth is gated by /api/auth/me), so we trust the `state`
        # token we stamped on the user. Look up the user by that state.
        front = (os.environ.get("FRONTEND_URL") or "/").rstrip("/")
        if error:
            return RedirectResponse(f"{front}/dashboard/settings?zoho_error={error}")
        if not (code and state):
            return RedirectResponse(f"{front}/dashboard/settings?zoho_error=missing_code_or_state")
        user = await db.users.find_one({"zoho_oauth_state": state})
        if not user:
            return RedirectResponse(f"{front}/dashboard/settings?zoho_error=invalid_state")

        data = {
            "grant_type": "authorization_code",
            "client_id": ZOHO_CLIENT_ID,
            "client_secret": ZOHO_CLIENT_SECRET,
            "redirect_uri": ZOHO_REDIRECT_URI,
            "code": code,
        }
        async with httpx.AsyncClient(timeout=30.0) as c:
            r = await c.post(f"{ZOHO_ACCOUNTS_BASE}/oauth/v2/token", data=data)
        if r.status_code != 200:
            return RedirectResponse(f"{front}/dashboard/settings?zoho_error=token_exchange_failed")
        td = r.json()
        if "access_token" not in td:
            err = (td.get("error") or "no_token")[:80]
            return RedirectResponse(f"{front}/dashboard/settings?zoho_error={err}")
        access_token = td["access_token"]
        refresh_token = td.get("refresh_token")
        expires_at = (_now() + timedelta(seconds=int(td.get("expires_in") or 3600))).isoformat()

        # Fetch the user's organizations (need org_id for every subsequent call)
        async with httpx.AsyncClient(timeout=30.0) as c:
            org_resp = await c.get(
                f"{_books_base(ZOHO_REGION)}/organizations",
                headers={"Authorization": f"Zoho-oauthtoken {access_token}"},
            )
        org_id = ""
        org_name = ""
        if org_resp.status_code == 200:
            orgs = (org_resp.json() or {}).get("organizations") or []
            if orgs:
                org_id = orgs[0].get("organization_id", "")
                org_name = orgs[0].get("name", "")
        if not org_id:
            return RedirectResponse(f"{front}/dashboard/settings?zoho_error=no_organization")

        await db.zoho_connections.update_one(
            {"owner_id": user["id"]},
            {
                "$set": {
                    "owner_id": user["id"],
                    "access_token": access_token,
                    "refresh_token": refresh_token,
                    "expires_at": expires_at,
                    "organization_id": org_id,
                    "organization_name": org_name,
                    "region": ZOHO_REGION,
                    "updated_at": _now().isoformat(),
                },
                "$setOnInsert": {"created_at": _now().isoformat()},
            },
            upsert=True,
        )
        await db.users.update_one({"id": user["id"]}, {"$unset": {"zoho_oauth_state": ""}})
        return RedirectResponse(f"{front}/dashboard/settings?zoho_connected=1")

    @router.post("/disconnect")
    async def disconnect(user: dict = Depends(get_current_user)):
        await db.zoho_connections.delete_one({"owner_id": user["id"]})
        return {"ok": True}

    @router.post("/test-sync")
    async def test_sync(user: dict = Depends(get_current_user)):
        """Push one recent customer to Zoho as a connection smoke-test."""
        c = await db.customers.find_one({"owner_id": user["id"]})
        if not c:
            raise HTTPException(status_code=400, detail="No customers to test with.")
        await sync_customer(db, user["id"], c["id"])
        latest = await db.zoho_sync_log.find_one(
            {"owner_id": user["id"], "entity_id": c["id"]},
            sort=[("attempted_at", -1)],
            projection={"_id": 0},
        )
        return {"ok": True, "log": latest}

    @router.post("/sync/invoice/{invoice_id}")
    async def retry_invoice_sync(invoice_id: str, user: dict = Depends(get_current_user)):
        """Retry a Zoho Books invoice push on demand — used by the red "sync failed"
        chip on the Invoices page. Returns the latest log entry so the UI can flip
        the chip green on success or show the new error on failure."""
        inv = await db.invoices.find_one({"id": invoice_id, "owner_id": user["id"]})
        if not inv:
            raise HTTPException(status_code=404, detail="Invoice not found")
        ok = await sync_invoice(db, user["id"], invoice_id)
        latest = await db.zoho_sync_log.find_one(
            {"owner_id": user["id"], "entity_id": invoice_id},
            sort=[("attempted_at", -1)],
            projection={"_id": 0},
        )
        return {"ok": ok, "log": latest}

    @router.post("/retry-all-failed")
    async def retry_all_failed(user: dict = Depends(get_current_user)):
        """One-time admin sweep: re-push every invoice that currently carries a
        `zoho_sync_error`. Safe to re-run — ``sync_invoice`` is idempotent
        (PUT when ``zoho_invoice_id`` exists, POST when it doesn't)."""
        failed = await db.invoices.find(
            {
                "owner_id": user["id"],
                "zoho_sync_error": {"$exists": True, "$ne": ""},
                # Zoho sync is SMW-only; never sweep Scoop It invoices into the
                # SMW Zoho org even if they got an error chip in the past.
                "tenant_id": ZOHO_TENANT,
            },
            {"_id": 0, "id": 1, "invoice_no": 1},
        ).to_list(5000)
        ok_count = 0
        fail_count = 0
        still_failing: List[dict] = []
        for inv in failed:
            try:
                ok = await sync_invoice(db, user["id"], inv["id"])
            except Exception:  # noqa: BLE001
                ok = False
            if ok:
                ok_count += 1
            else:
                fail_count += 1
                fresh = await db.invoices.find_one({"id": inv["id"]}, {"_id": 0, "zoho_sync_error": 1})
                still_failing.append({
                    "invoice_no": inv.get("invoice_no") or inv["id"][:8],
                    "error": ((fresh or {}).get("zoho_sync_error") or "")[:200],
                })
        return {
            "ok": True,
            "attempted": len(failed),
            "succeeded": ok_count,
            "still_failing": fail_count,
            "errors": still_failing[:20],  # cap for response size
        }

    @router.get("/backfill/status")
    async def backfill_status(user: dict = Depends(get_current_user)):
        """Return the current backfill job state (or the last completed run)."""
        doc = await db.zoho_backfill_jobs.find_one(
            {"owner_id": user["id"]}, projection={"_id": 0}
        )
        return doc or {"state": "idle"}

    @router.post("/backfill")
    async def backfill(user: dict = Depends(get_current_user)):
        """Kick off a background push of every existing customer + invoice to Zoho.

        Runs as a fire-and-forget asyncio task so large accounts don't time out
        the HTTP request. Progress is written to `zoho_backfill_jobs` and the
        frontend polls `/zoho/backfill/status` for updates. Only one active job
        per owner at a time.
        """
        conn = await _get_conn(db, user["id"])
        if not conn:
            raise HTTPException(status_code=400, detail="Zoho is not connected.")

        existing = await db.zoho_backfill_jobs.find_one(
            {"owner_id": user["id"], "state": "running"}
        )
        if existing:
            raise HTTPException(status_code=409, detail="A backfill is already running.")

        # Prime the job record so the UI immediately shows "starting". Zoho
        # sync is SMW-only so we scope the backfill to the SMW tenant.
        customer_ids = await db.customers.find(
            {"owner_id": user["id"], "tenant_id": ZOHO_TENANT}, {"_id": 0, "id": 1}
        ).to_list(length=100000)
        invoice_ids = await db.invoices.find(
            {"owner_id": user["id"], "tenant_id": ZOHO_TENANT}, {"_id": 0, "id": 1}
        ).to_list(length=100000)
        total = len(customer_ids) + len(invoice_ids)

        await db.zoho_backfill_jobs.update_one(
            {"owner_id": user["id"]},
            {
                "$set": {
                    "owner_id": user["id"],
                    "state": "running",
                    "started_at": _now().isoformat(),
                    "finished_at": None,
                    "total": total,
                    "customers_total": len(customer_ids),
                    "invoices_total": len(invoice_ids),
                    "customers_done": 0,
                    "invoices_done": 0,
                    "customers_failed": 0,
                    "invoices_failed": 0,
                    "last_error": None,
                }
            },
            upsert=True,
        )

        async def _run() -> None:
            c_done = c_fail = i_done = i_fail = 0
            last_err: Optional[str] = None

            async def _cancelled() -> bool:
                doc = await db.zoho_backfill_jobs.find_one(
                    {"owner_id": user["id"]}, {"state": 1}
                )
                return bool(doc and doc.get("state") == "cancelling")

            try:
                # Customers first so invoices can find their Zoho contact.
                for row in customer_ids:
                    if await _cancelled():
                        break
                    try:
                        ok = await sync_customer(db, user["id"], row["id"])
                        if ok:
                            c_done += 1
                        else:
                            c_fail += 1
                            snap = await db.zoho_sync_log.find_one(
                                {"owner_id": user["id"], "entity_id": row["id"], "status": "failed"},
                                sort=[("attempted_at", -1)], projection={"error": 1},
                            )
                            if snap and snap.get("error"):
                                last_err = snap["error"][:300]
                    except Exception as e:
                        c_fail += 1
                        last_err = str(e)[:300]
                    if (c_done + c_fail) % 10 == 0:
                        await db.zoho_backfill_jobs.update_one(
                            {"owner_id": user["id"]},
                            {"$set": {"customers_done": c_done, "customers_failed": c_fail, "last_error": last_err}},
                        )
                await db.zoho_backfill_jobs.update_one(
                    {"owner_id": user["id"]},
                    {"$set": {"customers_done": c_done, "customers_failed": c_fail}},
                )
                if await _cancelled():
                    await db.zoho_backfill_jobs.update_one(
                        {"owner_id": user["id"]},
                        {"$set": {"state": "cancelled", "finished_at": _now().isoformat(), "last_error": last_err}},
                    )
                    return
                # Invoices next.
                for row in invoice_ids:
                    if await _cancelled():
                        break
                    try:
                        ok = await sync_invoice(db, user["id"], row["id"])
                        if ok:
                            i_done += 1
                        else:
                            i_fail += 1
                            snap = await db.invoices.find_one(
                                {"id": row["id"]}, {"zoho_sync_error": 1},
                            )
                            if snap and snap.get("zoho_sync_error"):
                                last_err = snap["zoho_sync_error"][:300]
                    except Exception as e:
                        i_fail += 1
                        last_err = str(e)[:300]
                    if (i_done + i_fail) % 10 == 0:
                        await db.zoho_backfill_jobs.update_one(
                            {"owner_id": user["id"]},
                            {"$set": {"invoices_done": i_done, "invoices_failed": i_fail, "last_error": last_err}},
                        )
                final_state = "cancelled" if await _cancelled() else "done"
                await db.zoho_backfill_jobs.update_one(
                    {"owner_id": user["id"]},
                    {
                        "$set": {
                            "state": final_state,
                            "finished_at": _now().isoformat(),
                            "invoices_done": i_done,
                            "invoices_failed": i_fail,
                            "last_error": last_err,
                        }
                    },
                )
            except Exception as e:
                await db.zoho_backfill_jobs.update_one(
                    {"owner_id": user["id"]},
                    {
                        "$set": {
                            "state": "error",
                            "finished_at": _now().isoformat(),
                            "last_error": str(e)[:300],
                        }
                    },
                )

        asyncio.create_task(_run())
        return {"ok": True, "queued": total}

    @router.post("/backfill/cancel")
    async def backfill_cancel(user: dict = Depends(get_current_user)):
        """Signal an in-flight backfill to stop at the next iteration."""
        await db.zoho_backfill_jobs.update_one(
            {"owner_id": user["id"], "state": "running"},
            {"$set": {"state": "cancelling"}},
        )
        return {"ok": True}

    api.include_router(router)
