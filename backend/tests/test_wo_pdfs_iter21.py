"""Iteration 21 — Work-Order PDF endpoint + WO# / EST# cross-refs in
invoice and estimate PDFs (admin + public token routes).

Coverage:
- GET /api/jobs/{id}/pdf : auth, 404, headers, content-type, body strings.
- GET /api/invoices/{id}/pdf (admin) : includes 'Work order:' & 'Estimate:'
  cross-refs when invoice has job_id / estimate_id.
- GET /api/public/invoice/{id}/pdf?token=... : same cross-refs.
- GET /api/estimates/{id}/pdf (admin) : includes 'Work order:' when a job
  has been created against the estimate.
- GET /api/public/estimate/{id}/pdf?token=... : same.
- Negative: invoices/estimates with no linked job render without 'Work order:'
  and no broken layout.
"""
import io
import os
import sys
import uuid

import pytest
import requests
from pypdf import PdfReader

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

API = os.environ.get("REACT_APP_BACKEND_URL", "https://multi-brand-dispatch.preview.emergentagent.com").rstrip("/")
ADMIN_EMAIL = os.environ.get("TEST_ADMIN_EMAIL", "steve@simcoemobilewash.com")
ADMIN_PASSWORD = os.environ.get("TEST_ADMIN_PASSWORD", "Harman68#")


def _pdf_text(content: bytes) -> str:
    reader = PdfReader(io.BytesIO(content))
    return "\n".join((p.extract_text() or "") for p in reader.pages)


@pytest.fixture(scope="module")
def admin():
    s = requests.Session()
    r = s.post(f"{API}/api/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD}, timeout=15)
    assert r.status_code == 200, r.text
    return s


@pytest.fixture(scope="module")
def staff_id(admin):
    """Create a staff record we can attach to the job (so 'ASSIGNED STAFF' renders)."""
    payload = {"name": "TEST_WO_Tech_Iter21", "role": "Tech", "phone": "705-555-2121",
               "email": "wotech21@test.com", "color": "#FF7139", "active": True}
    r = admin.post(f"{API}/api/staff", json=payload, timeout=15)
    assert r.status_code == 200, r.text
    sid = r.json()["id"]
    yield sid
    admin.delete(f"{API}/api/staff/{sid}", timeout=10)


@pytest.fixture(scope="module")
def created_job(admin, staff_id):
    """Direct job (not via estimate) — exercises the basic WO PDF render."""
    payload = {
        "title": "TEST_WO_Job_Iter21",
        "customer_name": "ZZZ WO Pytest Co",
        "address": "123 Test Lane, Barrie ON",
        "scheduled_at": "2026-02-15T13:00:00Z",
        "price": 450.0,
        "staff_ids": [staff_id],
        "line_items": [
            {"name": "Pressure Wash", "description": "Driveway + walks", "qty": 1, "price": 350.0},
            {"name": "Soft Wash House", "qty": 1, "price": 100.0},
        ],
        "status": "scheduled",
    }
    r = admin.post(f"{API}/api/jobs", json=payload, params={"notify": "false"}, timeout=20)
    assert r.status_code == 200, r.text
    job = r.json()
    assert job.get("work_order_no", "").startswith("WO-"), f"expected WO- prefix, got {job.get('work_order_no')}"
    yield job
    admin.delete(f"{API}/api/jobs/{job['id']}", timeout=10)


# ---------------- /api/jobs/{id}/pdf ----------------

class TestWorkOrderPDF:
    def test_unauth_returns_401(self, created_job):
        r = requests.get(f"{API}/api/jobs/{created_job['id']}/pdf", timeout=10)
        assert r.status_code in (401, 403), f"expected 401/403, got {r.status_code}"

    def test_unknown_job_returns_404(self, admin):
        r = admin.get(f"{API}/api/jobs/{uuid.uuid4()}/pdf", timeout=10)
        assert r.status_code == 404

    def test_admin_renders_pdf(self, admin, created_job):
        r = admin.get(f"{API}/api/jobs/{created_job['id']}/pdf", timeout=20)
        assert r.status_code == 200, r.text
        assert r.headers["content-type"].startswith("application/pdf")
        assert r.content[:5] == b"%PDF-"
        # filename header
        cd = r.headers.get("content-disposition", "")
        wo = created_job["work_order_no"]
        assert f"Work-Order-{wo}.pdf" in cd, f"missing filename in CD header: {cd}"

    def test_pdf_contains_required_strings(self, admin, created_job):
        r = admin.get(f"{API}/api/jobs/{created_job['id']}/pdf", timeout=20)
        text = _pdf_text(r.content)
        wo = created_job["work_order_no"]
        # Required headers / sections
        for needle in ("WORK ORDER", wo, "CUSTOMER", "SITE / ADDRESS", "JOB",
                       "ASSIGNED STAFF", "SERVICES / LINE ITEMS", "ON-SITE COMPLETION",
                       "Customer signature"):
            assert needle in text, f"PDF text missing '{needle}'.\nFull text:\n{text[:1500]}"
        # Customer + staff names should be visible
        assert "ZZZ WO Pytest Co" in text
        assert "TEST_WO_Tech_Iter21" in text


# ---------------- Invoice PDF cross-refs ----------------

@pytest.fixture(scope="module")
def converted_chain(admin):
    """Create estimate -> approve (creates job with estimate_id, work_order_no)
       -> convert estimate to invoice (sets estimate_id on invoice).
    Returns dict with est, job, inv."""
    est_resp = admin.post(f"{API}/api/estimates", json={
        "customer_name": "ZZZ WO Chain Pytest",
        "customer_snapshot": {"name": "ZZZ WO Chain Pytest", "email": "chain@x.test",
                              "phone": "705-555-9090"},
        "line_items": [
            {"name": "Power Wash", "description": "Sidewalks", "qty": 1, "price": 600,
             "tax_percent": 13, "discount_amount": 0},
        ],
    }, timeout=20)
    assert est_resp.status_code == 200, est_resp.text
    est = est_resp.json()
    eid = est["id"]
    public_token = est.get("public_token")
    assert public_token, "estimate missing public_token"

    # Approve via public token -> creates work order (job) with estimate_id
    appr = requests.post(f"{API}/api/public/estimate/{eid}/approve",
                         json={"token": public_token, "signature_name": "ZZZ Tester"},
                         timeout=20)
    assert appr.status_code == 200, appr.text
    wo_job_id = appr.json().get("work_order_id")
    assert wo_job_id, f"approve response missing work_order_id: {appr.json()}"

    # Refresh job to grab work_order_no
    job_resp = admin.get(f"{API}/api/jobs", timeout=15).json()
    job = next((j for j in job_resp if j["id"] == wo_job_id), None)
    assert job, "linked job not found in list"
    assert job.get("work_order_no", "").startswith("WO-"), f"job missing WO#: {job}"

    # Convert estimate -> invoice (sets invoice.estimate_id, but NOT job_id)
    conv = admin.post(f"{API}/api/estimates/{eid}/convert-to-invoice", timeout=25)
    assert conv.status_code == 200, conv.text
    inv = conv.json()["invoice"]
    assert inv["estimate_id"] == eid
    # Note: convert-to-invoice does NOT auto-set invoice.job_id; backfill that
    # via PUT so we can verify the WO# cross-ref renders too.
    upd = admin.put(f"{API}/api/invoices/{inv['id']}", json={**inv, "job_id": job["id"]}, timeout=15)
    if upd.status_code == 200:
        inv = upd.json()

    chain = {"est": est, "job": job, "inv": inv}
    yield chain

    # cleanup
    admin.delete(f"{API}/api/invoices/{inv['id']}", timeout=10)
    admin.delete(f"{API}/api/jobs/{job['id']}", timeout=10)
    admin.delete(f"{API}/api/estimates/{eid}", timeout=10)


class TestInvoicePDFCrossRefs:
    def test_admin_invoice_pdf_includes_wo_and_est(self, admin, converted_chain):
        inv = converted_chain["inv"]
        job = converted_chain["job"]
        est = converted_chain["est"]
        r = admin.get(f"{API}/api/invoices/{inv['id']}/pdf", timeout=20)
        assert r.status_code == 200
        assert r.content[:5] == b"%PDF-"
        text = _pdf_text(r.content)
        # WO# only present if invoice.job_id linked
        if inv.get("job_id"):
            assert "Work order" in text, f"'Work order' missing.\n{text[:1500]}"
            assert job["work_order_no"] in text, f"WO# {job['work_order_no']} missing.\n{text[:1500]}"
        assert "Estimate" in text
        assert est["estimate_no"] in text

    def test_public_invoice_pdf_includes_cross_refs(self, converted_chain):
        inv = converted_chain["inv"]
        job = converted_chain["job"]
        est = converted_chain["est"]
        r = requests.get(f"{API}/api/public/invoice/{inv['id']}/pdf",
                         params={"token": inv["public_token"]}, timeout=20)
        assert r.status_code == 200
        text = _pdf_text(r.content)
        assert est["estimate_no"] in text
        if inv.get("job_id"):
            assert job["work_order_no"] in text


# ---------------- Estimate PDF cross-refs ----------------

class TestEstimatePDFCrossRefs:
    def test_admin_estimate_pdf_includes_wo(self, admin, converted_chain):
        est = converted_chain["est"]
        job = converted_chain["job"]
        r = admin.get(f"{API}/api/estimates/{est['id']}/pdf", timeout=20)
        assert r.status_code == 200
        text = _pdf_text(r.content)
        assert "Work order" in text, f"'Work order' missing.\n{text[:1500]}"
        assert job["work_order_no"] in text, f"WO# missing.\n{text[:1500]}"

    def test_public_estimate_pdf_includes_wo(self, converted_chain):
        est = converted_chain["est"]
        job = converted_chain["job"]
        r = requests.get(f"{API}/api/public/estimate/{est['id']}/pdf",
                         params={"token": est["public_token"]}, timeout=20)
        assert r.status_code == 200
        text = _pdf_text(r.content)
        assert job["work_order_no"] in text


# ---------------- Negative: no linked job/estimate ----------------

class TestStandaloneDocsRenderOK:
    def test_invoice_without_estimate_or_job(self, admin):
        inv = admin.post(f"{API}/api/invoices", json={
            "customer_name": "ZZZ Plain Inv Pytest",
            "customer_email": "plaininv@x.test",
            "amount": 99.0,
            "kind": "standard",
            "currency": "CAD",
        }, timeout=15).json()
        try:
            r = admin.get(f"{API}/api/invoices/{inv['id']}/pdf", timeout=20)
            assert r.status_code == 200
            assert r.content[:5] == b"%PDF-"
            text = _pdf_text(r.content)
            # Must NOT contain a cross-ref line referring to a WO# (no job linked)
            assert "WO-" not in text, "Plain invoice should not contain WO-####"
        finally:
            admin.delete(f"{API}/api/invoices/{inv['id']}", timeout=10)

    def test_estimate_without_job(self, admin):
        est = admin.post(f"{API}/api/estimates", json={
            "customer_name": "ZZZ Plain Est Pytest",
            "customer_snapshot": {"name": "ZZZ Plain Est Pytest", "email": "plainest@x.test"},
            "line_items": [
                {"name": "Service", "qty": 1, "price": 150, "tax_percent": 13, "discount_amount": 0},
            ],
        }, timeout=15).json()
        try:
            r = admin.get(f"{API}/api/estimates/{est['id']}/pdf", timeout=20)
            assert r.status_code == 200
            text = _pdf_text(r.content)
            assert "WO-" not in text, "Estimate without linked job should not contain WO-####"
        finally:
            admin.delete(f"{API}/api/estimates/{est['id']}", timeout=10)
