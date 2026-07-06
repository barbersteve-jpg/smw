"""Quote PDF generator for Simcoe Mobile Wash.

Produces a clean, branded one-page PDF with the customer's quote line items,
bundle discount, taxes and total. Returns raw bytes that can be attached to
emails (via Microsoft Graph) or streamed as an HTTP response.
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

from pdf_assets import smw_logo

NAVY = colors.HexColor("#0A192F")
ORANGE = colors.HexColor("#FF7139")
MUTED = colors.HexColor("#6B7280")
LIGHT = colors.HexColor("#E5E7EB")


def _money(value: float, currency: str = "CAD") -> str:
    return f"${float(value or 0):,.2f} {currency}"


def build_quote_pdf(
    *,
    lead_id: str,
    customer_name: str,
    customer_email: str,
    customer_phone: str,
    address: str,
    line_items: List[Dict[str, Any]],
    subtotal: float,
    tax: float,
    total: float,
    discount: float = 0.0,
    bundle_label: Optional[str] = None,
    discount_label: Optional[str] = None,
    currency: str = "CAD",
    business_name: str = "Simcoe Mobile Wash",
    business_phone: str = "705-431-6653",
    business_email: str = "info@simcoemobilewash.com",
    business_address: str = "Simcoe County, Muskoka & York Region",
    created_at: Optional[str] = None,
    valid_days: int = 30,
) -> bytes:
    """Return PDF bytes for a customer quote."""
    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=LETTER,
        leftMargin=0.6 * inch,
        rightMargin=0.6 * inch,
        topMargin=0.55 * inch,
        bottomMargin=0.55 * inch,
        title=f"Quote {lead_id[:8]}",
        author=business_name,
    )

    styles = getSampleStyleSheet()
    h1 = ParagraphStyle("h1", parent=styles["Heading1"], textColor=NAVY, fontSize=22, leading=26, spaceAfter=4)
    brand = ParagraphStyle("brand", parent=styles["Normal"], textColor=ORANGE, fontSize=11, leading=14, spaceAfter=2, fontName="Helvetica-Bold")
    sub = ParagraphStyle("sub", parent=styles["Normal"], textColor=MUTED, fontSize=10, leading=13)
    body = ParagraphStyle("body", parent=styles["Normal"], textColor=NAVY, fontSize=10, leading=14)
    label = ParagraphStyle("label", parent=styles["Normal"], textColor=MUTED, fontSize=8, leading=10, fontName="Helvetica-Bold")
    value = ParagraphStyle("value", parent=styles["Normal"], textColor=NAVY, fontSize=10, leading=13)

    story = []

    # Header band
    logo = smw_logo(height_inches=0.75)
    brand_block = Paragraph(f"<b>{business_name.upper()}</b>", brand)
    if logo is not None:
        left_cell = Table([[logo, brand_block]], colWidths=[0.75 * inch, 2.85 * inch], style=TableStyle([
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("LEFTPADDING", (0, 0), (-1, -1), 0),
            ("RIGHTPADDING", (0, 0), (0, 0), 8),
        ]))
    else:
        left_cell = brand_block
    header_data = [[
        left_cell,
        Paragraph("QUOTE", ParagraphStyle("q", parent=styles["Normal"], textColor=NAVY, fontSize=24, leading=28, alignment=2, fontName="Helvetica-Bold")),
    ]]
    header = Table(header_data, colWidths=[3.6 * inch, 3.6 * inch])
    header.setStyle(TableStyle([
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
    ]))
    story.append(header)
    story.append(Spacer(1, 4))
    story.append(Paragraph(
        f"Hot &amp; Cold Water Power Washing &nbsp;·&nbsp; {business_address}",
        sub,
    ))
    story.append(Spacer(1, 14))

    # Meta block
    issued = created_at or datetime.utcnow().isoformat()
    try:
        issued_dt = datetime.fromisoformat(issued.replace("Z", "+00:00"))
        issued_str = issued_dt.strftime("%b %d, %Y")
    except Exception:
        issued_str = issued[:10]

    meta = [
        [Paragraph("QUOTE FOR", label), Paragraph("QUOTE #", label), Paragraph("ISSUED", label), Paragraph("VALID FOR", label)],
        [
            Paragraph(f"<b>{customer_name}</b><br/>{address or ''}<br/>{customer_email}<br/>{customer_phone}", value),
            Paragraph(lead_id[:8].upper(), value),
            Paragraph(issued_str, value),
            Paragraph(f"{valid_days} days", value),
        ],
    ]
    meta_t = Table(meta, colWidths=[2.6 * inch, 1.4 * inch, 1.6 * inch, 1.6 * inch])
    meta_t.setStyle(TableStyle([
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("BOTTOMPADDING", (0, 0), (-1, 0), 2),
        ("TOPPADDING", (0, 1), (-1, 1), 4),
        ("LINEBELOW", (0, 0), (-1, 0), 0.5, LIGHT),
    ]))
    story.append(meta_t)
    story.append(Spacer(1, 18))

    # Line items table
    rows = [["SERVICE", "QTY", "PRICE"]]
    for li in line_items or []:
        unit = li.get("unit") or ""
        qty = li.get("qty") or 0
        if unit and unit != "none" and qty:
            unit_lbl = "sqft" if unit == "sqft" else ("lin ft" if unit == "linear_ft" else unit)
            qty_str = f"{int(qty):,} {unit_lbl}"
        else:
            qty_str = "—"
        rows.append([
            Paragraph(li.get("label", ""), value),
            Paragraph(qty_str, ParagraphStyle("q2", parent=value, alignment=1)),
            Paragraph(_money(li.get("price", 0), currency), ParagraphStyle("p2", parent=value, alignment=2, fontName="Helvetica-Bold")),
        ])

    items_t = Table(rows, colWidths=[4.0 * inch, 1.6 * inch, 1.6 * inch], repeatRows=1)
    items_t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), NAVY),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
        ("FONTSIZE", (0, 0), (-1, 0), 9),
        ("ALIGN", (1, 0), (1, -1), "CENTER"),
        ("ALIGN", (2, 0), (2, -1), "RIGHT"),
        ("BOTTOMPADDING", (0, 0), (-1, 0), 8),
        ("TOPPADDING", (0, 0), (-1, 0), 8),
        ("BOTTOMPADDING", (0, 1), (-1, -1), 8),
        ("TOPPADDING", (0, 1), (-1, -1), 8),
        ("LINEBELOW", (0, 1), (-1, -1), 0.4, LIGHT),
    ]))
    story.append(items_t)
    story.append(Spacer(1, 6))

    # Totals
    totals_rows: List[List[Any]] = []
    if discount and discount > 0:
        # Prefer an explicit label (e.g. "Promo NB2026") from the caller, then
        # legacy `bundle_label`, then a generic fallback so the customer always
        # sees WHY their subtotal was reduced.
        _lbl = discount_label or (f"Bundle applied — {bundle_label}" if bundle_label else "Discount")
        totals_rows.append([
            Paragraph(_lbl, ParagraphStyle("bd", parent=value, textColor=ORANGE, fontName="Helvetica-Bold", alignment=2)),
            Paragraph(f"− {_money(discount, currency)}", ParagraphStyle("bdv", parent=value, textColor=ORANGE, fontName="Helvetica-Bold", alignment=2)),
        ])
    totals_rows.append([
        Paragraph("Subtotal", ParagraphStyle("st", parent=value, textColor=MUTED, alignment=2)),
        Paragraph(_money(subtotal, currency), ParagraphStyle("stv", parent=value, alignment=2)),
    ])
    totals_rows.append([
        Paragraph("HST", ParagraphStyle("tax", parent=value, textColor=MUTED, alignment=2)),
        Paragraph(_money(tax, currency), ParagraphStyle("taxv", parent=value, alignment=2)),
    ])
    totals_rows.append([
        Paragraph("<b>Total</b>", ParagraphStyle("tt", parent=value, fontSize=12, alignment=2, fontName="Helvetica-Bold")),
        Paragraph(f"<b>{_money(total, currency)}</b>", ParagraphStyle("ttv", parent=value, fontSize=14, alignment=2, fontName="Helvetica-Bold", textColor=ORANGE)),
    ])
    totals_t = Table(totals_rows, colWidths=[5.0 * inch, 2.2 * inch], hAlign="RIGHT")
    totals_t.setStyle(TableStyle([
        ("LINEABOVE", (0, -1), (-1, -1), 1.2, NAVY),
        ("TOPPADDING", (0, -1), (-1, -1), 8),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
        ("TOPPADDING", (0, 0), (-1, -2), 4),
    ]))
    story.append(totals_t)
    story.append(Spacer(1, 22))

    # Footer / how to approve
    story.append(Paragraph(
        "<b>Ready to book?</b> Reply to the email containing this quote, click the "
        "<b>Approve Now</b> link, or call us — no payment required to confirm.",
        body,
    ))
    story.append(Spacer(1, 10))
    story.append(Paragraph(
        f"{business_name} &nbsp;·&nbsp; {business_phone} &nbsp;·&nbsp; {business_email}",
        sub,
    ))
    story.append(Paragraph(
        "Serving Simcoe County, Muskoka &amp; York Region since 2012. Quote valid for 30 days.",
        sub,
    ))

    doc.build(story)
    return buf.getvalue()
