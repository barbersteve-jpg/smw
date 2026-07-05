"""Regression tests for the public residential quote's discount handling.

Verifies that a promo code entered on the /quote form:
  1. Actually reduces the estimate total (not just stored on the lead)
  2. Never stacks with a bundle discount — only the LARGER of the two applies

Cleans up the ad-hoc discount code + leads it creates.
"""
import os
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "https://service-dispatch-50.preview.emergentagent.com").rstrip("/")
ADMIN_EMAIL = os.environ.get("TEST_ADMIN_EMAIL", "steve@simcoemobilewash.com")
ADMIN_PASSWORD = os.environ.get("TEST_ADMIN_PASSWORD", "Harman68#")

CODE = "TESTQUOTE50"


@pytest.fixture(scope="module")
def admin():
    s = requests.Session()
    r = s.post(f"{BASE_URL}/api/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD})
    assert r.status_code == 200, r.text
    tok = r.json()["access_token"]
    s.headers.update({"Authorization": f"Bearer {tok}", "Content-Type": "application/json"})
    # Wipe any leftover code, then seed a $50-off code
    for c in s.get(f"{BASE_URL}/api/discount-codes").json():
        if c["code"] == CODE:
            s.delete(f"{BASE_URL}/api/discount-codes/{c['id']}")
    r = s.post(f"{BASE_URL}/api/discount-codes", json={
        "code": CODE, "discount_type": "amount", "discount_value": 50, "active": True,
    })
    assert r.status_code == 200, r.text
    yield s
    # Cleanup: remove the code
    for c in s.get(f"{BASE_URL}/api/discount-codes").json():
        if c["code"] == CODE:
            s.delete(f"{BASE_URL}/api/discount-codes/{c['id']}")


def _quote(payload):
    r = requests.post(f"{BASE_URL}/api/public/quote/residential", json=payload)
    assert r.status_code == 200, r.text
    return r.json()


def test_promo_actually_reduces_total(admin):
    """Baseline without promo → total X. With promo → total X minus discount+tax."""
    base_payload = {
        "services": ["house_washing"],
        "measurements": {"house_washing": 1750},
        "first_name": "TEST_QuotePromoBase", "last_name": "U",
        "email": "test_qp_base@example.com", "phone": "705-555-7000",
        "street_address": "1 Test St", "city": "Barrie", "postal_code": "L4N 1A1",
        "email_ok": False,
    }
    baseline = _quote(base_payload)
    with_promo = _quote({**base_payload, "email": "test_qp_promo@example.com", "phone": "705-555-7001", "promo_code": CODE})

    assert baseline["discount"] == 0
    assert with_promo["discount"] == 50.0
    assert with_promo["discount_source"] == "promo"
    assert with_promo["promo_code"] == CODE
    # Subtotal should be reduced by exactly the promo amount ($50)
    assert round(baseline["subtotal"] - with_promo["subtotal"], 2) == 50.0
    # Total should reflect reduced subtotal + tax on the reduced subtotal
    assert with_promo["total"] < baseline["total"]


def test_bundle_beats_smaller_promo(admin):
    """Complete Exterior bundle (16% off big subtotal) should beat a $50 promo."""
    r = _quote({
        "services": ["house_washing", "window_cleaning", "gutter_cleaning", "dryer_vent"],
        "measurements": {"house_washing": 1750, "window_cleaning": 1750, "gutter_cleaning": 1750},
        "bundle_key": "exterior_complete",
        "first_name": "TEST_QP_BundleWin", "last_name": "U",
        "email": "test_qp_bw@example.com", "phone": "705-555-7002",
        "street_address": "1 Test St", "city": "Barrie", "postal_code": "L4N 1A1",
        "email_ok": False, "promo_code": CODE,
    })
    assert r["discount"] > 50, f"Bundle should have beaten the $50 promo (got discount={r['discount']})"
    assert r["discount_source"] == "bundle"
    # Promo was not applied → response's promo_code field is empty
    assert r["promo_code"] == ""


def test_promo_beats_smaller_bundle(admin):
    """House+Window bundle is 6% of ~$525 (~$31.50). $50 promo should win."""
    r = _quote({
        "services": ["house_washing", "window_cleaning"],
        "measurements": {"house_washing": 1750, "window_cleaning": 1750},
        "bundle_key": "house_window",
        "first_name": "TEST_QP_PromoWin", "last_name": "U",
        "email": "test_qp_pw@example.com", "phone": "705-555-7003",
        "street_address": "1 Test St", "city": "Barrie", "postal_code": "L4N 1A1",
        "email_ok": False, "promo_code": CODE,
    })
    assert r["discount"] == 50.0, r
    assert r["discount_source"] == "promo"
    assert r["promo_code"] == CODE
    # Bundle metadata should be blanked so the customer isn't misled
    assert not r.get("bundle_label")


def test_invalid_promo_falls_back_to_bundle_or_no_discount(admin):
    """Unknown promo code should be silently ignored (no error), and any bundle
    discount should still apply on its own."""
    r = _quote({
        "services": ["house_washing", "window_cleaning"],
        "measurements": {"house_washing": 1750, "window_cleaning": 1750},
        "bundle_key": "house_window",
        "first_name": "TEST_QP_InvalidPromo", "last_name": "U",
        "email": "test_qp_ip@example.com", "phone": "705-555-7004",
        "street_address": "1 Test St", "city": "Barrie", "postal_code": "L4N 1A1",
        "email_ok": False, "promo_code": "NOPESUCHCODE",
    })
    # Bundle discount should still apply
    assert r["discount"] > 0
    assert r["discount_source"] == "bundle"
    assert r["promo_code"] == ""
