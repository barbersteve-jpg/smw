"""Markate-style estimate PDF renderer for Simcoe Mobile Wash.

Layout:
- Header: SMW logo (left) + "ESTIMATE" + EST-#### + dates (right)
- FROM block (SMW) + TO block (customer)
- JOB / JOB LOCATION row
- Line-item table (Services | Qty | Price | Discount | Tax | Total)
- Totals block (Subtotal, Markup, Tax, Adjustment, Grand Total)
- Page 2: Accepted payments + signature/approval
"""
from __future__ import annotations

import io
from datetime import datetime
from typing import Any, Dict, List, Optional

from reportlab.lib import colors
from reportlab.lib.pagesizes import LETTER
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import inch
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, PageBreak

from pdf_assets import brand_logo
from pdf_common import (
    NAVY, ORANGE, MUTED, LIGHT, INK,
    resolve_business, make_styles, brand_header_left, header_band, hairline,
    from_block, payment_methods_text, footer_paragraph,
)

SMW_BUSINESS = {
    "name": "Simcoe Mobile Wash",
    "address_l1": "Simcoe County, Muskoka & York Region",
    "address_l2": "Barrie, ON",
    "email": "info@simcoemobilewash.com",
    "phone": "705-431-6653",
}


def _fmt_date(value: str) -> str:
    if not value:
        return "—"
    try:
        return datetime.fromisoformat(str(value).replace("Z", "+00:00")).strftime("%Y-%m-%d")
    except Exception:
        return str(value)[:10]


def _money(v: float) -> str:
    return f"${float(v or 0):,.2f}"


def _addr_lines(addr: Dict[str, Any] | None) -> List[str]:
    if not addr:
        return []
    out: List[str] = []
    street = addr.get("street") or ""
    suite = addr.get("suite") or ""
    if street:
        out.append(street + (f", {suite}" if suite else ""))
    city = addr.get("city") or ""
    prov = addr.get("province") or ""
    pc = addr.get("postal_code") or ""
    line2 = ", ".join([x for x in [city, prov] if x])
    if line2 or pc:
        out.append((line2 + (" " + pc if pc else "")).strip())
    return out


def _header_lines(est: Dict[str, Any], st: Dict[str, ParagraphStyle]) -> List[Paragraph]:
    normal = st["normal"]
    lines = [
        Paragraph("ESTIMATE", ParagraphStyle("er1", parent=normal, textColor=NAVY, fontSize=22, leading=26, alignment=2, fontName="Helvetica-Bold")),
        Paragraph(f"# {est.get('estimate_no','')}", ParagraphStyle("er2", parent=normal, textColor=INK, fontSize=10, leading=12, alignment=2)),
        Paragraph(f"Estimate Date: <b>{_fmt_date(est.get('estimate_date'))}</b>", ParagraphStyle("er3", parent=normal, textColor=INK, fontSize=10, leading=12, alignment=2)),
        Paragraph(f"Expiry Date: <b>{_fmt_date(est.get('expiry_date'))}</b>", ParagraphStyle("er4", parent=normal, textColor=INK, fontSize=10, leading=12, alignment=2)),
    ]
    if est.get("ref_work_order_no"):
        lines.append(Paragraph(
            f"Work order: <b>{est.get('ref_work_order_no')}</b>",
            ParagraphStyle("er5", parent=normal, textColor=MUTED, fontSize=8, leading=10, alignment=2),
        ))
    return lines


def _party_table(est: Dict[str, Any], biz: Dict[str, Any], hst_number: str, st: Dict[str, ParagraphStyle]) -> Table:
    cust = est.get("customer_snapshot") or {}
    to_lines = [
        Paragraph("TO", st["label"]),
        Paragraph(f"<b>{cust.get('name') or est.get('customer_name') or '—'}</b>", st["value"]),
    ]
    for ln in _addr_lines(cust.get("billing_address") or {}):
        to_lines.append(Paragraph(ln, st["sub"]))
    if cust.get("email"):
        to_lines.append(Paragraph(cust["email"], st["sub"]))
    if cust.get("phone"):
        to_lines.append(Paragraph(cust["phone"], st["sub"]))

    party_table = Table([[from_block(biz, hst_number, st), to_lines]], colWidths=[3.6 * inch, 3.6 * inch])
    party_table.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP")]))
    return party_table


def _job_table(est: Dict[str, Any], st: Dict[str, ParagraphStyle]) -> Table:
    sub, label, value = st["sub"], st["label"], st["value"]
    job_loc = est.get("service_address") or {}
    job_block_left = [
        Paragraph("JOB", label),
        Paragraph(est.get("job_name") or "—", value),
    ]
    job_loc_block = [Paragraph("JOB LOCATION", label)]
    if (job_loc.get("street") or job_loc.get("city")):
        if job_loc.get("label"):
            job_loc_block.append(Paragraph(f"<b>{job_loc.get('label')}</b>", value))
        for ln in _addr_lines(job_loc):
            job_loc_block.append(Paragraph(ln, sub))
        if job_loc.get("access_code"):
            job_loc_block.append(Paragraph(f"Access code: <b>{job_loc.get('access_code')}</b>", sub))
    else:
        job_loc_block.append(Paragraph("Same as billing", sub))
    job_table = Table([[job_block_left, job_loc_block]], colWidths=[3.6 * inch, 3.6 * inch])
    job_table.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP")]))
    return job_table


def _items_table(est: Dict[str, Any], st: Dict[str, ParagraphStyle]) -> Table:
    sub, label, value = st["sub"], st["label"], st["value"]
    rows: List[List[Any]] = [[
        Paragraph("<b>Services</b>", ParagraphStyle("th1", parent=label, textColor=colors.white, fontSize=9)),
        Paragraph("<b>Qty</b>", ParagraphStyle("th2", parent=label, textColor=colors.white, fontSize=9, alignment=1)),
        Paragraph("<b>Price</b>", ParagraphStyle("th3", parent=label, textColor=colors.white, fontSize=9, alignment=2)),
        Paragraph("<b>Discount</b>", ParagraphStyle("th4", parent=label, textColor=colors.white, fontSize=9, alignment=2)),
        Paragraph("<b>Tax</b>", ParagraphStyle("th5", parent=label, textColor=colors.white, fontSize=9, alignment=2)),
        Paragraph("<b>Total</b>", ParagraphStyle("th6", parent=label, textColor=colors.white, fontSize=9, alignment=2)),
    ]]
    for li in est.get("line_items") or []:
        desc = li.get("description", "")
        svc_cell = [Paragraph(f"<b>{li.get('name','')}</b>", value)]
        if desc:
            svc_cell.append(Paragraph(desc, sub))
        rows.append([
            svc_cell,
            Paragraph(f"{float(li.get('qty') or 0):.2f}", ParagraphStyle("q", parent=value, alignment=1)),
            Paragraph(_money(li.get("price")), ParagraphStyle("p", parent=value, alignment=2)),
            Paragraph(_money(li.get("discount_amount")), ParagraphStyle("d", parent=value, alignment=2)),
            Paragraph(f"{_money(li.get('line_tax'))} <font size=8 color='#6B7280'>({float(li.get('tax_percent') or 0):.0f}%)</font>", ParagraphStyle("t", parent=value, alignment=2)),
            Paragraph(_money(li.get("line_total")), ParagraphStyle("tot", parent=value, alignment=2, fontName="Helvetica-Bold")),
        ])
    items_t = Table(rows, colWidths=[3.1 * inch, 0.6 * inch, 0.9 * inch, 0.85 * inch, 0.95 * inch, 0.8 * inch], repeatRows=1)
    items_t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), NAVY),
        ("TOPPADDING", (0, 0), (-1, 0), 8),
        ("BOTTOMPADDING", (0, 0), (-1, 0), 8),
        ("TOPPADDING", (0, 1), (-1, -1), 8),
        ("BOTTOMPADDING", (0, 1), (-1, -1), 8),
        ("LINEBELOW", (0, 1), (-1, -1), 0.4, LIGHT),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
    ]))
    return items_t


def _totals_table(est: Dict[str, Any], st: Dict[str, ParagraphStyle]) -> Table:
    value = st["value"]
    big_total = ParagraphStyle("big_total", parent=st["normal"], textColor=ORANGE, fontSize=16, leading=20, fontName="Helvetica-Bold", alignment=2)
    totals_rows: List[List[Any]] = [
        [Paragraph("Subtotal (without tax)", ParagraphStyle("s1", parent=value, textColor=MUTED, alignment=2)),
         Paragraph(_money(est.get("subtotal")), ParagraphStyle("s2", parent=value, alignment=2))],
    ]
    if float(est.get("markup_amount") or 0):
        totals_rows.append([
            Paragraph(f"Markup ({float(est.get('markup_percent') or 0):.1f}%)", ParagraphStyle("mu", parent=value, textColor=MUTED, alignment=2)),
            Paragraph(_money(est.get("markup_amount")), ParagraphStyle("muv", parent=value, alignment=2)),
        ])
    if float(est.get("discount_code_amount") or 0):
        code_label = str(est.get("discount_code") or "").upper()
        code_type = (est.get("discount_code_type") or "").lower()
        code_value = float(est.get("discount_code_value") or 0)
        detail = f"{code_value:.0f}% off" if code_type == "percent" else f"${code_value:.2f} off"
        totals_rows.append([
            Paragraph(f"Promo <b>{code_label}</b> ({detail})", ParagraphStyle("pc", parent=value, textColor=MUTED, alignment=2)),
            Paragraph(f"-{_money(est.get('discount_code_amount'))}", ParagraphStyle("pcv", parent=value, textColor=colors.HexColor('#0EA5E9'), alignment=2)),
        ])
    totals_rows.append([
        Paragraph("Taxes", ParagraphStyle("tx", parent=value, textColor=MUTED, alignment=2)),
        Paragraph(_money(est.get("tax_total")), ParagraphStyle("txv", parent=value, alignment=2)),
    ])
    if float(est.get("adjustment") or 0):
        totals_rows.append([
            Paragraph("Adjustment (non-tax)", ParagraphStyle("aj", parent=value, textColor=MUTED, alignment=2)),
            Paragraph(_money(est.get("adjustment")), ParagraphStyle("ajv", parent=value, alignment=2)),
        ])
    totals_rows.append([
        Paragraph("Grand Total ($)", st["grand_label"]),
        Paragraph(_money(est.get("grand_total")), big_total),
    ])
    totals_t = Table(totals_rows, colWidths=[5.2 * inch, 2.0 * inch], hAlign="RIGHT")
    totals_t.setStyle(TableStyle([
        ("LINEABOVE", (0, -1), (-1, -1), 1.2, NAVY),
        ("TOPPADDING", (0, -1), (-1, -1), 8),
        ("BOTTOMPADDING", (0, 0), (-1, -2), 4),
        ("TOPPADDING", (0, 0), (-1, -2), 4),
    ]))
    return totals_t


def _acceptance_page(est: Dict[str, Any], biz: Dict[str, Any], etransfer_email: str,
                     st: Dict[str, ParagraphStyle]) -> List[Any]:
    """Page 2: payment methods, notes, acceptance & signature block."""
    sub, body, label, value = st["sub"], st["body"], st["label"], st["value"]
    flows: List[Any] = [
        PageBreak(),
        Paragraph("Accepted Payment Methods", ParagraphStyle("pm", parent=value, fontSize=12, fontName="Helvetica-Bold", textColor=NAVY)),
        Spacer(1, 4),
        Paragraph(payment_methods_text(etransfer_email), body),
        Spacer(1, 16),
    ]
    if est.get("notes"):
        flows.append(Paragraph("Message", ParagraphStyle("nh", parent=value, fontSize=12, fontName="Helvetica-Bold", textColor=NAVY)))
        flows.append(Paragraph(est["notes"].replace("\n", "<br/>"), body))
        flows.append(Spacer(1, 16))
    flows.append(Paragraph("Acceptance & Authorization", ParagraphStyle("ah", parent=value, fontSize=12, fontName="Helvetica-Bold", textColor=NAVY)))
    flows.append(Paragraph(
        "I have read and agree to the terms of service agreement and I authorize the work to be performed.",
        body,
    ))
    flows.append(Spacer(1, 28))
    sig_table = Table([[
        Paragraph("Signature", label),
        Paragraph("Date", label),
        Paragraph("Print name", label),
    ], [
        Paragraph(est.get("signature_name") or "________________________", value),
        Paragraph(_fmt_date(est.get("approved_at")) if est.get("approved_at") else "________________________", value),
        Paragraph(est.get("signature_name") or "________________________", value),
    ]], colWidths=[2.6 * inch, 1.8 * inch, 2.8 * inch])
    sig_table.setStyle(TableStyle([
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("BOTTOMPADDING", (0, 0), (-1, 0), 4),
        ("LINEABOVE", (0, 1), (-1, 1), 0.5, LIGHT),
        ("TOPPADDING", (0, 1), (-1, 1), 8),
    ]))
    flows.append(sig_table)
    flows.append(Spacer(1, 24))
    flows.append(footer_paragraph(biz, sub))
    return flows


def build_estimate_pdf(est: Dict[str, Any], hst_number: str = "",
                       branding: Optional[Dict[str, Any]] = None, etransfer_email: str = "") -> bytes:
    biz = resolve_business(SMW_BUSINESS, branding)
    st = make_styles()

    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=LETTER,
        leftMargin=0.6 * inch,
        rightMargin=0.6 * inch,
        topMargin=0.55 * inch,
        bottomMargin=0.55 * inch,
        title=f"Estimate {est.get('estimate_no', '')}",
        author=biz["name"],
    )

    story: List[Any] = []
    logo = brand_logo(branding=branding, height_inches=0.75)
    left_cell = brand_header_left(logo, biz["name"], st["normal"])
    story.append(header_band(left_cell, _header_lines(est, st)))
    story.append(Spacer(1, 14))
    story.append(hairline())
    story.append(Spacer(1, 12))

    story.append(_party_table(est, biz, hst_number, st))
    story.append(Spacer(1, 14))
    story.append(_job_table(est, st))
    story.append(Spacer(1, 14))

    story.append(_items_table(est, st))
    story.append(Spacer(1, 12))
    story.append(_totals_table(est, st))
    story.append(Spacer(1, 16))

    story.extend(_acceptance_page(est, biz, etransfer_email, st))

    doc.build(story)
    return buf.getvalue()
