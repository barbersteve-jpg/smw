"""Iteration 40 backend test.

Verifies that POST /api/invoices/{id}/send accepts `attach_account_info`
as a query param and forwards it to `_dispatch_invoice`. The email/PDF
side-effects are stubbed so no MS Graph or PDF logic runs.

Backs the frontend fix where both send code paths on the InvoiceEditor
page (Save & send + Send to customer) now pass the flag.
"""

from __future__ import annotations

import sys
from pathlib import Path

import httpx
import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))


@pytest.mark.asyncio
async def test_send_endpoint_forwards_attach_flag(monkeypatch):
    import server  # noqa: WPS433

    calls = []

    async def fake_dispatch(invoice, background, *, attach_account_info=False):
        calls.append({"id": invoice.get("id"), "attach": attach_account_info})
        return {"pay_url": "http://x"}

    monkeypatch.setattr(server, "_dispatch_invoice", fake_dispatch)

    fake_invoice = {
        "id": "inv-iter40",
        "owner_id": "owner-iter40",
        "customer_email": "test@example.com",
        "customer_phone": None,
        "invoice_no": "SMW-2026-9999",
        "public_token": "tok",
        "amount": 42.0,
        "currency": "CAD",
        "kind": "standard",
        "status": "draft",
        "tenant_id": "smw",
    }

    class FakeInvoices:
        async def find_one(self, q, *_a, **_kw):
            if q.get("id") == fake_invoice["id"]:
                return dict(fake_invoice)
            return None

        async def update_one(self, *_a, **_kw):
            return type("R", (), {"matched_count": 1})()

    monkeypatch.setattr(server.db, "invoices", FakeInvoices(), raising=False)

    async def fake_user():
        return {"id": "owner-iter40", "email": "steve@example.com"}

    server.app.dependency_overrides[server.get_current_user] = fake_user
    try:
        transport = httpx.ASGITransport(app=server.app)
        async with httpx.AsyncClient(transport=transport, base_url="http://t") as cx:
            # 1. attach=true → forwarded as True
            r = await cx.post("/api/invoices/inv-iter40/send?attach_account_info=true")
            assert r.status_code == 200, r.text
            assert calls[-1]["attach"] is True

            # 2. no param → default False
            calls.clear()
            r = await cx.post("/api/invoices/inv-iter40/send")
            assert r.status_code == 200, r.text
            assert calls[-1]["attach"] is False

            # 3. attach=false explicit → False
            calls.clear()
            r = await cx.post("/api/invoices/inv-iter40/send?attach_account_info=false")
            assert r.status_code == 200, r.text
            assert calls[-1]["attach"] is False
    finally:
        server.app.dependency_overrides.pop(server.get_current_user, None)
