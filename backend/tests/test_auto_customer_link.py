"""Verifies the 'auto-create + link Customer' guarantee on all public quote
intake paths and the dedupe rules (by email, by phone-digits).

Covers iteration_17 review_request items:
  - Public residential quote → SMW customer, source=web_quote_residential
  - Public commercial quote → SMW customer, source=web_quote_commercial
  - Public Scoop It demo-request → scoopit tenant customer, source=web_quote_scoopit
  - Dedupe by email (same email twice → one customer)
  - Dedupe by formatted phone (seeded '(705) 800-1234' reused for '7058001234')
  - Phone-quote regression (SMW + Scoop It) + auto-estimate inherits customer_id
  - GET /api/customers/{id} for public-quote-created customers (smw + scoopit)
"""
import os
import time
import uuid
import asyncio
import pytest
import requests
from dotenv import load_dotenv

load_dotenv("/app/backend/.env")
load_dotenv("/app/frontend/.env")

BASE_URL = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
ADMIN_EMAIL = "steve@simcoemobilewash.com"
ADMIN_PASS = "Harman68#"


# ---------------------------- DB access helpers --------------------------------
from core.state import db  # noqa: E402  (relies on backend .env above)


def _stamp() -> str:
    return f"{int(time.time())}{uuid.uuid4().hex[:6]}"


# ---------------------------- HTTP fixtures ------------------------------------
@pytest.fixture(scope="session")
def public_client():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


@pytest.fixture(scope="session")
def admin_client():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    r = s.post(f"{BASE_URL}/api/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASS})
    if r.status_code != 200:
        pytest.skip(f"Admin login failed: {r.status_code} {r.text[:200]}")
    tok = r.json().get("access_token") or r.json().get("token")
    if tok:
        s.headers.update({"Authorization": f"Bearer {tok}"})
    return s


@pytest.fixture(scope="session")
def admin_smw_client(admin_client):
    """Same session but pinned to SMW tenant via header."""
    s = requests.Session()
    s.headers.update(dict(admin_client.headers))
    s.headers.update({"X-Tenant-Id": "smw"})
    return s


@pytest.fixture(scope="session")
def admin_scoopit_client(admin_client):
    s = requests.Session()
    s.headers.update(dict(admin_client.headers))
    s.headers.update({"X-Tenant-Id": "scoopit"})
    return s


# ---------------------------- Tests --------------------------------------------
class TestPublicResidential:
    def test_creates_smw_customer_and_links_lead(self, public_client):
        sfx = _stamp()
        email = f"test_res_{sfx}@example.com"
        payload = {
            "services": ["house_washing"],
            "measurements": {"house_washing": 1800},
            "first_name": "TEST",
            "last_name": f"Res{sfx}",
            "email": email,
            "phone": f"705999{sfx[-4:]}",
            "street_address": "1 Test St",
            "city": "Barrie",
            "postal_code": "L4M0A1",
            "email_ok": True,
        }
        r = public_client.post(f"{BASE_URL}/api/public/quote/residential", json=payload)
        assert r.status_code == 200, f"{r.status_code} {r.text[:300]}"
        data = r.json()
        assert data.get("ok") is True or data.get("id"), data
        lead_id = data.get("id") or data.get("lead_id")
        assert lead_id

        # Verify the lead row + customer linkage in DB
        async def _check():
            lead = await db.demo_requests.find_one({"id": lead_id}, {"_id": 0})
            assert lead is not None, "lead not persisted"
            cid = lead.get("customer_id")
            assert cid, f"lead.customer_id empty: {lead}"
            cust = await db.customers.find_one({"id": cid}, {"_id": 0})
            assert cust is not None, f"customer {cid} not found"
            assert cust["tenant_id"] == "smw", cust
            assert cust["source"] == "web_quote_residential", cust
            assert cust["kind"] == "residential", cust
            assert cust.get("owner_id"), f"owner_id empty for {cust}"  # spec: non-empty
            assert cust["email"].lower() == email.lower()
            # Flat measurements schema sanity (lead-side)
            assert isinstance(lead.get("measurements"), dict)
            return cid

        cid = asyncio.get_event_loop().run_until_complete(_check())
        # Stash for later test
        pytest.smw_public_customer_id = cid
        pytest.smw_public_customer_email = email


class TestPublicCommercial:
    def test_creates_smw_commercial_customer(self, public_client):
        sfx = _stamp()
        email = f"test_com_{sfx}@example.com"
        payload = {
            "services": ["concrete_cleaning"],
            "company_name": f"TEST Biz {sfx}",
            "building_sqft": 5000,
            "first_name": "TEST",
            "last_name": f"Com{sfx}",
            "email": email,
            "phone": f"705777{sfx[-4:]}",
            "street_address": "2 Biz Rd",
            "city": "Barrie",
            "postal_code": "L4M0B2",
        }
        r = public_client.post(f"{BASE_URL}/api/public/quote/commercial", json=payload)
        assert r.status_code == 200, f"{r.status_code} {r.text[:300]}"
        data = r.json()
        lead_id = data.get("id") or data.get("lead_id")
        assert lead_id

        async def _check():
            lead = await db.demo_requests.find_one({"id": lead_id}, {"_id": 0})
            assert lead and lead.get("customer_id")
            cust = await db.customers.find_one({"id": lead["customer_id"]}, {"_id": 0})
            assert cust
            assert cust["tenant_id"] == "smw"
            assert cust["source"] == "web_quote_commercial"
            assert cust["kind"] == "commercial"
            assert cust["business_name"] == payload["company_name"]

        asyncio.get_event_loop().run_until_complete(_check())


class TestPublicScoopitDemo:
    def test_creates_scoopit_customer(self, public_client):
        sfx = _stamp()
        email = f"test_scoop_{sfx}@example.com"
        payload = {
            "name": f"TEST Scoop {sfx}",
            "email": email,
            "phone": f"705666{sfx[-4:]}",
            "tenant_slug": "scoopit",
            "dogs": 2,
            "frequency": "weekly",
            "address": "3 Pup Ln, Barrie",
        }
        r = public_client.post(f"{BASE_URL}/api/public/demo-request", json=payload)
        assert r.status_code == 200, f"{r.status_code} {r.text[:300]}"
        data = r.json()
        assert data.get("ok") is True
        lead_id = data["id"]

        async def _check():
            lead = await db.demo_requests.find_one({"id": lead_id}, {"_id": 0})
            assert lead and lead.get("customer_id")
            assert lead["tenant_id"] == "scoopit"
            cust = await db.customers.find_one({"id": lead["customer_id"]}, {"_id": 0})
            assert cust
            assert cust["tenant_id"] == "scoopit"
            assert cust["source"] == "web_quote_scoopit"
            return cust["id"]

        cid = asyncio.get_event_loop().run_until_complete(_check())
        pytest.scoopit_public_customer_id = cid


class TestDedupeByEmail:
    def test_same_email_twice_produces_one_customer(self, public_client):
        sfx = _stamp()
        email = f"test_dedupe_email_{sfx}@example.com"
        payload = {
            "services": ["dryer_vent"],
            "measurements": {},
            "first_name": "TEST",
            "last_name": f"Dup{sfx}",
            "email": email,
            "phone": f"705555{sfx[-4:]}",
            "street_address": "10 Loop Dr",
            "city": "Barrie",
            "postal_code": "L4M0C3",
            "email_ok": True,
        }
        r1 = public_client.post(f"{BASE_URL}/api/public/quote/residential", json=payload)
        assert r1.status_code == 200
        # change phone to avoid phone-based fallback masking the email dedupe test
        payload2 = dict(payload, phone=f"705554{sfx[-4:]}")
        r2 = public_client.post(f"{BASE_URL}/api/public/quote/residential", json=payload2)
        assert r2.status_code == 200

        async def _check():
            customers = await db.customers.find(
                {"tenant_id": "smw", "email": {"$regex": f"^{email}$", "$options": "i"}}, {"_id": 0}
            ).to_list(10)
            assert len(customers) == 1, f"Expected 1 customer, got {len(customers)}: {customers}"
            cid = customers[0]["id"]
            leads = await db.demo_requests.find(
                {"customer_id": cid}, {"_id": 0, "id": 1, "customer_id": 1}
            ).to_list(10)
            assert len(leads) >= 2, f"Both leads should link to same customer; got {leads}"

        asyncio.get_event_loop().run_until_complete(_check())


class TestDedupeByFormattedPhone:
    def test_seeded_formatted_phone_is_reused(self, admin_smw_client, public_client):
        sfx = _stamp()
        seed_email = f"test_seed_phone_{sfx}@example.com"
        seed_phone = f"(705) 800-{sfx[-4:]}"
        digits_only = "705800" + sfx[-4:]
        # Seed customer via authenticated POST /api/customers (SMW workspace)
        seed_payload = {
            "name": f"TEST SeedPhone {sfx}",
            "email": seed_email,
            "phone": seed_phone,
        }
        r = admin_smw_client.post(f"{BASE_URL}/api/customers", json=seed_payload)
        assert r.status_code == 200, f"{r.status_code} {r.text[:300]}"
        seeded = r.json()
        seeded_id = seeded["id"]
        assert seeded["tenant_id"] == "smw"

        # Public quote with DIFFERENT email but digits-only phone
        public_email = f"test_diff_email_{sfx}@example.com"
        payload = {
            "services": ["house_washing"],
            "measurements": {"house_washing": 1200},
            "first_name": "TEST",
            "last_name": f"PhoneDup{sfx}",
            "email": public_email,
            "phone": digits_only,
            "street_address": "99 Reuse St",
            "city": "Barrie",
            "postal_code": "L4M0D4",
            "email_ok": True,
        }
        r2 = public_client.post(f"{BASE_URL}/api/public/quote/residential", json=payload)
        assert r2.status_code == 200, f"{r2.status_code} {r2.text[:300]}"
        lead_id = r2.json().get("id")
        assert lead_id

        async def _check():
            lead = await db.demo_requests.find_one({"id": lead_id}, {"_id": 0})
            assert lead is not None
            assert lead["customer_id"] == seeded_id, (
                f"Phone dedupe failed. lead.customer_id={lead['customer_id']} "
                f"expected={seeded_id}. seed_phone={seed_phone} public={digits_only}"
            )
            # No new customer row created for the new email
            extra = await db.customers.find_one(
                {"tenant_id": "smw", "email": public_email}, {"_id": 0}
            )
            assert extra is None, f"Duplicate customer created for {public_email}: {extra}"

        asyncio.get_event_loop().run_until_complete(_check())


class TestPhoneQuoteRegression:
    def test_phone_quote_smw_links_customer_and_estimate(self, admin_smw_client):
        sfx = _stamp()
        payload = {
            "first_name": "TEST",
            "last_name": f"PhSMW{sfx}",
            "email": f"test_phsmw_{sfx}@example.com",
            "phone": f"705222{sfx[-4:]}",
            "street_address": "5 Phone Way",
            "city": "Barrie",
            "postal_code": "L4M0E5",
            "services": ["house_washing"],
            "measurements": {"house_washing": 1500},
            "notes": "test phone quote",
        }
        r = admin_smw_client.post(f"{BASE_URL}/api/admin/phone-quote/smw", json=payload)
        assert r.status_code == 200, f"{r.status_code} {r.text[:300]}"
        lead_id = r.json().get("id") or r.json().get("lead_id")
        assert lead_id, r.json()

        async def _check():
            lead = await db.demo_requests.find_one({"id": lead_id}, {"_id": 0})
            assert lead and lead.get("customer_id")
            cid = lead["customer_id"]
            cust = await db.customers.find_one({"id": cid}, {"_id": 0})
            assert cust and cust["tenant_id"] == "smw"
            # Look up most recent estimate created for this lead
            est = await db.estimates.find_one({"lead_id": lead_id}, {"_id": 0})
            assert est, "auto-estimate not created from phone-quote lead"
            assert est.get("customer_id") == cid, (
                f"estimate.customer_id={est.get('customer_id')} expected {cid}"
            )

        asyncio.get_event_loop().run_until_complete(_check())

    def test_phone_quote_scoopit_links_customer(self, admin_scoopit_client):
        sfx = _stamp()
        payload = {
            "first_name": "TEST",
            "last_name": f"PhSC{sfx}",
            "email": f"test_phsc_{sfx}@example.com",
            "phone": f"705333{sfx[-4:]}",
            "address": "7 Scoop Rd, Barrie",
            "dogs": 1,
            "frequency": "weekly",
            "billing_preference": "monthly",
            "notes": "test scoopit phone",
        }
        r = admin_scoopit_client.post(f"{BASE_URL}/api/admin/phone-quote/scoopit", json=payload)
        assert r.status_code == 200, f"{r.status_code} {r.text[:300]}"
        lead_id = r.json().get("id") or r.json().get("lead_id")
        assert lead_id

        async def _check():
            lead = await db.demo_requests.find_one({"id": lead_id}, {"_id": 0})
            assert lead and lead.get("customer_id")
            assert lead["tenant_id"] == "scoopit"
            cust = await db.customers.find_one({"id": lead["customer_id"]}, {"_id": 0})
            assert cust and cust["tenant_id"] == "scoopit"

        asyncio.get_event_loop().run_until_complete(_check())


class TestCustomerProfileAccess:
    def test_get_smw_public_customer_as_steve(self, admin_client):
        cid = getattr(pytest, "smw_public_customer_id", None)
        if not cid:
            pytest.skip("residential test did not set smw_public_customer_id")
        r = admin_client.get(f"{BASE_URL}/api/customers/{cid}")
        assert r.status_code == 200, f"{r.status_code} {r.text[:300]}"
        c = r.json()
        assert c["id"] == cid
        assert c["tenant_id"] == "smw"

    def test_get_scoopit_public_customer_as_steve(self, admin_client):
        cid = getattr(pytest, "scoopit_public_customer_id", None)
        if not cid:
            pytest.skip("scoopit demo test did not set scoopit_public_customer_id")
        r = admin_client.get(f"{BASE_URL}/api/customers/{cid}")
        assert r.status_code == 200, f"{r.status_code} {r.text[:300]}"
        c = r.json()
        assert c["id"] == cid
        assert c["tenant_id"] == "scoopit"
