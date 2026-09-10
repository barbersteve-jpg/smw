"""Lightweight SMS helper (Twilio) and Microsoft Graph email-with-attachment helper.

Both helpers gracefully no-op when credentials are missing so the surrounding
business logic never crashes. They are safe to schedule from BackgroundTasks.
"""
from __future__ import annotations

import base64
import logging
import os
import re
from typing import Iterable, Optional

import httpx

log = logging.getLogger(__name__)


def _normalize_to_e164(raw: str, default_country: str = "+1") -> Optional[str]:
    """Best-effort E.164 conversion. Returns None for unusable input."""
    if not raw:
        return None
    s = str(raw).strip()
    if s.startswith("+"):
        digits = re.sub(r"\D", "", s)
        return ("+" + digits) if digits else None
    digits = re.sub(r"\D", "", s)
    if not digits:
        return None
    if len(digits) == 10:
        return f"{default_country}{digits}"
    if len(digits) == 11 and digits.startswith("1"):
        return f"+{digits}"
    return f"+{digits}"


def send_sms_safe(to: str, message: str) -> dict:
    """Send an SMS via Twilio. Never raises — returns a status dict.

    Returns {"ok": True, "sid": ...} on success,
            {"ok": False, "queued": True, "reason": ...} when not configured/failed.
    """
    sid = os.environ.get("TWILIO_ACCOUNT_SID", "").strip()
    token = os.environ.get("TWILIO_AUTH_TOKEN", "").strip()
    from_num = os.environ.get("TWILIO_FROM_NUMBER", "").strip()
    if not (sid and token and from_num):
        return {"ok": False, "queued": True, "reason": "Twilio not configured"}
    to_e164 = _normalize_to_e164(to)
    if not to_e164:
        return {"ok": False, "queued": True, "reason": "Invalid destination number"}
    try:
        from twilio.rest import Client as TwilioClient
        tc = TwilioClient(sid, token)
        msg = tc.messages.create(body=message, from_=from_num, to=to_e164)
        return {"ok": True, "sid": msg.sid, "to": to_e164}
    except Exception as e:  # pragma: no cover - network / Twilio errors
        log.warning("Twilio SMS failed to %s: %s", to_e164, e)
        return {"ok": False, "queued": True, "reason": str(e)}


async def graph_token() -> Optional[str]:
    tenant = os.environ.get("MS_TENANT_ID", "")
    cid = os.environ.get("MS_CLIENT_ID", "")
    secret = os.environ.get("MS_CLIENT_SECRET", "")
    if not (tenant and cid and secret):
        return None
    url = f"https://login.microsoftonline.com/{tenant}/oauth2/v2.0/token"
    data = {
        "client_id": cid,
        "client_secret": secret,
        "scope": "https://graph.microsoft.com/.default",
        "grant_type": "client_credentials",
    }
    try:
        async with httpx.AsyncClient(timeout=15) as cx:
            r = await cx.post(url, data=data)
            r.raise_for_status()
            return r.json().get("access_token")
    except Exception as e:
        log.warning("Graph token fetch failed: %s", e)
        return None


async def send_email_with_attachment(
    *,
    to: str,
    subject: str,
    html_body: str,
    attachment_bytes: Optional[bytes] = None,
    attachment_name: str = "quote.pdf",
    attachment_mime: str = "application/pdf",
    cc: Optional[Iterable[str]] = None,
    extra_attachments: Optional[Iterable[dict]] = None,
) -> dict:
    """Send an HTML email via Microsoft Graph with an optional file attachment.

    `extra_attachments` — iterable of dicts `{name, mime, bytes}` for a second
    (or more) file. Used to bolt a static "Account Info" PDF onto invoices
    without disturbing the primary invoice-PDF pipeline.

    Never raises — returns {"ok": True} or {"ok": False, "reason": ...}.
    """
    from_addr = os.environ.get("MS_FROM_ADDRESS", "")
    token = await graph_token()
    if not (from_addr and token):
        return {"ok": False, "queued": True, "reason": "MS Graph not configured"}

    message: dict = {
        "subject": subject,
        "body": {"contentType": "HTML", "content": html_body},
        "toRecipients": [{"emailAddress": {"address": to}}],
        "from": {"emailAddress": {"address": from_addr}},
    }
    if cc:
        message["ccRecipients"] = [{"emailAddress": {"address": a}} for a in cc if a]
    attachments = []
    if attachment_bytes:
        attachments.append({
            "@odata.type": "#microsoft.graph.fileAttachment",
            "name": attachment_name,
            "contentType": attachment_mime,
            "contentBytes": base64.b64encode(attachment_bytes).decode("ascii"),
        })
    for extra in (extra_attachments or []):
        raw = extra.get("bytes")
        if not raw:
            continue
        attachments.append({
            "@odata.type": "#microsoft.graph.fileAttachment",
            "name": extra.get("name") or "attachment.pdf",
            "contentType": extra.get("mime") or "application/pdf",
            "contentBytes": base64.b64encode(raw).decode("ascii"),
        })
    if attachments:
        message["attachments"] = attachments

    try:
        async with httpx.AsyncClient(timeout=30) as cx:
            r = await cx.post(
                f"https://graph.microsoft.com/v1.0/users/{from_addr}/sendMail",
                headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
                json={"message": message, "saveToSentItems": True},
            )
            r.raise_for_status()
        return {"ok": True}
    except Exception as e:  # pragma: no cover
        log.warning("Graph sendMail failed to %s: %s", to, e)
        return {"ok": False, "queued": True, "reason": str(e)}
