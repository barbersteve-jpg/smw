"""Markate-style invoice PDF for Simcoe Mobile Wash.

Used for standard invoices, deposit requests, and prepayments. Sits beside
estimate_pdf.py so both outbound documents share the same look & feel.
"""
from __future__ import annotations

import io
from datetime import datetime
from typing import Any, Dict, List, Optional, Tuple

from reportlab.lib import colors
from reportlab.lib.pagesizes import LETTER
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import inch
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle

from pdf_assets import brand_logo
from pdf_common import (
    NAVY, ORANGE, GREEN, MUTED, LIGHT, INK,
    resolve_business, make_styles, brand_header_left, header_band, hairline,
    from_block, payment_methods_text, footer_paragraph,
)

SMW = {
    "name": "Simcoe Mobile Wash",
    "address_l1": "Simcoe County, Muskoka & York Region",
    "address_l2": "Barrie, ON",
    "email": "info@simcoemobilewash.com",
    "phone": "705-431-6653",
}

KIND_LABEL = {
    "deposit": "DEPOSIT INVOICE",
    "prepay": "PREPAYMENT INVOICE",
    "standard": "INVOICE",
}


def _fmt_date(value: Optional[str]) -> str:
    if not value:
        return "—"
    try:
        return datetime.fromisoformat(str(value).replace("Z", "+00:00")).strftime("%Y-%m-%d")
    except Exception:
        return str(value)[:10]


def _money(v) -> str:
    return f"${float(v or 0):,.2f}"


def _header_lines(inv: Dict[str, Any], st: Dict[str, ParagraphStyle]) -> List[Paragraph]:
    kind = (inv.get("kind") or "standard").lower()
    normal = st["normal"]
    lines = [
        Paragraph(KIND_LABEL.get(kind, "INVOICE"), ParagraphStyle("er1", parent=normal, textColor=NAVY, fontSize=22, leading=26, alignment=2, fontName="Helvetica-Bold")),
        Paragraph(f"# {inv.get('invoice_no','')}", ParagraphStyle("er2", parent=normal, textColor=INK, fontSize=10, leading=12, alignment=2)),
        Paragraph(f"Issued: <b>{_fmt_date(inv.get('created_at'))}</b>", ParagraphStyle("er3", parent=normal, textColor=INK, fontSize=10, leading=12, alignment=2)),
    ]
    ref_style = ParagraphStyle("er_ref", parent=normal, textColor=MUTED, fontSize=8, leading=10, alignment=2)
    if inv.get("po_number"):
        # SMW customers sometimes supply a PO number; show it in the header when
        # present so A/P teams can match the invoice to their system.
        lines.append(Paragraph(f"PO: <b>{inv.get('po_number')}</b>", ParagraphStyle("er_po", parent=normal, textColor=INK, fontSize=10, leading=12, alignment=2)))
    if inv.get("work_order_no"):
        lines.append(Paragraph(f"Work order: <b>{inv.get('work_order_no')}</b>", ref_style))
    if inv.get("ref_estimate_no"):
        lines.append(Paragraph(f"Estimate: <b>{inv.get('ref_estimate_no')}</b>", ref_style))
    if inv.get("due_date"):
        lines.append(Paragraph(f"Due: <b>{_fmt_date(inv.get('due_date'))}</b>", ParagraphStyle("er4", parent=normal, textColor=INK, fontSize=10, leading=12, alignment=2)))
    if (inv.get("status") or "").lower() == "paid":
        lines.append(Paragraph(
            "<font color='#16A34A'><b>PAID</b></font>" + (f" — {_fmt_date(inv.get('paid_at'))}" if inv.get("paid_at") else ""),
            ParagraphStyle("er5", parent=normal, textColor=GREEN, fontSize=10, leading=12, alignment=2, fontName="Helvetica-Bold"),
        ))
    return lines


def _compact_addr_lines(addr: Any) -> List[str]:
    """Street + 'City Province Postal' lines from a structured address dict."""
    if not isinstance(addr, dict):
        return []
    street = " ".join(filter(None, [addr.get("street"), f"Unit {addr['suite']}" if addr.get("suite") else ""])).strip()
    city_line = " ".join(filter(None, [addr.get("city"), addr.get("province"), addr.get("postal_code")])).strip()
    return [line for line in (street, city_line) if line]


def _party_table(inv: Dict[str, Any], biz: Dict[str, Any], hst_number: str, st: Dict[str, ParagraphStyle]) -> Table:
    sub, label, value = st["sub"], st["label"], st["value"]
    to_block = [
        Paragraph("BILL TO", label),
        Paragraph(f"<b>{inv.get('customer_name') or '—'}</b>", value),
    ]
    if inv.get("customer_email"):
        to_block.append(Paragraph(inv["customer_email"], sub))
    if inv.get("customer_phone"):
        to_block.append(Paragraph(inv["customer_phone"], sub))
    for line in _compact_addr_lines(inv.get("billing_address") or {}):
        to_block.append(Paragraph(line, sub))

    # Service location + work order reference (from the linked work order/estimate)
    svc_block: List[Any] = []
    sa = inv.get("service_address")
    if inv.get("work_order_no") or sa:
        svc_block.append(Paragraph("SERVICE LOCATION", label))
        if inv.get("work_order_no"):
            svc_block.append(Paragraph(f"<b>Work Order {inv['work_order_no']}</b>", value))
        if isinstance(sa, dict):
            for line in ([sa.get("label") or ""] + _compact_addr_lines(sa)):
                if line:
                    svc_block.append(Paragraph(line, sub))
        elif sa:
            svc_block.append(Paragraph(str(sa), sub))

    frm = from_block(biz, hst_number, st)
    if svc_block:
        party = Table([[frm, to_block, svc_block]], colWidths=[2.6 * inch, 2.4 * inch, 2.2 * inch])
    else:
        party = Table([[frm, to_block]], colWidths=[3.6 * inch, 3.6 * inch])
    party.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP")]))
    return party


def _items_table(inv: Dict[str, Any], st: Dict[str, ParagraphStyle]) -> Tuple[Table, Dict[str, float], bool]:
    """Line items table (Markate-style: qty / price / discount / tax / total)."""
    sub, label, value = st["sub"], st["label"], st["value"]
    line_items = inv.get("line_items") or []
    itemized = bool(line_items)
    if not line_items:
        # synthesize a single line for legacy / amount-only invoices
        line_items = [{"name": "Service", "description": inv.get("notes") or "", "qty": 1, "price": float(inv.get("amount") or 0)}]

    th = ParagraphStyle("th", parent=label, textColor=colors.white, fontSize=8.5)
    thc = ParagraphStyle("thc", parent=th, alignment=1)
    thr = ParagraphStyle("thr", parent=th, alignment=2)
    num = ParagraphStyle("num", parent=value, alignment=2, fontSize=9)
    rows: List[List[Any]] = [[
        Paragraph("<b>Item</b>", th), Paragraph("<b>Qty</b>", thc), Paragraph("<b>Price</b>", thr),
        Paragraph("<b>Discount</b>", thr), Paragraph("<b>Tax</b>", thr), Paragraph("<b>Total</b>", thr),
    ]]
    sums = {"sub": 0.0, "disc": 0.0, "tax": 0.0}
    for li in line_items:
        name = li.get("name") or li.get("label") or ""
        qty = float(li.get("qty") or 1)
        price = float(li.get("price") or 0)
        disc = float(li.get("discount_amount") or 0)
        tax_pct = float(li.get("tax_percent") or 0)
        line_sub = max(0.0, qty * price - disc)
        line_tax = round(line_sub * tax_pct / 100, 2)
        line_total = round(line_sub + line_tax, 2)
        sums["sub"] += qty * price
        sums["disc"] += disc
        sums["tax"] += line_tax
        cell = [Paragraph(f"<b>{name}</b>", value)]
        if li.get("description"):
            cell.append(Paragraph(li["description"], sub))
        elif li.get("unit") and li.get("unit") != "none" and qty:
            unit_lbl = "sqft" if li["unit"] == "sqft" else ("lin ft" if li["unit"] == "linear_ft" else li["unit"])
            cell.append(Paragraph(f"{int(qty):,} {unit_lbl}", sub))
        rows.append([
            cell,
            Paragraph(f"{qty:g}", ParagraphStyle("q", parent=num, alignment=1)),
            Paragraph(_money(price), num),
            Paragraph(_money(disc) if disc else "—", num),
            Paragraph(f"{_money(line_tax)} ({tax_pct:g}%)" if tax_pct else "—", num),
            Paragraph(_money(line_total), ParagraphStyle("lt", parent=num, fontName="Helvetica-Bold")),
        ])

    items_t = Table(rows, colWidths=[2.9 * inch, 0.5 * inch, 0.85 * inch, 0.85 * inch, 1.1 * inch, 1.0 * inch], repeatRows=1)
    items_t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), NAVY),
        ("TOPPADDING", (0, 0), (-1, 0), 8),
        ("BOTTOMPADDING", (0, 0), (-1, 0), 8),
        ("TOPPADDING", (0, 1), (-1, -1), 8),
        ("BOTTOMPADDING", (0, 1), (-1, -1), 8),
        ("LINEBELOW", (0, 1), (-1, -1), 0.4, LIGHT),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
    ]))
    return items_t, sums, itemized


def _totals_table(inv: Dict[str, Any], sums: Dict[str, float], itemized: bool, st: Dict[str, ParagraphStyle]) -> Table:
    """Totals block: Subtotal / Discounts / Taxes / Promo / Grand Total."""
    value = st["value"]
    big_total = ParagraphStyle("big_total", parent=st["normal"], textColor=ORANGE, fontSize=18, leading=22, fontName="Helvetica-Bold", alignment=2)
    muted_r = ParagraphStyle("mr", parent=value, textColor=MUTED, alignment=2)
    val_r = ParagraphStyle("vr", parent=value, alignment=2)
    amt_due = float(inv.get("amount") or 0)
    rows: List[List[Any]] = []
    if itemized:
        rows.append([Paragraph("Subtotal (without tax)", muted_r), Paragraph(_money(sums["sub"]), val_r)])
        if sums["disc"]:
            rows.append([Paragraph("Discounts", muted_r), Paragraph(f"-{_money(sums['disc'])}", ParagraphStyle("d", parent=val_r, textColor=colors.HexColor('#0EA5E9')))])
        rows.append([Paragraph("Taxes (HST)", muted_r), Paragraph(_money(sums["tax"]), val_r)])
    if float(inv.get("discount_code_amount") or 0):
        code_label = str(inv.get("discount_code") or "").upper()
        code_type = (inv.get("discount_code_type") or "").lower()
        code_value = float(inv.get("discount_code_value") or 0)
        detail = f"{code_value:.0f}% off" if code_type == "percent" else f"${code_value:.2f} off"
        rows.append([
            Paragraph(f"Promo <b>{code_label}</b> ({detail})", muted_r),
            Paragraph(f"-{_money(inv.get('discount_code_amount'))}", ParagraphStyle("pcv", parent=val_r, textColor=colors.HexColor('#0EA5E9'))),
        ])
    rows.append([
        Paragraph(("Grand Total" if itemized else "Amount due") + (" (paid)" if (inv.get("status") or "").lower() == "paid" else ""), st["grand_label"]),
        Paragraph(_money(amt_due) + f" <font size=10 color='#6B7280'>{(inv.get('currency') or 'CAD').upper()}</font>", big_total),
    ])
    totals_t = Table(rows, colWidths=[5.2 * inch, 2.0 * inch], hAlign="RIGHT")
    totals_t.setStyle(TableStyle([
        ("LINEABOVE", (0, -1), (-1, -1), 1.2, NAVY),
        ("TOPPADDING", (0, -1), (-1, -1), 10),
        ("BOTTOMPADDING", (0, 0), (-1, -2), 3),
    ]))
    return totals_t


def _pay_now_block(pay_url: str, st: Dict[str, ParagraphStyle]) -> Table:
    """Clickable PAY NOW button (no raw URL shown)."""
    body = st["body"]
    btn = Table([[Paragraph(
        f"<link href='{pay_url}'><font color='#FFFFFF'><b>PAY NOW  &#8594;</b></font></link>",
        ParagraphStyle("paybtn", parent=body, alignment=1, fontSize=12, leading=15),
    )]], colWidths=[1.9 * inch])
    btn.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), ORANGE),
        ("TOPPADDING", (0, 0), (-1, -1), 9),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 9),
        ("ROUNDEDCORNERS", [6, 6, 6, 6]),
    ]))
    note = Paragraph(
        "<font color='#6B7280' size='9'>Click the button to pay securely online — credit, Apple Pay, Google Pay.</font>",
        ParagraphStyle("paynote", parent=body, alignment=1),
    )
    pay_t = Table([[btn], [Spacer(1, 6)], [note]], colWidths=[7.2 * inch])
    pay_t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#FFF7ED")),
        ("BOX", (0, 0), (-1, -1), 0.5, ORANGE),
        ("ALIGN", (0, 0), (-1, -1), "CENTER"),
        ("TOPPADDING", (0, 0), (0, 0), 12),
        ("BOTTOMPADDING", (0, -1), (0, -1), 12),
    ]))
    return pay_t


def build_invoice_pdf(inv: Dict[str, Any], pay_url: str = "", hst_number: str = "",
                      branding: Optional[Dict[str, Any]] = None, etransfer_email: str = "") -> bytes:
    """Build the invoice PDF. `branding` overrides the SMW defaults so
    multi-tenant deployments can re-skin the document without code changes."""
    biz = resolve_business(SMW, branding)
    st = make_styles()

    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=LETTER,
        leftMargin=0.6 * inch,
        rightMargin=0.6 * inch,
        topMargin=0.55 * inch,
        bottomMargin=0.55 * inch,
        title=f"Invoice {inv.get('invoice_no','')}",
        author=biz["name"],
    )

    story: List[Any] = []
    logo = brand_logo(branding=branding, height_inches=0.75)
    left_cell = brand_header_left(logo, biz["name"], st["normal"])
    story.append(header_band(left_cell, _header_lines(inv, st)))
    story.append(Spacer(1, 14))
    story.append(hairline())
    story.append(Spacer(1, 12))

    story.append(_party_table(inv, biz, hst_number, st))
    story.append(Spacer(1, 14))

    items_t, sums, itemized = _items_table(inv, st)
    story.append(items_t)
    story.append(Spacer(1, 12))
    story.append(_totals_table(inv, sums, itemized, st))
    story.append(Spacer(1, 18))

    if (inv.get("status") or "").lower() != "paid" and pay_url:
        story.append(_pay_now_block(pay_url, st))
        story.append(Spacer(1, 12))

    if inv.get("notes"):
        story.append(Paragraph("<b>Notes</b>", st["value"]))
        story.append(Paragraph(str(inv["notes"]).replace("\n", "<br/>"), st["body"]))
        story.append(Spacer(1, 12))

    story.append(Paragraph("Accepted Payment Methods", ParagraphStyle("pm", parent=st["value"], fontSize=12, fontName="Helvetica-Bold", textColor=NAVY)))
    story.append(Paragraph(payment_methods_text(etransfer_email), st["body"]))
    story.append(Spacer(1, 20))
    story.append(footer_paragraph(biz, st["sub"]))

    doc.build(story)
    return buf.getvalue()
