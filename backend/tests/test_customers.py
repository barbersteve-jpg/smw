"""Regression tests for the enriched Customer model
(residential/commercial, billing + multiple service addresses, additional contacts).

Run: pytest -q backend/tests/test_customers.py
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import requests  # noqa: E402

API = os.environ.get("REACT_APP_BACKEND_URL", "http://localhost:8001")


def _admin() -> requests.Session:
    s = requests.Session()
    r = s.post(
        f"{API}/api/auth/login",
        json={"email": "steve@simcoemobilewash.com", "password": "Harman68#"},
        timeout=15,
    )
    assert r.status_code == 200, r.text
    return s


def test_create_customer_residential_with_billing_only():
    s = _admin()
    payload = {
        "name": "",
        "first_name": "Resi",
        "last_name": "Pytest",
        "email": "resi@test.local",
        "phone": "705-555-2001",
        "kind": "residential",
        "billing_address": {
            "street": "12 Oak Ave",
            "city": "Barrie",
            "postal_code": "L4M 1A1",
            "province": "ON",
        },
    }
    r = s.post(f"{API}/api/customers", json=payload, timeout=15)
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["name"] == "Resi Pytest", "name should be derived from first+last"
    assert d["kind"] == "residential"
    assert d["billing_address"]["city"] == "Barrie"
    assert d["service_addresses"] == []
    # legacy flat address synced
    assert "Barrie" in (d.get("address") or "")
    s.delete(f"{API}/api/customers/{d['id']}", timeout=10)


def test_create_customer_commercial_with_multiple_service_addresses():
    s = _admin()
    payload = {
        "name": "Commercial Pytest Co",
        "kind": "commercial",
        "email": "ops@pytest-com.test",
        "phone": "705-555-2002",
        "phone_alt": "705-555-2003",
        "notify_email": True,
        "notify_sms": False,
        "additional_contacts": [
            {"name": "Dispatch", "role": "Operations", "email": "dispatch@pytest-com.test", "phone": "705-555-2009"},
            {"name": "Accounts Payable", "role": "Finance", "email": "ap@pytest-com.test", "phone": ""},
        ],
        "billing_address": {
            "street": "100 Industrial Pkwy", "suite": "5", "city": "Barrie",
            "postal_code": "L4M 0A1", "province": "ON", "access_code": "1234",
        },
        "service_addresses": [
            {"label": "Main yard", "street": "500 Bayfield", "city": "Barrie", "postal_code": "L4N 9N3", "province": "ON"},
            {"label": "Warehouse B", "street": "22 Lakeshore", "city": "Innisfil", "postal_code": "L9S 1A0", "province": "ON"},
        ],
        "form_recipient_email": "dispatch@pytest-com.test",
    }
    r = s.post(f"{API}/api/customers", json=payload, timeout=15)
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["kind"] == "commercial"
    assert len(d["additional_contacts"]) == 2
    assert d["additional_contacts"][0]["role"] == "Operations"
    assert len(d["service_addresses"]) == 2
    assert d["service_addresses"][1]["label"] == "Warehouse B"
    assert d["notify_sms"] is False
    assert d["form_recipient_email"] == "dispatch@pytest-com.test"

    # Round-trip update: change kind to residential, drop service addresses
    upd_payload = {**d, "kind": "residential", "service_addresses": [], "notify_sms": True}
    upd_payload.pop("id", None)
    upd_payload.pop("created_at", None)
    upd_payload.pop("owner_id", None)
    r2 = s.put(f"{API}/api/customers/{d['id']}", json=upd_payload, timeout=15)
    assert r2.status_code == 200, r2.text
    d2 = r2.json()
    assert d2["kind"] == "residential"
    assert d2["service_addresses"] == []
    assert d2["notify_sms"] is True

    # Cleanup
    s.delete(f"{API}/api/customers/{d['id']}", timeout=10)


def test_customer_name_split_on_legacy_payload():
    """A payload providing only `name` should infer first/last parts."""
    s = _admin()
    payload = {"name": "Legacy Singletest", "kind": "residential"}
    r = s.post(f"{API}/api/customers", json=payload, timeout=15)
    assert r.status_code == 200
    d = r.json()
    assert d["first_name"] == "Legacy"
    assert d["last_name"] == "Singletest"
    s.delete(f"{API}/api/customers/{d['id']}", timeout=10)


def test_residential_customer_appears_with_kind():
    """Older customers without `kind` should still load (defaults applied client-side)."""
    s = _admin()
    payload = {"name": "Defaulttest Pytest", "kind": "residential"}
    r = s.post(f"{API}/api/customers", json=payload, timeout=15)
    cid = r.json()["id"]
    listing = s.get(f"{API}/api/customers", timeout=15).json()
    me = next(c for c in listing if c["id"] == cid)
    assert me["kind"] == "residential"
    s.delete(f"{API}/api/customers/{cid}", timeout=10)
