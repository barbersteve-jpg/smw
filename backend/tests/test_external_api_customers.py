"""External API (X-API-Key) — customer creation from outside programs.

Covers key management (generate/rotate/revoke) and the /api/external/customers
endpoint: auth, creation, dedupe by email/phone, validation, tenant routing.
"""
import os
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "https://service-dispatch-50.preview.emergentagent.com").rstrip("/")
ADMIN_EMAIL = os.environ.get("TEST_ADMIN_EMAIL", "steve@simcoemobilewash.com")
ADMIN_PASSWORD = os.environ.get("TEST_ADMIN_PASSWORD", "Harman68#")

EXT = f"{BASE_URL}/api/external/customers"


@pytest.fixture(scope="module")
def admin():
    s = requests.Session()
    r = s.post(f"{BASE_URL}/api/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD})
    assert r.status_code == 200, r.text
    s.headers.update({"Authorization": f"Bearer {r.json()['access_token']}", "Content-Type": "application/json"})
    return s


@pytest.fixture(scope="module")
def api_key(admin):
    r = admin.post(f"{BASE_URL}/api/settings/api-keys/smw/regenerate")
    assert r.status_code == 200, r.text
    rec = r.json()
    assert rec["key"].startswith("smw_live_")
    assert rec["tenant_id"] == "smw"
    yield rec["key"]
    admin.delete(f"{BASE_URL}/api/settings/api-keys/smw")


def _cleanup_customer(admin, cid):
    admin.delete(f"{BASE_URL}/api/customers/{cid}")


def test_missing_and_invalid_key_rejected(api_key):
    r = requests.post(EXT, json={"name": "X"})
    assert r.status_code == 401
    r = requests.post(EXT, json={"name": "X"}, headers={"X-API-Key": "bogus"})
    assert r.status_code == 401


def test_create_customer_with_key(admin, api_key):
    r = requests.post(EXT, headers={"X-API-Key": api_key}, json={
        "first_name": "EXTAPI", "last_name": "Tester",
        "email": "extapi.tester@example.com", "phone": "705-555-9911",
        "billing_address": {"street": "5 Api Way", "city": "Barrie", "province": "ON", "postal_code": "L4M 1A1"},
        "source": "nexel",
    })
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["ok"] and d["created"]
    cid = d["customer_id"]
    doc = admin.get(f"{BASE_URL}/api/customers/{cid}").json()
    assert doc["name"] == "EXTAPI Tester"
    assert doc["tenant_id"] == "smw"
    assert doc["source"] == "nexel"
    assert doc["billing_address"]["street"] == "5 Api Way"
    _cleanup_customer(admin, cid)


def test_dedupe_by_email_and_phone(admin, api_key):
    r1 = requests.post(EXT, headers={"X-API-Key": api_key}, json={
        "name": "EXTAPI Dupe", "email": "extapi.dupe@example.com", "phone": "(705) 555-8822",
    })
    cid = r1.json()["customer_id"]
    # same email, different case
    r2 = requests.post(EXT, headers={"X-API-Key": api_key}, json={
        "name": "Someone Else", "email": "EXTAPI.DUPE@example.com",
    })
    assert r2.json()["created"] is False
    assert r2.json()["customer_id"] == cid
    # same phone, different formatting
    r3 = requests.post(EXT, headers={"X-API-Key": api_key}, json={
        "name": "Another Person", "phone": "1-705-555-8822",
    })
    assert r3.json()["created"] is False
    assert r3.json()["customer_id"] == cid
    _cleanup_customer(admin, cid)


def test_requires_some_name(api_key):
    r = requests.post(EXT, headers={"X-API-Key": api_key}, json={"email": "noname@example.com"})
    assert r.status_code == 400


def test_rotate_invalidates_old_key(admin):
    old = admin.post(f"{BASE_URL}/api/settings/api-keys/scoopit/regenerate").json()["key"]
    new = admin.post(f"{BASE_URL}/api/settings/api-keys/scoopit/regenerate").json()["key"]
    assert old != new
    r = requests.post(EXT, headers={"X-API-Key": old}, json={"name": "X"})
    assert r.status_code == 401
    # new key routes to the scoopit tenant
    r2 = requests.post(EXT, headers={"X-API-Key": new}, json={"name": "EXTAPI ScoopTest", "email": "extapi.scoop@example.com"})
    assert r2.status_code == 200, r2.text
    assert r2.json()["customer"]["tenant_id"] == "scoopit"
    # cleanup (customer lives in scoopit tenant — delete via X-Tenant-Id header)
    admin.delete(f"{BASE_URL}/api/customers/{r2.json()['customer_id']}", headers={"X-Tenant-Id": "scoopit"})
    admin.delete(f"{BASE_URL}/api/settings/api-keys/scoopit")


def test_revoked_key_rejected(admin):
    key = admin.post(f"{BASE_URL}/api/settings/api-keys/smw/regenerate").json()["key"]
    admin.delete(f"{BASE_URL}/api/settings/api-keys/smw")
    r = requests.post(EXT, headers={"X-API-Key": key}, json={"name": "X"})
    assert r.status_code == 401
