"""Shared PDF helpers — namely, the SMW logo flowable used across all outbound PDFs."""
from __future__ import annotations

import os
from typing import Optional

from reportlab.lib.units import inch
from reportlab.platypus import Image


LOGO_PATH = os.path.join(os.path.dirname(__file__), "static", "smw-logo.png")


def smw_logo(height_inches: float = 0.55) -> Optional[Image]:
    """Return a ReportLab Image of the SMW logo at the requested height (aspect-preserved).

    Falls back to ``None`` if the asset is missing so callers can degrade gracefully.
    """
    if not os.path.exists(LOGO_PATH):
        return None
    # native 727 x 836 → ratio 0.870
    h = height_inches * inch
    w = h * (727.0 / 836.0)
    return Image(LOGO_PATH, width=w, height=h)
