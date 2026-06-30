"""Iter25 — 5 best-practice automations.

Covers:
  #1 Commercial-quote auto-responder (owner + customer email + SMS, gated on email_ok)
  #2 Job complete → Draft Invoice (admin PUT + tech POST), idempotent
  #3 Tenant photo gate (require_completion_photos)
  #4 Invoice payment reminders at +3d / +7d overdue (idempotent)
  #5 Good/Better/Best tiered estimates with public picker
"""
import os
import sys
import uuid
import asyncio
from datetime import datetime, timedelta, timezone
from unittest.mock import patch, AsyncMock, MagicMock

import pytest
import requests
from dotenv import load_dotenv

load_dotenv("/app/backend/.env")
load_dotenv("/app/frontend/.env")

# Allow importing the backend module directly for #4 reminder test
sys.path.insert(0, "/app/backend")

# In-process FastAPI TestClient is used for mock-based assertions (commercial
# auto-responder test #1 and reminder loop test #4). The deployed REACT_APP_BACKEND_URL
# is in a separate process and cannot be patched from the test process.
from fastapi.testclient import TestClient  # noqa: E402
import server as srv  # noqa: E402
import httpx  # noqa: E402
from httpx import ASGITransport  # noqa: E402

# A single TestClient at module scope ensures motor's lazy loop-bind keeps
# working across tests in this file (motor binds to the loop of the first call).
local_client = TestClient(srv.app)

BASE_URL = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
API = f"{BASE_URL}/api"

ADMIN_EMAIL = "steve@simcoemobilewash.com"
ADMIN_PASSWORD = "Harman68#"
TECH_EMAIL = "tech@simcoemobilewash.com"
TECH_PASSWORD = "Tech1234!"


# ---------------------------- fixtures ----------------------------
@pytest.fixture(scope="module")
def admin_session():
    s = requests.Session()
    r = s.post(f"{API}/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD}, timeout=20)
    assert r.status_code == 200, f"Admin login failed: {r.status_code} {r.text}"
    tok = r.json().get("access_token")
    if tok:
        s.headers.update({"Authorization": f"Bearer {tok}"})
    return s


@pytest.fixture(scope="module")
def tech_session():
    s = requests.Session()
    r = s.post(f"{API}/auth/login", json={"email": TECH_EMAIL, "password": TECH_PASSWORD}, timeout=20)
    if r.status_code != 200:
        pytest.skip(f"Tech login failed: {r.status_code}")
    tok = r.json().get("access_token")
    if tok:
        s.headers.update({"Authorization": f"Bearer {tok}"})
    return s


# ============================================================
# #1 Commercial-quote auto-responder
# ============================================================
class TestCommercialQuoteAutoResponder:
    """POST /api/public/quote/commercial fires owner notification + customer email + SMS.

    Combined into a single asyncio.run() because motor lazily binds to the first
    event loop it sees and TestClient creates a new loop per request, which
    breaks subsequent requests with 'Event loop is closed'.
    """

    def _payload(self, email_ok=True, phone="+15555550101", email="TEST_iter25_customer@example.com"):
        return {
            "company_name": "TEST_iter25 ACME Ltd",
            "first_name": "Pat",
            "last_name": "Tester",
            "email": email,
            "phone": phone,
            "email_ok": email_ok,
            "street_address": "123 Test St",
            "city": "Barrie",
            "postal_code": "L4M0A1",
            "services": ["fleet"],
            "fleet_types": ["Box truck"],
            "frequency": "monthly",
            "notes": "Auto-test",
        }

    def test_auto_responder_email_ok_true_and_false(self):
        import asyncio as _aio
        payload_true = self._payload(email_ok=True)
        payload_false = self._payload(email_ok=False)

        async def _run():
            transport = ASGITransport(app=srv.app)
            async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as ac:
                # CASE 1: email_ok=True → owner + customer email + sms
                with patch.object(srv, "_send_owner_email", new_callable=AsyncMock) as mock_owner, \
                     patch.object(srv, "_send_customer_email", new_callable=AsyncMock) as mock_customer, \
                     patch.object(srv, "_sms_safe_for_lead") as mock_sms:
                    r = await ac.post("/api/public/quote/commercial", json=payload_true)
                    assert r.status_code == 200, r.text
                    assert mock_owner.await_count >= 1, "owner email should fire"
                    assert mock_customer.await_count >= 1, "customer email should fire when email_ok=True"
                    args, _ = mock_customer.call_args
                    assert payload_true["email"] in args, f"args={args}"
                    subj = args[1] if len(args) > 1 else ""
                    assert "received your quote request" in subj.lower(), f"subj={subj!r}"
                    assert payload_true["company_name"] in subj
                    assert mock_sms.call_count >= 1

                # CASE 2: email_ok=False → owner + sms but NO customer email
                with patch.object(srv, "_send_owner_email", new_callable=AsyncMock) as mock_owner2, \
                     patch.object(srv, "_send_customer_email", new_callable=AsyncMock) as mock_customer2, \
                     patch.object(srv, "_sms_safe_for_lead") as mock_sms2:
                    r2 = await ac.post("/api/public/quote/commercial", json=payload_false)
                    assert r2.status_code == 200, r2.text
                    assert mock_owner2.await_count >= 1
                    assert mock_customer2.await_count == 0, "customer email must NOT fire when email_ok=False"
                    assert mock_sms2.call_count >= 1

        _aio.run(_run())


# ============================================================
# #2 Admin path: PUT /api/jobs/{id} status -> completed creates Draft Invoice
# ============================================================
@pytest.fixture
def admin_job(admin_session):
    """Create a fresh job that we will then transition to completed."""
    payload = {
        "title": "TEST_iter25 Admin Job",
        "customer_name": "TEST_iter25 Cust",
        "description": "auto-test",
        "status": "scheduled",
        "price": 250.00,
        "line_items": [
            {"description": "Wash", "qty": 1, "price": 250.0, "discount_amount": 0, "tax_percent": 13.0}
        ],
    }
    r = admin_session.post(f"{API}/jobs", json=payload, timeout=15)
    assert r.status_code in (200, 201), r.text
    job = r.json()
    yield job
    # cleanup
    try:
        admin_session.delete(f"{API}/jobs/{job['id']}")
        # delete linked invoices
        invs = admin_session.get(f"{API}/invoices").json() or []
        for inv in invs:
            if inv.get("job_id") == job["id"]:
                admin_session.delete(f"{API}/invoices/{inv['id']}")
    except Exception:
        pass


class TestAdminCompleteAutoInvoice:
    def test_complete_creates_draft_invoice_and_idempotent(self, admin_session, admin_job):
        jid = admin_job["id"]
        # Transition to completed — PUT requires full JobIn body
        full_body = {**admin_job, "status": "completed"}
        # JobIn only accepts specific fields, so trim payload to known JobIn keys
        allowed = {"title", "customer_id", "customer_name", "description", "scheduled_at",
                   "status", "price", "address", "service_address", "service_address_key",
                   "staff_ids", "recurrence", "recurrence_until", "line_items",
                   "lead_id", "estimate_id", "work_order_no", "duration_minutes", "notes"}
        full_body = {k: v for k, v in full_body.items() if k in allowed}
        r = admin_session.put(f"{API}/jobs/{jid}", json=full_body, timeout=15)
        assert r.status_code == 200, r.text

        # Verify one invoice created
        invs = admin_session.get(f"{API}/invoices").json() or []
        linked = [i for i in invs if i.get("job_id") == jid]
        assert len(linked) == 1, f"expected exactly 1 invoice, got {len(linked)}"
        inv = linked[0]
        assert inv["status"] == "draft"
        assert inv.get("auto_created_source") == "admin_complete"
        assert abs(float(inv["amount"]) - 250.00) < 0.01
        assert inv["line_items"], "line items should be copied"

        # Idempotent: second PUT with status=completed should NOT create another
        r2 = admin_session.put(f"{API}/jobs/{jid}", json=full_body, timeout=15)
        assert r2.status_code == 200
        invs2 = admin_session.get(f"{API}/invoices").json() or []
        linked2 = [i for i in invs2 if i.get("job_id") == jid]
        assert len(linked2) == 1, f"idempotency broken — got {len(linked2)} invoices"


# ============================================================
# #2 Tech path: POST /api/tech/jobs/{id}/complete also creates Draft Invoice
# ============================================================
@pytest.fixture
def tech_assigned_job(admin_session, tech_session):
    """Find an existing scheduled job assigned to the tech, or skip."""
    # Get tech jobs list
    r = tech_session.get(f"{API}/tech/my-schedule", timeout=15)
    if r.status_code != 200:
        pytest.skip(f"Cannot list tech jobs: {r.status_code}")
    jobs = r.json() or []
    # Pick a non-completed job
    candidates = [j for j in jobs if (j.get("status") or "").lower() != "completed"]
    if not candidates:
        pytest.skip("No non-completed jobs assigned to tech")
    job = candidates[0]
    # Snapshot current status so we can restore
    original_status = job.get("status") or "scheduled"
    # ensure no pre-existing invoice for this job (cleanup any leftovers)
    invs = admin_session.get(f"{API}/invoices").json() or []
    for inv in invs:
        if inv.get("job_id") == job["id"]:
            admin_session.delete(f"{API}/invoices/{inv['id']}")
    yield job
    # cleanup: revert status and remove any auto-created invoice
    try:
        admin_session.put(f"{API}/jobs/{job['id']}", json={"status": original_status})
        invs = admin_session.get(f"{API}/invoices").json() or []
        for inv in invs:
            if inv.get("job_id") == job["id"] and inv.get("auto_created_source"):
                admin_session.delete(f"{API}/invoices/{inv['id']}")
    except Exception:
        pass


class TestTechCompleteAutoInvoice:
    def test_tech_complete_returns_invoice_id_and_idempotent(self, admin_session, tech_session, tech_assigned_job):
        jid = tech_assigned_job["id"]
        r = tech_session.post(f"{API}/tech/jobs/{jid}/complete", timeout=15)
        assert r.status_code == 200, r.text
        body = r.json()
        inv_id = body.get("invoice_id")
        assert inv_id, f"tech_complete should return invoice_id, got {body}"

        # Verify the invoice exists, is draft, source=tech_complete
        invs = admin_session.get(f"{API}/invoices").json() or []
        match = [i for i in invs if i.get("id") == inv_id]
        assert match, "invoice not found"
        inv = match[0]
        assert inv["status"] == "draft"
        assert inv.get("auto_created_source") == "tech_complete"
        assert inv.get("job_id") == jid

        # Idempotent — second complete should not create a second invoice
        r2 = tech_session.post(f"{API}/tech/jobs/{jid}/complete", timeout=15)
        assert r2.status_code == 200
        invs2 = admin_session.get(f"{API}/invoices").json() or []
        linked2 = [i for i in invs2 if i.get("job_id") == jid]
        assert len(linked2) == 1, f"tech path not idempotent — {len(linked2)} invoices"


# ============================================================
# #3 Tenant photo gate
# ============================================================
class TestPhotoGate:
    TENANT_ID = "smw"

    def _set_require_photos(self, admin_session, value: bool):
        r = admin_session.put(f"{API}/tenants/{self.TENANT_ID}", json={"require_completion_photos": value}, timeout=15)
        assert r.status_code == 200, f"PUT tenant failed: {r.status_code} {r.text}"
        # Verify via GET (list endpoint, no GET-by-id available)
        g = admin_session.get(f"{API}/tenants", timeout=15)
        assert g.status_code == 200
        tenants = g.json() or []
        match = next((t for t in tenants if t.get("id") == self.TENANT_ID), None)
        assert match, f"tenant {self.TENANT_ID} not in GET /tenants list"
        assert bool(match.get("require_completion_photos")) is value, \
            f"GET /tenants[{self.TENANT_ID}].require_completion_photos != {value}, got {match.get('require_completion_photos')}"

    def test_tenant_put_get_require_completion_photos(self, admin_session):
        # Toggle on then off — verify GET reflects each
        self._set_require_photos(admin_session, True)
        self._set_require_photos(admin_session, False)

    def test_complete_blocked_without_photos_then_succeeds(self, admin_session, tech_session):
        # Find a tech-assigned, non-completed job
        r = tech_session.get(f"{API}/tech/my-schedule", timeout=15)
        if r.status_code != 200:
            pytest.skip("Cannot list tech jobs")
        jobs = r.json() or []
        non_done = [j for j in jobs if (j.get("status") or "").lower() != "completed"]
        if not non_done:
            pytest.skip("No non-completed jobs for tech")
        job = non_done[0]
        jid = job["id"]
        original_status = job.get("status") or "scheduled"

        # Cleanup any pre-existing photos/invoices for this job
        # (we don't have an admin photo delete endpoint, but the count check is on (job_id,kind))
        # Toggle on
        self._set_require_photos(admin_session, True)
        try:
            # Should be blocked with 400
            r = tech_session.post(f"{API}/tech/jobs/{jid}/complete", timeout=15)
            assert r.status_code == 400, f"expected 400 when missing photos, got {r.status_code} {r.text}"
            detail = (r.json() or {}).get("detail", "")
            assert "before" in detail.lower(), f"detail should mention 'before': {detail!r}"

            # Upload before + after photos
            import io
            png_bytes = (
                b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
                b"\x08\x06\x00\x00\x00\x1f\x15\xc4\x89\x00\x00\x00\rIDATx\x9cc\xf8\x0f"
                b"\x00\x01\x01\x01\x00\x1b\xb6\xee\x56\x00\x00\x00\x00IEND\xaeB`\x82"
            )
            for kind in ("before", "after"):
                files = {"file": (f"{kind}.png", io.BytesIO(png_bytes), "image/png")}
                data = {"kind": kind, "caption": f"test {kind}"}
                up = tech_session.post(f"{API}/tech/jobs/{jid}/photos", files=files, data=data, timeout=20)
                assert up.status_code == 200, f"photo upload failed for {kind}: {up.status_code} {up.text}"

            # Retry complete — should succeed
            r2 = tech_session.post(f"{API}/tech/jobs/{jid}/complete", timeout=15)
            assert r2.status_code == 200, f"expected 200 after photos, got {r2.status_code} {r2.text}"
            body = r2.json()
            assert body.get("invoice_id"), f"invoice_id missing: {body}"
        finally:
            # Restore: flag OFF, revert job, cleanup invoice + photos
            self._set_require_photos(admin_session, False)
            try:
                admin_session.put(f"{API}/jobs/{jid}", json={"status": original_status})
                invs = admin_session.get(f"{API}/invoices").json() or []
                for inv in invs:
                    if inv.get("job_id") == jid and inv.get("auto_created_source"):
                        admin_session.delete(f"{API}/invoices/{inv['id']}")
            except Exception:
                pass


# ============================================================
# #4 Invoice payment reminders at +3d / +7d
# ============================================================
class TestInvoicePaymentReminders:
    def test_3d_then_7d_reminders_idempotent(self, admin_session):
        # Need direct DB access — but motor binds to first loop, so we create
        # a fresh client inside this test's asyncio.run() loop.
        from motor.motor_asyncio import AsyncIOMotorClient
        from server import _process_invoice_payment_reminders
        import asyncio

        iid = f"TEST_iter25_reminder_{uuid.uuid4().hex[:8]}"
        now = datetime.now(timezone.utc)
        four_days_ago = (now - timedelta(days=4)).date().isoformat()
        eight_days_ago = (now - timedelta(days=8)).date().isoformat()

        invoice = {
            "id": iid,
            "owner_id": "test-iter25",
            "tenant_id": "smw",
            "invoice_no": "TEST-REM-001",
            "public_token": "tok_test_iter25",
            "kind": "standard",
            "status": "unpaid",
            "customer_name": "Reminder Tester",
            "customer_email": "TEST_iter25_reminder@example.com",
            "customer_phone": "+15555550199",
            "line_items": [{"description": "x", "qty": 1, "price": 100, "discount_amount": 0, "tax_percent": 13}],
            "amount": 113.0,
            "currency": "CAD",
            "due_date": four_days_ago,
            "created_at": now.isoformat(),
        }

        async def _run():
            # Re-create the module-level `db` on the current loop so motor
            # ops run on this loop and not a closed one from TestClient.
            fresh_client = AsyncIOMotorClient(os.environ["MONGO_URL"])
            fresh_db = fresh_client[os.environ["DB_NAME"]]
            with patch.object(srv, "db", fresh_db):
                await fresh_db.invoices.insert_one(invoice)
                try:
                    # Run #1: expect 3d reminder sent, 7d unset
                    with patch.object(srv, "_send_customer_email", new_callable=AsyncMock) as mock_email, \
                         patch.object(srv, "send_sms_safe") as mock_sms, \
                         patch.object(srv, "_branding_for", new_callable=AsyncMock, return_value={"name": "Simcoe Mobile Wash", "phone": "705-431-6653"}):
                        await _process_invoice_payment_reminders()
                        assert mock_email.await_count == 1, f"expected 1 email for 3d, got {mock_email.await_count}"
                        assert mock_sms.call_count == 1, f"expected 1 sms for 3d, got {mock_sms.call_count}"

                    fresh = await fresh_db.invoices.find_one({"id": iid}, {"_id": 0})
                    assert fresh.get("reminder_3d_sent_at"), "reminder_3d_sent_at should be set"
                    assert not fresh.get("reminder_7d_sent_at"), "reminder_7d_sent_at should NOT be set yet"

                    # Bump due_date to today-8 days → expect 7d reminder
                    await fresh_db.invoices.update_one({"id": iid}, {"$set": {"due_date": eight_days_ago}})
                    with patch.object(srv, "_send_customer_email", new_callable=AsyncMock) as mock_email2, \
                         patch.object(srv, "send_sms_safe") as mock_sms2, \
                         patch.object(srv, "_branding_for", new_callable=AsyncMock, return_value={"name": "Simcoe Mobile Wash"}):
                        await _process_invoice_payment_reminders()
                        assert mock_email2.await_count == 1, f"expected 1 email for 7d, got {mock_email2.await_count}"
                        assert mock_sms2.call_count == 1, f"expected 1 sms for 7d, got {mock_sms2.call_count}"

                    fresh2 = await fresh_db.invoices.find_one({"id": iid}, {"_id": 0})
                    assert fresh2.get("reminder_7d_sent_at"), "reminder_7d_sent_at should be set after second run"

                    # Re-invoke: NO new sends (idempotent)
                    with patch.object(srv, "_send_customer_email", new_callable=AsyncMock) as mock_email3, \
                         patch.object(srv, "send_sms_safe") as mock_sms3, \
                         patch.object(srv, "_branding_for", new_callable=AsyncMock, return_value={"name": "Simcoe Mobile Wash"}):
                        await _process_invoice_payment_reminders()
                        assert mock_email3.await_count == 0, "idempotency broken — email re-fired"
                        assert mock_sms3.call_count == 0, "idempotency broken — sms re-fired"
                finally:
                    await fresh_db.invoices.delete_one({"id": iid})
            fresh_client.close()

        # Use a dedicated new event loop — a prior test may have left a portal loop alive.
        loop = asyncio.new_event_loop()
        try:
            loop.run_until_complete(_run())
        finally:
            loop.close()


# ============================================================
# #5 Good/Better/Best tiered estimates
# ============================================================
class TestTieredEstimates:
    def _make_tiers_payload(self):
        return {
            "customer_name": "TEST_iter25 Tier Cust",
            "customer_snapshot": {"name": "TEST_iter25 Tier Cust", "email": "TEST_iter25_tier@example.com"},
            "job_name": "TEST_iter25 GBB",
            "status": "draft",
            "line_items": [
                {"description": "Placeholder", "qty": 1, "price": 0, "discount_amount": 0, "tax_percent": 13.0}
            ],
            "tiers": [
                {"label": "Good", "line_items": [
                    {"description": "Basic", "qty": 1, "price": 100, "discount_amount": 0, "tax_percent": 13.0}
                ]},
                {"label": "Better", "badge": "Most popular", "line_items": [
                    {"description": "Premium", "qty": 1, "price": 150, "discount_amount": 0, "tax_percent": 13.0}
                ]},
                {"label": "Best", "line_items": [
                    {"description": "Deluxe", "qty": 1, "price": 250, "discount_amount": 0, "tax_percent": 13.0}
                ]},
            ],
        }

    def test_create_get_and_approve_gbb_flow(self, admin_session):
        # Create
        r = admin_session.post(f"{API}/estimates", json=self._make_tiers_payload(), timeout=15)
        assert r.status_code in (200, 201), r.text
        est = r.json()
        eid = est["id"]
        token = est.get("public_token")
        assert token, "estimate must have public_token"

        try:
            # GET public — should return tiers
            r2 = requests.get(f"{API}/public/estimate/{eid}", params={"token": token}, timeout=15)
            assert r2.status_code == 200, r2.text
            pub = r2.json()
            tiers = pub.get("tiers") or []
            assert len(tiers) == 3, f"expected 3 tiers, got {len(tiers)}"
            labels = [t.get("label") for t in tiers]
            assert labels == ["Good", "Better", "Best"], labels

            # Approve WITHOUT selected_tier_index → 400
            r3 = requests.post(
                f"{API}/public/estimate/{eid}/approve",
                json={"token": token, "signature_name": "Pat Tester"},
                timeout=15,
            )
            assert r3.status_code == 400, f"expected 400, got {r3.status_code} {r3.text}"
            assert "select" in (r3.json().get("detail") or "").lower()

            # Approve WITH selected_tier_index=1 (Better)
            r4 = requests.post(
                f"{API}/public/estimate/{eid}/approve",
                json={"token": token, "signature_name": "Pat Tester", "selected_tier_index": 1},
                timeout=15,
            )
            assert r4.status_code == 200, r4.text
            body = r4.json()
            assert body.get("status") == "approved"
            wo_id = body.get("work_order_id")
            assert wo_id, "work order should be created"

            # Re-fetch estimate (admin) — verify line items + grand_total + selected label
            r5 = admin_session.get(f"{API}/estimates/{eid}", timeout=15)
            assert r5.status_code == 200
            est2 = r5.json()
            assert est2.get("selected_tier_label") == "Better"
            assert est2.get("selected_tier_index") == 1
            assert len(est2["line_items"]) == 1
            assert abs(float(est2["line_items"][0]["price"]) - 150.0) < 0.01
            # grand_total: $150 + 13% tax = 169.50
            assert abs(float(est2["grand_total"]) - 169.50) < 0.01, \
                f"expected grand_total=169.50, got {est2.get('grand_total')}"

            # Work order carries the same total
            wos = admin_session.get(f"{API}/jobs").json() or []
            wo = next((w for w in wos if w.get("id") == wo_id), None)
            assert wo, "work order not found"
            # WO 'price' should be 169.50 (the locked Better total) or close
            assert abs(float(wo.get("price") or 0) - 169.50) < 0.01, \
                f"work order price expected 169.50, got {wo.get('price')}"
        finally:
            # cleanup estimate + any created work order/invoice
            try:
                est_fresh = admin_session.get(f"{API}/estimates/{eid}").json() or {}
                wo_id = est_fresh.get("work_order_id") or (r4.json().get("work_order_id") if 'r4' in dir() else None)
                if wo_id:
                    admin_session.delete(f"{API}/jobs/{wo_id}")
            except Exception:
                pass
            try:
                admin_session.delete(f"{API}/estimates/{eid}")
            except Exception:
                pass
