"""
Tests for the Scoop It public demo-request tenant-resolution fix.

Bug context: POST /api/public/demo-request previously matched tenant by exact id
only, so a Scoop It quote could silently fall back to the 'smw' tenant. Fix now
matches by id OR slug OR case-insensitive name prefix.
"""
import os
import time
import uuid

import pytest
import requests
from motor.motor_asyncio import AsyncIOMotorClient
import asyncio

from dotenv import load_dotenv

# Load backend .env for direct DB access
load_dotenv("/app/backend/.env")

BASE_URL = os.environ["REACT_APP_BACKEND_URL"].rstrip("/") if os.environ.get("REACT_APP_BACKEND_URL") else None
if not BASE_URL:
    # fall back to frontend/.env
    with open("/app/frontend/.env") as fh:
        for line in fh:
            if line.startswith("REACT_APP_BACKEND_URL="):
                BASE_URL = line.split("=", 1)[1].strip().rstrip("/")

MONGO_URL = os.environ["MONGO_URL"]
DB_NAME = os.environ["DB_NAME"]

TEST_EMAIL_PREFIX = "tester-agent"


def _test_email():
    return f"{TEST_EMAIL_PREFIX}-{uuid.uuid4().hex[:8]}@example.com"


def _test_phone():
    # Random-ish local number so phone-based dedupe doesn't collide across runs
    n = uuid.uuid4().int % 10_000_000
    return f"705-{n // 10000:03d}-{n % 10000:04d}"


@pytest.fixture(scope="module")
def db_sync():
    """Blocking helper to query mongo via async client in each test."""
    return {"url": MONGO_URL, "db": DB_NAME}


def _fetch_lead(email):
    async def _get():
        c = AsyncIOMotorClient(MONGO_URL)
        d = c[DB_NAME]
        doc = await d.demo_requests.find_one({"email": email}, {"_id": 0})
        c.close()
        return doc
    return asyncio.get_event_loop().run_until_complete(_get()) if False else asyncio.new_event_loop().run_until_complete(_get())


def _fetch_customer_by_id(cid):
    async def _get():
        c = AsyncIOMotorClient(MONGO_URL)
        d = c[DB_NAME]
        doc = await d.customers.find_one({"id": cid}, {"_id": 0})
        c.close()
        return doc
    return asyncio.new_event_loop().run_until_complete(_get())


def _fetch_customer(email, tenant_id):
    async def _get():
        c = AsyncIOMotorClient(MONGO_URL)
        d = c[DB_NAME]
        doc = await d.customers.find_one({"email": email, "tenant_id": tenant_id}, {"_id": 0})
        c.close()
        return doc
    return asyncio.new_event_loop().run_until_complete(_get())


def _fetch_estimate_by_customer(customer_id, tenant_id):
    async def _get():
        c = AsyncIOMotorClient(MONGO_URL)
        d = c[DB_NAME]
        doc = await d.estimates.find_one({"customer_id": customer_id, "tenant_id": tenant_id}, {"_id": 0})
        c.close()
        return doc
    return asyncio.new_event_loop().run_until_complete(_get())


def _cleanup(email):
    async def _rm():
        c = AsyncIOMotorClient(MONGO_URL)
        d = c[DB_NAME]
        leads = await d.demo_requests.find({"email": email}, {"_id": 0, "id": 1, "customer_id": 1}).to_list(length=100)
        for lead in leads:
            cid = lead.get("customer_id")
            if cid:
                await d.estimates.delete_many({"customer_id": cid})
                await d.customers.delete_one({"id": cid})
        await d.demo_requests.delete_many({"email": email})
        c.close()
    asyncio.new_event_loop().run_until_complete(_rm())


# ---------------------------- Public demo-request ----------------------------
class TestScoopitTenantResolution:
    def test_exact_slug_scoopit_creates_lead_customer_estimate(self):
        email = _test_email()
        payload = {
            "name": "TEST Agent A",
            "email": email,
            "phone": _test_phone(),
            "address": "123 Main St",
            "city": "Barrie",
            "postal_code": "L4M1A1",
            "dogs": 2,
            "frequency": "weekly",
            "tenant_slug": "scoopit",
            "message": "test lead",
        }
        r = requests.post(f"{BASE_URL}/api/public/demo-request", json=payload, timeout=30)
        assert r.status_code == 200, f"status={r.status_code} body={r.text}"
        data = r.json()
        assert data.get("ok") is True
        assert "id" in data
        # Should have created an estimate too (pet_waste path)
        assert data.get("estimate_id"), f"expected estimate_id in response: {data}"
        assert data.get("estimate_no", "").startswith("EST-"), f"estimate_no missing/invalid: {data}"

        # Verify DB: lead has tenant_id == 'scoopit'
        lead = _fetch_lead(email)
        assert lead is not None, "lead not persisted"
        assert lead.get("tenant_id") == "scoopit", f"expected tenant_id=scoopit, got {lead.get('tenant_id')}"
        assert lead.get("type") == "pet_waste"
        assert lead.get("dogs") == 2
        assert lead.get("frequency") == "weekly"

        # Customer created under scoopit tenant with postal — fetch by the
        # lead.customer_id (phone-dedupe may reuse a customer with a stale email).
        cust = _fetch_customer_by_id(lead.get("customer_id"))
        assert cust is not None, "customer not created in scoopit tenant"
        assert cust.get("tenant_id") == "scoopit"
        # postal is stored inside billing_address, and combined into the flat address string
        billing = cust.get("billing_address") or {}
        assert (billing.get("postal_code") or "").upper() == "L4M1A1", f"postal missing on customer: {cust}"
        assert "L4M1A1" in (cust.get("address") or "").upper()

        # Estimate exists for the customer under scoopit
        est = _fetch_estimate_by_customer(cust["id"], "scoopit")
        assert est is not None, "estimate not created under scoopit tenant"
        assert est.get("tenant_id") == "scoopit"
        assert (est.get("estimate_no") or "").startswith("EST-")

        _cleanup(email)

    def test_name_prefix_match_scoop_it_maps_to_scoopit(self):
        """tenant_slug='scoop it' should match tenant name 'Scoop It' (case-insensitive prefix)."""
        email = _test_email()
        payload = {
            "name": "TEST Agent B",
            "email": email,
            "phone": _test_phone(),
            "address": "45 Test Ave",
            "city": "Vaughan",
            "postal_code": "L4H0A1",
            "dogs": 1,
            "frequency": "biweekly",
            "tenant_slug": "scoop it",
        }
        r = requests.post(f"{BASE_URL}/api/public/demo-request", json=payload, timeout=30)
        assert r.status_code == 200, r.text
        data = r.json()
        assert data.get("ok") is True

        lead = _fetch_lead(email)
        assert lead is not None
        assert lead.get("tenant_id") == "scoopit", f"name-prefix match failed; got {lead.get('tenant_id')}"

        _cleanup(email)

    def test_nonexistent_tenant_falls_back_to_smw_without_500(self):
        email = _test_email()
        payload = {
            "name": "TEST Agent C",
            "email": email,
            "phone": _test_phone(),
            "tenant_slug": "nonexistent-xyz",
        }
        r = requests.post(f"{BASE_URL}/api/public/demo-request", json=payload, timeout=30)
        assert r.status_code == 200, f"expected 200 fallback, got {r.status_code}: {r.text}"
        data = r.json()
        assert data.get("ok") is True

        lead = _fetch_lead(email)
        assert lead is not None
        assert lead.get("tenant_id") == "smw", f"expected fallback to smw, got {lead.get('tenant_id')}"

        _cleanup(email)

    def test_no_tenant_slug_lands_under_smw_regression(self):
        """Regression: SMW residential quotes without tenant_slug must still work."""
        email = _test_email()
        payload = {
            "name": "TEST Agent D",
            "email": email,
            "phone": _test_phone(),
            "message": "General inquiry",
        }
        r = requests.post(f"{BASE_URL}/api/public/demo-request", json=payload, timeout=30)
        assert r.status_code == 200, r.text
        data = r.json()
        assert data.get("ok") is True

        lead = _fetch_lead(email)
        assert lead is not None
        assert lead.get("tenant_id") == "smw"
        # Should not create an estimate (no dogs/frequency)
        assert lead.get("type") == "general"

        _cleanup(email)

    def test_slug_matches_by_slug_field(self):
        """tenant_slug='scoopit' should match tenant.slug directly too."""
        email = _test_email()
        payload = {
            "name": "TEST Agent E",
            "email": email,
            "phone": _test_phone(),
            "tenant_slug": "SCOOPIT",  # uppercase to also verify lowercasing
            "dogs": 3,
            "frequency": "onetime",
            "address": "9 Elm",
            "city": "Aurora",
            "postal_code": "L4G0A1",
        }
        r = requests.post(f"{BASE_URL}/api/public/demo-request", json=payload, timeout=30)
        assert r.status_code == 200, r.text
        data = r.json()
        assert data.get("ok") is True
        lead = _fetch_lead(email)
        assert lead is not None
        assert lead.get("tenant_id") == "scoopit"
        _cleanup(email)
