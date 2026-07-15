"""
Simcoe Mobile Wash — Bundle & Save backend tests.
Covers:
- GET /api/pricing/config exposes DEFAULT_BUNDLES (4 default bundles).
- PUT /api/pricing/config accepts and persists `bundles`; non-admin gets 403.
- POST /api/public/quote/residential with bundle_key applies percent discount
  when bundle service_keys are a SUBSET of the user's selection.
- bundle_key supplied but services missing some bundle services → discount IGNORED.
- bundle_key absent → no discount, no bundle fields populated.
- discount_type='fixed' applies min(value, subtotal).
- /api/leads returns bundle_key, bundle_label, discount on the lead doc.
"""
import os
import uuid
import copy
import requests
import pytest

BASE_URL = (os.environ.get("REACT_APP_BACKEND_URL")
            or "https://service-dispatch-50.preview.emergentagent.com").rstrip("/")
API = f"{BASE_URL}/api"

ADMIN_EMAIL = "steve@simcoemobilewash.com"
ADMIN_PASS = "Harman68#"


def _login_token(email, password):
    r = requests.post(f"{API}/auth/login",
                      json={"email": email, "password": password}, timeout=30)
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
def baseline_config(admin_auth):
    r = requests.get(f"{API}/pricing/config", timeout=20)
    assert r.status_code == 200
    original = r.json()
    yield original
    # Restore both services and bundles
    requests.put(
        f"{API}/pricing/config",
        json={
            "currency": original.get("currency", "CAD"),
            "tax_rate": original.get("tax_rate", 0.13),
            "min_quote": original.get("min_quote", 240.0),
            "services": original.get("services", []),
            "bundles": original.get("bundles", []),
        },
        headers=admin_auth, timeout=20,
    )


# ---------------- GET config exposes bundles ----------------
class TestBundlesInPricing:
    def test_default_bundles_present(self, baseline_config):
        bundles = baseline_config.get("bundles") or []
        assert isinstance(bundles, list)
        keys = {b["key"] for b in bundles}
        # The 4 defaults documented in the request
        assert {"house_window", "house_window_gutter",
                "exterior_complete", "house_concrete"}.issubset(keys), keys

        by_key = {b["key"]: b for b in bundles}

        # house_window 10%
        b = by_key["house_window"]
        assert b["discount_type"] == "percent"
        assert float(b["discount_value"]) == 10.0
        assert set(b["service_keys"]) == {"house_washing", "window_cleaning"}

        # house_window_gutter 12% Most Popular
        b = by_key["house_window_gutter"]
        assert b["discount_type"] == "percent"
        assert float(b["discount_value"]) == 12.0
        assert b.get("badge") == "Most Popular"
        assert set(b["service_keys"]) == {"house_washing", "window_cleaning", "gutter_cleaning"}

        # exterior_complete 8% Best Value
        b = by_key["exterior_complete"]
        assert float(b["discount_value"]) == 8.0
        assert b.get("badge") == "Best Value"

        # house_concrete 10%
        b = by_key["house_concrete"]
        assert float(b["discount_value"]) == 10.0
        assert set(b["service_keys"]) == {"house_washing", "concrete_cleaning"}


# ---------------- PUT bundles auth + persistence ----------------
class TestBundleAdminPersistence:
    def test_non_admin_cannot_update_bundles(self, non_admin_auth, baseline_config):
        r = requests.put(
            f"{API}/pricing/config",
            json={"bundles": baseline_config["bundles"]},
            headers=non_admin_auth, timeout=20,
        )
        assert r.status_code == 403, r.text

    def test_admin_persists_new_bundle_then_remove(self, admin_auth, baseline_config):
        new_bundles = copy.deepcopy(baseline_config["bundles"])
        custom = {
            "key": "TEST_combo_window_concrete",
            "label": "TEST Window + Concrete",
            "service_keys": ["window_cleaning", "concrete_cleaning"],
            "discount_type": "percent",
            "discount_value": 7.5,
            "badge": "",
        }
        new_bundles.append(custom)
        r = requests.put(f"{API}/pricing/config",
                         json={"bundles": new_bundles},
                         headers=admin_auth, timeout=20)
        assert r.status_code == 200, r.text
        keys = {b["key"] for b in r.json()["bundles"]}
        assert "TEST_combo_window_concrete" in keys

        # GET to verify persistence
        r2 = requests.get(f"{API}/pricing/config", timeout=20)
        assert r2.status_code == 200
        keys2 = {b["key"] for b in r2.json()["bundles"]}
        assert "TEST_combo_window_concrete" in keys2

        # remove (restore)
        requests.put(f"{API}/pricing/config",
                     json={"bundles": baseline_config["bundles"]},
                     headers=admin_auth, timeout=20)


# ---------------- Bundle math on residential quote ----------------
class TestResidentialBundleMath:
    """Reference: house_washing+window_cleaning+gutter_cleaning @ 1800sqft
    line_items: $360 + $240 + $200 = $800
    house_window_gutter 12% off → discount=$96, subtotal=$704,
    tax(13%) = $91.52, total = $795.52
    """
    def test_house_window_gutter_bundle_applied(self):
        r = requests.post(f"{API}/public/quote/residential", json={
            "services": ["house_washing", "window_cleaning", "gutter_cleaning"],
            "sqft": 1800,
            "bundle_key": "house_window_gutter",
            "first_name": "TEST", "last_name": "Bund",
            "email": f"bund_{uuid.uuid4().hex[:6]}@x.com",
            "phone": "705-555-1000",
            "street_address": "1 Bayfield", "city": "Barrie", "postal_code": "L4M",
            "email_ok": True, "notes": "auto-test bundle",
        }, timeout=30)
        assert r.status_code == 200, r.text
        d = r.json()

        labels = {li["label"]: li["price"] for li in d["line_items"]}
        # Verify each line item exists & sums to 800 original
        assert sum(li["price"] for li in d["line_items"]) == 800.0, labels
        assert d["bundle_key"] == "house_window_gutter"
        assert d["bundle_label"] == "House, Window + Gutters"
        assert d["discount"] == 96.0
        assert d["subtotal"] == 704.0
        assert d["tax"] == 91.52
        assert d["total"] == 795.52

    def test_bundle_ignored_when_services_missing(self):
        """User picks house+window but supplies bundle_key requiring gutter too →
        bundle invalid → no discount applied."""
        r = requests.post(f"{API}/public/quote/residential", json={
            "services": ["house_washing", "window_cleaning"],
            "sqft": 1800,
            "bundle_key": "house_window_gutter",  # requires gutter, missing
            "first_name": "TEST", "last_name": "Inv",
            "email": f"inv_{uuid.uuid4().hex[:6]}@x.com",
            "phone": "705-555-1001",
            "street_address": "x", "city": "Barrie", "postal_code": "L4M",
        }, timeout=20)
        assert r.status_code == 200, r.text
        d = r.json()
        # No bundle should be recorded
        assert d["bundle_key"] is None
        assert d["bundle_label"] is None
        assert d["discount"] == 0.0
        # Subtotal is just sum of line items (360+240=600)
        assert sum(li["price"] for li in d["line_items"]) == 600.0
        assert d["subtotal"] == 600.0
        assert d["tax"] == round(600 * 0.13, 2)
        assert d["total"] == round(600 * 1.13, 2)

    def test_no_bundle_key_no_discount(self):
        r = requests.post(f"{API}/public/quote/residential", json={
            "services": ["house_washing", "window_cleaning"],
            "sqft": 1800,
            "first_name": "TEST", "last_name": "NoB",
            "email": f"nob_{uuid.uuid4().hex[:6]}@x.com",
            "phone": "705-555-1002",
            "street_address": "x", "city": "Barrie", "postal_code": "L4M",
        }, timeout=20)
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["bundle_key"] is None
        assert d["bundle_label"] is None
        assert d["discount"] == 0.0
        assert d["subtotal"] == 600.0


# ---------------- Fixed discount type ----------------
class TestFixedBundleDiscount:
    def test_fixed_discount_applies_min(self, admin_auth, baseline_config):
        # Inject a TEST_fixed bundle with $50 off, restore on teardown
        new_bundles = copy.deepcopy(baseline_config["bundles"])
        new_bundles.append({
            "key": "TEST_fixed50",
            "label": "TEST fixed 50",
            "service_keys": ["house_washing", "window_cleaning"],
            "discount_type": "fixed",
            "discount_value": 50.0,
            "badge": "",
        })
        r = requests.put(f"{API}/pricing/config",
                         json={"bundles": new_bundles},
                         headers=admin_auth, timeout=20)
        assert r.status_code == 200, r.text
        try:
            r = requests.post(f"{API}/public/quote/residential", json={
                "services": ["house_washing", "window_cleaning"],
                "sqft": 1800,
                "bundle_key": "TEST_fixed50",
                "first_name": "TEST", "last_name": "Fix",
                "email": f"fix_{uuid.uuid4().hex[:6]}@x.com",
                "phone": "555", "street_address": "x", "city": "Barrie", "postal_code": "L",
            }, timeout=20)
            assert r.status_code == 200, r.text
            d = r.json()
            # 360 + 240 = 600 → discount $50 → subtotal $550
            assert d["bundle_key"] == "TEST_fixed50"
            assert d["discount"] == 50.0
            assert d["subtotal"] == 550.0
        finally:
            requests.put(f"{API}/pricing/config",
                         json={"bundles": baseline_config["bundles"]},
                         headers=admin_auth, timeout=20)


# ---------------- Leads carry bundle fields ----------------
class TestLeadCarriesBundleFields:
    def test_lead_doc_has_bundle(self, admin_auth):
        email = f"bld_{uuid.uuid4().hex[:6]}@x.com"
        r = requests.post(f"{API}/public/quote/residential", json={
            "services": ["house_washing", "window_cleaning", "gutter_cleaning"],
            "sqft": 1800,
            "bundle_key": "house_window_gutter",
            "first_name": "TEST", "last_name": "LeadB",
            "email": email,
            "phone": "5", "street_address": "x", "city": "Barrie", "postal_code": "L",
        }, timeout=20)
        assert r.status_code == 200, r.text
        lid = r.json()["id"]
        try:
            r2 = requests.get(f"{API}/leads", headers=admin_auth, timeout=20)
            assert r2.status_code == 200
            leads = r2.json()
            match = next((x for x in leads if x.get("email") == email), None)
            assert match is not None, "lead not found"
            assert match.get("bundle_key") == "house_window_gutter"
            assert match.get("bundle_label") == "House, Window + Gutters"
            assert float(match.get("discount") or 0) == 96.0
            assert match.get("type") == "residential"
        finally:
            requests.delete(f"{API}/leads/{lid}", headers=admin_auth, timeout=20)
