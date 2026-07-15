"""
Simcoe Mobile Wash - Quote Pricing & Public Quote backend tests.
Covers: GET/PUT /api/pricing/config, POST /api/public/quote/residential,
POST /api/public/quote/commercial, /api/leads visibility for both types,
admin role enforcement.
"""
import os
import uuid
import copy
import requests
import pytest

BASE_URL = (os.environ.get("REACT_APP_BACKEND_URL") or "https://service-dispatch-50.preview.emergentagent.com").rstrip("/")
API = f"{BASE_URL}/api"

ADMIN_EMAIL = "steve@simcoemobilewash.com"
ADMIN_PASS = "Harman68#"


@pytest.fixture(scope="module")
def session():
    """Cookie-less session: we authenticate per-request via Bearer header.
    Backend prefers cookies over bearer, so we must NOT keep cookies between users."""
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    # disable cookie persistence so multiple logins don't clobber each other
    s.cookies.clear()
    return s


def _login_token(email, password):
    r = requests.post(f"{API}/auth/login", json={"email": email, "password": password}, timeout=30)
    assert r.status_code == 200, r.text
    return r.json()["access_token"]


@pytest.fixture(scope="module")
def admin_auth():
    return {"Authorization": f"Bearer {_login_token(ADMIN_EMAIL, ADMIN_PASS)}",
            "Content-Type": "application/json"}


@pytest.fixture(scope="module")
def non_admin_auth():
    email = f"nadm_{uuid.uuid4().hex[:8]}@x.com"
    r = requests.post(f"{API}/auth/register", json={
        "email": email, "password": "Pass@1234", "name": "Reg", "business_name": ""
    }, timeout=20)
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}",
            "Content-Type": "application/json"}


@pytest.fixture(scope="module")
def baseline_config(session, admin_auth):
    """Snapshot config; restore at module teardown."""
    r = session.get(f"{API}/pricing/config", timeout=20)
    assert r.status_code == 200
    original = r.json()
    yield original
    # Restore
    session.put(f"{API}/pricing/config", json={
        "currency": original.get("currency", "CAD"),
        "tax_rate": original.get("tax_rate", 0.13),
        "min_quote": original.get("min_quote", 240.0),
        "services": original.get("services", []),
    }, headers=admin_auth, timeout=20)


# ---------------- Pricing Config ----------------
class TestPricingConfig:
    def test_get_public_no_auth(self, session, baseline_config):
        r = session.get(f"{API}/pricing/config", timeout=20)
        assert r.status_code == 200
        d = r.json()
        assert d["currency"] == "CAD"
        assert d["tax_rate"] == 0.13
        assert "min_quote" in d
        keys = {s["key"] for s in d["services"]}
        expected = {"house_washing", "gutter_cleaning", "window_cleaning",
                    "roof_cleaning", "concrete_cleaning", "dryer_vent",
                    "deck_cleaning", "fence_cleaning"}
        assert expected.issubset(keys), f"missing services: {expected - keys}"
        for s in d["services"]:
            assert s["pricing_mode"] in {"tiers", "sqft", "fixed"}
            assert "price_per_sqft" in s
            assert "fixed_price" in s
            assert "tiers" in s

    def test_put_requires_admin_403_for_non_admin(self, session, non_admin_auth, baseline_config):
        r = session.put(f"{API}/pricing/config",
                        json={"currency": "CAD", "tax_rate": 0.13,
                              "min_quote": 240, "services": baseline_config["services"]},
                        headers=non_admin_auth, timeout=20)
        assert r.status_code == 403

    def test_put_requires_auth_401(self, session, baseline_config):
        r = requests.put(f"{API}/pricing/config",
                         json={"currency": "CAD"}, timeout=20)
        assert r.status_code == 401

    def test_put_admin_updates_min_quote(self, session, admin_auth, baseline_config):
        r = session.put(f"{API}/pricing/config",
                        json={"min_quote": 300.0}, headers=admin_auth, timeout=20)
        assert r.status_code == 200
        assert r.json()["min_quote"] == 300.0
        # restore
        session.put(f"{API}/pricing/config",
                    json={"min_quote": baseline_config.get("min_quote", 240.0)},
                    headers=admin_auth, timeout=20)


# ---------------- Residential Quote Math ----------------
class TestResidentialQuote:
    def test_compute_house_gutter_1800(self, session, baseline_config):
        payload = {
            "services": ["house_washing", "gutter_cleaning"],
            "sqft": 1800,
            "first_name": "TEST", "last_name": "Res",
            "email": f"test_{uuid.uuid4().hex[:6]}@x.com",
            "phone": "705-555-0100",
            "street_address": "1 Bayfield St", "city": "Barrie", "postal_code": "L4M 3A6",
            "email_ok": True, "notes": "auto-test"
        }
        r = session.post(f"{API}/public/quote/residential", json=payload, timeout=30)
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["currency"] == "CAD"
        labels = {li["label"]: li["price"] for li in d["line_items"]}
        assert labels.get("House Washing") == 360.0
        assert labels.get("Gutter Cleaning") == 200.0
        assert d["subtotal"] == 560.0
        assert d["tax"] == round(560.0 * 0.13, 2)  # 72.80
        assert d["total"] == round(560.0 + 72.80, 2)  # 632.80
        assert "id" in d

    def test_min_quote_applied_when_below(self, session, admin_auth, baseline_config):
        # raise min_quote above expected subtotal
        session.put(f"{API}/pricing/config", json={"min_quote": 1000.0},
                    headers=admin_auth, timeout=20)
        try:
            r = session.post(f"{API}/public/quote/residential", json={
                "services": ["dryer_vent"], "sqft": 1800,
                "first_name": "T", "last_name": "M",
                "email": f"min_{uuid.uuid4().hex[:6]}@x.com",
                "phone": "705-555-0101",
                "street_address": "x", "city": "Barrie", "postal_code": "L4M",
            }, timeout=20)
            assert r.status_code == 200, r.text
            d = r.json()
            assert d["subtotal"] == 1000.0
            assert d["tax"] == round(1000.0 * 0.13, 2)
        finally:
            session.put(f"{API}/pricing/config",
                        json={"min_quote": baseline_config.get("min_quote", 240.0)},
                        headers=admin_auth, timeout=20)

    def test_fixed_mode_returns_fixed_regardless_of_sqft(self, session, baseline_config):
        # dryer_vent is fixed at 89.00
        for sqft in (500, 3500):
            r = session.post(f"{API}/public/quote/residential", json={
                "services": ["dryer_vent"], "sqft": sqft,
                "first_name": "F", "last_name": "X",
                "email": f"fx_{uuid.uuid4().hex[:6]}@x.com",
                "phone": "555", "street_address": "x", "city": "Barrie",
                "postal_code": "L4M",
            }, timeout=20)
            assert r.status_code == 200
            li = r.json()["line_items"]
            assert li[0]["price"] == 89.0

    def test_sqft_mode_uses_price_per_sqft(self, session, admin_auth, baseline_config):
        # Switch dryer_vent to sqft @ 0.05/sqft, then revert
        services_copy = copy.deepcopy(baseline_config["services"])
        for s in services_copy:
            if s["key"] == "dryer_vent":
                s["pricing_mode"] = "sqft"
                s["price_per_sqft"] = 0.05
        r = session.put(f"{API}/pricing/config",
                        json={"services": services_copy}, headers=admin_auth, timeout=20)
        assert r.status_code == 200
        try:
            r = session.post(f"{API}/public/quote/residential", json={
                "services": ["dryer_vent"], "sqft": 2000,
                "first_name": "S", "last_name": "Q",
                "email": f"sq_{uuid.uuid4().hex[:6]}@x.com",
                "phone": "555", "street_address": "x", "city": "Barrie", "postal_code": "L4M",
            }, timeout=20)
            assert r.status_code == 200
            li = r.json()["line_items"]
            # 0.05 * 2000 = 100 ; but min_quote may apply (240 default)
            # We assert the line-item itself is exactly 100; subtotal will be max(100,min_quote)
            assert li[0]["price"] == 100.0
        finally:
            session.put(f"{API}/pricing/config",
                        json={"services": baseline_config["services"]},
                        headers=admin_auth, timeout=20)


# ---------------- Commercial Quote ----------------
class TestCommercialQuote:
    def test_submit_no_pricing_returned(self, session):
        r = session.post(f"{API}/public/quote/commercial", json={
            "services": ["roof_cleaning", "window_cleaning"],
            "company_name": "TEST_Acme Co",
            "building_sqft": 12000,
            "frequency": "monthly",
            "first_name": "Bob", "last_name": "Boss",
            "email": f"com_{uuid.uuid4().hex[:6]}@x.com",
            "phone": "555",
            "street_address": "1 King", "city": "Barrie", "postal_code": "L4M",
            "notes": "fleet"
        }, timeout=20)
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["ok"] is True
        assert "id" in d
        assert "subtotal" not in d
        assert "total" not in d


# ---------------- Leads Listing (both types) ----------------
class TestLeadsTypes:
    def test_leads_include_type_field(self, session, admin_auth):
        # Submit one residential and one commercial
        res_email = f"l_res_{uuid.uuid4().hex[:6]}@x.com"
        com_email = f"l_com_{uuid.uuid4().hex[:6]}@x.com"
        r1 = session.post(f"{API}/public/quote/residential", json={
            "services": ["house_washing"], "sqft": 1500,
            "first_name": "L", "last_name": "R", "email": res_email,
            "phone": "1", "street_address": "x", "city": "Barrie", "postal_code": "L"
        }, timeout=20)
        assert r1.status_code == 200
        r2 = session.post(f"{API}/public/quote/commercial", json={
            "services": ["window_cleaning"], "company_name": "TEST_Bcorp",
            "first_name": "L", "last_name": "C", "email": com_email,
            "phone": "2", "street_address": "x", "city": "Barrie", "postal_code": "L"
        }, timeout=20)
        assert r2.status_code == 200

        r = session.get(f"{API}/leads", headers=admin_auth, timeout=20)
        assert r.status_code == 200
        leads = r.json()
        emails = {l.get("email"): l for l in leads}
        assert res_email in emails and emails[res_email].get("type") == "residential"
        assert com_email in emails and emails[com_email].get("type") == "commercial"

        # cleanup
        for lid in (r1.json()["id"], r2.json()["id"]):
            session.delete(f"{API}/leads/{lid}", headers=admin_auth, timeout=20)
