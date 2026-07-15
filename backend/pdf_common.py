"""Shared building blocks for the branded ReportLab documents (estimate/invoice)."""
from __future__ import annotations

from typing import Any, Dict, List, Optional

from reportlab.lib import colors
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import inch
from reportlab.platypus import Paragraph, Table, TableStyle

NAVY = colors.HexColor("#0A192F")
ORANGE = colors.HexColor("#FF7139")
GREEN = colors.HexColor("#16A34A")
MUTED = colors.HexColor("#6B7280")
LIGHT = colors.HexColor("#E5E7EB")
INK = colors.HexColor("#111827")

BRAND_FIELDS = ("name", "address_l1", "address_l2", "email", "phone")


def resolve_business(defaults: Dict[str, str], branding: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    """Merge tenant branding over the SMW defaults.

    When branding is supplied it is authoritative — unset fields stay blank so
    SMW contact info never leaks onto another tenant's documents."""
    biz = {**defaults, **(branding or {})}
    if branding:
        for k in BRAND_FIELDS:
            biz[k] = (biz.get(k) or "").strip()
        biz["name"] = biz["name"] or defaults["name"]
    else:
        for k in BRAND_FIELDS:
            biz[k] = biz.get(k) or defaults[k]
    return biz


def make_styles() -> Dict[str, ParagraphStyle]:
    styles = getSampleStyleSheet()
    return {
        "normal": styles["Normal"],
        "sub": ParagraphStyle("sub", parent=styles["Normal"], textColor=MUTED, fontSize=9, leading=11),
        "body": ParagraphStyle("body", parent=styles["Normal"], textColor=INK, fontSize=10, leading=13),
        "label": ParagraphStyle("label", parent=styles["Normal"], textColor=MUTED, fontSize=8, leading=10, fontName="Helvetica-Bold"),
        "value": ParagraphStyle("value", parent=styles["Normal"], textColor=INK, fontSize=10, leading=13),
        "grand_label": ParagraphStyle("grand_label", parent=styles["Normal"], textColor=NAVY, fontSize=12, leading=16, fontName="Helvetica-Bold", alignment=2),
    }


def brand_header_left(logo, business_name: str, normal_style) -> Any:
    brand_para = Paragraph(
        f"<b>{business_name.upper()}</b>",
        ParagraphStyle("hl", parent=normal_style, textColor=ORANGE, fontSize=12, leading=15, fontName="Helvetica-Bold"),
    )
    if logo is None:
        return brand_para
    return Table([[logo, brand_para]], colWidths=[0.75 * inch, 2.85 * inch], style=TableStyle([
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("LEFTPADDING", (0, 0), (-1, -1), 0),
        ("RIGHTPADDING", (0, 0), (0, 0), 8),
    ]))


def header_band(left_cell, right_lines: List[Any]) -> Table:
    rows = [[left_cell, right_lines[0]]]
    for ln in right_lines[1:]:
        rows.append(["", ln])
    header = Table(rows, colWidths=[3.6 * inch, 3.6 * inch])
    header.setStyle(TableStyle([
        ("SPAN", (0, 0), (0, len(rows) - 1)),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
    ]))
    return header


def hairline() -> Table:
    return Table([[None]], colWidths=[7.2 * inch], rowHeights=[1],
                 style=TableStyle([("LINEBELOW", (0, 0), (-1, -1), 0.5, LIGHT)]))


def from_block(biz: Dict[str, Any], hst_number: str, st: Dict[str, ParagraphStyle]) -> List[Any]:
    block = [Paragraph("FROM", st["label"]), Paragraph(f"<b>{biz['name']}</b>", st["value"])]
    if hst_number:
        block.append(Paragraph(f"GST/HST: {hst_number}", st["sub"]))
    block.extend([
        Paragraph(line, st["sub"])
        for line in (biz.get("address_l1") or "", biz.get("address_l2") or "",
                     biz.get("email") or "", biz.get("phone") or "")
        if line
    ])
    return block


def payment_methods_text(etransfer_email: str) -> str:
    et = (etransfer_email or "").strip()
    if et:
        return f"Credit card · Debit · Interac e-Transfer to <b>{et}</b> · Cash on completion."
    return "Credit card · Debit · e-Transfer · Cash on completion."


def footer_paragraph(biz: Dict[str, Any], sub_style: ParagraphStyle) -> Paragraph:
    footer_text = " · ".join(p for p in [biz.get("name") or "", biz.get("phone") or "", biz.get("email") or ""] if p)
    return Paragraph(f"<font color='#9CA3AF'>{footer_text}</font>", ParagraphStyle("ft", parent=sub_style, alignment=1))
