"""Scoop It monthly auto-billing (Stripe subscriptions) — backend flow.

Uses the preview test Stripe key: creates a real test-mode subscription
Checkout session (mode=subscription, CAD, HST on top, anchored to the 1st).
"""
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
    s.headers.update({"Authorization": f"Bearer {r.json()['access_token']}",
                      "Content-Type": "application/json", "X-Tenant-Id": "scoopit"})
    return s


@pytest.fixture(scope="module")
def customer(admin):
    r = admin.post(f"{BASE_URL}/api/customers", json={
        "name": "SUBTEST Monthly", "email": "subtest.monthly@example.com", "phone": "705-555-3131",
    })
    assert r.status_code == 200, r.text
    cid = r.json()["id"]
    yield cid
    admin.delete(f"{BASE_URL}/api/customers/{cid}")


def test_requires_auth(customer):
    r = requests.post(f"{BASE_URL}/api/scoopit/subscriptions", json={
        "customer_id": customer, "monthly_amount": 108.33, "origin_url": BASE_URL})
    assert r.status_code == 401


def test_rejects_bad_amount(admin, customer):
    r = admin.post(f"{BASE_URL}/api/scoopit/subscriptions", json={
        "customer_id": customer, "monthly_amount": 0, "origin_url": BASE_URL})
    assert r.status_code == 400


def test_create_subscription_checkout(admin, customer):
    r = admin.post(f"{BASE_URL}/api/scoopit/subscriptions", json={
        "customer_id": customer, "monthly_amount": 108.33, "origin_url": BASE_URL})
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["status"] == "pending_card"
    assert d["monthly_amount"] == 108.33
    assert d["total_monthly"] == pytest.approx(round(108.33 * 1.13, 2))
    assert d["checkout_url"].startswith("https://checkout.stripe.com/")
    assert d["checkout_session_id"].startswith("cs_")
    # profile endpoint returns it
    got = admin.get(f"{BASE_URL}/api/scoopit/subscriptions/customer/{customer}").json()["subscription"]
    assert got["id"] == d["id"]
    # list includes it
    subs = admin.get(f"{BASE_URL}/api/scoopit/subscriptions").json()
    assert any(s["id"] == d["id"] for s in subs)


def test_new_link_supersedes_old_pending(admin, customer):
    old = admin.get(f"{BASE_URL}/api/scoopit/subscriptions/customer/{customer}").json()["subscription"]
    r = admin.post(f"{BASE_URL}/api/scoopit/subscriptions", json={
        "customer_id": customer, "monthly_amount": 120, "origin_url": BASE_URL})
    assert r.status_code == 200
    new = r.json()
    assert new["id"] != old["id"]
    subs = admin.get(f"{BASE_URL}/api/scoopit/subscriptions").json()
    ids = [s["id"] for s in subs]
    assert new["id"] in ids and old["id"] not in ids, "old pending link must be superseded"


def test_cancel_pending(admin, customer):
    sub = admin.get(f"{BASE_URL}/api/scoopit/subscriptions/customer/{customer}").json()["subscription"]
    r = admin.post(f"{BASE_URL}/api/scoopit/subscriptions/{sub['id']}/cancel")
    assert r.status_code == 200
    assert r.json()["status"] == "canceled"


def test_public_status_endpoint(admin, customer):
    d = admin.post(f"{BASE_URL}/api/scoopit/subscriptions", json={
        "customer_id": customer, "monthly_amount": 99, "origin_url": BASE_URL}).json()
    r = requests.get(f"{BASE_URL}/api/public/subscribe/status/{d['checkout_session_id']}")
    assert r.status_code == 200
    assert r.json()["status"] == "pending"  # card not entered
    r2 = requests.get(f"{BASE_URL}/api/public/subscribe/status/cs_bogus_123")
    assert r2.status_code == 404
    admin.post(f"{BASE_URL}/api/scoopit/subscriptions/{d['id']}/cancel")
