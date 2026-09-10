"""Email signature + branding + outbound email helpers used across all routes."""
import os
import logging
from typing import Dict, Any, Optional

import httpx

from notifications import send_email_with_attachment
from tenant import DEFAULT_TENANT_ID, render_branding
from .state import _BRANDING_CACHE, _HST_CACHE, SMW_LOGO_URL, db


def _email_signature(tenant_id: str = "smw") -> str:
    """Branded signature block appended to every outbound customer/owner email."""
    b = _BRANDING_CACHE.get(tenant_id) or _BRANDING_CACHE.get("smw") or {}
    name = b.get("name") or "Simcoe Mobile Wash"
    tagline = b.get("tagline") or "Hot &amp; Cold Water Power Washing"
    phone = b.get("phone") or "705-431-6653"
    phone_e164 = b.get("phone_e164") or "+17054316653"
    email = b.get("email") or "info@simcoemobilewash.com"
    logo = b.get("logo_url") or SMW_LOGO_URL
    serving = b.get("serving_since") or "2012"
    region_blurb = "Serving Simcoe County, Muskoka &amp; York Region"
    hst_value = b.get("hst_number") or _HST_CACHE.get("value") or ""
    hst_line = (
        f'<div style="font-size:11px;color:#6B7280;margin-top:3px">GST/HST: {hst_value}</div>'
        if hst_value else ""
    )
    return f"""
    <table role="presentation" data-smw-signature="1" cellpadding="0" cellspacing="0" style="margin-top:28px;border-top:1px solid #E5E7EB;padding-top:18px;width:100%;font-family:-apple-system,Segoe UI,Arial,sans-serif">
      <tr>
        <td valign="middle" style="width:72px;padding-right:14px">
          <img src="{logo}" alt="{name}" width="60" height="60" style="display:block;border-radius:10px">
        </td>
        <td valign="middle" style="color:#0A192F">
          <div style="font-weight:800;font-size:14px;color:#0A192F">{name}</div>
          <div style="font-size:12px;color:#6B7280;margin-top:2px">{tagline}</div>
          <div style="font-size:12px;color:#0A192F;margin-top:4px">
            <a href="tel:{phone_e164}" style="color:#0A192F;text-decoration:none;font-weight:600">{phone}</a>
            &nbsp;·&nbsp;
            <a href="mailto:{email}" style="color:#0060DF;text-decoration:none;font-weight:600">{email}</a>
          </div>
          <div style="font-size:11px;color:#9CA3AF;margin-top:6px">{region_blurb} since {serving}</div>
          {hst_line}
        </td>
      </tr>
    </table>
    """


async def _branding_for(doc: Optional[dict] = None) -> dict:
    """Resolve the tenant branding dict for a given record. Uses the doc's
    tenant_id if present, otherwise falls back to the default SMW tenant."""
    tid = (doc or {}).get("tenant_id") or DEFAULT_TENANT_ID
    cached = _BRANDING_CACHE.get(tid)
    if cached:
        return cached
    fresh = await render_branding(db, tid)
    _BRANDING_CACHE[tid] = fresh
    return fresh


def _with_signature(html_body: str) -> str:
    """Append the branded signature to an HTML email body (idempotent)."""
    if not html_body:
        return _email_signature()
    if "data-smw-signature" in html_body:
        return html_body
    sig = _email_signature()
    if "data-smw-signature" not in sig:
        sig = sig.replace("<table ", "<table data-smw-signature=\"1\" ", 1)
    if "</body>" in html_body:
        return html_body.replace("</body>", sig + "</body>", 1)
    return html_body + sig


async def _ms_graph_token() -> Optional[str]:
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
    async with httpx.AsyncClient(timeout=15) as cx:
        r = await cx.post(url, data=data)
        r.raise_for_status()
        return r.json().get("access_token")


async def _send_owner_email(subject: str, html_body: str) -> Dict[str, Any]:
    """Best-effort owner notification. Returns status; never raises.

    Recipient priority: OWNER_EMAIL > ADMIN_EMAIL > MS_FROM_ADDRESS. This lets
    ops route notifications to a specific inbox (e.g. steve@simcoemobilewash.com)
    without changing the send-from mailbox.
    """
    owner = (
        os.environ.get("OWNER_EMAIL")
        or os.environ.get("ADMIN_EMAIL")
        or os.environ.get("MS_FROM_ADDRESS", "")
    )
    token = await _ms_graph_token()
    if not (owner and token and os.environ.get("MS_FROM_ADDRESS")):
        return {"ok": False, "queued": True, "reason": "MS Graph not configured"}
    try:
        async with httpx.AsyncClient(timeout=15) as cx:
            r = await cx.post(
                f"https://graph.microsoft.com/v1.0/users/{os.environ['MS_FROM_ADDRESS']}/sendMail",
                headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
                json={
                    "message": {
                        "subject": subject,
                        "body": {"contentType": "HTML", "content": _with_signature(html_body)},
                        "toRecipients": [{"emailAddress": {"address": owner}}],
                    },
                    "saveToSentItems": True,
                },
            )
            r.raise_for_status()
        return {"ok": True}
    except Exception as e:
        logging.warning(f"Owner notify email failed: {e}")
        return {"ok": False, "queued": True, "reason": str(e)}


async def _send_customer_email(
    to_address: str,
    subject: str,
    html_body: str,
    attachment_bytes: Optional[bytes] = None,
    attachment_name: str = "quote.pdf",
    extra_attachments: Optional[list] = None,
) -> Dict[str, Any]:
    """Best-effort customer email, optionally with a PDF attachment plus any
    number of extra file attachments (used for the SMW account-info PDF)."""
    return await send_email_with_attachment(
        to=to_address,
        subject=subject,
        html_body=_with_signature(html_body),
        attachment_bytes=attachment_bytes,
        attachment_name=attachment_name,
        extra_attachments=extra_attachments,
    )
