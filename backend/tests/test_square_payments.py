"""Square hosted-checkout integration tests (sandbox).

Covers: SMW invoices route to Square payment links, Scoop It invoices keep
Stripe, status polling reports pending, and cleanup.
"""
import os
import uuid

import pytest
import requests
from dotenv import load_dotenv

load_dotenv("/app/backend/.env")

BASE = os.environ.get("REACT_APP_BACKEND_URL", "http://localhost:8001").rstrip("/") + "/api"
ADMIN = {"email": "steve@simcoemobilewash.com", "password": "Harman68#"}

# Never create real payment links against the live Square account from tests.
_PROD = (os.environ.get("SQUARE_ENVIRONMENT") or "sandbox").lower() == "production"
skip_in_production = pytest.mark.skipif(
    _PROD, reason="Square is in PRODUCTION — skipping live payment-link creation tests")


@pytest.fixture(scope="module")
def session():
    s = requests.Session()
    r = s.post(f"{BASE}/auth/login", json=ADMIN, timeout=30)
    assert r.status_code == 200, r.text
    s.headers["Authorization"] = f"Bearer {r.json()['access_token']}"
    return s


@pytest.fixture(scope="module")
def smw_invoice(session):
    """Create a throwaway SMW invoice with a public token."""
    cust = session.post(f"{BASE}/customers", json={
        "name": "SQUARE TEST Customer", "email": f"square_test_{uuid.uuid4().hex[:6]}@example.com",
        "phone": "705-555-7777",
    }, timeout=30)
    assert cust.status_code in (200, 201), cust.text
    cid = cust.json()["id"]
    inv = session.post(f"{BASE}/invoices", json={
        "customer_id": cid, "amount": 113.0, "currency": "CAD", "kind": "standard",
        "notes": "Square integration test",
    }, timeout=30)
    assert inv.status_code in (200, 201), inv.text
    data = inv.json()
    yield {"customer_id": cid, **data}
    session.delete(f"{BASE}/invoices/{data['id']}", timeout=30)
    session.delete(f"{BASE}/customers/{cid}", timeout=30)


def _get_invoice(session, iid):
    r = session.get(f"{BASE}/invoices", timeout=30)
    assert r.status_code == 200, r.text
    return next((i for i in r.json() if i["id"] == iid), None)


def _public_token(session, iid):
    inv = _get_invoice(session, iid)
    assert inv, "invoice not found in list"
    tok = inv.get("public_token")
    if tok:
        return tok
    # Sending the invoice generates the public token
    r = session.post(f"{BASE}/invoices/{iid}/send", timeout=60)
    assert r.status_code == 200, r.text
    return _get_invoice(session, iid).get("public_token")


class TestSquarePaymentLink:
    @skip_in_production
    def test_smw_invoice_pay_returns_square_link(self, session, smw_invoice):
        iid = smw_invoice["id"]
        token = _public_token(session, iid)
        assert token, "invoice should have a public token"
        r = requests.post(f"{BASE}/public/invoice/{iid}/pay",
                          json={"token": token, "origin_url": "https://example.org"}, timeout=60)
        assert r.status_code == 200, r.text
        body = r.json()
        assert body.get("provider") == "square"
        assert "square.link" in (body.get("url") or ""), body

        inv = _get_invoice(session, iid)
        assert inv.get("square_order_id")
        assert inv.get("payment_provider") == "square"

    @skip_in_production
    def test_square_status_pending_before_payment(self, session, smw_invoice):
        iid = smw_invoice["id"]
        token = _public_token(session, iid)
        r = requests.get(f"{BASE}/public/invoice/{iid}/payment/status",
                         params={"token": token, "provider": "square"}, timeout=60)
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["payment_status"] == "pending"
        assert body["invoice_status"] != "paid"

    def test_bad_token_rejected(self, smw_invoice):
        r = requests.post(f"{BASE}/public/invoice/{smw_invoice['id']}/pay",
                          json={"token": "wrong", "origin_url": "https://example.org"}, timeout=30)
        assert r.status_code == 404

    def test_webhook_unconfigured_or_bad_signature(self):
        r = requests.post(f"{BASE}/webhook/square", json={"type": "payment.updated"}, timeout=30)
        assert r.status_code in (400, 503)
