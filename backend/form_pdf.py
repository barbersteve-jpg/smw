"""PDF renderer for completed fleet washing forms / job checklists.

Returns raw bytes with a clean SMW-branded layout. Mirrors the styling of
`quote_pdf.py` so all outgoing PDFs feel consistent.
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
    KeepTogether,
)

from pdf_assets import smw_logo

NAVY = colors.HexColor("#0A192F")
ORANGE = colors.HexColor("#FF7139")
MUTED = colors.HexColor("#6B7280")
LIGHT = colors.HexColor("#E5E7EB")
INK = colors.HexColor("#111827")


def _fmt_date(value: str) -> str:
    if not value:
        return "—"
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00")).strftime("%b %d, %Y")
    except Exception:
        return value[:10]


def _section_kept(*flowables):
    """Best-effort keep-together for a section so it doesn't break awkwardly."""
    return KeepTogether(list(flowables))


def _toggle_grid_row(label: str, val: Any, value_st, pill_st, sub_st) -> Table:
    """A 'toggle grid' field rendered as rows of navy pill chips."""
    selected = val if isinstance(val, list) else []
    if selected:
        chips = []
        for opt in selected:
            chips.append(Table(
                [[Paragraph(str(opt), pill_st)]],
                colWidths=[max(0.6, 0.10 + 0.08 * len(str(opt))) * inch],
                style=TableStyle([
                    ("BACKGROUND", (0, 0), (-1, -1), NAVY),
                    ("ROUNDEDCORNERS", [5, 5, 5, 5]),
                    ("LEFTPADDING", (0, 0), (-1, -1), 6),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 6),
                    ("TOPPADDING", (0, 0), (-1, -1), 3),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
                ]),
            ))
        PER_ROW = 10
        rows = [chips[i:i + PER_ROW] for i in range(0, len(chips), PER_ROW)]
        max_len = max(len(r) for r in rows)
        for r in rows:
            while len(r) < max_len:
                r.append("")
        grid = Table(rows, colWidths=[0.65 * inch] * max_len, hAlign="LEFT")
        grid.setStyle(TableStyle([
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("LEFTPADDING", (0, 0), (-1, -1), 0),
            ("RIGHTPADDING", (0, 0), (-1, -1), 4),
            ("TOPPADDING", (0, 0), (-1, -1), 2),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 2),
        ]))
        chip_row = grid
    else:
        chip_row = Paragraph("<i>None selected</i>", sub_st)
    row_t = Table(
        [[Paragraph(f"<b>{label}</b>", value_st)], [chip_row]],
        colWidths=[7.2 * inch],
    )
    row_t.setStyle(TableStyle([
        ("BOTTOMPADDING", (0, 0), (-1, 0), 4),
        ("BOTTOMPADDING", (0, 1), (-1, 1), 10),
    ]))
    return row_t


def _plain_field_row(label: str, ftype: str, val: Any, value_st, notes_st) -> Table:
    """A simple label/value field row (checkbox, date, textarea, text)."""
    if ftype == "checkbox":
        shown = "✓ Yes" if val else "—"
    elif ftype == "date":
        shown = _fmt_date(str(val) if val else "")
    elif ftype == "textarea":
        shown = str(val or "—").replace("\n", "<br/>")
    else:
        shown = str(val or "—")
    row_t = Table(
        [[Paragraph(f"<b>{label}</b>", value_st), Paragraph(shown, notes_st)]],
        colWidths=[2.0 * inch, 5.2 * inch],
    )
    row_t.setStyle(TableStyle([
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("TOPPADDING", (0, 0), (-1, -1), 3),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
        ("LINEBELOW", (0, 0), (-1, -1), 0.25, LIGHT),
    ]))
    return row_t


def build_form_submission_pdf(
    *,
    customer_name: str,
    form_title: str,
    submission_id: str,
    tech_name: str,
    tech_email: str,
    submitted_at: str,
    sections: List[Dict[str, Any]],
    data: Dict[str, Any],
    business_name: str = "Simcoe Mobile Wash",
    business_phone: str = "705-431-6653",
    business_email: str = "forms@simcoemobilewash.com",
) -> bytes:
    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=LETTER,
        leftMargin=0.6 * inch,
        rightMargin=0.6 * inch,
        topMargin=0.55 * inch,
        bottomMargin=0.55 * inch,
        title=f"{form_title or 'Form'} — {customer_name}",
        author=business_name,
    )

    styles = getSampleStyleSheet()
    brand = ParagraphStyle("brand", parent=styles["Normal"], textColor=ORANGE, fontSize=11, leading=14, fontName="Helvetica-Bold")
    h_title = ParagraphStyle("h_title", parent=styles["Normal"], textColor=NAVY, fontSize=24, leading=28, alignment=2, fontName="Helvetica-Bold")
    section_h = ParagraphStyle("section_h", parent=styles["Normal"], textColor=NAVY, fontSize=13, leading=16, fontName="Helvetica-Bold", spaceBefore=10, spaceAfter=4)
    label_st = ParagraphStyle("label_st", parent=styles["Normal"], textColor=MUTED, fontSize=8, leading=10, fontName="Helvetica-Bold")
    value_st = ParagraphStyle("value_st", parent=styles["Normal"], textColor=INK, fontSize=10, leading=13)
    pill_st = ParagraphStyle("pill_st", parent=styles["Normal"], textColor=colors.white, fontSize=9, leading=11, fontName="Helvetica-Bold", alignment=1)
    notes_st = ParagraphStyle("notes_st", parent=styles["Normal"], textColor=INK, fontSize=10, leading=14)
    sub_st = ParagraphStyle("sub", parent=styles["Normal"], textColor=MUTED, fontSize=10, leading=13)

    story = []

    # Header
    logo = smw_logo(height_inches=0.75)
    brand_para = Paragraph(f"<b>{business_name.upper()}</b>", brand)
    left_cell = Table([[logo, brand_para]], colWidths=[0.75 * inch, 2.85 * inch], style=TableStyle([
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("LEFTPADDING", (0, 0), (-1, -1), 0),
        ("RIGHTPADDING", (0, 0), (0, 0), 8),
    ])) if logo is not None else brand_para
    header = Table([[
        left_cell,
        Paragraph(form_title or "Form Submission", h_title),
    ]], colWidths=[3.6 * inch, 3.6 * inch])
    header.setStyle(TableStyle([
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
    ]))
    story.append(header)
    story.append(Spacer(1, 4))
    story.append(Paragraph(f"Submission {submission_id[:8].upper()} &nbsp;·&nbsp; {customer_name}", sub_st))
    story.append(Spacer(1, 14))

    # Meta block
    submitted_str = _fmt_date(submitted_at)
    try:
        if submitted_at:
            submitted_str = datetime.fromisoformat(submitted_at.replace("Z", "+00:00")).strftime("%b %d, %Y · %H:%M")
    except Exception:
        pass
    meta = [
        [
            Paragraph("CUSTOMER", label_st),
            Paragraph("TECHNICIAN", label_st),
            Paragraph("SUBMITTED", label_st),
        ],
        [
            Paragraph(f"<b>{customer_name}</b>", value_st),
            Paragraph(f"{tech_name or '—'}<br/>{tech_email or ''}", value_st),
            Paragraph(submitted_str, value_st),
        ],
    ]
    meta_t = Table(meta, colWidths=[2.4 * inch, 2.4 * inch, 2.4 * inch])
    meta_t.setStyle(TableStyle([
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("BOTTOMPADDING", (0, 0), (-1, 0), 2),
        ("TOPPADDING", (0, 1), (-1, 1), 4),
        ("LINEBELOW", (0, 0), (-1, 0), 0.5, LIGHT),
    ]))
    story.append(meta_t)
    story.append(Spacer(1, 12))

    # Sections
    for sec in sections or []:
        # Filter out empty "option" fields so the report shows ONLY what was checked:
        #   - checkbox fields where nothing was ticked
        #   - toggle_grid fields with no selected options
        # Other field types (text, textarea, date) still render even when blank
        # so the report preserves the shape of the form.
        rendered_fields = []
        for fld in sec.get("fields", []) or []:
            val = data.get(fld.get("id"))
            ftype = fld.get("type")
            if ftype == "checkbox" and not val:
                continue
            if ftype == "toggle_grid" and not (isinstance(val, list) and val):
                continue
            rendered_fields.append((fld, val, ftype))

        if not rendered_fields:
            # Every field in this section was an unticked option → skip the header too
            continue

        section_flows = [Paragraph(sec.get("title", ""), section_h)]
        for fld, val, ftype in rendered_fields:
            label = fld.get("label", "")
            if ftype == "toggle_grid":
                section_flows.append(_toggle_grid_row(label, val, value_st, pill_st, sub_st))
            else:
                section_flows.append(_plain_field_row(label, ftype, val, value_st, notes_st))
        story.append(_section_kept(*section_flows))
        story.append(Spacer(1, 6))

    story.append(Spacer(1, 16))
    story.append(Paragraph(
        f"{business_name} &nbsp;·&nbsp; {business_phone} &nbsp;·&nbsp; {business_email}",
        sub_st,
    ))

    doc.build(story)
    return buf.getvalue()
