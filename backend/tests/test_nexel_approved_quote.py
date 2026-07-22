"""Nexel → app approved-quote webhook: Customer + Lead + unscheduled Work Order."""
import os
import uuid

import pytest
import requests
from dotenv import load_dotenv

load_dotenv("/app/backend/.env")

BASE = os.environ.get("REACT_APP_BACKEND_URL", "http://localhost:8001").rstrip("/") + "/api"
ADMIN = {"email": "steve@simcoemobilewash.com", "password": "Harman68#"}


@pytest.fixture(scope="module")
def session():
    s = requests.Session()
    r = s.post(f"{BASE}/auth/login", json=ADMIN, timeout=30)
    assert r.status_code == 200, r.text
    s.headers["Authorization"] = f"Bearer {r.json()['access_token']}"
    return s


@pytest.fixture(scope="module")
def scoopit_key(session):
    r = session.get(f"{BASE}/settings/api-keys", timeout=30)
    assert r.status_code == 200
    key = next((k["key"] for k in r.json() if k["tenant_id"] == "scoopit"), "")
    if not key:
        key = session.post(f"{BASE}/settings/api-keys/scoopit/regenerate", timeout=30).json()["key"]
    return key


class TestApprovedQuoteWebhook:
    def test_requires_api_key(self):
        r = requests.post(f"{BASE}/external/scoopit/approved-quote", json={"name": "X"}, timeout=30)
        assert r.status_code == 401

    def test_creates_customer_lead_and_unscheduled_wo(self, session, scoopit_key):
        email = f"nexel_pytest_{uuid.uuid4().hex[:6]}@example.com"
        payload = {
            "name": "NEXEL PYTEST", "email": email, "phone": "705-555-6543",
            "address": "77 Test Blvd", "city": "Barrie",
            "dogs": 3, "frequency": "weekly", "notes": "side gate",
            "pricing": 120.50,
        }
        r = requests.post(f"{BASE}/external/scoopit/approved-quote",
                          headers={"X-API-Key": scoopit_key}, json=payload, timeout=30)
        assert r.status_code == 200, r.text
        out = r.json()
        assert out["ok"] and out["status"] == "unscheduled"
        assert out["customer_id"] and out["lead_id"] and out["job_id"] and out["work_order_no"]

        job = session.get(f"{BASE}/jobs", headers={"X-Tenant-Id": "scoopit"}, timeout=30).json()
        j = next((x for x in job if x["id"] == out["job_id"]), None)
        assert j, "work order should be visible in the jobs list"
        assert j["status"] == "unscheduled"
        assert j["price"] == 120.50
        assert j["recurrence"] == "weekly"
        assert j["customer_id"] == out["customer_id"]

        leads = session.get(f"{BASE}/leads", headers={"X-Tenant-Id": "scoopit"}, timeout=30).json()
        l = next((x for x in leads if x["id"] == out["lead_id"]), None)
        assert l and l["status"] == "approved" and l.get("source") == "nexel"

        # cleanup
        h = {"X-Tenant-Id": "scoopit"}
        session.delete(f"{BASE}/jobs/{out['job_id']}", headers=h, timeout=30)
        session.delete(f"{BASE}/leads/{out['lead_id']}", headers=h, timeout=30)
        session.delete(f"{BASE}/customers/{out['customer_id']}", headers=h, timeout=30)

    def test_missing_name_rejected(self, scoopit_key):
        r = requests.post(f"{BASE}/external/scoopit/approved-quote",
                          headers={"X-API-Key": scoopit_key}, json={"email": "x@y.com"}, timeout=30)
        assert r.status_code == 400
