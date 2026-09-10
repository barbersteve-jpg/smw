"""Iteration 39 backend tests.

Covers:
  1. Zoho `sync_invoice` / `sync_customer` now return bool and handle three
     response shapes (nested, flat, empty) without raising.
  2. `/api/zoho/backfill` counters increment `done` vs `failed` correctly
     based on the return value of the sync helpers.
  3. `_fetch_account_info_pdf()` fetches & caches the SMW Account Info PDF.
  4. `_dispatch_invoice()` attaches the Account Info PDF only when
     `attach_account_info=True`.

Zoho HTTP calls are monkey-patched at the `ZohoClient.request` layer.
MS Graph email is monkey-patched at `_send_customer_email`.
NO real Zoho or MS Graph traffic leaves this test file.
"""

from __future__ import annotations

import asyncio
import os
import sys
from pathlib import Path

import httpx
import pytest
from fastapi import APIRouter, BackgroundTasks, FastAPI

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))

import zoho_integration  # noqa: E402
from core import email_branding  # noqa: E402


# ---------------------------------------------------------------------------
# Reusable fake mongo collection (mirrors the helper from iter37).
# ---------------------------------------------------------------------------
class FakeCursor:
    def __init__(self, docs):
        self.docs = list(docs)

    def sort(self, *_, **__):
        return self

    def limit(self, *_, **__):
        return self

    async def to_list(self, length=None):
        return [dict(d) for d in self.docs[: length or len(self.docs)]]


class FakeCollection:
    def __init__(self, docs=None):
        self.docs = [dict(d) for d in (docs or [])]
        self.updates = []
        self.inserts = []

    @staticmethod
    def _match(doc, query):
        for k, v in (query or {}).items():
            if isinstance(v, dict) and "$in" in v:
                if doc.get(k) not in v["$in"]:
                    return False
            elif doc.get(k) != v:
                return False
        return True

    async def find_one(self, query=None, *_a, **_kw):
        for d in self.docs:
            if self._match(d, query):
                return dict(d)
        return None

    def find(self, query=None, projection=None):
        rows = [dict(d) for d in self.docs if self._match(d, query)]
        if projection:
            keep = [k for k, v in projection.items() if v and k != "_id"]
            rows = [{k: d.get(k) for k in keep if k in d} for d in rows]
        return FakeCursor(rows)

    async def update_one(self, query, update, upsert=False):
        self.updates.append({"query": dict(query), "update": dict(update)})
        tgt = None
        for d in self.docs:
            if self._match(d, query):
                tgt = d
                break
        if tgt is None and upsert:
            tgt = dict(query)
            self.docs.append(tgt)
        if tgt is not None:
            for k, v in update.get("$set", {}).items():
                tgt[k] = v
            for k in update.get("$unset", {}).keys():
                tgt.pop(k, None)
        return type("R", (), {"matched_count": 1 if tgt else 0})()

    async def insert_one(self, doc):
        self.inserts.append(dict(doc))
        self.docs.append(dict(doc))
        return type("R", (), {"inserted_id": doc.get("id")})()

    async def count_documents(self, query):
        return sum(1 for d in self.docs if self._match(d, query))


def _make_db(*, invoices=None, customers=None):
    class DB:
        pass

    db = DB()
    db.zoho_connections = FakeCollection([
        {
            "owner_id": "owner-1",
            "organization_id": "org-x",
            "access_token": "tok",
            "refresh_token": "ref",
            "region": "ca",
        }
    ])
    db.customers = FakeCollection(customers or [
        {"id": "cust-1", "owner_id": "owner-1", "name": "Cust One",
         "zoho_contact_id": "existing-contact"}
    ])
    db.invoices = FakeCollection(invoices or [])
    db.zoho_sync_log = FakeCollection([])
    db.zoho_backfill_jobs = FakeCollection([])
    return db


# ---------------------------------------------------------------------------
# sync_invoice — three response shapes
# ---------------------------------------------------------------------------
INVOICE_NO_ZID = {
    "id": "inv-1", "owner_id": "owner-1", "customer_id": "cust-1",
    "customer_name": "Cust One", "invoice_no": "SMW-2026-0001",
    "amount": 100.0, "created_at": "2026-01-01T00:00:00+00:00",
    "due_date": "2026-01-31",
}


def _patch_zoho_request(monkeypatch, response):
    async def fake_request(self, method, path, *, params=None, json=None):
        return response
    monkeypatch.setattr(zoho_integration.ZohoClient, "request", fake_request)


@pytest.mark.asyncio
async def test_sync_invoice_nested_shape(monkeypatch):
    db = _make_db(invoices=[dict(INVOICE_NO_ZID)])
    _patch_zoho_request(monkeypatch, {"invoice": {"invoice_id": "zX"}})
    ok = await zoho_integration.sync_invoice(db, "owner-1", "inv-1")
    assert ok is True
    inv = await db.invoices.find_one({"id": "inv-1"})
    assert inv["zoho_invoice_id"] == "zX"
    assert "zoho_sync_error" not in inv


@pytest.mark.asyncio
async def test_sync_invoice_flat_shape(monkeypatch):
    db = _make_db(invoices=[dict(INVOICE_NO_ZID)])
    _patch_zoho_request(monkeypatch, {"invoice_id": "zY"})
    ok = await zoho_integration.sync_invoice(db, "owner-1", "inv-1")
    assert ok is True
    inv = await db.invoices.find_one({"id": "inv-1"})
    assert inv["zoho_invoice_id"] == "zY"
    assert "zoho_sync_error" not in inv


@pytest.mark.asyncio
async def test_sync_invoice_empty_shape(monkeypatch):
    db = _make_db(invoices=[dict(INVOICE_NO_ZID)])
    _patch_zoho_request(monkeypatch, {})
    ok = await zoho_integration.sync_invoice(db, "owner-1", "inv-1")
    assert ok is False
    inv = await db.invoices.find_one({"id": "inv-1"})
    assert "zoho_invoice_id" not in inv
    assert "no invoice_id" in (inv.get("zoho_sync_error") or "").lower()


# ---------------------------------------------------------------------------
# sync_customer — three shapes
# ---------------------------------------------------------------------------
CUSTOMER_NO_CID = {"id": "cust-2", "owner_id": "owner-1", "name": "New Cust",
                   "email": "n@example.com"}


@pytest.mark.asyncio
async def test_sync_customer_nested(monkeypatch):
    db = _make_db(customers=[dict(CUSTOMER_NO_CID)])
    _patch_zoho_request(monkeypatch, {"contact": {"contact_id": "cA"}})
    ok = await zoho_integration.sync_customer(db, "owner-1", "cust-2")
    assert ok is True
    c = await db.customers.find_one({"id": "cust-2"})
    assert c["zoho_contact_id"] == "cA"


@pytest.mark.asyncio
async def test_sync_customer_flat(monkeypatch):
    db = _make_db(customers=[dict(CUSTOMER_NO_CID)])
    _patch_zoho_request(monkeypatch, {"contact_id": "cB"})
    ok = await zoho_integration.sync_customer(db, "owner-1", "cust-2")
    assert ok is True
    c = await db.customers.find_one({"id": "cust-2"})
    assert c["zoho_contact_id"] == "cB"


@pytest.mark.asyncio
async def test_sync_customer_empty(monkeypatch):
    db = _make_db(customers=[dict(CUSTOMER_NO_CID)])
    _patch_zoho_request(monkeypatch, {})
    ok = await zoho_integration.sync_customer(db, "owner-1", "cust-2")
    assert ok is False
    c = await db.customers.find_one({"id": "cust-2"})
    assert "zoho_contact_id" not in c
    # Failed log entry recorded
    assert any(
        d.get("status") == "failed" and d.get("entity_id") == "cust-2"
        for d in db.zoho_sync_log.docs
    )


# ---------------------------------------------------------------------------
# Backfill counters — all fail vs all pass
# ---------------------------------------------------------------------------
async def _run_backfill(db, monkeypatch, sync_result: bool):
    async def fake_sync_customer(_db, _oid, _cid):
        return sync_result

    async def fake_sync_invoice(_db, _oid, _iid):
        return sync_result

    monkeypatch.setattr(zoho_integration, "sync_customer", fake_sync_customer)
    monkeypatch.setattr(zoho_integration, "sync_invoice", fake_sync_invoice)

    app = FastAPI()
    api = APIRouter(prefix="/api")

    async def fake_user():
        return {"id": "owner-1", "email": "steve@simcoemobilewash.com"}

    zoho_integration.register_routes(api, fake_user, db)
    app.include_router(api)

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://t") as cx:
        r = await cx.post("/api/zoho/backfill")
        assert r.status_code == 200, r.text
        # Wait for background task to finish
        for _ in range(50):
            await asyncio.sleep(0.05)
            s = await cx.get("/api/zoho/backfill/status")
            if s.json().get("state") in {"done", "cancelled", "error"}:
                break
        return s.json()


@pytest.mark.asyncio
async def test_backfill_counters_all_fail(monkeypatch):
    db = _make_db(
        customers=[{"id": f"c-{i}", "owner_id": "owner-1", "name": f"C{i}"} for i in range(3)],
        invoices=[{"id": f"i-{i}", "owner_id": "owner-1", "customer_id": "c-0",
                   "invoice_no": f"X-{i}", "amount": 10.0} for i in range(2)],
    )
    status = await _run_backfill(db, monkeypatch, sync_result=False)
    assert status["state"] == "done"
    assert status["customers_total"] == 3
    assert status["invoices_total"] == 2
    assert status["customers_done"] == 0
    assert status["invoices_done"] == 0
    assert status["customers_failed"] == 3
    assert status["invoices_failed"] == 2


@pytest.mark.asyncio
async def test_backfill_counters_all_pass(monkeypatch):
    db = _make_db(
        customers=[{"id": f"c-{i}", "owner_id": "owner-1", "name": f"C{i}"} for i in range(3)],
        invoices=[{"id": f"i-{i}", "owner_id": "owner-1", "customer_id": "c-0",
                   "invoice_no": f"X-{i}", "amount": 10.0} for i in range(2)],
    )
    status = await _run_backfill(db, monkeypatch, sync_result=True)
    assert status["state"] == "done"
    assert status["customers_done"] == 3
    assert status["invoices_done"] == 2
    assert status["customers_failed"] == 0
    assert status["invoices_failed"] == 0


# ---------------------------------------------------------------------------
# _fetch_account_info_pdf — real GET + cache
# ---------------------------------------------------------------------------
@pytest.mark.asyncio
async def test_fetch_account_info_pdf_caches(monkeypatch):
    import server  # noqa: WPS433
    # Reset the module-level cache
    server._ACCOUNT_INFO_PDF_CACHE["bytes"] = None
    server._ACCOUNT_INFO_PDF_CACHE["url"] = None

    call_count = {"n": 0}

    class FakeResp:
        content = b"%PDF-1.4\nfake pdf bytes\n%%EOF"
        def raise_for_status(self):  # noqa: D401
            return None

    class FakeAsyncClient:
        def __init__(self, *a, **kw):
            pass
        async def __aenter__(self):
            return self
        async def __aexit__(self, *a):
            return False
        async def get(self, url):
            call_count["n"] += 1
            return FakeResp()

    import httpx as _httpx
    monkeypatch.setattr(_httpx, "AsyncClient", FakeAsyncClient)

    b1 = await server._fetch_account_info_pdf()
    b2 = await server._fetch_account_info_pdf()
    assert b1 is not None and b1.startswith(b"%PDF-")
    assert b2 is b1 or b2 == b1
    assert call_count["n"] == 1, f"Expected 1 HTTP call, got {call_count['n']}"


@pytest.mark.asyncio
async def test_fetch_account_info_pdf_real_url_returns_pdf():
    """Live check against the preview .env URL (public asset — safe)."""
    import server  # noqa: WPS433
    server._ACCOUNT_INFO_PDF_CACHE["bytes"] = None
    server._ACCOUNT_INFO_PDF_CACHE["url"] = None
    url = os.environ.get("ACCOUNT_INFO_PDF_URL", "")
    if not url:
        pytest.skip("ACCOUNT_INFO_PDF_URL not set")
    b = await server._fetch_account_info_pdf()
    assert b is not None, "Expected bytes from live PDF URL"
    assert b.startswith(b"%PDF-"), f"Not a PDF, first bytes: {b[:10]!r}"


# ---------------------------------------------------------------------------
# _dispatch_invoice — attach_account_info flag
# ---------------------------------------------------------------------------
async def _stub_dispatch_helpers(monkeypatch, server):
    """Isolate `_dispatch_invoice` from live DB/PDF/branding helpers so the
    test only exercises the attach_account_info branch."""

    async def _async_none(*_a, **_kw):
        return None

    async def _async_str(*_a, **_kw):
        return ""

    async def _async_dict(*_a, **_kw):
        return {}

    monkeypatch.setattr(server, "_hst_for_doc", _async_str)
    monkeypatch.setattr(server, "_branding_for", _async_dict)
    monkeypatch.setattr(server, "_attach_doc_refs", _async_none)

    async def _enrich(inv, *a, **kw):
        return inv

    monkeypatch.setattr(server, "_enrich_invoice_for_pdf", _enrich)
    monkeypatch.setattr(server, "build_invoice_pdf", lambda *a, **kw: b"pdf")


@pytest.mark.asyncio
async def test_dispatch_invoice_with_account_info(monkeypatch):
    import server  # noqa: WPS433

    # Prevent real email
    captured = {}

    async def fake_send(to, subj, html, pdf_bytes, pdf_name, extras=None):
        captured["to"] = to
        captured["extras"] = extras

    monkeypatch.setattr(server, "_send_customer_email", fake_send)

    async def fake_pdf():
        return b"%PDF-1.4\nfake\n%%EOF"

    monkeypatch.setattr(server, "_fetch_account_info_pdf", fake_pdf)
    await _stub_dispatch_helpers(monkeypatch, server)

    invoice = {
        "id": "inv-x", "owner_id": "owner-1", "customer_email": "c@example.com",
        "customer_phone": None, "invoice_no": "SMW-2026-0099",
        "public_token": "tok", "amount": 50.0, "currency": "CAD",
        "kind": "standard", "tenant_id": "smw",
    }

    bg = BackgroundTasks()
    await server._dispatch_invoice(invoice, bg, attach_account_info=True)
    # Run scheduled background tasks so the fake_send captures kwargs
    await bg()

    assert captured.get("to") == "c@example.com"
    extras = captured.get("extras") or []
    assert len(extras) == 1, f"Expected 1 extra, got {extras}"
    assert "Account Info" in extras[0]["name"]
    assert extras[0]["mime"] == "application/pdf"
    assert extras[0]["bytes"].startswith(b"%PDF-")


@pytest.mark.asyncio
async def test_dispatch_invoice_without_account_info(monkeypatch):
    import server  # noqa: WPS433
    captured = {}

    async def fake_send(to, subj, html, pdf_bytes, pdf_name, extras=None):
        captured["extras"] = extras

    monkeypatch.setattr(server, "_send_customer_email", fake_send)
    await _stub_dispatch_helpers(monkeypatch, server)

    invoice = {
        "id": "inv-y", "owner_id": "owner-1", "customer_email": "c@example.com",
        "customer_phone": None, "invoice_no": "SMW-2026-0100",
        "public_token": "tok", "amount": 50.0, "currency": "CAD",
        "kind": "standard", "tenant_id": "smw",
    }
    bg = BackgroundTasks()
    await server._dispatch_invoice(invoice, bg)  # default attach_account_info=False
    await bg()

    # extras should be None (falsy)
    assert not captured.get("extras"), f"Expected no extras, got {captured.get('extras')}"
