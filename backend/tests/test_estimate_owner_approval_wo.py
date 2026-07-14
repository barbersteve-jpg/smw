"""Owner-side estimate approval must auto-create an UNSCHEDULED work order.

Previously only the customer's public approve link created the WO; flipping
the status dropdown to "approved" in the dashboard did nothing.
"""
import os
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "https://service-dispatch-50.preview.emergentagent.com").rstrip("/")
ADMIN_EMAIL = os.environ.get("TEST_ADMIN_EMAIL", "steve@simcoemobilewash.com")
ADMIN_PASSWORD = os.environ.get("TEST_ADMIN_PASSWORD", "Harman68#")

LINE_ITEMS = [{"item_id": "", "name": "House wash", "description": "", "type": "service",
               "qty": 1, "price": 300, "discount_amount": 0, "tax_percent": 13}]


@pytest.fixture(scope="module")
def client():
    s = requests.Session()
    r = s.post(f"{BASE_URL}/api/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD})
    assert r.status_code == 200, r.text
    s.headers.update({"Authorization": f"Bearer {r.json()['access_token']}", "Content-Type": "application/json"})
    return s


def _new_estimate(client, status="draft"):
    r = client.post(f"{BASE_URL}/api/estimates", json={
        "customer_name": "TEST_EST_APPROVE User",
        "job_name": "Approve flow test",
        "status": status,
        "line_items": LINE_ITEMS,
    })
    assert r.status_code == 200, r.text
    return r.json()


def _cleanup(client, est_id, wo_id=None):
    client.delete(f"{BASE_URL}/api/estimates/{est_id}")
    if wo_id:
        client.delete(f"{BASE_URL}/api/jobs/{wo_id}")


def _get_job(client, wo_id):
    jobs = client.get(f"{BASE_URL}/api/jobs").json()
    return next((j for j in jobs if j["id"] == wo_id), None)


def test_owner_approve_via_put_creates_unscheduled_wo(client):
    est = _new_estimate(client)
    r = client.put(f"{BASE_URL}/api/estimates/{est['id']}", json={
        "customer_name": est["customer_name"], "job_name": est["job_name"],
        "status": "approved", "line_items": LINE_ITEMS,
    })
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["status"] == "approved"
    assert d.get("approved_at"), "approved_at not stamped"
    wo_id = d.get("work_order_id")
    assert wo_id, "no work order created on owner approval"
    job = _get_job(client, wo_id)
    assert job, "created WO not in jobs list"
    assert job["status"] == "unscheduled"
    assert job.get("scheduled_at") in (None, "")
    assert job["estimate_id"] == est["id"]
    assert job["price"] == pytest.approx(339.0)  # 300 + 13% HST
    _cleanup(client, est["id"], wo_id)


def test_second_save_does_not_duplicate_wo(client):
    est = _new_estimate(client)
    body = {"customer_name": est["customer_name"], "job_name": est["job_name"],
            "status": "approved", "line_items": LINE_ITEMS}
    d1 = client.put(f"{BASE_URL}/api/estimates/{est['id']}", json=body).json()
    wo_id = d1["work_order_id"]
    approved_at = d1["approved_at"]
    # Save again while already approved
    d2 = client.put(f"{BASE_URL}/api/estimates/{est['id']}", json=body).json()
    assert "work_order_id" not in d2 or d2.get("work_order_id") == wo_id
    assert d2.get("approved_at") == approved_at, "approved_at must be preserved on re-save"
    jobs = client.get(f"{BASE_URL}/api/jobs").json()
    linked = [j for j in jobs if j.get("estimate_id") == est["id"]]
    assert len(linked) == 1, f"expected 1 WO, found {len(linked)}"
    _cleanup(client, est["id"], wo_id)


def test_create_estimate_already_approved_creates_wo(client):
    est = _new_estimate(client, status="approved")
    wo_id = est.get("work_order_id")
    assert wo_id, "POST with status=approved should create a WO"
    job = _get_job(client, wo_id)
    assert job and job["status"] == "unscheduled"
    _cleanup(client, est["id"], wo_id)


def test_one_click_approve_endpoint(client):
    """POST /estimates/{id}/approve — the admin 'Approve → Work order' button."""
    est = _new_estimate(client)
    r = client.post(f"{BASE_URL}/api/estimates/{est['id']}/approve")
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["status"] == "approved"
    wo_id = d["work_order_id"]
    assert wo_id and d["work_order_no"]
    job = _get_job(client, wo_id)
    assert job and job["status"] == "unscheduled"
    # idempotent: second click returns the same WO, no duplicate
    d2 = client.post(f"{BASE_URL}/api/estimates/{est['id']}/approve").json()
    assert d2["work_order_id"] == wo_id
    jobs = client.get(f"{BASE_URL}/api/jobs").json()
    assert len([j for j in jobs if j.get("estimate_id") == est["id"]]) == 1
    _cleanup(client, est["id"], wo_id)


def test_non_approved_statuses_do_not_create_wo(client):
    est = _new_estimate(client)
    for status in ("sent", "declined"):
        d = client.put(f"{BASE_URL}/api/estimates/{est['id']}", json={
            "customer_name": est["customer_name"], "job_name": est["job_name"],
            "status": status, "line_items": LINE_ITEMS,
        }).json()
        assert not d.get("work_order_id")
    jobs = client.get(f"{BASE_URL}/api/jobs").json()
    assert not [j for j in jobs if j.get("estimate_id") == est["id"]]
    _cleanup(client, est["id"])
