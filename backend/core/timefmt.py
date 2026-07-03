"""Timezone-aware formatting helpers for customer-facing timestamps.

The app stores every `scheduled_at` / `created_at` in UTC ISO-8601. When we
render for the customer we MUST convert to the business's local timezone
(America/Toronto = EDT summer / EST winter). Without this conversion the
customer sees UTC times — a 4- or 5-hour offset.

Usage:
    from core.timefmt import fmt_local, LOCAL_TZ
    when = fmt_local(job["scheduled_at"], "%a %b %d, %Y at %-I:%M %p")

Keep the format strings here co-located with any customer-facing template so
we can audit them in one place.
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Optional
from zoneinfo import ZoneInfo

# Business timezone. Change here (and only here) if the business ever moves.
LOCAL_TZ = ZoneInfo("America/Toronto")


def to_local(value) -> Optional[datetime]:
    """Parse an ISO string / datetime and return an aware datetime in LOCAL_TZ.
    Returns None if the input can't be parsed."""
    if not value:
        return None
    if isinstance(value, datetime):
        dt = value
    else:
        try:
            dt = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        except Exception:
            return None
    if dt.tzinfo is None:
        # Naive strings from the frontend are treated as UTC — this matches
        # how the app has historically stored them.
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(LOCAL_TZ)


def fmt_local(value, fmt: str, fallback: str = "") -> str:
    """Format an ISO string as LOCAL_TZ. Returns `fallback` (or raw first-10
    chars of the input) if the value can't be parsed."""
    dt = to_local(value)
    if dt is None:
        return fallback or (str(value)[:10] if value else "")
    return dt.strftime(fmt)
