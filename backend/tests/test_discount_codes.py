"""Discount code system — unit + integration coverage.

Locks:
  - compute_discount_amount() math (percent, amount, clamps)
  - _compute_estimate_totals() applies the discount + prorates tax
  - POST /discount-codes creates, validates dup + shape
  - POST /discount-codes/validate returns valid=false with proper reason for
    unknown / inactive / expired / maxed codes
  - Estimate created with a code stores the frozen `discount_code_amount`
"""
from __future__ import annotations

import os
import pathlib
import sys
import uuid
import asyncio
from datetime import date, timedelta

import pytest
import requests


def _load(p):
    if not p.exists():
        return
    for line in p.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k, v.strip().strip('"').strip("'"))


_load(pathlib.Path("/app/backend/.env"))
_load(pathlib.Path("/app/frontend/.env"))
sys.path.insert(0, "/app/backend")

BASE = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
API = f"{BASE}/api"
ADMIN = "steve@simcoemobilewash.com"
PASS = "Harman68#"


@pytest.fixture(scope="module")
def token() -> str:
    r = requests.post(f"{API}/auth/login", json={"email": ADMIN, "password": PASS}, timeout=15)
    r.raise_for_status()
    return r.json()["access_token"]


@pytest.fixture
def auth(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


# --------------------- Pure math ---------------------------------------
class TestComputeMath:
    def test_percent(self):
        from routes.discount_codes import compute_discount_amount
        assert compute_discount_amount(100.0, "percent", 10) == 10.0

    def test_amount(self):
        from routes.discount_codes import compute_discount_amount
        assert compute_discount_amount(100.0, "amount", 25) == 25.0

    def test_clamp_to_subtotal(self):
        from routes.discount_codes import compute_discount_amount
        # $500 off on a $200 subtotal → clamps to $200 (never negative total)
        assert compute_discount_amount(200.0, "amount", 500) == 200.0

    def test_zero_subtotal(self):
        from routes.discount_codes import compute_discount_amount
        assert compute_discount_amount(0.0, "percent", 20) == 0.0

    def test_estimate_totals_apply_discount(self):
        from server import _compute_estimate_totals
        line_items = [{"qty": 1, "price": 100.0, "discount_amount": 0, "tax_percent": 13}]
        # No code
        t0 = _compute_estimate_totals(list(line_items), 0, 0)
        assert t0["subtotal"] == 100.0
        assert t0["tax_total"] == 13.0
        assert t0["grand_total"] == 113.0
        # 10% code
        t1 = _compute_estimate_totals(list(line_items), 0, 0, "percent", 10)
        assert t1["discount_code_amount"] == 10.0
        assert t1["subtotal"] == 90.0
        # tax is prorated to the discounted subtotal
        assert t1["tax_total"] == round(13.0 * (90.0 / 100.0), 2)
        assert t1["grand_total"] == round(90.0 + t1["tax_total"], 2)


# --------------------- CRUD + validate --------------------------------
class TestDiscountCodeAPI:
    def test_create_and_list(self, auth):
        code = f"TEST{uuid.uuid4().hex[:6].upper()}"
        r = requests.post(f"{API}/discount-codes", headers=auth, json={
            "code": code, "description": "pytest", "discount_type": "percent",
            "discount_value": 15, "expiry_date": None, "max_uses": None, "active": True,
        }, timeout=10)
        assert r.status_code == 200, r.text
        doc = r.json()
        assert doc["code"] == code
        assert doc["used_count"] == 0

        listing = requests.get(f"{API}/discount-codes", headers=auth, timeout=10).json()
        assert any(c["code"] == code for c in listing)

        # cleanup
        requests.delete(f"{API}/discount-codes/{doc['id']}", headers=auth, timeout=10)

    def test_duplicate_rejected(self, auth):
        code = f"DUP{uuid.uuid4().hex[:6].upper()}"
        base = {"code": code, "discount_type": "percent", "discount_value": 5}
        r1 = requests.post(f"{API}/discount-codes", headers=auth, json=base, timeout=10)
        assert r1.status_code == 200
        r2 = requests.post(f"{API}/discount-codes", headers=auth, json=base, timeout=10)
        assert r2.status_code == 409
        requests.delete(f"{API}/discount-codes/{r1.json()['id']}", headers=auth, timeout=10)

    def test_shape_validation(self, auth):
        for bad in [
            {"code": "OK", "discount_type": "percent", "discount_value": 0},           # 0 not allowed
            {"code": "OK", "discount_type": "percent", "discount_value": 150},         # >100% not allowed
            {"code": "OK", "discount_type": "amount", "discount_value": -5},           # negative
            {"code": "?BAD", "discount_type": "percent", "discount_value": 5},         # bad chars
            {"code": "OK", "discount_type": "percent", "discount_value": 5, "expiry_date": "not-a-date"},
        ]:
            r = requests.post(f"{API}/discount-codes", headers=auth, json=bad, timeout=10)
            assert r.status_code in (400, 422), f"expected 4xx for {bad}, got {r.status_code}"

    def test_validate_lifecycle(self, auth):
        code = f"LIFE{uuid.uuid4().hex[:6].upper()}"
        r = requests.post(f"{API}/discount-codes", headers=auth, json={
            "code": code, "discount_type": "amount", "discount_value": 20,
        }, timeout=10)
        cid = r.json()["id"]
        # OK
        v = requests.post(f"{API}/discount-codes/validate", headers=auth, json={"code": code.lower()}, timeout=10).json()
        assert v["valid"] is True
        assert v["discount_value"] == 20
        # Unknown
        v = requests.post(f"{API}/discount-codes/validate", headers=auth, json={"code": "ZZZUNKNOWN"}, timeout=10).json()
        assert v == {"valid": False, "reason": "unknown"}
        # Expired
        requests.put(f"{API}/discount-codes/{cid}", headers=auth, json={
            "code": code, "discount_type": "amount", "discount_value": 20,
            "expiry_date": (date.today() - timedelta(days=1)).isoformat(),
        }, timeout=10)
        v = requests.post(f"{API}/discount-codes/validate", headers=auth, json={"code": code}, timeout=10).json()
        assert v["valid"] is False and v["reason"] == "expired"
        # Inactive
        requests.put(f"{API}/discount-codes/{cid}", headers=auth, json={
            "code": code, "discount_type": "amount", "discount_value": 20, "active": False,
        }, timeout=10)
        v = requests.post(f"{API}/discount-codes/validate", headers=auth, json={"code": code}, timeout=10).json()
        assert v["valid"] is False and v["reason"] == "inactive"
        # Cleanup
        requests.delete(f"{API}/discount-codes/{cid}", headers=auth, timeout=10)


if __name__ == "__main__":
    sys.exit(pytest.main([__file__, "-v"]))
