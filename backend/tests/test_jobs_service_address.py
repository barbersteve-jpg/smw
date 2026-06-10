"""Regression: Jobs now snapshot a customer's service address.

Run: pytest -q backend/tests/test_jobs_service_address.py
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import requests  # noqa: E402

API = os.environ.get("REACT_APP_BACKEND_URL", "http://localhost:8001")


def _admin() -> requests.Session:
    s = requests.Session()
    r = s.post(f"{API}/api/auth/login",
               json={"email": "steve@simcoemobilewash.com", "password": "Harman68#"},
               timeout=15)
    assert r.status_code == 200
    return s


def _customer_with_locations(s: requests.Session) -> dict:
    payload = {
        "name": "ZZZ Job Location Pytest",
        "first_name": "Zed", "last_name": "Test",
        "email": "zed@pytest.test", "phone": "705-555-7100",
        "kind": "commercial",
        "billing_address": {"street": "1 Office Rd", "city": "Barrie", "province": "ON", "postal_code": "L4M 0A1", "access_code": "9999"},
        "service_addresses": [
            {"label": "Main Yard", "street": "500 Bayfield St", "city": "Barrie", "province": "ON", "postal_code": "L4N 9N3", "access_code": "#1234"},
            {"label": "Warehouse B", "street": "22 Lakeshore Dr", "city": "Innisfil", "province": "ON", "postal_code": "L9S 1A0", "access_code": ""},
        ],
    }
    r = s.post(f"{API}/api/customers", json=payload, timeout=15)
    assert r.status_code == 200
    return r.json()


def test_create_job_snapshots_billing_when_chosen():
    s = _admin()
    c = _customer_with_locations(s)
    try:
        r = s.post(f"{API}/api/jobs", json={
            "title": "Office wash",
            "customer_id": c["id"],
            "customer_name": c["name"],
            "service_address_key": "billing",
        }, timeout=15)
        assert r.status_code == 200, r.text
        job = r.json()
        # Snapshot present and matches the billing block
        assert job["service_address"]["street"] == "1 Office Rd"
        assert job["service_address"]["access_code"] == "9999"
        # Flat legacy address synced
        assert "Barrie" in job["address"]
        s.delete(f"{API}/api/jobs/{job['id']}", timeout=10)
    finally:
        s.delete(f"{API}/api/customers/{c['id']}", timeout=10)


def test_create_job_snapshots_indexed_service_address():
    s = _admin()
    c = _customer_with_locations(s)
    try:
        r = s.post(f"{API}/api/jobs", json={
            "title": "Warehouse B wash",
            "customer_id": c["id"],
            "customer_name": c["name"],
            "service_address_key": "1",   # Warehouse B
        }, timeout=15)
        job = r.json()
        assert job["service_address"]["label"] == "Warehouse B"
        assert job["service_address"]["city"] == "Innisfil"
        assert "Innisfil" in job["address"]
        s.delete(f"{API}/api/jobs/{job['id']}", timeout=10)
    finally:
        s.delete(f"{API}/api/customers/{c['id']}", timeout=10)


def test_update_job_swaps_service_address():
    s = _admin()
    c = _customer_with_locations(s)
    try:
        # Create with location 0 (Main Yard)
        r = s.post(f"{API}/api/jobs", json={
            "title": "Move-around wash",
            "customer_id": c["id"],
            "customer_name": c["name"],
            "service_address_key": "0",
        }, timeout=15)
        job = r.json()
        assert job["service_address"]["label"] == "Main Yard"

        # Update to billing
        upd = {**job, "service_address_key": "billing"}
        upd.pop("id", None); upd.pop("created_at", None); upd.pop("owner_id", None); upd.pop("parent_job_id", None); upd.pop("children_created", None)
        r2 = s.put(f"{API}/api/jobs/{job['id']}", json=upd, timeout=15)
        assert r2.status_code == 200, r2.text
        updated = r2.json()
        assert updated["service_address"]["street"] == "1 Office Rd"
        assert updated["service_address"]["access_code"] == "9999"
        assert "1 Office Rd" in updated["address"]
        s.delete(f"{API}/api/jobs/{job['id']}", timeout=10)
    finally:
        s.delete(f"{API}/api/customers/{c['id']}", timeout=10)


def test_job_without_customer_keeps_manual_address():
    s = _admin()
    r = s.post(f"{API}/api/jobs", json={
        "title": "One-off",
        "address": "99 Manual Rd, Orillia, ON",
    }, timeout=15)
    assert r.status_code == 200
    job = r.json()
    assert job["address"].startswith("99 Manual Rd")
    # No service_address snapshot when no customer is chosen
    assert not job.get("service_address") or not job["service_address"].get("street")
    s.delete(f"{API}/api/jobs/{job['id']}", timeout=10)
