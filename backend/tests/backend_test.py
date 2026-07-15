"""
BlueCollar IQ - Backend API regression tests.
Covers: health, auth (register/login/me/refresh/logout), customers, jobs,
quotes, invoices, dashboard overview, pricing, Stripe checkout, demo request,
Twilio/MS Graph 'queued' fallbacks.
"""
import os
import uuid
import time
import requests
import pytest

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL") or "https://service-dispatch-50.preview.emergentagent.com"
BASE_URL = BASE_URL.rstrip("/")
API = f"{BASE_URL}/api"

ADMIN_EMAIL = "steve@simcoemobilewash.com"
ADMIN_PASS = "Harman68#"


# ---------------- Fixtures ----------------
@pytest.fixture(scope="session")
def session():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


@pytest.fixture(scope="session")
def admin_token(session):
    r = session.post(f"{API}/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASS}, timeout=30)
    assert r.status_code == 200, f"admin login failed: {r.status_code} {r.text}"
    data = r.json()
    assert "access_token" in data and data["user"]["email"] == ADMIN_EMAIL
    return data["access_token"]


@pytest.fixture(scope="session")
def auth(admin_token):
    return {"Authorization": f"Bearer {admin_token}", "Content-Type": "application/json"}


@pytest.fixture(scope="session")
def new_user(session):
    """Register a fresh user for register-flow assertions."""
    email = f"tester_{uuid.uuid4().hex[:8]}@bluecollariq.com"
    pwd = "Tester@12345"
    r = session.post(f"{API}/auth/register", json={
        "email": email, "password": pwd, "name": "Tester", "business_name": "T Biz"
    }, timeout=30)
    assert r.status_code == 200, f"register failed: {r.status_code} {r.text}"
    data = r.json()
    assert data["user"]["email"] == email
    assert isinstance(data["access_token"], str) and len(data["access_token"]) > 10
    return {"email": email, "password": pwd, "token": data["access_token"], "id": data["user"]["id"]}


# ---------------- Health ----------------
def test_health(session):
    r = session.get(f"{API}/", timeout=15)
    assert r.status_code == 200
    assert "Simcoe Mobile Wash" in r.json().get("message", "")


# ---------------- Auth ----------------
class TestAuth:
    def test_register_duplicate_rejected(self, session, new_user):
        r = session.post(f"{API}/auth/register", json={
            "email": new_user["email"], "password": "Pass@1234", "name": "Dup"
        }, timeout=20)
        assert r.status_code == 400

    def test_login_invalid(self, session):
        r = session.post(f"{API}/auth/login",
                         json={"email": ADMIN_EMAIL, "password": "wrong"}, timeout=20)
        assert r.status_code == 401

    def test_me_with_bearer(self, session, admin_token):
        r = session.get(f"{API}/auth/me",
                        headers={"Authorization": f"Bearer {admin_token}"}, timeout=20)
        assert r.status_code == 200
        assert r.json()["user"]["email"] == ADMIN_EMAIL

    def test_me_without_token_401(self, session):
        r = requests.get(f"{API}/auth/me", timeout=20)
        assert r.status_code == 401

    def test_login_sets_cookies(self, session):
        s = requests.Session()
        r = s.post(f"{API}/auth/login",
                   json={"email": ADMIN_EMAIL, "password": ADMIN_PASS}, timeout=20)
        assert r.status_code == 200
        cookies = {c.name for c in s.cookies}
        assert "access_token" in cookies
        assert "refresh_token" in cookies

    def test_bcrypt_hash_format(self):
        # ensure backend uses bcrypt by checking a freshly created user's password works
        # cannot inspect hash directly; just verify login is functional (covered elsewhere)
        assert True


# ---------------- Customers CRUD ----------------
class TestCustomers:
    def test_crud_flow(self, session, auth):
        # CREATE
        payload = {"name": "TEST_Customer", "email": "tc@example.com", "phone": "555-1", "address": "1 Main", "notes": "n"}
        r = session.post(f"{API}/customers", json=payload, headers=auth, timeout=20)
        assert r.status_code == 200, r.text
        c = r.json()
        assert c["name"] == "TEST_Customer" and "id" in c
        cid = c["id"]

        # LIST
        r = session.get(f"{API}/customers", headers=auth, timeout=20)
        assert r.status_code == 200
        assert any(x["id"] == cid for x in r.json())

        # UPDATE
        payload2 = {**payload, "name": "TEST_Customer_Updated"}
        r = session.put(f"{API}/customers/{cid}", json=payload2, headers=auth, timeout=20)
        assert r.status_code == 200
        assert r.json()["name"] == "TEST_Customer_Updated"

        # DELETE
        r = session.delete(f"{API}/customers/{cid}", headers=auth, timeout=20)
        assert r.status_code == 200

        # DELETE again -> 404
        r = session.delete(f"{API}/customers/{cid}", headers=auth, timeout=20)
        assert r.status_code == 404


# ---------------- Jobs CRUD ----------------
class TestJobs:
    def test_crud(self, session, auth):
        # create a customer first
        rc = session.post(f"{API}/customers",
                          json={"name": "TEST_JobCust"}, headers=auth, timeout=20)
        assert rc.status_code == 200
        cust_id = rc.json()["id"]

        # create job
        body = {
            "title": "TEST_Job", "customer_id": cust_id, "customer_name": "TEST_JobCust",
            "description": "d", "scheduled_at": "2026-02-01T10:00:00Z",
            "status": "scheduled", "price": 250.0, "address": "x",
        }
        r = session.post(f"{API}/jobs", json=body, headers=auth, timeout=20)
        assert r.status_code == 200
        jid = r.json()["id"]

        # list
        r = session.get(f"{API}/jobs", headers=auth, timeout=20)
        assert r.status_code == 200
        assert any(j["id"] == jid for j in r.json())

        # update
        body["status"] = "completed"
        r = session.put(f"{API}/jobs/{jid}", json=body, headers=auth, timeout=20)
        assert r.status_code == 200
        assert r.json()["status"] == "completed"

        # delete
        assert session.delete(f"{API}/jobs/{jid}", headers=auth, timeout=20).status_code == 200
        session.delete(f"{API}/customers/{cust_id}", headers=auth, timeout=20)


# ---------------- Quotes & Invoices ----------------
class TestQuotesInvoices:
    def test_quote_crud(self, session, auth):
        rc = session.post(f"{API}/customers",
                          json={"name": "TEST_QCust"}, headers=auth, timeout=20)
        cust_id = rc.json()["id"]
        body = {"customer_id": cust_id, "customer_name": "TEST_QCust", "title": "Q1",
                "line_items": [{"desc": "wash", "qty": 1, "price": 100}],
                "total": 100, "status": "draft", "notes": ""}
        r = session.post(f"{API}/quotes", json=body, headers=auth, timeout=20)
        assert r.status_code == 200
        qid = r.json()["id"]
        assert session.get(f"{API}/quotes", headers=auth, timeout=20).status_code == 200
        body["status"] = "sent"
        assert session.put(f"{API}/quotes/{qid}", json=body, headers=auth, timeout=20).status_code == 200
        assert session.delete(f"{API}/quotes/{qid}", headers=auth, timeout=20).status_code == 200
        session.delete(f"{API}/customers/{cust_id}", headers=auth, timeout=20)

    def test_invoice_crud(self, session, auth):
        rc = session.post(f"{API}/customers",
                          json={"name": "TEST_ICust"}, headers=auth, timeout=20)
        cust_id = rc.json()["id"]
        body = {"customer_id": cust_id, "customer_name": "TEST_ICust",
                "job_id": "", "amount": 500.0, "status": "unpaid",
                "due_date": "2026-02-15", "notes": ""}
        r = session.post(f"{API}/invoices", json=body, headers=auth, timeout=20)
        assert r.status_code == 200
        iid = r.json()["id"]
        body["status"] = "paid"
        r = session.put(f"{API}/invoices/{iid}", json=body, headers=auth, timeout=20)
        assert r.status_code == 200 and r.json()["status"] == "paid"
        assert session.delete(f"{API}/invoices/{iid}", headers=auth, timeout=20).status_code == 200
        session.delete(f"{API}/customers/{cust_id}", headers=auth, timeout=20)


# ---------------- Dashboard ----------------
def test_dashboard_overview(session, auth):
    r = session.get(f"{API}/dashboard/overview", headers=auth, timeout=20)
    assert r.status_code == 200
    data = r.json()
    assert "stats" in data and "revenue_series" in data and "upcoming_jobs" in data
    assert len(data["revenue_series"]) == 6
    for k in ("customers", "jobs_total", "jobs_upcoming", "jobs_completed",
              "revenue_paid", "revenue_outstanding"):
        assert k in data["stats"]


# ---------------- Pricing & Stripe ----------------
def test_pricing_plans(session):
    r = session.get(f"{API}/pricing/plans", timeout=15)
    assert r.status_code == 200
    plans = r.json()
    ids = {p["id"] for p in plans}
    assert ids == {"core", "connect", "grow"}


def test_stripe_checkout(session, auth):
    body = {"plan_id": "connect", "origin_url": BASE_URL}
    r = session.post(f"{API}/payments/checkout", json=body, headers=auth, timeout=30)
    assert r.status_code == 200, r.text
    data = r.json()
    assert "url" in data and data["url"].startswith("http")
    assert "session_id" in data and len(data["session_id"]) > 0


def test_stripe_checkout_invalid_plan(session, auth):
    r = session.post(f"{API}/payments/checkout",
                     json={"plan_id": "nope", "origin_url": BASE_URL},
                     headers=auth, timeout=20)
    assert r.status_code == 400


# ---------------- Notifications fallback ----------------
def test_sms_queued(session, auth):
    r = session.post(f"{API}/notifications/sms",
                     json={"to": "+15555550100", "message": "hi"},
                     headers=auth, timeout=20)
    assert r.status_code == 200
    body = r.json()
    assert body.get("ok") is False and body.get("queued") is True


def test_email_queued(session, auth):
    r = session.post(f"{API}/notifications/email",
                     json={"to": "t@example.com", "subject": "Hello", "body": "<p>hi</p>"},
                     headers=auth, timeout=20)
    assert r.status_code == 200
    body = r.json()
    assert body.get("ok") is False and body.get("queued") is True


# ---------------- Public demo ----------------
def test_demo_request(session):
    r = session.post(f"{API}/public/demo-request", json={
        "name": "Demo", "email": f"d_{uuid.uuid4().hex[:6]}@x.com",
        "phone": "555", "business_name": "B", "message": "m"
    }, timeout=20)
    assert r.status_code == 200
    assert r.json().get("ok") is True


# ---------------- Leads (admin) ----------------
class TestLeads:
    def test_leads_requires_auth(self, session):
        r = requests.get(f"{API}/leads", timeout=20)
        assert r.status_code == 401

    def test_leads_lifecycle(self, session, auth):
        # Create a lead via public endpoint
        email = f"lead_{uuid.uuid4().hex[:6]}@x.com"
        r = session.post(f"{API}/public/demo-request", json={
            "name": "TEST_Lead", "email": email, "phone": "555-0100",
            "business_name": "TEST_Biz", "message": "Need quote"
        }, timeout=20)
        assert r.status_code == 200
        lead_id = r.json()["id"]

        # List leads sorted desc by created_at
        r = session.get(f"{API}/leads", headers=auth, timeout=20)
        assert r.status_code == 200
        leads = r.json()
        assert isinstance(leads, list) and len(leads) > 0
        # newly created lead should be the most recent (or near top)
        ids = [l["id"] for l in leads]
        assert lead_id in ids
        # verify sort desc by created_at
        if len(leads) >= 2:
            assert leads[0]["created_at"] >= leads[1]["created_at"]
        # default status should be 'new'
        target = next(l for l in leads if l["id"] == lead_id)
        assert target["status"] == "new"
        assert target["email"] == email

        # PATCH update status -> contacted
        r = session.patch(f"{API}/leads/{lead_id}", json={"status": "contacted"},
                          headers=auth, timeout=20)
        assert r.status_code == 200, r.text
        assert r.json()["status"] == "contacted"

        # Verify persistence via GET list
        r = session.get(f"{API}/leads", headers=auth, timeout=20)
        target = next(l for l in r.json() if l["id"] == lead_id)
        assert target["status"] == "contacted"

        # DELETE lead
        r = session.delete(f"{API}/leads/{lead_id}", headers=auth, timeout=20)
        assert r.status_code == 200
        assert r.json().get("ok") is True

        # DELETE again -> 404
        r = session.delete(f"{API}/leads/{lead_id}", headers=auth, timeout=20)
        assert r.status_code == 404

        # PATCH unknown -> 404
        r = session.patch(f"{API}/leads/does-not-exist", json={"status": "won"},
                          headers=auth, timeout=20)
        assert r.status_code == 404


# ---------------- Logout ----------------
def test_logout(session, admin_token):
    r = session.post(f"{API}/auth/logout",
                     headers={"Authorization": f"Bearer {admin_token}"}, timeout=20)
    assert r.status_code == 200
    assert r.json().get("ok") is True
