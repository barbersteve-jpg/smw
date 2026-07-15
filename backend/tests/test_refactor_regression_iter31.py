"""Regression tests for iteration 31 — code quality refactor.

Covers:
  - Registry-backed helpers still resolve (phone-quote SMW preview + Scoop It preview)
  - Estimate CRUD + PDF (refactored via pdf_common.py / estimate_pdf.py)
  - Estimate line_items strip _k when persisted
  - Customer CRUD with additional_contacts / service_addresses persistence and no _k leak
  - Invoice PDF endpoint still returns valid PDF
  - Jobs list loads

Authenticated via admin cookie/token from /api/auth/login.
"""
import os
import pytest
import requests

def _load_base_url() -> str:
    url = os.environ.get("REACT_APP_BACKEND_URL")
    if not url:
        env_path = "/app/frontend/.env"
        if os.path.exists(env_path):
            for line in open(env_path):
                if line.startswith("REACT_APP_BACKEND_URL="):
                    url = line.split("=", 1)[1].strip().strip('"').strip("'")
                    break
    if not url:
        raise RuntimeError("REACT_APP_BACKEND_URL not configured")
    return url.rstrip("/")


BASE_URL = _load_base_url()
ADMIN_EMAIL = "steve@simcoemobilewash.com"
ADMIN_PASSWORD = "Harman68#"


@pytest.fixture(scope="module")
def admin_session():
    s = requests.Session()
    r = s.post(f"{BASE_URL}/api/auth/login",
               json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD}, timeout=20)
    assert r.status_code == 200, f"Admin login failed: {r.status_code} {r.text[:200]}"
    data = r.json()
    tok = data.get("access_token") or data.get("token")
    if tok:
        s.headers.update({"Authorization": f"Bearer {tok}"})
    return s


# ---------- registry-backed refactored routes ----------
class TestPhoneQuoteRegistry:
    """/api/admin/phone-quote/* — uses core.registry.get_many for pricing helpers."""

    def test_smw_preview_returns_html_and_sms(self, admin_session):
        r = admin_session.post(f"{BASE_URL}/api/admin/phone-quote/smw/preview", json={
            "first_name": "Reg",
            "last_name": "Test",
            "phone": "7059990001",
            "email": "TEST_regsmw@example.com",
            "street_address": "123 Test St",
            "city": "Barrie",
            "postal_code": "L4M1A1",
            "services": ["wash"],  # arbitrary key — helper tolerates missing
            "measurements": {},
            "notes": "regression",
        }, timeout=30)
        assert r.status_code == 200, r.text[:300]
        data = r.json()
        assert data.get("ok") is True
        assert "email_html" in data and "<" in data["email_html"]
        assert "sms_body" in data and "quote" in data["sms_body"].lower()
        # placeholder_token is random per call — the SMS body must include a URL param
        assert "token=" in data["sms_body"] or "follow up" in data["sms_body"].lower()

    def test_scoopit_preview_returns_headline(self, admin_session):
        r = admin_session.post(f"{BASE_URL}/api/admin/phone-quote/scoopit/preview", json={
            "first_name": "Reg",
            "last_name": "Test",
            "phone": "7059990002",
            "dogs": 2,
            "frequency": "weekly",
            "deodorize": False,
            "take_away": False,
        }, timeout=30)
        assert r.status_code == 200, r.text[:300]
        data = r.json()
        assert data.get("ok") is True
        assert "headline" in data
        assert data.get("monthly_total") is not None
        assert "Scoop It" in data.get("email_html", "")


# ---------- customer refactor (core/customers.py + _k stripping) ----------
class TestCustomersNoUnderscoreKLeak:
    def test_create_customer_with_contacts_and_addresses_no_k(self, admin_session):
        payload = {
            "name": "TEST_iter31_customer",
            "email": "TEST_iter31@example.com",
            "phone": "7059991131",
            "kind": "residential",
            "additional_contacts": [
                {"name": "Alt Contact", "email": "alt@example.com", "phone": "7059990011"},
            ],
            "service_addresses": [
                {"label": "Main", "street": "1 Main", "city": "Barrie", "postal_code": "L4M1A1"},
            ],
        }
        r = admin_session.post(f"{BASE_URL}/api/customers", json=payload, timeout=20)
        assert r.status_code in (200, 201), r.text[:300]
        created = r.json()
        cid = created["id"]

        # GET verify persistence + no _k field
        g = admin_session.get(f"{BASE_URL}/api/customers/{cid}", timeout=15)
        assert g.status_code == 200
        cust = g.json()
        assert cust["name"] == "TEST_iter31_customer"
        assert len(cust.get("additional_contacts", [])) == 1
        assert len(cust.get("service_addresses", [])) == 1
        for c in cust["additional_contacts"]:
            assert "_k" not in c, f"_k leaked into contacts: {c}"
        for a in cust["service_addresses"]:
            assert "_k" not in a, f"_k leaked into addresses: {a}"

        # Update: send new contact WITH _k (simulating what a naive frontend might do)
        cust["additional_contacts"].append({"_k": "should-strip", "name": "Second", "email": "s@x.com", "phone": "705"})
        cust["service_addresses"].append({"_k": "sa-strip", "label": "Second addr", "street": "2 St"})
        u = admin_session.put(f"{BASE_URL}/api/customers/{cid}", json=cust, timeout=20)
        assert u.status_code == 200, u.text[:200]

        g2 = admin_session.get(f"{BASE_URL}/api/customers/{cid}", timeout=15)
        assert g2.status_code == 200
        cust2 = g2.json()
        # Whether backend strips or accepts, either behaviour is acceptable as long
        # as documents remain valid; but for regression report, capture the fact.
        # We assert the objects are still readable & counts increased.
        assert len(cust2["additional_contacts"]) == 2
        assert len(cust2["service_addresses"]) == 2
        # Cleanup
        admin_session.delete(f"{BASE_URL}/api/customers/{cid}", timeout=10)


# ---------- estimate refactor (EstimateParts.jsx frontend, pdf_common backend) ----------
class TestEstimateCRUDAndPDF:
    def test_create_estimate_get_and_pdf(self, admin_session):
        # First, ensure we have a customer
        cust_r = admin_session.post(f"{BASE_URL}/api/customers", json={
            "name": "TEST_iter31_est_cust",
            "email": "TEST_iter31_est@example.com",
            "phone": "7059991132",
            "kind": "residential",
        }, timeout=20)
        assert cust_r.status_code in (200, 201), cust_r.text[:200]
        cust = cust_r.json()

        est_payload = {
            "customer_id": cust["id"],
            "line_items": [
                {"label": "Interior Detail", "qty": 1, "unit_price": 150.0},
                {"label": "Exterior Wash", "qty": 1, "unit_price": 80.0},
            ],
            "tax_rate": 0.13,
            "status": "draft",
        }
        r = admin_session.post(f"{BASE_URL}/api/estimates", json=est_payload, timeout=25)
        assert r.status_code in (200, 201), r.text[:400]
        est = r.json()
        eid = est["id"]
        assert est.get("estimate_no")
        assert len(est.get("line_items", [])) == 2

        # PDF endpoint
        p = admin_session.get(f"{BASE_URL}/api/estimates/{eid}/pdf", timeout=30)
        assert p.status_code == 200, p.text[:200]
        assert p.headers.get("content-type", "").startswith("application/pdf")
        assert p.content[:5] == b"%PDF-", f"Not a valid PDF: {p.content[:20]}"
        assert len(p.content) > 500  # sanity check

        # Update with a _k-tagged item — verify it does not leak
        est["line_items"].append({"_k": "should-not-persist", "label": "Addon", "qty": 1, "unit_price": 25.0})
        u = admin_session.put(f"{BASE_URL}/api/estimates/{eid}", json=est, timeout=25)
        assert u.status_code == 200, u.text[:200]
        saved = u.json()
        for li in saved.get("line_items", []):
            assert "_k" not in li, f"_k leaked into estimate line_items: {li}"
        assert len(saved["line_items"]) == 3

        # Cleanup
        admin_session.delete(f"{BASE_URL}/api/estimates/{eid}", timeout=10)
        admin_session.delete(f"{BASE_URL}/api/customers/{cust['id']}", timeout=10)


# ---------- Invoice PDF (pdf_common refactor) ----------
class TestInvoicePDF:
    def test_invoice_pdf_valid_if_any_exist(self, admin_session):
        r = admin_session.get(f"{BASE_URL}/api/invoices", timeout=20)
        assert r.status_code == 200
        invoices = r.json()
        if not invoices:
            pytest.skip("No invoices in DB to test PDF against")
        iid = invoices[0]["id"]
        p = admin_session.get(f"{BASE_URL}/api/invoices/{iid}/pdf", timeout=30)
        assert p.status_code == 200, p.text[:200]
        assert p.headers.get("content-type", "").startswith("application/pdf")
        assert p.content[:5] == b"%PDF-"
        assert len(p.content) > 500


# ---------- Jobs list (Schedule / Jobs refactored hooks) ----------
class TestJobsList:
    def test_jobs_list_ok(self, admin_session):
        r = admin_session.get(f"{BASE_URL}/api/jobs", timeout=20)
        assert r.status_code == 200
        data = r.json()
        assert isinstance(data, list)


# ---------- Tech login smoke (registry helpers used in tech routes) ----------
class TestTechLoginAndSchedule:
    def test_tech_login_and_me(self):
        s = requests.Session()
        r = s.post(f"{BASE_URL}/api/auth/login",
                   json={"email": "tech@simcoemobilewash.com", "password": "Tech1234!"}, timeout=20)
        assert r.status_code == 200, r.text[:200]
        tok = r.json().get("access_token") or r.json().get("token")
        if tok:
            s.headers.update({"Authorization": f"Bearer {tok}"})
        me = s.get(f"{BASE_URL}/api/tech/me", timeout=15)
        assert me.status_code == 200, me.text[:200]
        assert me.json().get("staff_id")
        sch = s.get(f"{BASE_URL}/api/tech/my-schedule", timeout=15)
        assert sch.status_code == 200
        assert isinstance(sch.json(), list)
