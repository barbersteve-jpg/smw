"""Work-order PDF — printable job sheet for techs and customer signature.

Sits beside invoice_pdf.py and estimate_pdf.py so all three outbound documents
share the same Markate-style look & feel. WO# is the focal identifier (large,
top-right) since that's the number this whole feature was built around.
"""
from __future__ import annotations

import io
from datetime import datetime
from typing import Any, Dict, List, Optional

from reportlab.lib import colors
from reportlab.lib.pagesizes import LETTER
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import inch
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle

from pdf_assets import smw_logo, brand_logo

NAVY = colors.HexColor("#0A192F")
ORANGE = colors.HexColor("#FF7139")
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


def _fmt_dt(value: Optional[str]) -> str:
    if not value:
        return "—"
    try:
        # Render Work Order PDFs in America/Toronto — same tz customers see
        # in the SMS confirmation so nothing conflicts across surfaces.
        from core.timefmt import to_local
        dt = to_local(value)
        if dt is None:
            return str(value)
        return dt.strftime("%a %b %d, %Y · %I:%M %p").replace(" 0", " ")
    except Exception:
        return str(value)


def _money(v) -> str:
    return f"${float(v or 0):,.2f}"


def build_work_order_pdf(
    job: Dict[str, Any],
    staff: Optional[List[Dict[str, Any]]] = None,
    branding: Optional[Dict[str, Any]] = None,
) -> bytes:
    """Render a printable work-order sheet for `job`. `staff` is the resolved
    list of assigned staff dicts (id, name, phone) — looked up by the caller.
    `branding` overrides the SMW defaults for multi-tenant deployments."""
    SMW_LOCAL = {**SMW, **(branding or {})}
    if branding:
        for k in ("name", "address_l1", "address_l2", "email", "phone"):
            SMW_LOCAL[k] = (SMW_LOCAL.get(k) or "").strip()
    SMW_LOCAL["name"] = SMW_LOCAL.get("name") or SMW["name"]

    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf, pagesize=LETTER,
        leftMargin=0.6 * inch, rightMargin=0.6 * inch,
        topMargin=0.55 * inch, bottomMargin=0.55 * inch,
        title=f"Work Order {job.get('work_order_no', '')}",
        author=SMW_LOCAL["name"],
    )
    styles = getSampleStyleSheet()
    sub = ParagraphStyle("sub", parent=styles["Normal"], textColor=MUTED, fontSize=9, leading=11)
    body = ParagraphStyle("body", parent=styles["Normal"], textColor=INK, fontSize=10, leading=13)
    label = ParagraphStyle("label", parent=styles["Normal"], textColor=MUTED, fontSize=8, leading=10, fontName="Helvetica-Bold")
    value = ParagraphStyle("value", parent=styles["Normal"], textColor=INK, fontSize=10, leading=13)

    story: List = []

    # ---- Header (logo + brand on left, WO# big on right) ----
    logo = brand_logo(branding=branding, height_inches=0.75)
    brand_para = Paragraph(
        f"<b>{SMW_LOCAL['name'].upper()}</b>",
        ParagraphStyle("hl", parent=styles["Normal"], textColor=ORANGE, fontSize=12, leading=15, fontName="Helvetica-Bold"),
    )
    left_cell = Table([[logo, brand_para]], colWidths=[0.75 * inch, 2.85 * inch], style=TableStyle([
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("LEFTPADDING", (0, 0), (-1, -1), 0),
        ("RIGHTPADDING", (0, 0), (0, 0), 8),
    ])) if logo is not None else brand_para

    right_lines = [
        Paragraph("WORK ORDER", ParagraphStyle("er1", parent=styles["Normal"], textColor=NAVY, fontSize=22, leading=26, alignment=2, fontName="Helvetica-Bold")),
        Paragraph(f"# {job.get('work_order_no', '—')}", ParagraphStyle("er2", parent=styles["Normal"], textColor=ORANGE, fontSize=14, leading=16, alignment=2, fontName="Helvetica-Bold")),
        Paragraph(f"Scheduled: <b>{_fmt_dt(job.get('scheduled_at'))}</b>", ParagraphStyle("er3", parent=styles["Normal"], textColor=INK, fontSize=10, leading=12, alignment=2)),
    ]
    if job.get("estimate_no"):
        right_lines.append(Paragraph(
            f"Estimate: <b>{job.get('estimate_no')}</b>",
            ParagraphStyle("er4", parent=styles["Normal"], textColor=MUTED, fontSize=8, leading=10, alignment=2),
        ))

    header_rows = [[left_cell, right_lines[0]]]
    for ln in right_lines[1:]:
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

    # ---- Customer + Site block ----
    customer_block = [
        Paragraph("CUSTOMER", label),
        Paragraph(f"<b>{job.get('customer_name', '—')}</b>", value),
    ]
    if job.get("customer_phone"):
        customer_block.append(Paragraph(job["customer_phone"], sub))
    if job.get("customer_email"):
        customer_block.append(Paragraph(job["customer_email"], sub))

    site_block = [Paragraph("SITE / ADDRESS", label)]
    addr = (job.get("address") or "").strip() or "—"
    site_block.append(Paragraph(addr, value))
    if job.get("place_id") or job.get("notes_for_tech"):
        notes_t = (job.get("notes_for_tech") or "").strip()
        if notes_t:
            site_block.append(Paragraph(f"<i>{notes_t}</i>", sub))

    block = Table([[customer_block, site_block]], colWidths=[3.6 * inch, 3.6 * inch])
    block.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP")]))
    story.append(block)
    story.append(Spacer(1, 16))

    # ---- Job title + description ----
    story.append(Paragraph("JOB", label))
    story.append(Paragraph(f"<b>{job.get('title', '—')}</b>", value))
    if (job.get("description") or "").strip():
        story.append(Spacer(1, 4))
        story.append(Paragraph(job["description"], body))
    story.append(Spacer(1, 14))

    # ---- Assigned staff ----
    if staff:
        story.append(Paragraph("ASSIGNED STAFF", label))
        for s in staff:
            line = f"<b>{s.get('name', '—')}</b>"
            extras = []
            if s.get("phone"):
                extras.append(s["phone"])
            if s.get("role"):
                extras.append(s["role"])
            if extras:
                line += f" — {' · '.join(extras)}"
            story.append(Paragraph(line, value))
        story.append(Spacer(1, 14))

    # ---- Line items (services to perform) ----
    line_items = job.get("line_items") or []
    if line_items:
        story.append(Paragraph("SERVICES / LINE ITEMS", label))
        data = [["Description", "Qty", "Price", "Line total"]]
        for li in line_items:
            # Support both invoice-shape (`name`) and legacy quote-shape (`label`).
            desc_main = li.get("name") or li.get("label") or ""
            desc_sub = li.get("description") or ""
            if not desc_sub:
                # Fallback: synthesize a "1,850 sqft" hint from unit/qty if present.
                _unit = li.get("unit") or "none"
                _q = li.get("qty") or 0
                try:
                    _q_i = int(float(_q))
                except (TypeError, ValueError):
                    _q_i = 0
                if _unit != "none" and _q_i > 0:
                    _unit_lbl = "sqft" if _unit == "sqft" else ("linear ft" if _unit == "linear_ft" else _unit)
                    desc_sub = f"{_q_i:,} {_unit_lbl}"
            desc_html = desc_main + (f"<br/><font color='#6B7280' size='8'>{desc_sub}</font>" if desc_sub else "")
            # Compute a sensible line total. If explicit `line_total` was set, honor
            # it (may be negative for a discount row). Otherwise fall back to
            # qty × price ONLY when qty looks like a countable unit (not a raw
            # sqft measurement) — quote-flow items have `qty=1` after normalization
            # so this stays correct for both shapes.
            try:
                _p = float(li.get("price") or 0)
                _q = float(li.get("qty") or 1)
            except (TypeError, ValueError):
                _p, _q = 0.0, 1.0
            explicit = li.get("line_total")
            line_total_val = float(explicit) if explicit is not None else round(_q * _p, 2)
            data.append([
                Paragraph(desc_html, body),
                str(int(_q)) if _q == int(_q) else f"{_q:g}",
                _money(_p),
                _money(line_total_val),
            ])
        # ---- Totals block: Subtotal + Discount + Tax + Total when available ----
        _subtotal = float(job.get("subtotal") or 0)
        _tax = float(job.get("tax") or 0)
        _disc = float(job.get("discount") or 0)
        _price = float(job.get("price") or 0)
        if _subtotal or _tax:
            if _subtotal:
                data.append(["", "", Paragraph("Subtotal", value), Paragraph(_money(_subtotal), value)])
            if _disc > 0:
                _dlbl = job.get("discount_label") or "Discount"
                data.append(["", "", Paragraph(f"<font color='#FF7139'>{_dlbl}</font>", value), Paragraph(f"<font color='#FF7139'>− {_money(_disc)}</font>", value)])
            if _tax:
                data.append(["", "", Paragraph("HST", value), Paragraph(_money(_tax), value)])
            data.append(["", "", Paragraph("<b>Total</b>", value), Paragraph(f"<b>{_money(_price or (_subtotal + _tax))}</b>", value)])
        elif _price:
            data.append(["", "", Paragraph("<b>Total</b>", value), Paragraph(f"<b>{_money(_price)}</b>", value)])
        tbl = Table(data, colWidths=[3.8 * inch, 0.7 * inch, 1.1 * inch, 1.4 * inch])
        tbl.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), NAVY),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
            ("FONTSIZE", (0, 0), (-1, 0), 9),
            ("ALIGN", (1, 1), (-1, -1), "RIGHT"),
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
            ("TOPPADDING", (0, 0), (-1, -1), 6),
            ("LINEBELOW", (0, 0), (-1, -2), 0.3, LIGHT),
        ]))
        story.append(tbl)
        story.append(Spacer(1, 14))

    # ---- Sign-off block ----
    story.append(Spacer(1, 16))
    story.append(Paragraph("ON-SITE COMPLETION", label))
    story.append(Spacer(1, 4))
    sign_tbl = Table(
        [
            ["Time on site:", "____________________", "Time off site:", "____________________"],
            ["", "", "", ""],
            ["Customer signature:", "____________________________________________________________________________", "", ""],
            ["Print name:", "________________________________________", "Date:", "____________________"],
        ],
        colWidths=[1.1 * inch, 2.6 * inch, 1.0 * inch, 2.5 * inch],
    )
    sign_tbl.setStyle(TableStyle([
        ("FONTNAME", (0, 0), (-1, -1), "Helvetica"),
        ("FONTSIZE", (0, 0), (-1, -1), 9),
        ("TEXTCOLOR", (0, 0), (-1, -1), INK),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 10),
        ("SPAN", (1, 2), (3, 2)),
    ]))
    story.append(sign_tbl)

    # ---- Footer ----
    story.append(Spacer(1, 22))
    footer_parts = [SMW_LOCAL.get("name") or "", SMW_LOCAL.get("address_l1") or "", SMW_LOCAL.get("phone") or ""]
    footer_text = " · ".join(p for p in footer_parts if p)
    story.append(Paragraph(
        f"<font color='#9CA3AF' size='8'>{footer_text}</font>",
        sub,
    ))

    doc.build(story)
    return buf.getvalue()
