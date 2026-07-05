"""Regression tests for Work Order (Job) line-item validation.

Ensures the previously-undefined `_validate_job_lines` helper is present and
correctly rejects work orders that have no priced items, while still allowing
legacy flat-price jobs (used by recurring generators and lead approvals).
"""
import os
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "https://service-dispatch-50.preview.emergentagent.com").rstrip("/")
ADMIN_EMAIL = os.environ.get("TEST_ADMIN_EMAIL", "steve@simcoemobilewash.com")
ADMIN_PASSWORD = os.environ.get("TEST_ADMIN_PASSWORD", "Harman68#")


@pytest.fixture(scope="module")
def client():
    s = requests.Session()
    r = s.post(f"{BASE_URL}/api/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD})
    assert r.status_code == 200, r.text
    tok = r.json()["access_token"]
    s.headers.update({"Authorization": f"Bearer {tok}", "Content-Type": "application/json"})
    return s


def _cleanup(client, job_id):
    try:
        client.delete(f"{BASE_URL}/api/jobs/{job_id}")
    except Exception:
        pass


def test_create_with_priced_line_items_ok(client):
    r = client.post(f"{BASE_URL}/api/jobs", json={
        "title": "TEST_LI valid",
        "address": "1 Main St",
        "scheduled_at": "2027-01-10T09:00:00",
        "status": "scheduled",
        "price": 240,
        "line_items": [{"label": "Straight Truck", "qty": 40, "price": 240, "line_total": 240}],
    })
    assert r.status_code == 200, r.text
    _cleanup(client, r.json()["id"])


def test_create_with_empty_line_items_and_zero_price_rejected(client):
    r = client.post(f"{BASE_URL}/api/jobs", json={
        "title": "TEST_LI empty",
        "address": "1 Main St",
        "scheduled_at": "2027-01-10T09:00:00",
        "status": "scheduled",
        "price": 0,
        "line_items": [],
    })
    assert r.status_code == 400, r.text
    assert "line item" in r.json()["detail"].lower()


def test_create_with_unpriced_line_item_rejected(client):
    r = client.post(f"{BASE_URL}/api/jobs", json={
        "title": "TEST_LI unpriced",
        "address": "1 Main St",
        "scheduled_at": "2027-01-10T09:00:00",
        "status": "scheduled",
        "price": 0,
        "line_items": [{"label": "Something", "qty": 1, "price": 0, "line_total": 0}],
    })
    assert r.status_code == 400, r.text


def test_legacy_flat_price_no_items_still_allowed(client):
    """Recurring generator + older lead approvals set `price` without line_items."""
    r = client.post(f"{BASE_URL}/api/jobs", json={
        "title": "TEST_LI legacy flat",
        "address": "1 Main St",
        "scheduled_at": "2027-01-10T09:00:00",
        "status": "scheduled",
        "price": 200.0,
    })
    assert r.status_code == 200, r.text
    _cleanup(client, r.json()["id"])


def test_update_enforces_same_rule(client):
    # Create a valid job then try to strip its line items to nothing + zero price.
    r = client.post(f"{BASE_URL}/api/jobs", json={
        "title": "TEST_LI update",
        "address": "1 Main St",
        "scheduled_at": "2027-01-10T09:00:00",
        "status": "scheduled",
        "price": 100,
        "line_items": [{"label": "Item", "qty": 1, "price": 100, "line_total": 100}],
    })
    assert r.status_code == 200
    jid = r.json()["id"]
    try:
        r2 = client.put(f"{BASE_URL}/api/jobs/{jid}", json={
            "title": "TEST_LI update",
            "address": "1 Main St",
            "scheduled_at": "2027-01-10T09:00:00",
            "status": "scheduled",
            "price": 0,
            "line_items": [{"label": "", "qty": 0, "price": 0, "line_total": 0}],
        })
        assert r2.status_code == 400, r2.text
    finally:
        _cleanup(client, jid)
