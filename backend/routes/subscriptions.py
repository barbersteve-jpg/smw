"""Scoop It monthly auto-billing — Stripe subscriptions.

Owner sets a monthly amount on a Scoop It customer, sends them a secure Stripe
Checkout link (mode=subscription); the customer saves their card once and is
then charged automatically on the 1st of every month (America/Toronto).

Pricing: monthly_amount is pre-tax; 13% HST is added on top. At signup the
customer pays a prorated amount for the remainder of the current month, then
the full amount every 1st (billing_cycle_anchor + create_prorations).

No Stripe webhook dependency: statuses are refreshed live from the Stripe API
when the admin lists subscriptions, and the public thanks page polls a status
endpoint that activates the record once Checkout completes.
"""
import os
import uuid
import logging
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

import stripe
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from core.state import db
from core.security import require_admin
from core.email_branding import _send_customer_email
from notifications import send_sms_safe

logger = logging.getLogger(__name__)
router = APIRouter()  # included in server.py's `api` router which already has the /api prefix

# Scoop It is a separate business with its OWN Stripe account. All subscription
# calls use SCOOPIT_STRIPE_API_KEY (set as a production secret). In preview it
# falls back to the shared test key. Passed per-request so it never clashes
# with the SMW key used elsewhere in the app.
SCOOPIT_STRIPE_KEY = os.environ.get("SCOOPIT_STRIPE_API_KEY") or os.environ.get("STRIPE_API_KEY")
# The preview placeholder key only works through the Emergent integration
# proxy (same behavior as emergentintegrations). Real keys hit Stripe directly.
if "sk_test_emergent" in (SCOOPIT_STRIPE_KEY or ""):
    stripe.api_base = "https://integrations.emergentagent.com/stripe"
HST_RATE = 0.13
LOCAL_TZ = ZoneInfo("America/Toronto")

SUB_STATUS_MAP = {
    "active": "active", "trialing": "active", "past_due": "past_due",
    "unpaid": "past_due", "canceled": "canceled",
    "incomplete": "pending_card", "incomplete_expired": "canceled",
}


def _next_first_of_month_ts() -> int:
    now = datetime.now(LOCAL_TZ)
    year, month = (now.year + 1, 1) if now.month == 12 else (now.year, now.month + 1)
    return int(datetime(year, month, 1, 9, 0, tzinfo=LOCAL_TZ).timestamp())


class SubCreateIn(BaseModel):
    customer_id: str
    monthly_amount: float  # pre-tax; 13% HST added on top
    origin_url: str


class SendLinkIn(BaseModel):
    channel: str  # "email" | "sms"


def _public(doc: dict) -> dict:
    doc.pop("_id", None)
    return doc


async def _refresh_from_stripe(sub: dict) -> dict:
    """Best-effort live status refresh for one subscription record."""
    try:
        if sub.get("status") == "pending_card" and sub.get("checkout_session_id") and not sub.get("stripe_subscription_id"):
            cs = stripe.checkout.Session.retrieve(sub["checkout_session_id"], api_key=SCOOPIT_STRIPE_KEY)
            if cs.get("subscription"):
                upd = {
                    "stripe_subscription_id": cs["subscription"],
                    "stripe_customer_id": cs.get("customer"),
                    "status": "active",
                    "activated_at": datetime.now(timezone.utc).isoformat(),
                }
                await db.scoopit_subscriptions.update_one({"id": sub["id"]}, {"$set": upd})
                sub.update(upd)
        if sub.get("stripe_subscription_id") and sub.get("status") != "canceled":
            ss = stripe.Subscription.retrieve(sub["stripe_subscription_id"], expand=["latest_invoice"], api_key=SCOOPIT_STRIPE_KEY)
            upd = {
                "status": SUB_STATUS_MAP.get(ss["status"], ss["status"]),
                "current_period_end": ss.get("current_period_end"),
            }
            li = ss.get("latest_invoice")
            if li:
                upd["last_invoice_status"] = li.get("status")
                if li.get("status") == "paid" and (li.get("amount_paid") or 0) > 0:
                    upd["last_paid_at"] = datetime.fromtimestamp(li["created"], timezone.utc).isoformat()
                    upd["last_paid_amount"] = round((li.get("amount_paid") or 0) / 100, 2)
            await db.scoopit_subscriptions.update_one({"id": sub["id"]}, {"$set": upd})
            sub.update(upd)
    except stripe.error.StripeError as e:
        logger.warning("Stripe refresh failed for sub %s: %s", sub.get("id"), e)
    return sub


@router.post("/scoopit/subscriptions")
async def create_subscription(body: SubCreateIn, user: dict = Depends(require_admin)):
    if body.monthly_amount <= 0:
        raise HTTPException(status_code=400, detail="Monthly amount must be greater than 0")
    cust = await db.customers.find_one({"id": body.customer_id}, {"_id": 0})
    if not cust:
        raise HTTPException(status_code=404, detail="Customer not found")
    total = round(body.monthly_amount * (1 + HST_RATE), 2)
    rec_id = str(uuid.uuid4())
    try:
        session = stripe.checkout.Session.create(
            api_key=SCOOPIT_STRIPE_KEY,
            mode="subscription",
            line_items=[{
                "price_data": {
                    "currency": "cad",
                    "unit_amount": int(round(total * 100)),
                    "recurring": {"interval": "month"},
                    "product_data": {
                        "name": "Scoop It Monthly Service",
                        "description": f"${body.monthly_amount:.2f}/month + 13% HST — billed on the 1st",
                    },
                },
                "quantity": 1,
            }],
            subscription_data={
                "billing_cycle_anchor": _next_first_of_month_ts(),
                "proration_behavior": "create_prorations",
                "metadata": {"customer_id": cust["id"], "record_id": rec_id, "kind": "scoopit_monthly"},
            },
            customer_email=(cust.get("email") or None),
            success_url=f"{body.origin_url.rstrip('/')}/subscribe/thanks?session_id={{CHECKOUT_SESSION_ID}}",
            cancel_url=f"{body.origin_url.rstrip('/')}/subscribe/cancelled",
            metadata={"customer_id": cust["id"], "record_id": rec_id, "kind": "scoopit_monthly"},
        )
    except stripe.error.StripeError as e:
        raise HTTPException(status_code=502, detail=f"Stripe error: {getattr(e, 'user_message', None) or str(e)}")

    # Only one live setup link per customer — retire older pending ones.
    await db.scoopit_subscriptions.update_many(
        {"customer_id": cust["id"], "status": "pending_card"}, {"$set": {"status": "superseded"}}
    )
    doc = {
        "id": rec_id,
        "customer_id": cust["id"],
        "customer_name": cust.get("name") or "",
        "tenant_id": "scoopit",
        "owner_id": user["id"],
        "monthly_amount": round(body.monthly_amount, 2),
        "tax_percent": 13,
        "total_monthly": total,
        "status": "pending_card",
        "checkout_session_id": session.id,
        "checkout_url": session.url,
        "stripe_subscription_id": None,
        "stripe_customer_id": None,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.scoopit_subscriptions.insert_one(doc)
    return _public(doc)


@router.get("/scoopit/subscriptions")
async def list_subscriptions(user: dict = Depends(require_admin)):
    subs = await db.scoopit_subscriptions.find(
        {"status": {"$ne": "superseded"}}, {"_id": 0}
    ).sort("created_at", -1).to_list(500)
    return [await _refresh_from_stripe(s) for s in subs]


@router.get("/scoopit/subscriptions/customer/{customer_id}")
async def get_customer_subscription(customer_id: str, user: dict = Depends(require_admin)):
    sub = await db.scoopit_subscriptions.find_one(
        {"customer_id": customer_id, "status": {"$ne": "superseded"}},
        {"_id": 0}, sort=[("created_at", -1)],
    )
    if not sub:
        return {"subscription": None}
    return {"subscription": await _refresh_from_stripe(sub)}


@router.post("/scoopit/subscriptions/{sid}/cancel")
async def cancel_subscription(sid: str, user: dict = Depends(require_admin)):
    sub = await db.scoopit_subscriptions.find_one({"id": sid}, {"_id": 0})
    if not sub:
        raise HTTPException(status_code=404, detail="Subscription not found")
    if sub.get("stripe_subscription_id"):
        try:
            stripe.Subscription.delete(sub["stripe_subscription_id"], api_key=SCOOPIT_STRIPE_KEY)
        except stripe.error.StripeError as e:
            if "No such subscription" not in str(e):
                raise HTTPException(status_code=502, detail=f"Stripe error: {getattr(e, 'user_message', None) or str(e)}")
    upd = {"status": "canceled", "canceled_at": datetime.now(timezone.utc).isoformat()}
    await db.scoopit_subscriptions.update_one({"id": sid}, {"$set": upd})
    return {**sub, **upd}


@router.post("/scoopit/subscriptions/{sid}/send-link")
async def send_setup_link(sid: str, body: SendLinkIn, user: dict = Depends(require_admin)):
    sub = await db.scoopit_subscriptions.find_one({"id": sid}, {"_id": 0})
    if not sub:
        raise HTTPException(status_code=404, detail="Subscription not found")
    if sub.get("status") != "pending_card" or not sub.get("checkout_url"):
        raise HTTPException(status_code=400, detail="No active setup link for this subscription")
    cust = await db.customers.find_one({"id": sub["customer_id"]}, {"_id": 0}) or {}
    first_name = (cust.get("first_name") or (cust.get("name") or "").split(" ")[0] or "there")
    link = sub["checkout_url"]
    amount_line = f"${sub['total_monthly']:.2f}/month (${sub['monthly_amount']:.2f} + 13% HST), billed on the 1st"
    if body.channel == "sms":
        phone = cust.get("phone") or ""
        if not phone:
            raise HTTPException(status_code=400, detail="Customer has no phone number on file")
        res = send_sms_safe(phone, (
            f"Hi {first_name}! It's Scoop It. Set up your monthly auto-billing here "
            f"({amount_line}): {link}"
        ))
        return {"ok": bool(res.get("ok")), "channel": "sms", "detail": res}
    email = cust.get("email") or ""
    if not email:
        raise HTTPException(status_code=400, detail="Customer has no email on file")
    html = (
        f"<p>Hi {first_name},</p>"
        f"<p>Thanks for being a Scoop It customer! To make things easy, we bill monthly "
        f"automatically — <strong>{amount_line}</strong>.</p>"
        f"<p>Please set up your card securely with Stripe (takes under a minute):</p>"
        f"<p><a href=\"{link}\" style=\"display:inline-block;padding:12px 22px;background:#059669;color:#fff;"
        f"border-radius:8px;text-decoration:none;font-weight:bold\">Set up monthly billing</a></p>"
        f"<p>Or copy this link: {link}</p>"
    )
    res = await _send_customer_email(email, "Set up your Scoop It monthly billing", html)
    return {"ok": bool(res.get("ok", True)), "channel": "email", "detail": res}


@router.get("/public/subscribe/status/{session_id}")
async def public_subscribe_status(session_id: str):
    """Polled by the public thanks page. Activates the record once Stripe
    reports the Checkout complete. Returns only a coarse status."""
    sub = await db.scoopit_subscriptions.find_one({"checkout_session_id": session_id}, {"_id": 0})
    if not sub:
        raise HTTPException(status_code=404, detail="Unknown session")
    if sub.get("status") == "pending_card":
        sub = await _refresh_from_stripe(sub)
    return {"status": "active" if sub.get("status") == "active" else "pending"}
