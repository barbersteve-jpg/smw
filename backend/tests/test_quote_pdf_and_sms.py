"""Regression tests for the PDF + SMS additions.

Run with: pytest -q backend/tests/test_quote_pdf_and_sms.py
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import requests  # noqa: E402

from quote_pdf import build_quote_pdf  # noqa: E402
from notifications import _normalize_to_e164, send_sms_safe  # noqa: E402


API = os.environ.get("REACT_APP_BACKEND_URL", "http://localhost:8001")


def test_normalize_e164():
    assert _normalize_to_e164("705-555-0100") == "+17055550100"
    assert _normalize_to_e164("(416) 555 0123") == "+14165550123"
    assert _normalize_to_e164("+447911123456") == "+447911123456"
    assert _normalize_to_e164("17055550100") == "+17055550100"
    assert _normalize_to_e164("") is None
    assert _normalize_to_e164(None) is None


def test_send_sms_safe_no_credentials(monkeypatch):
    monkeypatch.setenv("TWILIO_ACCOUNT_SID", "")
    monkeypatch.setenv("TWILIO_AUTH_TOKEN", "")
    monkeypatch.setenv("TWILIO_FROM_NUMBER", "")
    out = send_sms_safe("705-555-0100", "hello")
    assert out["ok"] is False
    assert out["queued"] is True


def test_build_quote_pdf_returns_pdf_bytes():
    pdf = build_quote_pdf(
        lead_id="abc12345-def0",
        customer_name="Jane Doe",
        customer_email="jane@example.com",
        customer_phone="705-555-0100",
        address="1 Main St, Barrie, ON",
        line_items=[
            {"label": "House Washing", "unit": "sqft", "qty": 1800, "price": 360.0},
            {"label": "Window Cleaning", "unit": "sqft", "qty": 1200, "price": 96.0},
        ],
        subtotal=428.64,
        tax=55.72,
        total=484.36,
        discount=27.36,
        bundle_label="House + Window Cleaning",
        currency="CAD",
    )
    assert isinstance(pdf, (bytes, bytearray))
    assert pdf[:5] == b"%PDF-"
    assert len(pdf) > 1500  # non-empty doc


def test_public_quote_pdf_endpoint_round_trip():
    """End-to-end: create a quote then fetch its PDF via the public endpoint."""
    r = requests.post(
        f"{API}/api/public/quote/residential",
        json={
            "services": ["house_washing", "window_cleaning"],
            "measurements": {"house_washing": 1500, "window_cleaning": 800},
            "bundle_key": "house_window",
            "first_name": "Pytest",
            "last_name": "User",
            "email": "pytest@example.com",
            "phone": "705-555-0199",
            "street_address": "9 Test Ave",
            "city": "Barrie",
            "postal_code": "L4M 9Z9",
            "email_ok": False,
            "notes": "auto-test",
        },
        timeout=15,
    )
    assert r.status_code == 200, r.text
    lead_id = r.json()["id"]

    # Look up the approve_token directly from Mongo (test-only convenience)
    from pymongo import MongoClient
    db_name = os.environ.get("DB_NAME", "bluecolla_iq_db")
    mongo = MongoClient(os.environ.get("MONGO_URL", "mongodb://localhost:27017"))
    doc = mongo[db_name].demo_requests.find_one({"id": lead_id})
    assert doc is not None
    token = doc["approve_token"]

    pdf_r = requests.get(f"{API}/api/public/quote/{lead_id}/pdf", params={"token": token}, timeout=15)
    assert pdf_r.status_code == 200
    assert pdf_r.headers["content-type"].startswith("application/pdf")
    assert pdf_r.content[:5] == b"%PDF-"


def test_public_quote_pdf_rejects_bad_token():
    r = requests.get(
        f"{API}/api/public/quote/00000000-0000-0000-0000-000000000000/pdf",
        params={"token": "nope"},
        timeout=10,
    )
    assert r.status_code == 404
