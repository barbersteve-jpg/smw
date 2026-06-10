"""Regression tests for the Items catalog + Estimates module.

Run: pytest -q backend/tests/test_estimates.py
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


def test_items_crud():
    s = _admin()
    # Create
    r = s.post(f"{API}/api/items", json={
        "name": "ZZZ Pytest Service", "type": "service", "price": 250.0,
        "tax_percent": 13, "description": "auto test",
    }, timeout=15)
    assert r.status_code == 200
    item = r.json()
    assert item["name"] == "ZZZ Pytest Service"
    assert item["price"] == 250.0

    # Update
    r2 = s.put(f"{API}/api/items/{item['id']}", json={**item, "price": 300}, timeout=15)
    assert r2.status_code == 200
    assert r2.json()["price"] == 300.0

    # List + delete
    listing = s.get(f"{API}/api/items", timeout=15).json()
    assert any(x["id"] == item["id"] for x in listing)
    s.delete(f"{API}/api/items/{item['id']}", timeout=10)


def test_estimate_create_compute_totals_and_pdf():
    s = _admin()
    payload = {
        "customer_name": "ZZZ Pytest Customer",
        "customer_snapshot": {"name": "ZZZ Pytest Customer", "email": "z@x.test", "phone": "705-555-9911", "billing_address": {"street": "1 X St", "city": "Barrie", "province": "ON", "postal_code": "L4M 0A1"}},
        "service_address": {"label": "Site A", "street": "5 Site Rd", "city": "Barrie", "province": "ON", "postal_code": "L4M 1Z9", "access_code": "#9090"},
        "job_name": "Power wash test job",
        "line_items": [
            {"name": "Power Wash — Commercial", "description": "Sidewalks", "type": "service", "qty": 1, "price": 375, "discount_amount": 0, "tax_percent": 13},
            {"name": "Soft Wash — Building", "description": "Front", "type": "service", "qty": 1, "price": 680, "discount_amount": 0, "tax_percent": 13},
        ],
        "adjustment": 0, "markup_percent": 0,
    }
    r = s.post(f"{API}/api/estimates", json=payload, timeout=15)
    assert r.status_code == 200, r.text
    est = r.json()
    # Sequential EST-#### format
    assert est["estimate_no"].startswith("EST-")
    assert est["public_token"]
    # Server-side totals
    assert round(est["subtotal"], 2) == 1055.00
    assert round(est["tax_total"], 2) == 137.15
    assert round(est["grand_total"], 2) == 1192.15
    # Per-line totals
    li_totals = [li["line_total"] for li in est["line_items"]]
    assert round(li_totals[0], 2) == 423.75
    assert round(li_totals[1], 2) == 768.40

    # Admin PDF
    pdf = s.get(f"{API}/api/estimates/{est['id']}/pdf", timeout=20)
    assert pdf.status_code == 200
    assert pdf.content[:5] == b"%PDF-"

    # Public PDF via token
    pubr = requests.get(f"{API}/api/public/estimate/{est['id']}/pdf",
                        params={"token": est["public_token"]}, timeout=15)
    assert pubr.status_code == 200
    assert pubr.content[:5] == b"%PDF-"

    # Public approve
    appr = requests.post(f"{API}/api/public/estimate/{est['id']}/approve",
                        json={"token": est["public_token"], "signature_name": "Approver Pytest"}, timeout=15)
    assert appr.status_code == 200
    assert appr.json()["status"] == "approved"

    # Re-fetch and confirm
    got = s.get(f"{API}/api/estimates/{est['id']}", timeout=10).json()
    assert got["status"] == "approved"
    assert got["signature_name"] == "Approver Pytest"

    # Cleanup
    s.delete(f"{API}/api/estimates/{est['id']}", timeout=10)


def test_public_estimate_bad_token_404():
    s = _admin()
    r = s.post(f"{API}/api/estimates", json={"customer_name": "ZZZ Token Test", "line_items": [{"name": "x", "qty": 1, "price": 100, "tax_percent": 13, "discount_amount": 0}]}, timeout=15)
    eid = r.json()["id"]
    bad = requests.get(f"{API}/api/public/estimate/{eid}", params={"token": "nope"}, timeout=10)
    assert bad.status_code == 404
    s.delete(f"{API}/api/estimates/{eid}", timeout=10)


def test_residential_quote_auto_creates_draft_estimate():
    """Decision 1c: a public residential quote also seeds a Draft Estimate."""
    before = _admin().get(f"{API}/api/estimates", timeout=15).json()
    before_ids = {e["id"] for e in before}

    r = requests.post(f"{API}/api/public/quote/residential", json={
        "services": ["house_washing"],
        "measurements": {"house_washing": 1500},
        "first_name": "ZZZ Auto", "last_name": "Estimate",
        "email": "auto-est@example.com", "phone": "705-555-0303",
        "street_address": "10 Auto Rd", "city": "Barrie", "postal_code": "L4M 0A1",
        "email_ok": False,
    }, timeout=20)
    assert r.status_code == 200

    after = _admin().get(f"{API}/api/estimates", timeout=15).json()
    new_ests = [e for e in after if e["id"] not in before_ids]
    auto = [e for e in new_ests if "ZZZ Auto Estimate" in (e.get("customer_name") or "")]
    assert auto, "auto-draft estimate not created from residential quote"

    # Cleanup
    s = _admin()
    for e in auto:
        s.delete(f"{API}/api/estimates/{e['id']}", timeout=10)
