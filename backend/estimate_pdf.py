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
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import inch
from reportlab.platypus import (
    SimpleDocTemplate,
    Paragraph,
    Spacer,
    Table,
    TableStyle,
    PageBreak,
)

from pdf_assets import smw_logo, brand_logo

NAVY = colors.HexColor("#0A192F")
ORANGE = colors.HexColor("#FF7139")
MUTED = colors.HexColor("#6B7280")
LIGHT = colors.HexColor("#E5E7EB")
INK = colors.HexColor("#111827")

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


def build_estimate_pdf(est: Dict[str, Any], hst_number: str = "",
                       branding: Optional[Dict[str, Any]] = None, etransfer_email: str = "") -> bytes:
    SMW_BUSINESS_LOCAL = {**SMW_BUSINESS, **(branding or {})}
    # Tenant branding is authoritative: if the caller provided `branding`, fall
    # back to '' (not SMW constants) for unset fields. Only when NO branding is
    # supplied (legacy path) do we use the SMW defaults. This prevents SMW
    # phone/email leaking onto Scoop It / other-tenant PDFs.
    if branding:
        for k in ("name", "address_l1", "address_l2", "email", "phone"):
            SMW_BUSINESS_LOCAL[k] = (SMW_BUSINESS_LOCAL.get(k) or "").strip()
        SMW_BUSINESS_LOCAL["name"] = SMW_BUSINESS_LOCAL["name"] or SMW_BUSINESS["name"]
    else:
        SMW_BUSINESS_LOCAL["name"] = SMW_BUSINESS_LOCAL.get("name") or SMW_BUSINESS["name"]
        SMW_BUSINESS_LOCAL["address_l1"] = SMW_BUSINESS_LOCAL.get("address_l1") or SMW_BUSINESS["address_l1"]
        SMW_BUSINESS_LOCAL["address_l2"] = SMW_BUSINESS_LOCAL.get("address_l2") or SMW_BUSINESS["address_l2"]
        SMW_BUSINESS_LOCAL["email"] = SMW_BUSINESS_LOCAL.get("email") or SMW_BUSINESS["email"]
        SMW_BUSINESS_LOCAL["phone"] = SMW_BUSINESS_LOCAL.get("phone") or SMW_BUSINESS["phone"]
    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=LETTER,
        leftMargin=0.6 * inch,
        rightMargin=0.6 * inch,
        topMargin=0.55 * inch,
        bottomMargin=0.55 * inch,
        title=f"Estimate {est.get('estimate_no', '')}",
        author=SMW_BUSINESS_LOCAL["name"],
    )

    styles = getSampleStyleSheet()
    sub = ParagraphStyle("sub", parent=styles["Normal"], textColor=MUTED, fontSize=9, leading=11)
    body = ParagraphStyle("body", parent=styles["Normal"], textColor=INK, fontSize=10, leading=13)
    label = ParagraphStyle("label", parent=styles["Normal"], textColor=MUTED, fontSize=8, leading=10, fontName="Helvetica-Bold")
    value = ParagraphStyle("value", parent=styles["Normal"], textColor=INK, fontSize=10, leading=13)
    big_total = ParagraphStyle("big_total", parent=styles["Normal"], textColor=ORANGE, fontSize=16, leading=20, fontName="Helvetica-Bold", alignment=2)
    grand_label = ParagraphStyle("grand_label", parent=styles["Normal"], textColor=NAVY, fontSize=12, leading=16, fontName="Helvetica-Bold", alignment=2)

    story = []

    # ---- Header band ----
    logo = brand_logo(branding=branding, height_inches=0.75)
    brand_para = Paragraph(f"<b>{SMW_BUSINESS_LOCAL['name'].upper()}</b>", ParagraphStyle("hl", parent=styles["Normal"], textColor=ORANGE, fontSize=12, leading=15, fontName="Helvetica-Bold"))
    if logo is not None:
        header_left = Table([[logo, brand_para]], colWidths=[0.75 * inch, 2.85 * inch], style=TableStyle([
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("LEFTPADDING", (0, 0), (-1, -1), 0),
            ("RIGHTPADDING", (0, 0), (0, 0), 8),
        ]))
    else:
        header_left = brand_para
    header_right_lines = [
        Paragraph("ESTIMATE", ParagraphStyle("er1", parent=styles["Normal"], textColor=NAVY, fontSize=22, leading=26, alignment=2, fontName="Helvetica-Bold")),
        Paragraph(f"# {est.get('estimate_no','')}", ParagraphStyle("er2", parent=styles["Normal"], textColor=INK, fontSize=10, leading=12, alignment=2)),
        Paragraph(f"Estimate Date: <b>{_fmt_date(est.get('estimate_date'))}</b>", ParagraphStyle("er3", parent=styles["Normal"], textColor=INK, fontSize=10, leading=12, alignment=2)),
        Paragraph(f"Expiry Date: <b>{_fmt_date(est.get('expiry_date'))}</b>", ParagraphStyle("er4", parent=styles["Normal"], textColor=INK, fontSize=10, leading=12, alignment=2)),
    ]
    if est.get("ref_work_order_no"):
        header_right_lines.append(
            Paragraph(
                f"Work order: <b>{est.get('ref_work_order_no')}</b>",
                ParagraphStyle("er5", parent=styles["Normal"], textColor=MUTED, fontSize=8, leading=10, alignment=2),
            )
        )
    header_rows = [[header_left, header_right_lines[0]]]
    for ln in header_right_lines[1:]:
        header_rows.append(["", ln])
    header = Table(header_rows, colWidths=[3.6 * inch, 3.6 * inch])
    header.setStyle(TableStyle([
        ("SPAN", (0, 0), (0, len(header_rows) - 1)),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
    ]))
    story.append(header)
    story.append(Spacer(1, 14))
    story.append(Table([[None]], colWidths=[7.2 * inch], rowHeights=[1], style=TableStyle([("LINEBELOW", (0, 0), (-1, -1), 0.5, LIGHT)])))
    story.append(Spacer(1, 12))

    # ---- FROM / TO blocks ----
    cust = est.get("customer_snapshot") or {}
    cust_addr = cust.get("billing_address") or {}
    from_block = [
        Paragraph("FROM", label),
        Paragraph(f"<b>{SMW_BUSINESS_LOCAL['name']}</b>", value),
    ]
    if hst_number:
        from_block.append(Paragraph(f"GST/HST: {hst_number}", sub))
    from_block.extend([
        Paragraph(line, sub)
        for line in (
            SMW_BUSINESS_LOCAL.get("address_l1") or "",
            SMW_BUSINESS_LOCAL.get("address_l2") or "",
            SMW_BUSINESS_LOCAL.get("email") or "",
            SMW_BUSINESS_LOCAL.get("phone") or "",
        ) if line
    ])
    to_lines = [
        Paragraph("TO", label),
        Paragraph(f"<b>{cust.get('name') or est.get('customer_name') or '—'}</b>", value),
    ]
    for ln in _addr_lines(cust_addr):
        to_lines.append(Paragraph(ln, sub))
    if cust.get("email"):
        to_lines.append(Paragraph(cust["email"], sub))
    if cust.get("phone"):
        to_lines.append(Paragraph(cust["phone"], sub))

    party_table = Table([[from_block, to_lines]], colWidths=[3.6 * inch, 3.6 * inch])
    party_table.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP")]))
    story.append(party_table)
    story.append(Spacer(1, 14))

    # ---- JOB / JOB LOCATION ----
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
    story.append(job_table)
    story.append(Spacer(1, 14))

    # ---- Line items table ----
    rows = [[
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
    story.append(items_t)
    story.append(Spacer(1, 12))

    # ---- Totals ----
    totals_rows = [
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
        Paragraph("Grand Total ($)", grand_label),
        Paragraph(_money(est.get("grand_total")), big_total),
    ])
    totals_t = Table(totals_rows, colWidths=[5.2 * inch, 2.0 * inch], hAlign="RIGHT")
    totals_t.setStyle(TableStyle([
        ("LINEABOVE", (0, -1), (-1, -1), 1.2, NAVY),
        ("TOPPADDING", (0, -1), (-1, -1), 8),
        ("BOTTOMPADDING", (0, 0), (-1, -2), 4),
        ("TOPPADDING", (0, 0), (-1, -2), 4),
    ]))
    story.append(totals_t)
    story.append(Spacer(1, 16))

    # ---- Page 2: payment + acceptance ----
    story.append(PageBreak())
    story.append(Paragraph("Accepted Payment Methods", ParagraphStyle("pm", parent=value, fontSize=12, fontName="Helvetica-Bold", textColor=NAVY)))
    story.append(Spacer(1, 4))
    et = (etransfer_email or "").strip()
    pay_methods_text = (
        f"Credit card · Debit · Interac e-Transfer to <b>{et}</b> · Cash on completion."
        if et else "Credit card · Debit · e-Transfer · Cash on completion."
    )
    story.append(Paragraph(pay_methods_text, body))
    story.append(Spacer(1, 16))
    if est.get("notes"):
        story.append(Paragraph("Message", ParagraphStyle("nh", parent=value, fontSize=12, fontName="Helvetica-Bold", textColor=NAVY)))
        story.append(Paragraph(est["notes"].replace("\n", "<br/>"), body))
        story.append(Spacer(1, 16))
    story.append(Paragraph("Acceptance & Authorization", ParagraphStyle("ah", parent=value, fontSize=12, fontName="Helvetica-Bold", textColor=NAVY)))
    story.append(Paragraph(
        "I have read and agree to the terms of service agreement and I authorize the work to be performed.",
        body,
    ))
    story.append(Spacer(1, 28))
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
    story.append(sig_table)
    story.append(Spacer(1, 24))
    footer_parts = [SMW_BUSINESS_LOCAL.get("name") or "", SMW_BUSINESS_LOCAL.get("phone") or "", SMW_BUSINESS_LOCAL.get("email") or ""]
    footer_text = " · ".join(p for p in footer_parts if p)
    story.append(Paragraph(
        f"<font color='#9CA3AF'>{footer_text}</font>",
        ParagraphStyle("ft", parent=sub, alignment=1),
    ))

    doc.build(story)
    return buf.getvalue()
