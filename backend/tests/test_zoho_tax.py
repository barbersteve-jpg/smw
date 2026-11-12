"""Unit tests for Zoho Books payload builders — ensures the Canadian HST
tax_id fix (Zoho error 110818) is preserved through future edits."""
import sys
sys.path.insert(0, "/app/backend")
from zoho_integration import build_contact_payload, build_invoice_payload


def test_contact_payload_without_tax_id():
    """No HST tax id provided → payload still has is_taxable=True but no tax_id."""
    c = {"name": "Test", "kind": "residential"}
    p = build_contact_payload(c)
    assert p["is_taxable"] is True
    assert "tax_id" not in p


def test_contact_payload_with_hst_tax_id():
    """HST id attached as default contact tax — required by Zoho CA (error 110818)."""
    c = {"name": "Test", "kind": "commercial", "business_name": "Acme Inc"}
    p = build_contact_payload(c, hst_tax_id="1531xxx")
    assert p["tax_id"] == "1531xxx"
    assert p["is_taxable"] is True
    assert p["contact_name"] == "Acme Inc"
    assert p["customer_sub_type"] == "business"


def test_invoice_payload_prefers_tax_id_over_percentage():
    """When hst_tax_id is available, line item uses tax_id (NOT tax_percentage) —
    the clean Zoho CA way to reference a configured tax."""
    inv = {"amount": 113.0, "invoice_no": "SMW-2026-0001", "kind": "standard"}
    p = build_invoice_payload(inv, zoho_contact_id="zc1", hst_tax_id="tax123")
    li = p["line_items"][0]
    assert li["tax_id"] == "tax123"
    assert "tax_percentage" not in li
    # Subtotal calculation: 113 / 1.13 = 100.00
    assert li["rate"] == 100.0


def test_invoice_payload_falls_back_to_percentage_when_no_tax_id():
    """Backwards-compat: if the HST tax lookup fails, still ship tax_percentage
    so non-CA orgs (which don't need tax_id) keep working."""
    inv = {"amount": 113.0, "invoice_no": "SMW-2026-0002"}
    p = build_invoice_payload(inv, zoho_contact_id="zc1")
    li = p["line_items"][0]
    assert li["tax_percentage"] == 13
    assert "tax_id" not in li
