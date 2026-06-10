"""Iteration 8 — additional coverage on top of test_invoice_payments.py.
Covers: deposit-with-no-percent uses pricing default, already-paid 400, payment-status polling shape,
manual invoice create + PUT preserves invoice_no/public_token, Twilio SMS helper wired.
"""
import os
import sys
import uuid

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import requests  # noqa: E402
from pymongo import MongoClient  # noqa: E402

API = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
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
            "first_name": "TEST_Inv",
            "last_name": "Extra",
            "email": "inv-extra@example.com",
            "phone": "705-555-0203",
            "street_address": "2 Inv St",
            "city": "Barrie",
            "postal_code": "L4M 0A1",
            "email_ok": False,
        },
        timeout=15,
    )
    assert r.status_code == 200
    return r.json()["id"]


# --- deposit with NO percent uses pricing_config.default_deposit_percent ---
def test_deposit_with_no_percent_uses_pricing_default():
    s = _admin_session()
    pricing = requests.get(f"{API}/api/pricing/config", timeout=10).json()
    pct = float(pricing.get("default_deposit_percent", 25.0))
    lead_id = _create_lead()
    r = s.post(f"{API}/api/leads/{lead_id}/payment-request", json={"kind": "deposit"}, timeout=15)
    assert r.status_code == 200, r.text
    inv = r.json()["invoice"]
    db = MongoClient(MONGO_URL)[DB_NAME]
    lead = db.demo_requests.find_one({"id": lead_id})
    assert round(lead["total"] * (pct / 100.0), 2) == round(inv["amount"], 2)


# --- public/invoice/pay must reject an already-paid invoice with 400 ---
def test_public_invoice_pay_rejects_already_paid():
    s = _admin_session()
    lead_id = _create_lead()
    inv = s.post(f"{API}/api/leads/{lead_id}/payment-request", json={"kind": "deposit"}, timeout=15).json()["invoice"]
    # Force mark paid in DB
    db = MongoClient(MONGO_URL)[DB_NAME]
    db.invoices.update_one({"id": inv["id"]}, {"$set": {"status": "paid"}})
    r = requests.post(
        f"{API}/api/public/invoice/{inv['id']}/pay",
        json={"token": inv["public_token"], "origin_url": API},
        timeout=10,
    )
    assert r.status_code == 400, r.text


# --- payment status polling shape ---
def test_public_invoice_payment_status_polling_shape():
    s = _admin_session()
    lead_id = _create_lead()
    inv = s.post(f"{API}/api/leads/{lead_id}/payment-request", json={"kind": "deposit"}, timeout=15).json()["invoice"]
    pay = requests.post(
        f"{API}/api/public/invoice/{inv['id']}/pay",
        json={"token": inv["public_token"], "origin_url": API},
        timeout=15,
    ).json()
    sid = pay["session_id"]
    r = requests.get(
        f"{API}/api/public/invoice/{inv['id']}/payment/status",
        params={"token": inv["public_token"], "session_id": sid},
        timeout=15,
    )
    assert r.status_code == 200, r.text
    data = r.json()
    # Either payment_status or invoice_status must be present
    assert "payment_status" in data or "invoice_status" in data
    assert "status" in data or "payment_status" in data


# --- manual admin invoice CREATE auto-generates invoice_no + public_token ---
def test_manual_admin_invoice_create_and_edit_preserves_fields():
    s = _admin_session()
    payload = {
        "customer_name": "TEST_Manual Inv",
        "customer_email": "manual@example.com",
        "amount": 50.0,
        "currency": "CAD",
        "line_items": [{"label": "Manual line", "amount": 50.0}],
    }
    cr = s.post(f"{API}/api/invoices", json=payload, timeout=15)
    assert cr.status_code in (200, 201), cr.text
    inv = cr.json()
    iid = inv["id"]
    assert inv["invoice_no"].startswith("SMW-")
    assert inv["public_token"]
    original_no = inv["invoice_no"]
    original_token = inv["public_token"]

    # PUT edit — invoice_no and public_token must be preserved
    upd = s.put(f"{API}/api/invoices/{iid}", json={**payload, "customer_name": "TEST_Manual Edited"}, timeout=15)
    assert upd.status_code == 200, upd.text
    out = upd.json()
    assert out["invoice_no"] == original_no
    assert out["public_token"] == original_token
    assert out["customer_name"] == "TEST_Manual Edited"


# --- Twilio SMS helper wired (won't actually send to avoid spam) ---
def test_notifications_sms_endpoint_wired():
    """Just confirm the path exists. Pass a clearly bad/test number — endpoint must respond 2xx/4xx,
    never 500 (i.e. helper is wired and gracefully handles Twilio responses)."""
    s = _admin_session()
    # Send to the same FROM number (Twilio will reject; helper must catch gracefully)
    r = s.post(
        f"{API}/api/notifications/sms",
        json={"to": "+17059994646", "body": "TEST harness — pytest extra suite"},
        timeout=20,
    )
    assert r.status_code < 500, f"Helper crashed: {r.status_code} {r.text}"
