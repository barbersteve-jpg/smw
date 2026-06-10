"""Regression: invoice PDF + convert-estimate-to-invoice flow.

Run: pytest -q backend/tests/test_invoice_pdf_and_convert.py
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import requests  # noqa: E402

API = os.environ.get("REACT_APP_BACKEND_URL", "http://localhost:8001")


def _admin():
    s = requests.Session()
    r = s.post(f"{API}/api/auth/login", json={"email": "steve@simcoemobilewash.com", "password": "Harman68#"}, timeout=15)
    assert r.status_code == 200
    return s


def test_invoice_pdf_round_trip():
    s = _admin()
    inv = s.post(f"{API}/api/invoices", json={
        "customer_name": "ZZZ PDF Inv Pytest",
        "customer_email": "pdf-inv@x.test",
        "amount": 250,
        "kind": "standard",
        "currency": "CAD",
        "notes": "auto test",
    }, timeout=15).json()
    try:
        # Admin PDF
        r = s.get(f"{API}/api/invoices/{inv['id']}/pdf", timeout=20)
        assert r.status_code == 200
        assert r.headers["content-type"].startswith("application/pdf")
        assert r.content[:5] == b"%PDF-"
        # Public PDF via token
        pub = requests.get(f"{API}/api/public/invoice/{inv['id']}/pdf", params={"token": inv["public_token"]}, timeout=15)
        assert pub.status_code == 200
        assert pub.content[:5] == b"%PDF-"
        # Bad token rejected
        bad = requests.get(f"{API}/api/public/invoice/{inv['id']}/pdf", params={"token": "nope"}, timeout=10)
        assert bad.status_code == 404
    finally:
        s.delete(f"{API}/api/invoices/{inv['id']}", timeout=10)


def test_convert_estimate_to_invoice():
    s = _admin()
    est = s.post(f"{API}/api/estimates", json={
        "customer_name": "ZZZ Convert Pytest Co",
        "customer_snapshot": {"name": "ZZZ Convert Pytest Co", "email": "conv@x.test", "phone": "705-555-9020"},
        "line_items": [
            {"name": "Power Wash", "description": "Sidewalks", "qty": 1, "price": 850, "tax_percent": 13, "discount_amount": 0},
        ],
    }, timeout=15).json()
    try:
        r = s.post(f"{API}/api/estimates/{est['id']}/convert-to-invoice", timeout=20)
        assert r.status_code == 200, r.text
        out = r.json()
        inv = out["invoice"]
        # 850 * 1.13 = 960.50
        assert round(inv["amount"], 2) == 960.50
        assert inv["kind"] == "standard"
        assert inv["estimate_id"] == est["id"]
        assert inv["invoice_no"].startswith("SMW-")
        assert inv["customer_email"] == "conv@x.test"

        # Estimate is now converted + linked
        est2 = s.get(f"{API}/api/estimates/{est['id']}", timeout=10).json()
        assert est2["status"] == "converted"
        assert est2["invoice_id"] == inv["id"]

        # Re-running returns the same invoice (idempotent)
        r2 = s.post(f"{API}/api/estimates/{est['id']}/convert-to-invoice", timeout=15)
        assert r2.status_code == 200
        assert r2.json().get("already_converted") is True

        s.delete(f"{API}/api/invoices/{inv['id']}", timeout=10)
    finally:
        s.delete(f"{API}/api/estimates/{est['id']}", timeout=10)
