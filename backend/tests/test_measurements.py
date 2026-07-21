"""Tests for per-service measurement (sqft / linear_ft / none) feature."""
import os
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "https://multi-brand-dispatch.preview.emergentagent.com").rstrip("/")
ADMIN_EMAIL = os.environ.get("TEST_ADMIN_EMAIL", "steve@simcoemobilewash.com")
ADMIN_PASSWORD = os.environ.get("TEST_ADMIN_PASSWORD", "Harman68#")


@pytest.fixture(scope="module")
def session():
    return requests.Session()


@pytest.fixture(scope="module")
def admin_token(session):
    r = session.post(f"{BASE_URL}/api/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD})
    assert r.status_code == 200, f"Admin login failed: {r.status_code} {r.text}"
    return r.json()["access_token"]


@pytest.fixture(scope="module")
def admin_headers(admin_token):
    return {"Authorization": f"Bearer {admin_token}"}


# ---------------------- Pricing config: units ----------------------
class TestPricingUnits:
    def test_config_has_unit_per_service(self, session):
        r = session.get(f"{BASE_URL}/api/pricing/config")
        assert r.status_code == 200
        data = r.json()
        services = {s["key"]: s for s in data["services"]}
        expected = {
            "house_washing": "sqft",
            "window_cleaning": "sqft",
            "roof_cleaning": "sqft",
            "concrete_cleaning": "sqft",
            "deck_cleaning": "sqft",
            "gutter_cleaning": "linear_ft",
            "fence_cleaning": "linear_ft",
            "dryer_vent": "none",
        }
        for key, unit in expected.items():
            assert key in services, f"missing service {key}"
            assert services[key].get("unit") == unit, f"{key} unit={services[key].get('unit')} expected={unit}"

    def test_gutter_linear_ft_tiers(self, session):
        r = session.get(f"{BASE_URL}/api/pricing/config")
        services = {s["key"]: s for s in r.json()["services"]}
        gutter = services["gutter_cleaning"]
        assert gutter["unit"] == "linear_ft"
        # tier max values should be linear-ft sensible (<=9999) and prices match
        tiers = sorted(gutter["tiers"], key=lambda t: t["max_sqft"])
        # Up to 80 => 150
        assert tiers[0]["max_sqft"] == 80 and tiers[0]["price"] == 150.0
        assert tiers[1]["max_sqft"] == 120 and tiers[1]["price"] == 200.0
        assert tiers[2]["max_sqft"] == 160 and tiers[2]["price"] == 260.0
        assert tiers[3]["max_sqft"] == 220 and tiers[3]["price"] == 320.0
        assert tiers[4]["price"] == 400.0

    def test_fence_linear_ft_tiers(self, session):
        r = session.get(f"{BASE_URL}/api/pricing/config")
        services = {s["key"]: s for s in r.json()["services"]}
        fence = services["fence_cleaning"]
        assert fence["unit"] == "linear_ft"
        tiers = sorted(fence["tiers"], key=lambda t: t["max_sqft"])
        assert tiers[0]["max_sqft"] == 50
        assert tiers[1]["max_sqft"] == 100
        assert tiers[2]["max_sqft"] == 200


# ---------------------- Quote computation ----------------------
class TestResidentialQuoteMeasurements:
    BASE_PAYLOAD = {
        "first_name": "TEST",
        "last_name": "Measure",
        "email": "test_measure@example.com",
        "phone": "555-1234",
        "street_address": "1 Main St",
        "city": "Barrie",
        "postal_code": "L4N 1A1",
        "email_ok": True,
        "notes": "TEST measurement",
    }

    def test_golden_three_services(self, session):
        payload = {
            **self.BASE_PAYLOAD,
            "services": ["house_washing", "gutter_cleaning", "deck_cleaning"],
            "measurements": {"house_washing": 1800, "gutter_cleaning": 120, "deck_cleaning": 400},
        }
        r = session.post(f"{BASE_URL}/api/public/quote/residential", json=payload)
        assert r.status_code == 200, r.text
        d = r.json()
        items = {li["key"]: li for li in d["line_items"]}
        # House 1800sqft -> Medium 1800 -> $360
        assert items["house_washing"]["price"] == 360.0
        assert items["house_washing"]["unit"] == "sqft"
        assert items["house_washing"]["qty"] == 1800
        # Gutter 120 linear_ft -> tier 81-120 -> $200
        assert items["gutter_cleaning"]["price"] == 200.0
        assert items["gutter_cleaning"]["unit"] == "linear_ft"
        assert items["gutter_cleaning"]["qty"] == 120
        # Deck 400sqft -> Medium Deck 300-600 -> $360
        assert items["deck_cleaning"]["price"] == 360.0
        assert items["deck_cleaning"]["unit"] == "sqft"
        # Totals
        assert d["subtotal"] == 920.0
        assert d["tax"] == 119.6
        assert d["total"] == 1039.6
        assert d["currency"] == "CAD"

    def test_legacy_sqft_fallback_only_for_sqft_units(self, session):
        # Legacy sqft field — only sqft-unit services should use it.
        # Gutter (linear_ft) should NOT get qty from legacy sqft.
        payload = {
            **self.BASE_PAYLOAD,
            "services": ["house_washing", "gutter_cleaning"],
            "sqft": 1800,
        }
        r = session.post(f"{BASE_URL}/api/public/quote/residential", json=payload)
        assert r.status_code == 200, r.text
        d = r.json()
        items = {li["key"]: li for li in d["line_items"]}
        assert items["house_washing"]["qty"] == 1800
        assert items["house_washing"]["price"] == 360.0
        # Gutter should fall back to qty=0 -> first tier price ($150)
        assert items["gutter_cleaning"]["qty"] == 0
        # qty=0 hits first tier (max>=0) => $150
        assert items["gutter_cleaning"]["price"] == 150.0

    def test_dryer_vent_flat_rate(self, session):
        payload = {
            **self.BASE_PAYLOAD,
            "services": ["dryer_vent"],
            "measurements": {"dryer_vent": 999},  # should be ignored
        }
        r = session.post(f"{BASE_URL}/api/public/quote/residential", json=payload)
        assert r.status_code == 200, r.text
        d = r.json()
        items = {li["key"]: li for li in d["line_items"]}
        assert items["dryer_vent"]["unit"] == "none"
        assert items["dryer_vent"]["qty"] == 0
        assert items["dryer_vent"]["price"] == 89.0
        # min_quote 240 floor applies
        assert d["subtotal"] == 240.0


# ---------------------- Admin: persistence + validation ----------------------
class TestPricingUpdate:
    def test_non_admin_blocked(self, session):
        r = session.put(f"{BASE_URL}/api/pricing/config", json={"tax_rate": 0.13})
        # 401 (no auth) or 403 (auth but not admin). Public endpoint unauth -> 401.
        assert r.status_code in (401, 403)

    def test_admin_persists_unit(self, session, admin_headers):
        # Get current
        r = session.get(f"{BASE_URL}/api/pricing/config")
        cfg = r.json()
        services = cfg["services"]
        original_unit = None
        for s in services:
            if s["key"] == "gutter_cleaning":
                original_unit = s["unit"]
                s["unit"] = "sqft"  # flip
                break
        try:
            r2 = session.put(f"{BASE_URL}/api/pricing/config", json={"services": services}, headers=admin_headers)
            assert r2.status_code == 200, r2.text
            r3 = session.get(f"{BASE_URL}/api/pricing/config")
            gutter = next(s for s in r3.json()["services"] if s["key"] == "gutter_cleaning")
            assert gutter["unit"] == "sqft"
        finally:
            # restore
            for s in services:
                if s["key"] == "gutter_cleaning":
                    s["unit"] = original_unit
            session.put(f"{BASE_URL}/api/pricing/config", json={"services": services}, headers=admin_headers)

    def test_admin_bundle_unknown_service_key_400(self, session, admin_headers):
        r = session.get(f"{BASE_URL}/api/pricing/config")
        cfg = r.json()
        bad_bundles = list(cfg.get("bundles") or []) + [{
            "key": "TEST_bad_bundle",
            "label": "TEST bad",
            "service_keys": ["nonexistent_service"],
            "discount_type": "percent",
            "discount_value": 10.0,
        }]
        r2 = session.put(
            f"{BASE_URL}/api/pricing/config",
            json={"bundles": bad_bundles, "services": cfg["services"]},
            headers=admin_headers,
        )
        assert r2.status_code == 400, r2.text
        assert "unknown service" in r2.text.lower() or "nonexistent_service" in r2.text
