"""Scoop It pricing config — public read + admin update."""
import os
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "https://service-dispatch-50.preview.emergentagent.com").rstrip("/")
ADMIN_EMAIL = os.environ.get("TEST_ADMIN_EMAIL", "steve@simcoemobilewash.com")
ADMIN_PASSWORD = os.environ.get("TEST_ADMIN_PASSWORD", "Harman68#")


@pytest.fixture(scope="module")
def admin():
    s = requests.Session()
    r = s.post(f"{BASE_URL}/api/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD})
    assert r.status_code == 200, r.text
    s.headers.update({"Authorization": f"Bearer {r.json()['access_token']}", "Content-Type": "application/json"})
    return s


@pytest.fixture(scope="module")
def original(admin):
    """Snapshot the current config and restore it after the module runs."""
    doc = requests.get(f"{BASE_URL}/api/public/scoopit/pricing").json()
    yield doc
    admin.put(f"{BASE_URL}/api/scoopit/pricing", json={"frequencies": doc["frequencies"], "addons": doc["addons"]})


def test_public_pricing_readable_without_auth(original):
    r = requests.get(f"{BASE_URL}/api/public/scoopit/pricing")
    assert r.status_code == 200
    d = r.json()
    assert set(d["frequencies"].keys()) == {"weekly", "biweekly", "onetime"}
    assert "deodorize" in d["addons"] and "takeaway" in d["addons"]
    for f in d["frequencies"].values():
        assert f["base"] >= 0 and f["per_extra_dog"] >= 0
    # Annualized monthly formula fields (weekly ×52/12, bi-weekly ×26/12)
    assert d["frequencies"]["weekly"]["visits_per_year"] == 52
    assert d["frequencies"]["biweekly"]["visits_per_year"] == 26
    assert d["frequencies"]["onetime"]["visits_per_year"] == 0
    assert "visits_per_month" not in d["frequencies"]["weekly"]


def test_update_requires_admin(original):
    r = requests.put(f"{BASE_URL}/api/scoopit/pricing", json={"addons": {"deodorize": 1}})
    assert r.status_code == 401


def test_admin_can_update_and_public_reflects(admin, original):
    r = admin.put(f"{BASE_URL}/api/scoopit/pricing", json={
        "frequencies": {"weekly": {"base": 30, "per_extra_dog": 6, "visits_per_year": 52}},
        "addons": {"deodorize": 12},
    })
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["frequencies"]["weekly"]["base"] == 30
    assert d["frequencies"]["weekly"]["per_extra_dog"] == 6
    assert d["addons"]["deodorize"] == 12
    # untouched values preserved
    assert d["frequencies"]["biweekly"]["base"] == original["frequencies"]["biweekly"]["base"]
    assert d["addons"]["takeaway"] == original["addons"]["takeaway"]
    # public endpoint reflects the change
    pub = requests.get(f"{BASE_URL}/api/public/scoopit/pricing").json()
    assert pub["frequencies"]["weekly"]["base"] == 30


def test_bad_values_fall_back(admin, original):
    r = admin.put(f"{BASE_URL}/api/scoopit/pricing", json={
        "frequencies": {"weekly": {"base": "not-a-number", "per_extra_dog": -5}},
        "addons": {"takeaway": None},
    })
    assert r.status_code == 200
    d = r.json()
    # invalid inputs keep the previous values
    assert d["frequencies"]["weekly"]["base"] == 30  # from previous test
    assert d["frequencies"]["weekly"]["per_extra_dog"] == 6
    assert d["addons"]["takeaway"] == original["addons"]["takeaway"]


# ---- Phone quote: monthly-only billing driven by the live config ----

def test_phone_quote_recurring_is_monthly_only(admin, original):
    # restore defaults first (previous tests changed weekly)
    admin.put(f"{BASE_URL}/api/scoopit/pricing", json={"frequencies": original["frequencies"], "addons": original["addons"]})
    r = admin.post(f"{BASE_URL}/api/admin/phone-quote/scoopit/preview", json={
        "first_name": "Test", "phone": "705-555-0000",
        "dogs": 1, "frequency": "weekly", "deodorize": False, "take_away": False,
        "billing_preference": "per_visit",  # must be ignored
    })
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["billing_preference"] == "monthly"
    assert d["monthly_total"] == pytest.approx(25 * 52 / 12, abs=0.01)
    assert "/month" in d["headline"]


def test_phone_quote_uses_live_addon_prices(admin, original):
    r = admin.post(f"{BASE_URL}/api/admin/phone-quote/scoopit/preview", json={
        "first_name": "Test", "phone": "705-555-0000",
        "dogs": 2, "frequency": "biweekly", "deodorize": True, "take_away": True,
    })
    d = r.json()
    # per-visit = 28 + 5 + 10 (deodorize) + 5 (takeaway) = 48; monthly = 48*26/12
    assert d["per_visit"] == pytest.approx(48.0)
    assert d["monthly_total"] == pytest.approx(round(48 * 26 / 12, 2))


def test_phone_quote_onetime_is_flat(admin, original):
    r = admin.post(f"{BASE_URL}/api/admin/phone-quote/scoopit/preview", json={
        "first_name": "Test", "phone": "705-555-0000",
        "dogs": 2, "frequency": "onetime",
    })
    d = r.json()
    assert d["billing_preference"] == "one_time"
    assert d["per_visit"] == pytest.approx(115.0)  # 100 + 15 extra dog
    assert d["monthly_total"] == 0
    assert "one-time" in d["headline"]
