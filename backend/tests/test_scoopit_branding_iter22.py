"""Iteration 22 — Scoop It tenant branding across all outbound PDFs + public estimate flow.

Verifies that non-SMW tenants (Scoop It) render their own logo, name, phone — and
that the bundled SMW PNG is NOT embedded in those PDFs.
"""

from __future__ import annotations

import hashlib
import io
import os
import re

import pytest
import requests
from pypdf import PdfReader

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "").rstrip("/") or "https://multi-brand-dispatch.preview.emergentagent.com"
API = f"{BASE_URL}/api"

ADMIN_EMAIL = "steve@simcoemobilewash.com"
ADMIN_PASS = "Harman68#"

SCOOPIT_EST_ID = "0fb0b5f2-6f71-446f-8407-ce690966a609"
SCOOPIT_EST_TOKEN = "negM49eg8Z7lC0vlN1PrFAarTBRItO2j"
SCOOPIT_JOB_ID = "17485df0-2945-465b-97e9-bed78fdc8253"
SMW_EST_ID = "8300eaae-a9f5-4d71-b59d-d5dc70487a59"

SMW_LOGO_PATH = "/app/backend/static/smw-logo.png"


# ----------------------------- fixtures ---------------------------------------


@pytest.fixture(scope="module")
def smw_logo_md5():
    with open(SMW_LOGO_PATH, "rb") as f:
        return hashlib.md5(f.read()).hexdigest()


@pytest.fixture(scope="module")
def session():
    s = requests.Session()
    r = s.post(f"{API}/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASS}, timeout=15)
    assert r.status_code == 200, f"login failed {r.status_code} {r.text}"
    return s


@pytest.fixture(autouse=True)
def revert_scoopit_estimate_status():
    """After approving the Scoop It estimate, revert status -> 'draft' so the
    test can be re-run idempotently."""
    yield
    try:
        from pymongo import MongoClient
        cli = MongoClient(os.environ["MONGO_URL"])
        cli[os.environ["DB_NAME"]].estimates.update_one(
            {"id": SCOOPIT_EST_ID},
            {"$set": {"status": "draft"}, "$unset": {"approved_at": "", "signature_name": ""}},
        )
        # also delete any auto-created work order for this estimate
        cli[os.environ["DB_NAME"]].jobs.delete_many({"estimate_id": SCOOPIT_EST_ID, "status": "to_schedule"})
    except Exception as e:
        print("cleanup failed:", e)


# ----------------------------- helpers ----------------------------------------


def _extract_pdf_text(pdf_bytes: bytes) -> str:
    reader = PdfReader(io.BytesIO(pdf_bytes))
    txt = []
    for p in reader.pages:
        try:
            txt.append(p.extract_text() or "")
        except Exception:
            pass
    return "\n".join(txt).upper()


def _embedded_image_hashes(pdf_bytes: bytes) -> set:
    """Return md5 hashes of every embedded image in the PDF."""
    reader = PdfReader(io.BytesIO(pdf_bytes))
    hashes = set()
    for page in reader.pages:
        try:
            for img in page.images:
                hashes.add(hashlib.md5(img.data).hexdigest())
        except Exception:
            pass
    return hashes


# ============================ TESTS ===========================================


class TestPublicEstimateBranding:
    """GET /api/public/estimate/{id}?token= must embed `branding`."""

    def test_public_estimate_returns_scoopit_branding(self):
        r = requests.get(f"{API}/public/estimate/{SCOOPIT_EST_ID}?token={SCOOPIT_EST_TOKEN}", timeout=15)
        assert r.status_code == 200, r.text
        data = r.json()
        assert data.get("estimate_no") == "EST-2470"
        b = data.get("branding")
        assert isinstance(b, dict), "branding missing"
        # required keys
        for k in ("name", "logo_url", "phone", "phone_e164", "email"):
            assert k in b, f"branding missing key {k}"
        # name + logo
        assert b["name"] == "Scoop It", f"name was {b['name']!r}"
        assert "0hi3yrg9" in (b.get("logo_url") or ""), f"logo_url={b.get('logo_url')!r}"
        # SMW phone must NOT leak
        assert "705-431-6653" not in (b.get("phone") or "")
        assert "705-431-6653" not in (b.get("phone_e164") or "")


class TestPublicEstimatePDF:
    """GET /api/public/estimate/{id}/pdf — Scoop It branding inside the PDF."""

    def test_filename_brand_prefix(self):
        r = requests.get(f"{API}/public/estimate/{SCOOPIT_EST_ID}/pdf?token={SCOOPIT_EST_TOKEN}", timeout=30)
        assert r.status_code == 200
        cd = r.headers.get("Content-Disposition", "")
        m = re.search(r'filename="([^"]+)"', cd)
        assert m, f"no filename in {cd}"
        fn = m.group(1)
        assert fn.startswith("ScoopIt-Estimate-"), f"filename was {fn!r}"
        assert fn.endswith(".pdf")

    def test_pdf_text_says_scoop_it(self):
        r = requests.get(f"{API}/public/estimate/{SCOOPIT_EST_ID}/pdf?token={SCOOPIT_EST_TOKEN}", timeout=30)
        assert r.status_code == 200
        assert r.content.startswith(b"%PDF-")
        text = _extract_pdf_text(r.content)
        assert "SCOOP IT" in text, f"PDF text missing SCOOP IT; first 400 chars: {text[:400]!r}"
        assert "SIMCOE MOBILE WASH" not in text, f"SMW name leaked into Scoop It PDF: {text[:400]!r}"
        # no SMW phone leak
        assert "705-431-6653" not in text, f"SMW phone leaked into Scoop It PDF: {text[:600]!r}"
        # no SMW email leak (case-insensitive — text is uppercased)
        assert "INFO@SIMCOEMOBILEWASH.COM" not in text, f"SMW email leaked into Scoop It PDF: {text[:600]!r}"

    def test_pdf_embeds_scoopit_logo_not_smw_png(self, smw_logo_md5):
        r = requests.get(f"{API}/public/estimate/{SCOOPIT_EST_ID}/pdf?token={SCOOPIT_EST_TOKEN}", timeout=30)
        assert r.status_code == 200
        embedded = _embedded_image_hashes(r.content)
        assert embedded, "no images extracted from PDF"
        assert smw_logo_md5 not in embedded, (
            f"SMW logo bytes md5={smw_logo_md5} embedded in Scoop It PDF; embedded={embedded}"
        )


class TestAdminEstimatePDF:
    """Admin GET /api/estimates/{id}/pdf — filename + logo per tenant."""

    def test_scoopit_admin_pdf(self, session, smw_logo_md5):
        r = session.get(f"{API}/estimates/{SCOOPIT_EST_ID}/pdf", timeout=30)
        assert r.status_code == 200, r.text
        cd = r.headers.get("Content-Disposition", "")
        assert "ScoopIt-Estimate-" in cd, cd
        text = _extract_pdf_text(r.content)
        assert "SCOOP IT" in text
        assert "SIMCOE MOBILE WASH" not in text
        embedded = _embedded_image_hashes(r.content)
        assert smw_logo_md5 not in embedded

    def test_smw_admin_pdf(self, session):
        r = session.get(f"{API}/estimates/{SMW_EST_ID}/pdf", timeout=30)
        assert r.status_code == 200, r.text
        cd = r.headers.get("Content-Disposition", "")
        # Iter23 strict: filename must now be exactly 'SMW-Estimate-…' (not the
        # old 'SimcoeMobileWash-Estimate-…') per the review request.
        m = re.search(r'filename="([^"]+)"', cd)
        assert m, cd
        fn = m.group(1)
        assert fn.startswith("SMW-Estimate-"), f"filename was {fn!r} (expected 'SMW-Estimate-…')"
        assert fn.endswith(".pdf")
        # Regression: SMW PDF must still carry full SMW chrome (fallback only
        # kicks in for non-SMW tenants with sparse branding).
        text = _extract_pdf_text(r.content)
        assert "SIMCOE MOBILE WASH" in text, f"SMW name missing from SMW PDF: {text[:400]!r}"
        assert "705-431-6653" in text, f"SMW phone missing from SMW PDF: {text[:600]!r}"
        assert "INFO@SIMCOEMOBILEWASH.COM" in text, f"SMW email missing from SMW PDF: {text[:600]!r}"


class TestWorkOrderPDF:
    """/api/jobs/{id}/pdf — Scoop It logo + filename."""

    def test_scoopit_work_order(self, session, smw_logo_md5):
        r = session.get(f"{API}/jobs/{SCOOPIT_JOB_ID}/pdf", timeout=30)
        assert r.status_code == 200, r.text
        cd = r.headers.get("Content-Disposition", "")
        m = re.search(r'filename="([^"]+)"', cd)
        assert m, cd
        fn = m.group(1)
        assert fn.startswith("ScoopIt-Work-Order-"), f"filename={fn!r}"
        assert fn.endswith(".pdf")
        text = _extract_pdf_text(r.content)
        assert "SCOOP IT" in text, text[:400]
        assert "SIMCOE MOBILE WASH" not in text
        # No SMW phone/email leak in work-order footer either (iter23)
        assert "705-431-6653" not in text, f"SMW phone leaked into Scoop It WO PDF: {text[:600]!r}"
        assert "INFO@SIMCOEMOBILEWASH.COM" not in text, f"SMW email leaked into Scoop It WO PDF: {text[:600]!r}"
        embedded = _embedded_image_hashes(r.content)
        assert smw_logo_md5 not in embedded


class TestInvoicePDFFilenames:
    """/api/invoices/{id}/pdf filename brand prefix. No pre-existing invoice
    in either tenant — create a minimal one via admin route, then clean up."""

    def _make_invoice(self, session) -> str:
        payload = {
            "customer_name": "TEST_BrandSlug Customer",
            "customer_email": "t@example.com",
            "amount": 100.0,
            "currency": "CAD",
            "line_items": [{"name": "Test", "qty": 1, "unit_price": 100, "line_total": 100}],
        }
        r = session.post(f"{API}/invoices", json=payload, timeout=15)
        assert r.status_code in (200, 201), r.text
        return r.json()["id"]

    def test_smw_invoice_filename(self, session):
        # steve's active tenant is smw → new invoice is SMW
        iid = self._make_invoice(session)
        try:
            r = session.get(f"{API}/invoices/{iid}/pdf", timeout=30)
            assert r.status_code == 200, r.text
            cd = r.headers.get("Content-Disposition", "")
            # Iter23 strict: must now be exactly "SMW-Invoice-…"
            m = re.search(r'filename="([^"]+)"', cd)
            assert m, cd
            fn = m.group(1)
            assert fn.startswith("SMW-Invoice-"), f"filename was {fn!r} (expected 'SMW-Invoice-…')"
            assert fn.endswith(".pdf")
        finally:
            session.delete(f"{API}/invoices/{iid}")


class TestApproveStillWorks:
    """Customer can still approve the Scoop It estimate end-to-end."""

    def test_approve_scoopit_estimate(self):
        body = {"token": SCOOPIT_EST_TOKEN, "signature_name": "TEST_Scoop Customer"}
        r = requests.post(f"{API}/public/estimate/{SCOOPIT_EST_ID}/approve", json=body, timeout=20)
        assert r.status_code == 200, r.text
        data = r.json()
        assert data.get("status") == "approved"
        # Verify persistence via public GET
        g = requests.get(f"{API}/public/estimate/{SCOOPIT_EST_ID}?token={SCOOPIT_EST_TOKEN}", timeout=15).json()
        assert g.get("status") == "approved"
        assert (g.get("signature_name") or "").startswith("TEST_Scoop")
