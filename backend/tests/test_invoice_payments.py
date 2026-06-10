"""Regression tests for invoice payment flow (Stripe + admin payment-request).

Run: pytest -q backend/tests/test_invoice_payments.py
"""
import os
import sys
import uuid

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import requests  # noqa: E402
from pymongo import MongoClient  # noqa: E402

API = os.environ.get("REACT_APP_BACKEND_URL", "http://localhost:8001")
MONGO_URL = os.environ.get("MONGO_URL", "mongodb://localhost:27017")
DB_NAME = os.environ.get("DB_NAME", "bluecolla_iq_db")


def _admin_session() -> requests.Session:
    s = requests.Session()
    r = s.post(
        f"{API}/api/auth/login",
        json={"email": "steve@simcoemobilewash.com", "password": "Harman68#"},
        timeout=15,
    )
    assert r.status_code == 200, r.text
    return s


def _create_lead() -> str:
    r = requests.post(
        f"{API}/api/public/quote/residential",
        json={
            "services": ["house_washing"],
            "measurements": {"house_washing": 2000},
            "first_name": "Inv",
            "last_name": "Test",
            "email": "inv@example.com",
            "phone": "705-555-0202",
            "street_address": "1 Inv St",
            "city": "Barrie",
            "postal_code": "L4M 0A1",
            "email_ok": False,
        },
        timeout=15,
    )
    assert r.status_code == 200, r.text
    return r.json()["id"]


def test_pricing_config_includes_default_deposit_percent():
    r = requests.get(f"{API}/api/pricing/config", timeout=10)
    assert r.status_code == 200
    assert "default_deposit_percent" in r.json()
    assert float(r.json()["default_deposit_percent"]) >= 1.0


def test_admin_payment_request_creates_deposit_invoice():
    s = _admin_session()
    lead_id = _create_lead()
    r = s.post(f"{API}/api/leads/{lead_id}/payment-request", json={"kind": "deposit", "percent": 25}, timeout=15)
    assert r.status_code == 200, r.text
    inv = r.json()["invoice"]
    assert inv["kind"] == "deposit"
    assert inv["status"] == "unpaid"
    assert inv["amount"] > 0
    assert inv["invoice_no"].startswith("SMW-")
    assert inv["public_token"]
    # Customer info copied from lead
    assert inv["customer_email"] == "inv@example.com"
    # Deposit is 25% of lead total
    db = MongoClient(MONGO_URL)[DB_NAME]
    lead = db.demo_requests.find_one({"id": lead_id})
    assert round(lead["total"] * 0.25, 2) == round(inv["amount"], 2)


def test_admin_payment_request_full_prepay():
    s = _admin_session()
    lead_id = _create_lead()
    r = s.post(f"{API}/api/leads/{lead_id}/payment-request", json={"kind": "prepay"}, timeout=15)
    assert r.status_code == 200
    inv = r.json()["invoice"]
    assert inv["kind"] == "prepay"
    db = MongoClient(MONGO_URL)[DB_NAME]
    lead = db.demo_requests.find_one({"id": lead_id})
    assert round(lead["total"], 2) == round(inv["amount"], 2)


def test_public_invoice_get_requires_token():
    s = _admin_session()
    lead_id = _create_lead()
    inv = s.post(f"{API}/api/leads/{lead_id}/payment-request", json={"kind": "deposit"}, timeout=15).json()["invoice"]

    bad = requests.get(f"{API}/api/public/invoice/{inv['id']}", params={"token": "nope"}, timeout=10)
    assert bad.status_code == 404
    good = requests.get(f"{API}/api/public/invoice/{inv['id']}", params={"token": inv["public_token"]}, timeout=10)
    assert good.status_code == 200
    assert good.json()["invoice_no"] == inv["invoice_no"]


def test_public_invoice_pay_creates_stripe_session():
    s = _admin_session()
    lead_id = _create_lead()
    inv = s.post(f"{API}/api/leads/{lead_id}/payment-request", json={"kind": "deposit"}, timeout=15).json()["invoice"]

    r = requests.post(
        f"{API}/api/public/invoice/{inv['id']}/pay",
        json={"token": inv["public_token"], "origin_url": API},
        timeout=15,
    )
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["url"].startswith("https://checkout.stripe.com/")
    assert data["session_id"].startswith("cs_")
    # Invoice now linked to the session
    db = MongoClient(MONGO_URL)[DB_NAME]
    saved = db.invoices.find_one({"id": inv["id"]})
    assert saved["stripe_session_id"] == data["session_id"]


def test_public_invoice_pay_rejects_bad_token():
    r = requests.post(
        f"{API}/api/public/invoice/{uuid.uuid4()}/pay",
        json={"token": "nope", "origin_url": API},
        timeout=10,
    )
    assert r.status_code == 404


def test_invoice_send_endpoint_requires_auth_and_works():
    # Unauthenticated
    bad = requests.post(f"{API}/api/invoices/abc/send", timeout=10)
    assert bad.status_code in (401, 403)
    # Authenticated
    s = _admin_session()
    lead_id = _create_lead()
    inv = s.post(f"{API}/api/leads/{lead_id}/payment-request", json={"kind": "deposit"}, timeout=15).json()["invoice"]
    r = s.post(f"{API}/api/invoices/{inv['id']}/send", timeout=15)
    assert r.status_code == 200
    assert r.json()["ok"] is True
    assert r.json()["pay_url"].endswith(f"/invoice/{inv['id']}?token={inv['public_token']}")


def test_settings_save_default_deposit_percent():
    s = _admin_session()
    pricing = requests.get(f"{API}/api/pricing/config", timeout=10).json()
    original = pricing.get("default_deposit_percent", 25.0)
    try:
        r = s.put(f"{API}/api/pricing/config", json={"default_deposit_percent": 40}, timeout=15)
        assert r.status_code == 200
        assert float(r.json()["default_deposit_percent"]) == 40.0
    finally:
        s.put(f"{API}/api/pricing/config", json={"default_deposit_percent": float(original)}, timeout=15)
