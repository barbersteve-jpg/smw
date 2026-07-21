"""Backend tests for Work Orders, Staff, Recurring jobs, and Lead approval."""
import os
import time
import uuid
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "https://multi-brand-dispatch.preview.emergentagent.com").rstrip("/")
ADMIN_EMAIL = os.environ.get("TEST_ADMIN_EMAIL", "steve@simcoemobilewash.com")
ADMIN_PASSWORD = os.environ.get("TEST_ADMIN_PASSWORD", "Harman68#")


@pytest.fixture(scope="module")
def admin_token():
    s = requests.Session()
    r = s.post(f"{BASE_URL}/api/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD})
    assert r.status_code == 200, f"Admin login failed: {r.status_code} {r.text}"
    return r.json()["access_token"]


@pytest.fixture(scope="module")
def admin_client(admin_token):
    s = requests.Session()
    s.headers.update({"Authorization": f"Bearer {admin_token}", "Content-Type": "application/json"})
    return s


# --- Staff CRUD ---
class TestStaffCRUD:
    created_id = None

    def test_staff_requires_auth(self):
        r = requests.get(f"{BASE_URL}/api/staff")
        assert r.status_code == 401

    def test_staff_create(self, admin_client):
        payload = {"name": "TEST_Staff_Alpha", "role": "Lead Tech", "phone": "705-555-1212",
                   "email": "alpha@test.com", "color": "#00AAFF", "active": True}
        r = admin_client.post(f"{BASE_URL}/api/staff", json=payload)
        assert r.status_code == 200, r.text
        d = r.json()
        for k in ["name", "role", "phone", "email", "color"]:
            assert d[k] == payload[k]
        assert "id" in d
        TestStaffCRUD.created_id = d["id"]

    def test_staff_list_contains_created(self, admin_client):
        r = admin_client.get(f"{BASE_URL}/api/staff")
        assert r.status_code == 200
        ids = [s["id"] for s in r.json()]
        assert TestStaffCRUD.created_id in ids

    def test_staff_update(self, admin_client):
        sid = TestStaffCRUD.created_id
        payload = {"name": "TEST_Staff_Alpha", "role": "Crew Chief", "phone": "705-555-9999",
                   "email": "alpha2@test.com", "color": "#FF00AA", "active": True}
        r = admin_client.put(f"{BASE_URL}/api/staff/{sid}", json=payload)
        assert r.status_code == 200
        assert r.json()["role"] == "Crew Chief"
        assert r.json()["color"] == "#FF00AA"

    def test_staff_delete(self, admin_client):
        r = admin_client.delete(f"{BASE_URL}/api/staff/{TestStaffCRUD.created_id}")
        assert r.status_code == 200


# --- Recurring jobs ---
class TestRecurringWorkOrders:
    parent_id = None

    def test_create_biweekly(self, admin_client):
        payload = {
            "title": "TEST_Recurring biweekly",
            "customer_name": "TEST_Cust",
            "scheduled_at": "2026-06-15T09:00:00",
            "recurrence": "bi-weekly",
            "recurrence_until": "2026-09-15",
            "price": 200.0,
            "status": "scheduled",
        }
        r = admin_client.post(f"{BASE_URL}/api/jobs", json=payload)
        assert r.status_code == 200, r.text
        d = r.json()
        TestRecurringWorkOrders.parent_id = d["id"]
        # Jun 15 -> Jun 29, Jul 13, Jul 27, Aug 10, Aug 24, Sep 7 = 6 children
        assert d["children_created"] == 6, f"Expected 6, got {d['children_created']}"

    def test_children_have_parent(self, admin_client):
        r = admin_client.get(f"{BASE_URL}/api/jobs")
        assert r.status_code == 200
        children = [j for j in r.json() if j.get("parent_job_id") == TestRecurringWorkOrders.parent_id]
        assert len(children) == 6
        for c in children:
            assert c["status"] == "scheduled"

    def test_update_parent_regenerates(self, admin_client):
        pid = TestRecurringWorkOrders.parent_id
        # Change scheduled_at - should purge & regenerate
        payload = {
            "title": "TEST_Recurring biweekly",
            "customer_name": "TEST_Cust",
            "scheduled_at": "2026-07-01T09:00:00",
            "recurrence": "bi-weekly",
            "recurrence_until": "2026-09-15",
            "price": 200.0,
            "status": "scheduled",
            "staff_ids": [],
        }
        r = admin_client.put(f"{BASE_URL}/api/jobs/{pid}", json=payload)
        assert r.status_code == 200
        time.sleep(0.5)
        rl = admin_client.get(f"{BASE_URL}/api/jobs")
        children = [j for j in rl.json() if j.get("parent_job_id") == pid]
        # Jul 1 -> Jul 15, Jul 29, Aug 12, Aug 26, Sep 9 = 5 children
        assert len(children) == 5, f"Expected 5 regenerated, got {len(children)}"

    def test_staff_ids_persist_on_put(self, admin_client):
        # Need a staff record
        sr = admin_client.post(f"{BASE_URL}/api/staff", json={"name": "TEST_StaffJ", "color": "#123456"})
        sid = sr.json()["id"]
        pid = TestRecurringWorkOrders.parent_id
        payload = {
            "title": "TEST_Recurring biweekly",
            "scheduled_at": "2026-07-01T09:00:00",
            "recurrence": "bi-weekly",
            "recurrence_until": "2026-09-15",
            "price": 200.0,
            "status": "scheduled",
            "staff_ids": [sid],
        }
        r = admin_client.put(f"{BASE_URL}/api/jobs/{pid}", json=payload)
        assert r.status_code == 200
        assert sid in r.json()["staff_ids"]
        admin_client.delete(f"{BASE_URL}/api/staff/{sid}")

    def test_delete_cascades(self, admin_client):
        pid = TestRecurringWorkOrders.parent_id
        r = admin_client.delete(f"{BASE_URL}/api/jobs/{pid}")
        assert r.status_code == 200
        rl = admin_client.get(f"{BASE_URL}/api/jobs")
        remaining = [j for j in rl.json() if j.get("parent_job_id") == pid or j["id"] == pid]
        assert remaining == []


# --- Lead approval ---
class TestLeadApproval:
    lead_id = None

    def test_create_residential_lead(self):
        r = requests.post(f"{BASE_URL}/api/public/quote/residential", json={
            "services": ["house_washing"],
            "measurements": {"house_washing": 1500},
            "first_name": "TEST_Approve",
            "last_name": "User",
            "email": "test_approve@example.com",
            "phone": "705-555-0000",
            "street_address": "1 Main St",
            "city": "Barrie",
            "postal_code": "L4N 1A1",
            "email_ok": True,
        })
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["total"] > 0
        TestLeadApproval.lead_id = d["id"]

    def test_owner_approve_creates_workorder(self, admin_client):
        lid = TestLeadApproval.lead_id
        r = admin_client.post(f"{BASE_URL}/api/leads/{lid}/approve")
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["work_order_id"]
        # verify lead booked
        leads = admin_client.get(f"{BASE_URL}/api/leads").json()
        lead = next(l for l in leads if l["id"] == lid)
        assert lead["status"] == "booked"
        # verify work order exists
        jobs = admin_client.get(f"{BASE_URL}/api/jobs").json()
        wo = next((j for j in jobs if j["id"] == d["work_order_id"]), None)
        assert wo is not None
        assert wo["lead_id"] == lid

    def test_owner_approve_idempotent(self, admin_client):
        lid = TestLeadApproval.lead_id
        r1 = admin_client.post(f"{BASE_URL}/api/leads/{lid}/approve")
        r2 = admin_client.post(f"{BASE_URL}/api/leads/{lid}/approve")
        assert r1.json()["work_order_id"] == r2.json()["work_order_id"]
        # Confirm only one job with this lead_id
        jobs = admin_client.get(f"{BASE_URL}/api/jobs").json()
        matches = [j for j in jobs if j.get("lead_id") == lid and not j.get("parent_job_id")]
        assert len(matches) == 1, f"Duplicate work orders: {len(matches)}"

    def test_non_admin_forbidden(self):
        # Create temp non-admin user
        email = f"TEST_u_{uuid.uuid4().hex[:8]}@example.com"
        r = requests.post(f"{BASE_URL}/api/auth/register",
                          json={"email": email, "password": "Pass1234!", "name": "TUser"})
        assert r.status_code == 200, r.text
        tok = r.json()["access_token"]
        h = {"Authorization": f"Bearer {tok}"}
        # Try approving the lead
        r = requests.post(f"{BASE_URL}/api/leads/{TestLeadApproval.lead_id}/approve", headers=h)
        assert r.status_code == 403

    def test_customer_approve_creates_workorder(self):
        # Create fresh lead
        r = requests.post(f"{BASE_URL}/api/public/quote/residential", json={
            "services": ["house_washing"],
            "measurements": {"house_washing": 1000},
            "first_name": "TEST_CustApprove",
            "last_name": "User",
            "email": "test_capprove@example.com",
            "phone": "705-555-1111",
            "street_address": "2 Main St",
            "city": "Barrie",
            "postal_code": "L4N 1A1",
            "email_ok": True,
        })
        new_lead = r.json()
        lid = new_lead["id"]
        # Get approve token via admin (since it's not in public response)
        s = requests.Session()
        s.post(f"{BASE_URL}/api/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD})
        # Need token from db — use the GET endpoint that requires token; we need to grab from /api/leads
        leads = s.get(f"{BASE_URL}/api/leads").json()
        lead = next(l for l in leads if l["id"] == lid)
        token = lead["approve_token"]
        # Customer-side approve
        ra = requests.post(f"{BASE_URL}/api/public/quote/{lid}/approve", json={"token": token})
        assert ra.status_code == 200, ra.text
        assert ra.json()["status"] == "booked"
        time.sleep(0.5)
        # Verify a work order created under admin account
        jobs = s.get(f"{BASE_URL}/api/jobs").json()
        wo = [j for j in jobs if j.get("lead_id") == lid and not j.get("parent_job_id")]
        assert len(wo) == 1, f"Expected 1 WO from customer approve, got {len(wo)}"
