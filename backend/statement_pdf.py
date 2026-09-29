"""Customer account statement PDF.

Renders a summary of a customer's invoices over a date range, matching the
look & feel of ``invoice_pdf.py`` so the outbound documents feel like a set.
Used by ``POST /api/customers/{cid}/statement/send`` and the admin preview.
"""
from __future__ import annotations

import io
from datetime import datetime
from typing import Any, Dict, List, Optional

from reportlab.lib import colors
from reportlab.lib.pagesizes import LETTER
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import inch
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle

from pdf_assets import brand_logo
from pdf_common import (
    NAVY, ORANGE, GREEN, MUTED, LIGHT, INK,
    resolve_business, make_styles, brand_header_left, header_band, hairline,
    from_block, footer_paragraph,
)

SMW = {
    "name": "Simcoe Mobile Wash",
    "address_l1": "Simcoe County, Muskoka & York Region",
    "address_l2": "Barrie, ON",
    "email": "info@simcoemobilewash.com",
    "phone": "705-431-6653",
}

STATUS_COLORS = {
    "paid": "#16A34A",
    "sent": "#0060DF",
    "unpaid": "#F59E0B",
    "overdue": "#DC2626",
    "draft": "#6B7280",
    "void": "#9CA3AF",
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


def _header_lines(period_label: str, generated_on: str, st: Dict[str, ParagraphStyle]) -> List[Paragraph]:
    normal = st["normal"]
    return [
        Paragraph("STATEMENT", ParagraphStyle("sh1", parent=normal, textColor=NAVY, fontSize=22, leading=26, alignment=2, fontName="Helvetica-Bold")),
        Paragraph(f"Period: <b>{period_label}</b>", ParagraphStyle("sh2", parent=normal, textColor=INK, fontSize=10, leading=12, alignment=2)),
        Paragraph(f"Generated: <b>{generated_on}</b>", ParagraphStyle("sh3", parent=normal, textColor=MUTED, fontSize=9, leading=11, alignment=2)),
    ]


def _bill_to_block(customer: Dict[str, Any], st: Dict[str, ParagraphStyle]) -> List[Any]:
    sub, label, value = st["sub"], st["label"], st["value"]
    name = (customer.get("business_name") or customer.get("name") or "—").strip() or "—"
    block: List[Any] = [Paragraph("STATEMENT FOR", label), Paragraph(f"<b>{name}</b>", value)]
    if customer.get("business_name") and customer.get("name"):
        block.append(Paragraph(customer["name"], sub))
    if customer.get("email"):
        block.append(Paragraph(customer["email"], sub))
    if customer.get("phone"):
        block.append(Paragraph(customer["phone"], sub))
    addr = customer.get("billing_address") or {}
    if isinstance(addr, dict):
        street = " ".join(filter(None, [addr.get("street"), f"Unit {addr['suite']}" if addr.get("suite") else ""])).strip()
        city_line = " ".join(filter(None, [addr.get("city"), addr.get("province"), addr.get("postal_code")])).strip()
        for line in (street, city_line):
            if line:
                block.append(Paragraph(line, sub))
    return block


def _invoices_table(rows: List[Dict[str, Any]], st: Dict[str, ParagraphStyle]) -> Table:
    label, value, sub = st["label"], st["value"], st["sub"]
    th = ParagraphStyle("sth", parent=label, textColor=colors.white, fontSize=8.5)
    thc = ParagraphStyle("sthc", parent=th, alignment=1)
    thr = ParagraphStyle("sthr", parent=th, alignment=2)
    num = ParagraphStyle("snum", parent=value, alignment=2, fontSize=9)
    cell = ParagraphStyle("scell", parent=value, fontSize=9, leading=12)

    data: List[List[Any]] = [[
        Paragraph("<b>Invoice</b>", th),
        Paragraph("<b>Date</b>", thc),
        Paragraph("<b>Due</b>", thc),
        Paragraph("<b>Status</b>", thc),
        Paragraph("<b>Amount</b>", thr),
        Paragraph("<b>Balance</b>", thr),
    ]]
    for r in rows:
        status = (r.get("status") or "draft").lower()
        color = STATUS_COLORS.get(status, "#6B7280")
        # Balance = amount if unpaid, else 0. Simple/explicit—matches how the app treats paid rows elsewhere.
        amount = float(r.get("amount") or 0)
        balance = 0.0 if status == "paid" else amount
        data.append([
            Paragraph(f"#{r.get('invoice_no') or (r.get('id') or '')[:6]}", cell),
            Paragraph(_fmt_date(r.get("created_at")), ParagraphStyle("dc", parent=cell, alignment=1)),
            Paragraph(_fmt_date(r.get("due_date")) if r.get("due_date") else "—", ParagraphStyle("du", parent=cell, alignment=1)),
            Paragraph(f"<font color='{color}'><b>{status.upper()}</b></font>", ParagraphStyle("stcol", parent=cell, alignment=1)),
            Paragraph(_money(amount), num),
            Paragraph(_money(balance), ParagraphStyle("bal", parent=num, fontName="Helvetica-Bold", textColor=(colors.HexColor('#DC2626') if balance > 0 else INK))),
        ])

    t = Table(data, colWidths=[1.1 * inch, 1.0 * inch, 1.0 * inch, 1.0 * inch, 1.4 * inch, 1.7 * inch], repeatRows=1)
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), NAVY),
        ("TOPPADDING", (0, 0), (-1, 0), 8),
        ("BOTTOMPADDING", (0, 0), (-1, 0), 8),
        ("TOPPADDING", (0, 1), (-1, -1), 7),
        ("BOTTOMPADDING", (0, 1), (-1, -1), 7),
        ("LINEBELOW", (0, 1), (-1, -1), 0.4, LIGHT),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
    ]))
    return t


def _summary_table(rows: List[Dict[str, Any]], st: Dict[str, ParagraphStyle]) -> Table:
    value = st["value"]
    muted_r = ParagraphStyle("smr", parent=value, textColor=MUTED, alignment=2)
    val_r = ParagraphStyle("svr", parent=value, alignment=2)
    big = ParagraphStyle("sbig", parent=st["normal"], textColor=ORANGE, fontSize=18, leading=22, fontName="Helvetica-Bold", alignment=2)

    total = sum(float(r.get("amount") or 0) for r in rows)
    paid = sum(float(r.get("amount") or 0) for r in rows if (r.get("status") or "").lower() == "paid")
    balance = round(total - paid, 2)

    data = [
        [Paragraph("Invoices", muted_r), Paragraph(str(len(rows)), val_r)],
        [Paragraph("Billed", muted_r), Paragraph(_money(total), val_r)],
        [Paragraph("Paid", muted_r), Paragraph(f"<font color='#16A34A'>{_money(paid)}</font>", val_r)],
        [Paragraph("<b>Balance due</b>", st["grand_label"]), Paragraph(_money(balance), big)],
    ]
    t = Table(data, colWidths=[5.2 * inch, 2.0 * inch], hAlign="RIGHT")
    t.setStyle(TableStyle([
        ("LINEABOVE", (0, -1), (-1, -1), 1.2, NAVY),
        ("TOPPADDING", (0, -1), (-1, -1), 10),
        ("BOTTOMPADDING", (0, 0), (-1, -2), 3),
    ]))
    return t


def build_statement_pdf(
    *,
    customer: Dict[str, Any],
    invoices: List[Dict[str, Any]],
    period_start: Optional[str],
    period_end: Optional[str],
    hst_number: str = "",
    branding: Optional[Dict[str, Any]] = None,
    outstanding_only: bool = False,
) -> bytes:
    biz = resolve_business(SMW, branding)
    st = make_styles()

    period_label = f"{_fmt_date(period_start)}  –  {_fmt_date(period_end)}"
    if outstanding_only:
        period_label += "  ·  Outstanding only"
    generated_on = datetime.utcnow().strftime("%Y-%m-%d")

    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=LETTER,
        leftMargin=0.6 * inch,
        rightMargin=0.6 * inch,
        topMargin=0.55 * inch,
        bottomMargin=0.55 * inch,
        title=f"Statement — {customer.get('name') or customer.get('business_name') or ''}",
        author=biz["name"],
    )

    story: List[Any] = []
    logo = brand_logo(branding=branding, height_inches=0.75)
    left_cell = brand_header_left(logo, biz["name"], st["normal"])
    story.append(header_band(left_cell, _header_lines(period_label, generated_on, st)))
    story.append(Spacer(1, 14))
    story.append(hairline())
    story.append(Spacer(1, 12))

    party = Table(
        [[from_block(biz, hst_number, st), _bill_to_block(customer, st)]],
        colWidths=[3.6 * inch, 3.6 * inch],
    )
    party.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP")]))
    story.append(party)
    story.append(Spacer(1, 16))

    if invoices:
        story.append(_invoices_table(invoices, st))
        story.append(Spacer(1, 14))
        story.append(_summary_table(invoices, st))
    else:
        story.append(Paragraph(
            "<font color='#6B7280'>No invoices found in the selected period.</font>",
            ParagraphStyle("empty", parent=st["body"], alignment=1, fontSize=11),
        ))

    story.append(Spacer(1, 22))
    story.append(Paragraph(
        f"<font color='#6B7280' size='9'>Questions about this statement? Reply to this email or call {biz.get('phone') or ''}.</font>",
        ParagraphStyle("note", parent=st["body"], alignment=1),
    ))
    story.append(Spacer(1, 16))
    story.append(footer_paragraph(biz, st["sub"]))

    doc.build(story)
    return buf.getvalue()
