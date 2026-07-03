"""Regression tests for two customer-facing rendering bugs fixed on 2026-07-03:

  1. Timezone bug — customer emails / SMS / WO PDFs were formatting stored UTC
     `scheduled_at` values with `strftime` **without converting** to the
     business's local timezone. A job scheduled at 08:30 AM EDT was stored as
     12:30 UTC, and the customer received "12:30 PM" in the booking SMS.

  2. Duplicate signature bug — the booking-confirmation email body inlined
     `_email_signature(tenant_id)` for tenant-aware branding, but the block
     lacked the `data-smw-signature` marker. The email sender then called
     `_with_signature(html)` which failed the idempotency check and appended a
     SECOND signature block.

Both regressions produced very visible customer-facing errors, so a small
locking suite prevents accidental reintroduction.
"""
from __future__ import annotations

import os
import pathlib
import sys

import pytest


# Ensure /app/backend/.env is loaded so core.state can construct the Mongo
# client at import time (only touched at import; no DB calls in this suite).
def _load_env_file(p: pathlib.Path) -> None:
    if not p.exists():
        return
    for line in p.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k, v.strip().strip('"').strip("'"))


_load_env_file(pathlib.Path("/app/backend/.env"))
sys.path.insert(0, "/app/backend")

# Imported after env is loaded so state.py doesn't blow up on missing MONGO_URL.
from core.timefmt import fmt_local, to_local, LOCAL_TZ  # noqa: E402
from core.email_branding import _email_signature, _with_signature  # noqa: E402


# ---------------------------------------------------------------------------
# 1. Timezone conversion (America/Toronto DST-aware)
# ---------------------------------------------------------------------------
class TestSchedulingTimezone:
    """A job scheduled at 08:30 AM EDT is stored as `2026-07-04T12:30:00Z`.
    Rendering must convert back to Toronto local so the customer sees 8:30 AM,
    not 12:30 PM. Tests cover both summer (EDT UTC-4) and winter (EST UTC-5)
    to lock DST handling."""

    def test_edt_summer_offset(self):
        stored = "2026-07-04T12:30:00.000Z"  # what the frontend .toISOString() emits
        assert fmt_local(stored, "%-I:%M %p") == "8:30 AM"
        assert fmt_local(stored, "%a %b %d at %-I:%M %p") == "Sat Jul 04 at 8:30 AM"

    def test_est_winter_offset(self):
        stored = "2026-01-15T13:30:00Z"  # 8:30 AM EST is 13:30 UTC
        assert fmt_local(stored, "%-I:%M %p") == "8:30 AM"

    def test_spring_forward_boundary(self):
        # March 8, 2026 → clocks jump 2 AM EST → 3 AM EDT
        # 8:30 AM after the jump = 12:30 UTC (already on EDT, UTC-4)
        stored = "2026-03-08T12:30:00Z"
        assert fmt_local(stored, "%-I:%M %p") == "8:30 AM"

    def test_naive_iso_treated_as_utc(self):
        # Some legacy jobs may have a naive ISO string with no timezone suffix.
        # fmt_local should assume UTC (matches historical storage behaviour).
        stored = "2026-07-04T12:30:00"
        assert fmt_local(stored, "%-I:%M %p") == "8:30 AM"

    def test_datetime_input(self):
        from datetime import datetime, timezone
        dt = datetime(2026, 7, 4, 12, 30, tzinfo=timezone.utc)
        assert fmt_local(dt, "%-I:%M %p") == "8:30 AM"

    def test_empty_and_none_fallback(self):
        assert fmt_local(None, "%H:%M") == ""
        assert fmt_local("", "%H:%M") == ""
        assert fmt_local("not-a-date", "%H:%M", fallback="tbd") == "tbd"

    def test_local_tz_is_toronto(self):
        # If someone tries to change LOCAL_TZ to UTC, this suite catches it.
        assert str(LOCAL_TZ) == "America/Toronto"

    def test_to_local_returns_aware_datetime(self):
        dt = to_local("2026-07-04T12:30:00Z")
        assert dt is not None
        assert dt.tzinfo is not None
        assert dt.strftime("%Z") in ("EDT", "EST")
        assert dt.hour == 8 and dt.minute == 30


# ---------------------------------------------------------------------------
# 2. Email signature idempotency
# ---------------------------------------------------------------------------
class TestEmailSignatureIdempotent:
    """`_email_signature()` must always carry the `data-smw-signature="1"`
    marker so `_with_signature()` never appends a second copy, no matter which
    call site inserts it."""

    def test_signature_carries_marker(self):
        sig = _email_signature("smw")
        assert 'data-smw-signature="1"' in sig, (
            "Signature must carry the idempotency marker so _with_signature() "
            "can detect it and skip re-appending."
        )

    def test_with_signature_skips_when_inlined(self):
        # Simulates server.py's booking-confirmation email that inlines the
        # signature for tenant-aware branding, then goes through the send
        # helper which calls _with_signature again.
        inlined_html = "<div>Your appointment is booked</div>" + _email_signature("smw")
        final = _with_signature(inlined_html)
        assert final.count('data-smw-signature') == 1, (
            f"Expected exactly one signature block, got {final.count('data-smw-signature')}. "
            "This means the customer will see the signature/footer twice."
        )

    def test_with_signature_appends_when_missing(self):
        html = "<div>Plain body</div>"
        final = _with_signature(html)
        assert 'data-smw-signature="1"' in final
        assert final.count('data-smw-signature') == 1

    def test_with_signature_handles_empty(self):
        # Even an empty body should get exactly one signature.
        final = _with_signature("")
        assert 'data-smw-signature="1"' in final
        assert final.count('data-smw-signature') == 1

    def test_with_signature_respects_body_close_tag(self):
        html = "<html><body><p>Hello</p></body></html>"
        final = _with_signature(html)
        assert final.count('data-smw-signature') == 1
        # Signature must go BEFORE </body> when present so it renders inside
        # the email body, not after it.
        sig_idx = final.index('data-smw-signature')
        body_close_idx = final.index('</body>')
        assert sig_idx < body_close_idx


if __name__ == "__main__":
    sys.exit(pytest.main([__file__, "-v"]))
