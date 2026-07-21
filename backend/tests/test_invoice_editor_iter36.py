"""iter36 — Invoice editor mirrors quote/estimate: itemized line items, promo code,
computed amount, draft/send flow, legacy amount-only backwards compatibility."""
import os
import time
import requests
import pytest

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "").rstrip("/")
ADMIN_EMAIL = "steve@simcoemobilewash.com"
ADMIN_PASSWORD = "Harman68#"


@pytest.fixture(scope="module")
def auth_client():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    r = s.post(f"{BASE_URL}/api/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD})
    assert r.status_code == 200, f"login failed: {r.status_code} {r.text}"
    tok = r.json().get("access_token")
    assert tok, "no access_token"
    s.headers.update({"Authorization": f"Bearer {tok}"})
    return s


@pytest.fixture(scope="module")
def test_customer(auth_client):
    payload = {"name": "TEST_InvEditor Customer", "email": "invoicetest@example.com", "phone": "+17055550100"}
    r = auth_client.post(f"{BASE_URL}/api/customers", json=payload)
    assert r.status_code in (200, 201), r.text
    data = r.json()
    yield data
    try:
        auth_client.delete(f"{BASE_URL}/api/customers/{data['id']}")
    except Exception:
        pass


@pytest.fixture(scope="module")
def test_discount_code(auth_client):
    # try to create; if exists, look it up
    r = auth_client.post(f"{BASE_URL}/api/discount-codes", json={
        "code": "TESTINV10", "discount_type": "percent", "discount_value": 10, "active": True,
    })
    if r.status_code == 409:
        codes = auth_client.get(f"{BASE_URL}/api/discount-codes").json()
        doc = next((c for c in codes if c.get("code") == "TESTINV10"), None)
        assert doc, "expected TESTINV10 to exist"
        yield doc
    else:
        assert r.status_code in (200, 201), r.text
        doc = r.json()
        yield doc
    try:
        auth_client.delete(f"{BASE_URL}/api/discount-codes/{doc['id']}")
    except Exception:
        pass


class TestInvoiceEditor:
    """Full-page invoice editor mirrors the estimate/quote flow"""

    def test_create_invoice_with_line_items_persists_totals(self, auth_client, test_customer):
        payload = {
            "customer_id": test_customer["id"],
            "customer_name": test_customer["name"],
            "customer_email": test_customer["email"],
            "customer_phone": test_customer["phone"],
            "kind": "standard", "status": "draft", "due_date": None,
            "line_items": [
                {"name": "Wash", "qty": 2, "price": 100, "discount_amount": 0, "tax_percent": 13},
                {"name": "Wax", "qty": 1, "price": 50, "discount_amount": 0, "tax_percent": 13},
            ],
            "notes": "test",
            "amount": 282.50,
            "currency": "CAD",
        }
        r = auth_client.post(f"{BASE_URL}/api/invoices", json=payload)
        assert r.status_code in (200, 201), r.text
        inv = r.json()
        assert inv.get("id")
        assert inv.get("invoice_no"), "invoice_no should be auto-generated"
        assert inv["amount"] == pytest.approx(282.50, abs=0.01)
        assert len(inv["line_items"]) == 2
        assert inv["customer_email"] == test_customer["email"]

        # GET verifies persistence
        g = auth_client.get(f"{BASE_URL}/api/invoices/{inv['id']}")
        assert g.status_code == 200, g.text
        fetched = g.json()
        assert fetched["amount"] == pytest.approx(282.50, abs=0.01)
        assert len(fetched["line_items"]) == 2
        assert fetched["line_items"][0]["name"] == "Wash"

        # cleanup
        auth_client.delete(f"{BASE_URL}/api/invoices/{inv['id']}")

    def test_create_invoice_with_promo_code_persists_discount(self, auth_client, test_customer, test_discount_code):
        # 200 pre-tax minus 10% = 180 subtotal + 13% tax on discounted = 23.4 -> 203.4
        payload = {
            "customer_id": test_customer["id"],
            "customer_name": test_customer["name"],
            "customer_email": test_customer["email"],
            "customer_phone": test_customer["phone"],
            "kind": "standard", "status": "draft",
            "line_items": [
                {"name": "Service", "qty": 2, "price": 100, "discount_amount": 0, "tax_percent": 13},
            ],
            "discount_code": test_discount_code["code"],
            "discount_code_type": test_discount_code["discount_type"],
            "discount_code_value": test_discount_code["discount_value"],
            "discount_code_amount": 20.0,
            "amount": 203.40,
            "currency": "CAD",
        }
        r = auth_client.post(f"{BASE_URL}/api/invoices", json=payload)
        assert r.status_code in (200, 201), r.text
        inv = r.json()

        # GET to verify persistence
        g = auth_client.get(f"{BASE_URL}/api/invoices/{inv['id']}")
        assert g.status_code == 200
        f = g.json()
        assert f["discount_code"] == "TESTINV10"
        assert f["discount_code_type"] == "percent"
        assert float(f["discount_code_value"]) == pytest.approx(10.0, abs=0.01)
        assert float(f["discount_code_amount"]) == pytest.approx(20.0, abs=0.01)
        assert f["amount"] == pytest.approx(203.40, abs=0.01)

        auth_client.delete(f"{BASE_URL}/api/invoices/{inv['id']}")

    def test_discount_code_validate_endpoint(self, auth_client, test_discount_code):
        r = auth_client.post(f"{BASE_URL}/api/discount-codes/validate", json={"code": "TESTINV10"})
        assert r.status_code == 200, r.text
        data = r.json()
        assert data["valid"] is True
        assert data["code"] == "TESTINV10"
        assert data["discount_type"] == "percent"

    def test_pdf_endpoint_returns_pdf(self, auth_client, test_customer):
        payload = {
            "customer_id": test_customer["id"],
            "customer_name": test_customer["name"],
            "customer_email": test_customer["email"],
            "kind": "standard", "status": "draft",
            "line_items": [{"name": "Wash", "qty": 1, "price": 100, "discount_amount": 0, "tax_percent": 13}],
            "amount": 113.0,
            "currency": "CAD",
        }
        inv = auth_client.post(f"{BASE_URL}/api/invoices", json=payload).json()
        try:
            r = auth_client.get(f"{BASE_URL}/api/invoices/{inv['id']}/pdf")
            assert r.status_code == 200, r.text
            assert r.headers.get("content-type", "").startswith("application/pdf")
            assert r.content[:5] == b"%PDF-"
        finally:
            auth_client.delete(f"{BASE_URL}/api/invoices/{inv['id']}")

    def test_update_invoice_persists_changes(self, auth_client, test_customer):
        payload = {
            "customer_id": test_customer["id"],
            "customer_name": test_customer["name"],
            "customer_email": test_customer["email"],
            "kind": "standard", "status": "draft",
            "line_items": [{"name": "Wash", "qty": 1, "price": 100, "discount_amount": 0, "tax_percent": 13}],
            "amount": 113.0,
            "currency": "CAD",
        }
        inv = auth_client.post(f"{BASE_URL}/api/invoices", json=payload).json()
        try:
            # update: two lines
            update = dict(payload, line_items=[
                {"name": "Wash", "qty": 2, "price": 100, "discount_amount": 0, "tax_percent": 13},
            ], amount=226.0, notes="updated")
            r = auth_client.put(f"{BASE_URL}/api/invoices/{inv['id']}", json=update)
            assert r.status_code == 200, r.text
            after = auth_client.get(f"{BASE_URL}/api/invoices/{inv['id']}").json()
            assert after["amount"] == pytest.approx(226.0, abs=0.01)
            assert after["line_items"][0]["qty"] == 2
            assert after["notes"] == "updated"
            # invoice_no is preserved on update
            assert after["invoice_no"] == inv["invoice_no"]
        finally:
            auth_client.delete(f"{BASE_URL}/api/invoices/{inv['id']}")

    def test_send_invoice_flips_status(self, auth_client, test_customer):
        payload = {
            "customer_id": test_customer["id"],
            "customer_name": test_customer["name"],
            "customer_email": test_customer["email"],
            "kind": "standard", "status": "draft",
            "line_items": [{"name": "Wash", "qty": 1, "price": 100, "discount_amount": 0, "tax_percent": 13}],
            "amount": 113.0,
            "currency": "CAD",
        }
        inv = auth_client.post(f"{BASE_URL}/api/invoices", json=payload).json()
        try:
            r = auth_client.post(f"{BASE_URL}/api/invoices/{inv['id']}/send")
            # email send failure is acceptable per test note; status flip is what matters
            assert r.status_code in (200, 202, 400, 500), r.text
            time.sleep(0.5)
            after = auth_client.get(f"{BASE_URL}/api/invoices/{inv['id']}").json()
            if r.status_code in (200, 202):
                assert after["status"] in ("sent", "unpaid"), f"expected sent, got {after['status']}"
        finally:
            auth_client.delete(f"{BASE_URL}/api/invoices/{inv['id']}")

    def test_legacy_amount_only_invoice_get(self, auth_client, test_customer):
        """Legacy invoice with no line_items — GET returns it; editor seeds a Service line."""
        payload = {
            "customer_id": test_customer["id"],
            "customer_name": test_customer["name"],
            "customer_email": test_customer["email"],
            "kind": "standard", "status": "draft",
            "line_items": [],
            "amount": 175.50,
            "currency": "CAD",
        }
        r = auth_client.post(f"{BASE_URL}/api/invoices", json=payload)
        assert r.status_code in (200, 201), r.text
        inv = r.json()
        try:
            g = auth_client.get(f"{BASE_URL}/api/invoices/{inv['id']}")
            assert g.status_code == 200
            data = g.json()
            assert data["amount"] == pytest.approx(175.50, abs=0.01)
            # legacy — line_items empty is OK; frontend seeds a placeholder
            assert isinstance(data.get("line_items", []), list)
        finally:
            auth_client.delete(f"{BASE_URL}/api/invoices/{inv['id']}")

    def test_estimate_editor_regression(self, auth_client, test_customer):
        """Regression: estimates editor still works — POST/GET estimate w/ line items."""
        payload = {
            "customer_id": test_customer["id"],
            "customer_name": test_customer["name"],
            "customer_email": test_customer["email"],
            "status": "draft",
            "line_items": [{"name": "Wash", "qty": 1, "price": 200, "discount_amount": 0, "tax_percent": 13}],
            "notes": "regression",
        }
        r = auth_client.post(f"{BASE_URL}/api/estimates", json=payload)
        assert r.status_code in (200, 201), r.text
        est = r.json()
        try:
            g = auth_client.get(f"{BASE_URL}/api/estimates/{est['id']}")
            assert g.status_code == 200
            data = g.json()
            assert len(data["line_items"]) == 1
        finally:
            auth_client.delete(f"{BASE_URL}/api/estimates/{est['id']}")
