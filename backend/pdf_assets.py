"""Shared PDF helpers — tenant-aware logo flowable used across all outbound PDFs."""
from __future__ import annotations

import io
import logging
import os
from functools import lru_cache
from typing import Any, Dict, Optional

import httpx

from reportlab.lib.units import inch
from reportlab.platypus import Image


LOGO_PATH = os.path.join(os.path.dirname(__file__), "static", "smw-logo.png")


@lru_cache(maxsize=32)
def _fetch_remote_logo_bytes(url: str) -> Optional[bytes]:
    """Download a tenant logo from `url` once and cache the bytes in-process."""
    if not url or not url.lower().startswith(("http://", "https://")):
        return None
    try:
        with httpx.Client(timeout=5.0, follow_redirects=True) as cx:
            r = cx.get(url)
            r.raise_for_status()
            ct = (r.headers.get("content-type") or "").lower()
            if not (ct.startswith("image/") or url.lower().split("?")[0].endswith((".png", ".jpg", ".jpeg", ".webp"))):
                return None
            return r.content
    except Exception as e:
        logging.warning(f"brand_logo fetch failed for {url}: {e}")
        return None


def _image_from_bytes(data: bytes, height_inches: float) -> Optional[Image]:
    """Build a ReportLab Image from `data`, scaling to `height_inches` while
    preserving aspect ratio."""
    try:
        # Probe size via PIL to get aspect ratio; ReportLab also needs width
        from PIL import Image as PILImage
        with PILImage.open(io.BytesIO(data)) as im:
            w, h = im.size
        if not (w and h):
            return None
        h_pts = height_inches * inch
        w_pts = h_pts * (float(w) / float(h))
        return Image(io.BytesIO(data), width=w_pts, height=h_pts)
    except Exception as e:
        logging.warning(f"brand_logo decode failed: {e}")
        return None


def smw_logo(height_inches: float = 0.55) -> Optional[Image]:
    """Return a ReportLab Image of the SMW logo at the requested height (aspect-preserved).
    Falls back to ``None`` if the asset is missing so callers can degrade gracefully."""
    if not os.path.exists(LOGO_PATH):
        return None
    # native 727 x 836 → ratio 0.870
    h = height_inches * inch
    w = h * (727.0 / 836.0)
    return Image(LOGO_PATH, width=w, height=h)


def brand_logo(branding: Optional[Dict[str, Any]] = None, height_inches: float = 0.75) -> Optional[Image]:
    """Tenant-aware logo flowable. Prefers ``branding['logo_url']`` (e.g. Scoop It),
    then falls back to the bundled SMW PNG. Returns ``None`` only if both fail."""
    url = ((branding or {}).get("logo_url") or "").strip()
    if url:
        data = _fetch_remote_logo_bytes(url)
        if data:
            img = _image_from_bytes(data, height_inches)
            if img is not None:
                return img
    # Fallback: bundled SMW logo (works for default tenant + any tenant with no logo_url)
    return smw_logo(height_inches=height_inches)
