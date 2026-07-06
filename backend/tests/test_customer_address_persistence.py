"""Regression tests: billing/service addresses must persist on customer save.

Bug: the trimmed GET /customers list payload was used to populate the edit
form, so PUT overwrote addresses with empties. Also, partial PUTs (Forms page)
reset addresses to model defaults. Fixes:
  1. Frontend fetches full record via GET /customers/{id} before editing.
  2. PUT /customers/{id} uses model_dump(exclude_unset=True) so unsent fields
     are never overwritten.
"""
import os
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "https://service-dispatch-50.preview.emergentagent.com").rstrip("/")
ADMIN_EMAIL = os.environ.get("TEST_ADMIN_EMAIL", "steve@simcoemobilewash.com")
ADMIN_PASSWORD = os.environ.get("TEST_ADMIN_PASSWORD", "Harman68#")

BILLING = {
    "label": "Billing", "street": "123 Old Oak Drive", "suite": "2B",
    "city": "Barrie", "postal_code": "L4M 1A1", "province": "ON",
    "access_code": "1234", "notes": "",
}
SERVICE = {
    "label": "Cottage", "street": "77 Lakeshore Rd", "suite": "",
    "city": "Innisfil", "postal_code": "L9S 2B2", "province": "ON",
    "access_code": "9876", "notes": "gate on left",
}


@pytest.fixture(scope="module")
def client():
    s = requests.Session()
    r = s.post(f"{BASE_URL}/api/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD})
    assert r.status_code == 200, r.text
    s.headers.update({"Authorization": f"Bearer {r.json()['access_token']}", "Content-Type": "application/json"})
    return s


@pytest.fixture(scope="module")
def customer(client):
    r = client.post(f"{BASE_URL}/api/customers", json={
        "name": "TEST_ADDR Persist",
        "email": "test_addr@example.com",
        "phone": "705-555-0001",
    })
    assert r.status_code == 200, r.text
    cid = r.json()["id"]
    yield cid
    client.delete(f"{BASE_URL}/api/customers/{cid}")


def test_put_saves_billing_and_service_addresses(client, customer):
    r = client.put(f"{BASE_URL}/api/customers/{customer}", json={
        "name": "TEST_ADDR Persist",
        "email": "test_addr@example.com",
        "phone": "705-555-0001",
        "billing_address": BILLING,
        "service_addresses": [SERVICE],
    })
    assert r.status_code == 200, r.text
    doc = client.get(f"{BASE_URL}/api/customers/{customer}").json()
    assert doc["billing_address"]["street"] == "123 Old Oak Drive"
    assert doc["billing_address"]["city"] == "Barrie"
    assert len(doc["service_addresses"]) == 1
    assert doc["service_addresses"][0]["street"] == "77 Lakeshore Rd"


def test_partial_put_does_not_wipe_addresses(client, customer):
    """Simulates the Forms page save (partial payload without addresses)."""
    r = client.put(f"{BASE_URL}/api/customers/{customer}", json={
        "name": "TEST_ADDR Persist",
        "email": "test_addr@example.com",
        "phone": "705-555-0001",
        "kind": "fleet",
        "form_recipient_email": "forms@example.com",
    })
    assert r.status_code == 200, r.text
    doc = client.get(f"{BASE_URL}/api/customers/{customer}").json()
    assert doc["billing_address"]["street"] == "123 Old Oak Drive", "billing wiped by partial PUT"
    assert len(doc["service_addresses"]) == 1, "service addresses wiped by partial PUT"
    assert doc["form_recipient_email"] == "forms@example.com"
    assert doc["kind"] == "fleet"


def test_full_put_can_intentionally_clear_addresses(client, customer):
    """Sending addresses explicitly empty must still clear them (editor flow)."""
    r = client.put(f"{BASE_URL}/api/customers/{customer}", json={
        "name": "TEST_ADDR Persist",
        "email": "test_addr@example.com",
        "phone": "705-555-0001",
        "service_addresses": [],
    })
    assert r.status_code == 200, r.text
    doc = client.get(f"{BASE_URL}/api/customers/{customer}").json()
    assert doc["service_addresses"] == []
    # billing untouched (not sent)
    assert doc["billing_address"]["street"] == "123 Old Oak Drive"


def test_detail_endpoint_returns_full_addresses(client, customer):
    """GET /customers/{id} must return full address objects for the editor."""
    doc = client.get(f"{BASE_URL}/api/customers/{customer}").json()
    assert "billing_address" in doc
    assert set(BILLING.keys()).issubset(doc["billing_address"].keys())
