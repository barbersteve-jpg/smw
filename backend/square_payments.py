"""Square hosted-checkout integration (Simcoe Mobile Wash tenant).

Generates Square Payment Links for public invoice payments and checks order
state for completion. Sandbox/production switching via SQUARE_ENVIRONMENT.
The Scoop It tenant keeps its existing Stripe flows — see server.py routing.
"""
from __future__ import annotations

import os
import uuid
import logging
from typing import Any, Dict, Optional

from square import Square
from square.environment import SquareEnvironment

logger = logging.getLogger("square_payments")


def square_enabled() -> bool:
    return bool(os.environ.get("SQUARE_ACCESS_TOKEN") and os.environ.get("SQUARE_LOCATION_ID"))


def _client() -> Square:
    token = os.environ.get("SQUARE_ACCESS_TOKEN")
    if not token:
        raise RuntimeError("SQUARE_ACCESS_TOKEN not configured")
    env = (os.environ.get("SQUARE_ENVIRONMENT") or "sandbox").lower()
    return Square(
        token=token,
        environment=SquareEnvironment.PRODUCTION if env == "production" else SquareEnvironment.SANDBOX,
    )


def create_invoice_payment_link(inv: Dict[str, Any], redirect_url: str,
                                business_name: str = "Simcoe Mobile Wash") -> Dict[str, str]:
    """Create a Square hosted payment link for an invoice (amount in CAD cents).

    Sync SDK call — run via executor from async routes. Raises on Square errors.
    """
    amount_cents = int(round(float(inv.get("amount") or 0) * 100))
    if amount_cents <= 0:
        raise ValueError("Invoice amount must be positive")
    kwargs: Dict[str, Any] = dict(
        idempotency_key=str(uuid.uuid4()),
        description=f"Invoice {inv.get('invoice_no', '')}",
        quick_pay={
            "name": f"Invoice {inv.get('invoice_no', '')} — {business_name}",
            "price_money": {"amount": amount_cents, "currency": (inv.get("currency") or "CAD").upper()},
            "location_id": os.environ["SQUARE_LOCATION_ID"],
        },
        checkout_options={"redirect_url": redirect_url, "allow_tipping": False},
    )
    email = (inv.get("customer_email") or "").strip()
    if email:
        kwargs["pre_populated_data"] = {"buyer_email": email}
    try:
        resp = _client().checkout.payment_links.create(**kwargs)
    except Exception as e:
        # Square rejects some emails (INVALID_EMAIL_ADDRESS) — retry without prefill
        if "INVALID_EMAIL_ADDRESS" in str(e) and "pre_populated_data" in kwargs:
            kwargs.pop("pre_populated_data")
            kwargs["idempotency_key"] = str(uuid.uuid4())
            resp = _client().checkout.payment_links.create(**kwargs)
        else:
            raise
    if resp.errors:
        raise RuntimeError(f"Square payment link error: {resp.errors}")
    pl = resp.payment_link
    return {"payment_link_id": pl.id, "url": pl.url, "order_id": pl.order_id}


def get_order_payment_state(order_id: str) -> Dict[str, Any]:
    """Check whether the order behind a payment link has been paid."""
    client = _client()
    resp = client.orders.get(order_id=order_id)
    if resp.errors:
        raise RuntimeError(f"Square order lookup error: {resp.errors}")
    order = resp.order
    state = (order.state or "DRAFT").upper()
    tenders = order.tenders or []
    paid = state == "COMPLETED"
    payment_id: Optional[str] = None
    for t in tenders:
        payment_id = getattr(t, "payment_id", None) or getattr(t, "id", None)
        if payment_id:
            break
    # Authoritative check: look up the actual payment status (covers card,
    # wallet, and the sandbox Testing Panel's tender.type='OTHER').
    if not paid and payment_id:
        try:
            pay_resp = client.payments.get(payment_id=payment_id)
            payment = getattr(pay_resp, "payment", None)
            if payment and (payment.status or "").upper() in ("COMPLETED", "APPROVED"):
                paid = True
        except Exception as e:
            logger.warning(f"Square payment lookup failed for {payment_id}: {e}")
    if not paid and tenders:
        paid = any(
            getattr(t, "card_details", None) and getattr(t.card_details, "status", "") == "CAPTURED"
            for t in tenders
        )
    return {"state": state, "paid": paid, "payment_id": payment_id or ""}
