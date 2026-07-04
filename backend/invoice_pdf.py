"""Markate-style invoice PDF for Simcoe Mobile Wash.

Used for standard invoices, deposit requests, and prepayments. Sits beside
estimate_pdf.py so both outbound documents share the same look & feel.
"""
from __future__ import annotations

import io
from datetime import datetime
from typing import Any, Dict, List, Optional

from reportlab.lib import colors
from reportlab.lib.pagesizes import LETTER
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import inch
from reportlab.platypus import (
    SimpleDocTemplate,
    Paragraph,
    Spacer,
    Table,
    TableStyle,
)

from pdf_assets import smw_logo, brand_logo

NAVY = colors.HexColor("#0A192F")
ORANGE = colors.HexColor("#FF7139")
GREEN = colors.HexColor("#16A34A")
MUTED = colors.HexColor("#6B7280")
LIGHT = colors.HexColor("#E5E7EB")
INK = colors.HexColor("#111827")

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


def _addr_lines(addr: Optional[Dict[str, Any]]) -> List[str]:
    if not addr:
        return []
    out: List[str] = []
    street = addr.get("street") or ""
    suite = addr.get("suite") or ""
    if street:
        out.append(street + (f", {suite}" if suite else ""))
    bits = ", ".join([x for x in [addr.get("city") or "", addr.get("province") or ""] if x])
    pc = addr.get("postal_code") or ""
    if bits or pc:
        out.append((bits + (" " + pc if pc else "")).strip())
    return out


def build_invoice_pdf(inv: Dict[str, Any], pay_url: str = "", hst_number: str = "",
                      branding: Optional[Dict[str, Any]] = None) -> bytes:
    """Build the invoice PDF. `branding` overrides the SMW defaults so
    multi-tenant deployments can re-skin the document without code changes."""
    SMW_LOCAL = {**SMW, **(branding or {})}
    # Tenant branding is authoritative: prefer empty over SMW fallback when
    # branding is supplied (prevents leaking SMW chrome onto Scoop It PDFs).
    if branding:
        for k in ("name", "address_l1", "address_l2", "email", "phone"):
            SMW_LOCAL[k] = (SMW_LOCAL.get(k) or "").strip()
        SMW_LOCAL["name"] = SMW_LOCAL["name"] or SMW["name"]
    else:
        SMW_LOCAL["name"] = SMW_LOCAL.get("name") or SMW["name"]
        SMW_LOCAL["address_l1"] = SMW_LOCAL.get("address_l1") or SMW["address_l1"]
        SMW_LOCAL["address_l2"] = SMW_LOCAL.get("address_l2") or SMW["address_l2"]
        SMW_LOCAL["email"] = SMW_LOCAL.get("email") or SMW["email"]
        SMW_LOCAL["phone"] = SMW_LOCAL.get("phone") or SMW["phone"]
    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=LETTER,
        leftMargin=0.6 * inch,
        rightMargin=0.6 * inch,
        topMargin=0.55 * inch,
        bottomMargin=0.55 * inch,
        title=f"Invoice {inv.get('invoice_no','')}",
        author=SMW_LOCAL["name"],
    )
    styles = getSampleStyleSheet()
    sub = ParagraphStyle("sub", parent=styles["Normal"], textColor=MUTED, fontSize=9, leading=11)
    body = ParagraphStyle("body", parent=styles["Normal"], textColor=INK, fontSize=10, leading=13)
    label = ParagraphStyle("label", parent=styles["Normal"], textColor=MUTED, fontSize=8, leading=10, fontName="Helvetica-Bold")
    value = ParagraphStyle("value", parent=styles["Normal"], textColor=INK, fontSize=10, leading=13)
    big_total = ParagraphStyle("big_total", parent=styles["Normal"], textColor=ORANGE, fontSize=18, leading=22, fontName="Helvetica-Bold", alignment=2)
    grand_label = ParagraphStyle("grand_label", parent=styles["Normal"], textColor=NAVY, fontSize=12, leading=16, fontName="Helvetica-Bold", alignment=2)

    story = []

    # ---- Header ----
    kind = (inv.get("kind") or "standard").lower()
    header_title = KIND_LABEL.get(kind, "INVOICE")
    logo = brand_logo(branding=branding, height_inches=0.75)
    brand_para = Paragraph(f"<b>{SMW_LOCAL['name'].upper()}</b>", ParagraphStyle("hl", parent=styles["Normal"], textColor=ORANGE, fontSize=12, leading=15, fontName="Helvetica-Bold"))
    left_cell = Table([[logo, brand_para]], colWidths=[0.75 * inch, 2.85 * inch], style=TableStyle([
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("LEFTPADDING", (0, 0), (-1, -1), 0),
        ("RIGHTPADDING", (0, 0), (0, 0), 8),
    ])) if logo is not None else brand_para

    right_lines = [
        Paragraph(header_title, ParagraphStyle("er1", parent=styles["Normal"], textColor=NAVY, fontSize=22, leading=26, alignment=2, fontName="Helvetica-Bold")),
        Paragraph(f"# {inv.get('invoice_no','')}", ParagraphStyle("er2", parent=styles["Normal"], textColor=INK, fontSize=10, leading=12, alignment=2)),
        Paragraph(f"Issued: <b>{_fmt_date(inv.get('created_at'))}</b>", ParagraphStyle("er3", parent=styles["Normal"], textColor=INK, fontSize=10, leading=12, alignment=2)),
    ]
    ref_style = ParagraphStyle("er_ref", parent=styles["Normal"], textColor=MUTED, fontSize=8, leading=10, alignment=2)
    if inv.get("work_order_no"):
        right_lines.append(Paragraph(f"Work order: <b>{inv.get('work_order_no')}</b>", ref_style))
    if inv.get("ref_estimate_no"):
        right_lines.append(Paragraph(f"Estimate: <b>{inv.get('ref_estimate_no')}</b>", ref_style))
    if inv.get("due_date"):
        right_lines.append(Paragraph(f"Due: <b>{_fmt_date(inv.get('due_date'))}</b>", ParagraphStyle("er4", parent=styles["Normal"], textColor=INK, fontSize=10, leading=12, alignment=2)))
    if (inv.get("status") or "").lower() == "paid":
        right_lines.append(Paragraph("<font color='#16A34A'><b>PAID</b></font>" + (f" — {_fmt_date(inv.get('paid_at'))}" if inv.get("paid_at") else ""), ParagraphStyle("er5", parent=styles["Normal"], textColor=GREEN, fontSize=10, leading=12, alignment=2, fontName="Helvetica-Bold")))

    rows = [[left_cell, right_lines[0]]]
    for ln in right_lines[1:]:
        rows.append(["", ln])
    header = Table(rows, colWidths=[3.6 * inch, 3.6 * inch])
    header.setStyle(TableStyle([
        ("SPAN", (0, 0), (0, len(rows) - 1)),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
    ]))
    story.append(header)
    story.append(Spacer(1, 14))
    story.append(Table([[None]], colWidths=[7.2 * inch], rowHeights=[1], style=TableStyle([("LINEBELOW", (0, 0), (-1, -1), 0.5, LIGHT)])))
    story.append(Spacer(1, 12))

    # ---- FROM / TO ----
    from_block = [
        Paragraph("FROM", label),
        Paragraph(f"<b>{SMW_LOCAL['name']}</b>", value),
    ]
    if hst_number:
        from_block.append(Paragraph(f"GST/HST: {hst_number}", sub))
    from_block.extend([
        Paragraph(line, sub)
        for line in (
            SMW_LOCAL.get("address_l1") or "",
            SMW_LOCAL.get("address_l2") or "",
            SMW_LOCAL.get("email") or "",
            SMW_LOCAL.get("phone") or "",
        ) if line
    ])
    to_block = [
        Paragraph("BILL TO", label),
        Paragraph(f"<b>{inv.get('customer_name') or '—'}</b>", value),
    ]
    if inv.get("customer_email"):
        to_block.append(Paragraph(inv["customer_email"], sub))
    if inv.get("customer_phone"):
        to_block.append(Paragraph(inv["customer_phone"], sub))
    party = Table([[from_block, to_block]], colWidths=[3.6 * inch, 3.6 * inch])
    party.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP")]))
    story.append(party)
    story.append(Spacer(1, 14))

    # ---- Line items ----
    line_items = inv.get("line_items") or []
    if not line_items:
        # synthesize a single line for legacy / amount-only invoices
        line_items = [{"name": "Service", "description": inv.get("notes") or "", "qty": 1, "price": float(inv.get("amount") or 0)}]

    rows = [[
        Paragraph("<b>Item</b>", ParagraphStyle("th", parent=label, textColor=colors.white, fontSize=9)),
        Paragraph("<b>Qty</b>", ParagraphStyle("th", parent=label, textColor=colors.white, fontSize=9, alignment=1)),
        Paragraph("<b>Amount</b>", ParagraphStyle("th", parent=label, textColor=colors.white, fontSize=9, alignment=2)),
    ]]
    for li in line_items:
        name = li.get("name") or li.get("label") or ""
        qty = float(li.get("qty") or 1)
        price = float(li.get("price") or 0)
        amount = float(li.get("line_total") or (qty * price))
        cell = [Paragraph(f"<b>{name}</b>", value)]
        if li.get("description"):
            cell.append(Paragraph(li["description"], sub))
        elif li.get("unit") and li.get("unit") != "none" and qty:
            unit_lbl = "sqft" if li["unit"] == "sqft" else ("lin ft" if li["unit"] == "linear_ft" else li["unit"])
            cell.append(Paragraph(f"{int(qty):,} {unit_lbl}", sub))
        rows.append([
            cell,
            Paragraph(f"{qty:g}", ParagraphStyle("q", parent=value, alignment=1)),
            Paragraph(_money(amount), ParagraphStyle("a", parent=value, alignment=2, fontName="Helvetica-Bold")),
        ])

    items_t = Table(rows, colWidths=[5.0 * inch, 0.8 * inch, 1.4 * inch], repeatRows=1)
    items_t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), NAVY),
        ("TOPPADDING", (0, 0), (-1, 0), 8),
        ("BOTTOMPADDING", (0, 0), (-1, 0), 8),
        ("TOPPADDING", (0, 1), (-1, -1), 8),
        ("BOTTOMPADDING", (0, 1), (-1, -1), 8),
        ("LINEBELOW", (0, 1), (-1, -1), 0.4, LIGHT),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
    ]))
    story.append(items_t)
    story.append(Spacer(1, 12))

    # ---- Amount due (with optional promo code line above the total) ----
    amt_due = float(inv.get("amount") or 0)
    rows = []
    if float(inv.get("discount_code_amount") or 0):
        code_label = str(inv.get("discount_code") or "").upper()
        code_type = (inv.get("discount_code_type") or "").lower()
        code_value = float(inv.get("discount_code_value") or 0)
        detail = f"{code_value:.0f}% off" if code_type == "percent" else f"${code_value:.2f} off"
        rows.append([
            Paragraph(f"Promo <b>{code_label}</b> ({detail})", ParagraphStyle("pc", parent=value, textColor=MUTED, alignment=2)),
            Paragraph(f"-{_money(inv.get('discount_code_amount'))}", ParagraphStyle("pcv", parent=value, textColor=colors.HexColor('#0EA5E9'), alignment=2)),
        ])
    rows.append([
        Paragraph("Amount due" + (" (paid)" if (inv.get("status") or "").lower() == "paid" else ""), grand_label),
        Paragraph(_money(amt_due) + f" <font size=10 color='#6B7280'>{(inv.get('currency') or 'CAD').upper()}</font>", big_total),
    ])
    totals_t = Table(rows, colWidths=[5.2 * inch, 2.0 * inch], hAlign="RIGHT")
    totals_t.setStyle(TableStyle([
        ("LINEABOVE", (0, -1), (-1, -1), 1.2, NAVY),
        ("TOPPADDING", (0, -1), (-1, -1), 10),
        ("BOTTOMPADDING", (0, 0), (-1, -2), 3),
    ]))
    story.append(totals_t)
    story.append(Spacer(1, 18))

    # ---- Payment / acceptance footer ----
    if (inv.get("status") or "").lower() != "paid" and pay_url:
        pay_t = Table([[Paragraph(
            f"<b>Pay online:</b> <font color='#0060DF'>{pay_url}</font>"
            "<br/><font color='#6B7280' size='9'>Secure checkout via Stripe — credit, Apple Pay, Google Pay.</font>",
            body,
        )]], colWidths=[7.2 * inch])
        pay_t.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#FFF7ED")),
            ("BOX", (0, 0), (-1, -1), 0.5, ORANGE),
            ("LEFTPADDING", (0, 0), (-1, -1), 14),
            ("RIGHTPADDING", (0, 0), (-1, -1), 14),
            ("TOPPADDING", (0, 0), (-1, -1), 12),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 12),
        ]))
        story.append(pay_t)
        story.append(Spacer(1, 12))

    if inv.get("notes"):
        story.append(Paragraph("<b>Notes</b>", value))
        story.append(Paragraph(str(inv["notes"]).replace("\n", "<br/>"), body))
        story.append(Spacer(1, 12))

    story.append(Paragraph("Accepted Payment Methods", ParagraphStyle("pm", parent=value, fontSize=12, fontName="Helvetica-Bold", textColor=NAVY)))
    pay_email = (SMW_LOCAL.get("email") or "").strip()
    pay_methods_text = (
        f"Credit card · Debit · e-Transfer ({pay_email}) · Cash on completion."
        if pay_email else "Credit card · Debit · e-Transfer · Cash on completion."
    )
    story.append(Paragraph(pay_methods_text, body))
    story.append(Spacer(1, 20))
    footer_parts = [SMW_LOCAL.get("name") or "", SMW_LOCAL.get("phone") or "", SMW_LOCAL.get("email") or ""]
    footer_text = " · ".join(p for p in footer_parts if p)
    story.append(Paragraph(
        f"<font color='#9CA3AF'>{footer_text}</font>",
        ParagraphStyle("ft", parent=sub, alignment=1),
    ))

    doc.build(story)
    return buf.getvalue()
