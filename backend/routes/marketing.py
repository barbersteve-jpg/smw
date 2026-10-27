"""Marketing campaigns — email broadcasts to filtered customer segments.

SMW-only (the user explicitly scoped this feature to SMW). Each campaign is
stored in the `campaigns` collection with its subject, body HTML, audience
filter, and run stats. Sending is dispatched in a BackgroundTask so the UI
returns immediately; per-recipient failures are tallied on the campaign doc.

Unsubscribes flip `email_opt_out=True` on the customer record and are honored
on every subsequent send — the unsubscribe URL is HMAC-signed with
`UNSUBSCRIBE_SECRET` (fallback `JWT_SECRET`) so links can't be forged.

Collections used
----------------
- `campaigns` — the campaign documents (schema: see `CampaignIn` + the extra
  server-set fields `recipient_count`, `sent_count`, `failed_count`, `status`,
  `sent_at`, `created_at`, `created_by`).
- `customers` — read-only here except for setting `email_opt_out` on unsubscribe.
"""
from __future__ import annotations

import hmac
import hashlib
import logging
import os
import re
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request
from fastapi.responses import HTMLResponse
from pydantic import BaseModel

from core.state import db
from core.security import get_current_user, require_admin
from core.email_branding import _send_customer_email
from tenant import DEFAULT_TENANT_ID


router = APIRouter(prefix="/marketing", tags=["marketing"])

# Public (unauth) route lives at the bare /unsubscribe path — mounted via a
# separate router so the auth dep from this one doesn't apply.
public_router = APIRouter(tags=["marketing"])

SMW_TENANT = "smw"


# ----------------------------- Models -----------------------------
class AudienceFilter(BaseModel):
    kinds: List[str] = []                 # subset of ["residential", "commercial", "fleet"]
    exclude_outstanding: bool = False     # drop customers with any unpaid invoice
    tags: List[str] = []                  # match ANY of these tags


class CampaignIn(BaseModel):
    name: str                             # internal label ("Fall Clean Up 2026")
    subject: str
    preview_text: Optional[str] = ""      # inbox preview snippet
    body_html: str                        # the marketing content (sanitized on render)
    audience: AudienceFilter = AudienceFilter()


class TestSendIn(BaseModel):
    to: str


# --------------------------- Helpers ---------------------------
def _unsub_secret() -> str:
    return os.environ.get("UNSUBSCRIBE_SECRET") or os.environ.get("JWT_SECRET") or "unsub-dev-secret"


def _sign_unsub(customer_id: str) -> str:
    sig = hmac.new(_unsub_secret().encode(), customer_id.encode(), hashlib.sha256).hexdigest()
    return sig[:24]


def _verify_unsub(customer_id: str, token: str) -> bool:
    if not token or len(token) != 24:
        return False
    return hmac.compare_digest(_sign_unsub(customer_id), token)


def _unsub_url(customer_id: str) -> str:
    base = (os.environ.get("FRONTEND_URL") or "").rstrip("/")
    return f"{base}/api/unsubscribe?cid={customer_id}&token={_sign_unsub(customer_id)}"


def _wrap_marketing_html(*, body_html: str, preview_text: str, customer: dict) -> str:
    """Wrap the owner-authored body in a branded shell with a CASL-compliant
    unsubscribe footer and inbox preview text (hidden preheader)."""
    unsub = _unsub_url(customer.get("id", ""))
    preview = (preview_text or "").strip()
    preheader = (
        f'<div style="display:none;max-height:0;overflow:hidden;mso-hide:all">{preview}</div>'
        if preview else ""
    )
    return f"""
    <div style="font-family:-apple-system,Segoe UI,Arial,sans-serif;color:#0A192F;background:#F5F7FA;padding:24px">
      {preheader}
      <div style="max-width:600px;margin:0 auto;background:#FFFFFF;border-radius:12px;overflow:hidden;border:1px solid #E5E7EB">
        <div style="background:#0A192F;padding:22px 28px;text-align:center">
          <img src="https://customer-assets.emergentagent.com/job_service-dispatch-50/artifacts/8uvslvfw_SMW%20trunk%20sm-Photoroom.png" alt="Simcoe Mobile Wash" width="110" height="110" style="display:inline-block;border-radius:12px">
        </div>
        <div style="padding:28px">
          {body_html}
        </div>
        <div style="padding:18px 28px;background:#F9FAFB;color:#9CA3AF;font-size:11px;line-height:1.6;text-align:center">
          You're receiving this because you're a Simcoe Mobile Wash customer.<br>
          Simcoe Mobile Wash · Barrie, ON · <a href="tel:+17054316653" style="color:#9CA3AF">705-431-6653</a><br>
          <a href="{unsub}" style="color:#9CA3AF;text-decoration:underline">Unsubscribe</a> from marketing emails.
        </div>
      </div>
    </div>
    """


async def _resolve_recipients(audience: AudienceFilter) -> List[dict]:
    """Return the list of SMW customers matching the audience filters."""
    q: Dict[str, Any] = {
        "tenant_id": SMW_TENANT,
        "email": {"$exists": True, "$nin": [None, ""]},
        "email_opt_out": {"$ne": True},
    }
    if audience.kinds:
        q["kind"] = {"$in": audience.kinds}
    if audience.tags:
        q["tags"] = {"$in": audience.tags}
    customers = await db.customers.find(q, {"_id": 0}).to_list(5000)

    if audience.exclude_outstanding and customers:
        # Pull customer_ids with any invoice NOT in {paid, void}. One roundtrip.
        ids_with_balance = set(await db.invoices.distinct("customer_id", {
            "tenant_id": SMW_TENANT,
            "status": {"$nin": ["paid", "void", "draft"]},
        }))
        customers = [c for c in customers if c.get("id") not in ids_with_balance]

    # Dedupe by email (lowercase) — one customer per unique address.
    seen = set()
    unique = []
    for c in customers:
        em = (c.get("email") or "").strip().lower()
        if not em or em in seen:
            continue
        seen.add(em)
        unique.append(c)
    return unique


def _require_smw(user: dict) -> None:
    tid = user.get("active_tenant_id") or DEFAULT_TENANT_ID
    if tid != SMW_TENANT:
        raise HTTPException(status_code=403, detail="Marketing campaigns are SMW-only — switch to the SMW workspace")


async def _get_campaign(cid: str, user: dict) -> dict:
    doc = await db.campaigns.find_one({"id": cid, "owner_id": user["id"]}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Campaign not found")
    return doc


# --------------------------- Endpoints ---------------------------
@router.get("/customer-tags")
async def list_customer_tags(user: dict = Depends(require_admin)):
    """Return the distinct non-empty tag values across SMW customers — used
    by the audience filter UI."""
    _require_smw(user)
    tags = await db.customers.distinct("tags", {"tenant_id": SMW_TENANT})
    out = sorted({str(t).strip() for t in (tags or []) if str(t or "").strip()})
    return {"tags": out}


@router.get("/campaigns")
async def list_campaigns(user: dict = Depends(require_admin)):
    _require_smw(user)
    rows = await db.campaigns.find(
        {"owner_id": user["id"], "tenant_id": SMW_TENANT},
        {"_id": 0},
    ).sort("created_at", -1).to_list(500)
    return rows


@router.post("/campaigns")
async def create_campaign(body: CampaignIn, user: dict = Depends(require_admin)):
    _require_smw(user)
    doc = {
        "id": str(uuid.uuid4()),
        "owner_id": user["id"],
        "tenant_id": SMW_TENANT,
        "name": body.name.strip() or "Untitled campaign",
        "subject": body.subject.strip(),
        "preview_text": (body.preview_text or "").strip(),
        "body_html": body.body_html,
        "audience": body.audience.model_dump(),
        "status": "draft",
        "recipient_count": 0,
        "sent_count": 0,
        "failed_count": 0,
        "created_by": user.get("email") or user.get("id"),
        "created_at": datetime.now(timezone.utc).isoformat(),
        "sent_at": None,
    }
    await db.campaigns.insert_one(doc)
    doc.pop("_id", None)
    return doc


@router.get("/campaigns/{cid}")
async def get_campaign(cid: str, user: dict = Depends(require_admin)):
    _require_smw(user)
    return await _get_campaign(cid, user)


@router.put("/campaigns/{cid}")
async def update_campaign(cid: str, body: CampaignIn, user: dict = Depends(require_admin)):
    _require_smw(user)
    existing = await _get_campaign(cid, user)
    if existing.get("status") not in (None, "draft"):
        raise HTTPException(status_code=400, detail="Only draft campaigns can be edited")
    upd = {
        "name": body.name.strip() or existing.get("name") or "Untitled",
        "subject": body.subject.strip(),
        "preview_text": (body.preview_text or "").strip(),
        "body_html": body.body_html,
        "audience": body.audience.model_dump(),
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.campaigns.update_one({"id": cid}, {"$set": upd})
    return await _get_campaign(cid, user)


@router.delete("/campaigns/{cid}")
async def delete_campaign(cid: str, user: dict = Depends(require_admin)):
    _require_smw(user)
    existing = await _get_campaign(cid, user)
    if existing.get("status") == "sending":
        raise HTTPException(status_code=400, detail="Campaign is still sending — try again when it finishes")
    await db.campaigns.delete_one({"id": cid, "owner_id": user["id"]})
    return {"ok": True}


@router.post("/campaigns/{cid}/audience/preview")
async def audience_preview(cid: str, user: dict = Depends(require_admin)):
    """Return the live recipient count + the first 10 for the owner to sanity-check."""
    _require_smw(user)
    c = await _get_campaign(cid, user)
    af = AudienceFilter(**(c.get("audience") or {}))
    recipients = await _resolve_recipients(af)
    sample = [
        {"id": r.get("id"), "name": r.get("name") or r.get("business_name"), "email": r.get("email")}
        for r in recipients[:10]
    ]
    return {"count": len(recipients), "sample": sample}


@router.post("/campaigns/{cid}/test-send")
async def test_send(cid: str, body: TestSendIn, user: dict = Depends(require_admin)):
    _require_smw(user)
    c = await _get_campaign(cid, user)
    to = (body.to or "").strip()
    if not to or "@" not in to:
        raise HTTPException(status_code=400, detail="Enter a valid test email address")
    # Wrap with a dummy customer so the unsubscribe link renders a valid-looking URL
    dummy = {"id": "preview", "email": to}
    html = _wrap_marketing_html(body_html=c["body_html"], preview_text=c.get("preview_text", ""), customer=dummy)
    subj = f"[TEST] {c['subject']}"
    res = await _send_customer_email(to, subj, html)
    return {"ok": bool(res and res.get("ok")), "detail": res}


async def _run_campaign(campaign_id: str, owner_id: str) -> None:
    """Background worker that iterates the audience and sends each email. Best-effort
    per-recipient — one failure never aborts the batch. Final counts are stamped
    on the campaign doc."""
    doc = await db.campaigns.find_one({"id": campaign_id, "owner_id": owner_id})
    if not doc:
        return
    af = AudienceFilter(**(doc.get("audience") or {}))
    recipients = await _resolve_recipients(af)
    await db.campaigns.update_one(
        {"id": campaign_id},
        {"$set": {
            "status": "sending",
            "recipient_count": len(recipients),
            "sent_count": 0,
            "failed_count": 0,
            "started_at": datetime.now(timezone.utc).isoformat(),
        }},
    )
    sent = 0
    failed = 0
    for r in recipients:
        try:
            html = _wrap_marketing_html(
                body_html=doc["body_html"],
                preview_text=doc.get("preview_text", ""),
                customer=r,
            )
            res = await _send_customer_email(r["email"], doc["subject"], html)
            if res and res.get("ok"):
                sent += 1
            else:
                failed += 1
        except Exception as e:
            logging.warning(f"Campaign {campaign_id} send failed for {r.get('email')}: {e}")
            failed += 1
        if (sent + failed) % 25 == 0:
            # Periodic progress update so the UI shows motion on long batches.
            await db.campaigns.update_one(
                {"id": campaign_id},
                {"$set": {"sent_count": sent, "failed_count": failed}},
            )
    await db.campaigns.update_one(
        {"id": campaign_id},
        {"$set": {
            "status": "sent",
            "sent_count": sent,
            "failed_count": failed,
            "sent_at": datetime.now(timezone.utc).isoformat(),
        }},
    )


@router.post("/campaigns/{cid}/send")
async def send_campaign(cid: str, background: BackgroundTasks, user: dict = Depends(require_admin)):
    _require_smw(user)
    c = await _get_campaign(cid, user)
    if c.get("status") == "sending":
        raise HTTPException(status_code=400, detail="Campaign is already sending")
    if c.get("status") == "sent":
        raise HTTPException(status_code=400, detail="Campaign has already been sent — duplicate the campaign to send again")
    af = AudienceFilter(**(c.get("audience") or {}))
    preview_recipients = await _resolve_recipients(af)
    if not preview_recipients:
        raise HTTPException(status_code=400, detail="No matching recipients — loosen the audience filters and try again")
    # Enqueue the batch and return instantly.
    background.add_task(_run_campaign, cid, user["id"])
    return {"ok": True, "recipient_count": len(preview_recipients), "status": "sending"}


# -------------------------- Public unsubscribe --------------------------
_UNSUB_HTML = """
<!doctype html>
<html><head><meta charset="utf-8"><title>Unsubscribed</title>
<style>body{font-family:-apple-system,Segoe UI,Arial,sans-serif;background:#F5F7FA;color:#0A192F;margin:0;padding:48px 20px;text-align:center}
.card{max-width:460px;margin:0 auto;background:#fff;border-radius:12px;padding:36px;border:1px solid #E5E7EB}
h1{margin:0 0 8px;font-size:22px}p{color:#4B5563;line-height:1.55;margin:0 0 6px}
.sub{color:#9CA3AF;font-size:12px;margin-top:18px}</style></head>
<body><div class="card">
<h1>__TITLE__</h1><p>__MESSAGE__</p>
<p class="sub">Simcoe Mobile Wash · 705-431-6653</p>
</div></body></html>
"""


def _unsub_page(title: str, message: str) -> str:
    return _UNSUB_HTML.replace("__TITLE__", title).replace("__MESSAGE__", message)


@public_router.get("/unsubscribe")
async def unsubscribe(cid: str = Query(...), token: str = Query(...)):
    if not _verify_unsub(cid, token):
        return HTMLResponse(_unsub_page(
            "Link expired",
            "This unsubscribe link is invalid or has expired. Reply to any of our emails and we'll remove you by hand.",
        ))
    cust = await db.customers.find_one({"id": cid}, {"_id": 0, "email": 1, "name": 1, "email_opt_out": 1})
    if not cust:
        return HTMLResponse(_unsub_page(
            "Already removed",
            "We couldn't find that address on our list — you're all set.",
        ))
    await db.customers.update_one(
        {"id": cid},
        {"$set": {"email_opt_out": True, "email_opt_out_at": datetime.now(timezone.utc).isoformat()}},
    )
    first = (cust.get("name") or "").split(" ")[0] or "there"
    return HTMLResponse(_unsub_page(
        "You're unsubscribed",
        f"Thanks {first} — we've removed <b>{cust.get('email') or 'your email'}</b> from marketing emails. "
        f"You'll still receive invoices and job updates. Change your mind? Just reply to any email and we'll re-add you.",
    ))
