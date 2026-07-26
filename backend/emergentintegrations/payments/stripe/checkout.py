"""Local drop-in replacement for the Emergent-hosted `emergentintegrations`
Stripe checkout helper (the upstream package is not publicly downloadable).

Implements the same interface used by server.py, backed by the official
`stripe` Python SDK:
- StripeCheckout(api_key, webhook_url)
  - await create_checkout_session(CheckoutSessionRequest) -> CheckoutSessionResponse
  - await get_checkout_status(session_id) -> CheckoutStatusResponse
  - await handle_webhook(body, signature) -> WebhookEvent
"""
import os
import json
import asyncio
from typing import Dict, Optional

import stripe
from pydantic import BaseModel


class CheckoutSessionRequest(BaseModel):
    amount: float
    currency: str
    success_url: str
    cancel_url: str
    metadata: Dict[str, str] = {}


class CheckoutSessionResponse(BaseModel):
    url: str
    session_id: str


class CheckoutStatusResponse(BaseModel):
    status: str
    payment_status: str
    amount_total: int = 0
    currency: str = ""
    metadata: Dict[str, str] = {}


class WebhookEvent(BaseModel):
    session_id: str = ""
    payment_status: str = ""
    status: str = ""
    metadata: Dict[str, str] = {}


class StripeCheckout:
    def __init__(self, api_key: str, webhook_url: str = ""):
        self.api_key = api_key
        self.webhook_url = webhook_url

    async def create_checkout_session(self, req: CheckoutSessionRequest) -> CheckoutSessionResponse:
        def _create():
            return stripe.checkout.Session.create(
                api_key=self.api_key,
                mode="payment",
                success_url=req.success_url,
                cancel_url=req.cancel_url,
                line_items=[{
                    "price_data": {
                        "currency": (req.currency or "usd").lower(),
                        "unit_amount": int(round(float(req.amount) * 100)),
                        "product_data": {"name": "Payment"},
                    },
                    "quantity": 1,
                }],
                metadata=req.metadata or {},
                payment_intent_data={"metadata": req.metadata or {}},
            )
        session = await asyncio.to_thread(_create)
        return CheckoutSessionResponse(url=session.url, session_id=session.id)

    async def get_checkout_status(self, session_id: str) -> CheckoutStatusResponse:
        def _get():
            return stripe.checkout.Session.retrieve(session_id, api_key=self.api_key)
        s = await asyncio.to_thread(_get)
        return CheckoutStatusResponse(
            status=s.status or "",
            payment_status=s.payment_status or "",
            amount_total=int(s.amount_total or 0),
            currency=(s.currency or "").lower(),
            metadata=dict(s.metadata or {}),
        )

    async def handle_webhook(self, body: bytes, signature: Optional[str] = None) -> WebhookEvent:
        secret = os.environ.get("STRIPE_WEBHOOK_SECRET", "")
        if secret:
            def _construct():
                return stripe.Webhook.construct_event(body, signature, secret)
            event = await asyncio.to_thread(_construct)
            payload = event
        else:
            payload = json.loads(body.decode("utf-8"))
        obj = (payload.get("data") or {}).get("object") or {}
        return WebhookEvent(
            session_id=obj.get("id", ""),
            payment_status=obj.get("payment_status", ""),
            status=obj.get("status", ""),
            metadata=dict(obj.get("metadata") or {}),
        )
