"""Analytics routes: first-party website tracking.

Public endpoints (no auth):
  POST /api/analytics/pageview  — one row per client-side route change
  POST /api/analytics/event     — named events (quote_started, quote_submitted, etc.)

Admin endpoints (auth):
  GET  /api/analytics/overview?tenant=smw|scoopit&days=30
  GET  /api/analytics/timeseries?tenant=&days=30&granularity=day
  GET  /api/analytics/funnel?tenant=&days=30
  GET  /api/analytics/sources?tenant=&days=30
  GET  /api/analytics/session/{sid}  — full journey for one visitor

Storage: two collections — `pageviews`, `analytics_events`. Both stamp
`tenant_id` in the same "smw" / "scoopit" slug space used by tenant.py so we can
join with leads/estimates/customers.

Conversion linking: quote endpoints stamp `analytics_session_id` on the lead
document; funnel & session-detail views join on that field.
"""
from __future__ import annotations

import re
import uuid
from datetime import datetime, timezone, timedelta
from typing import Optional, List, Dict, Any
from urllib.parse import urlparse

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from core.state import db
from core.security import get_current_user


router = APIRouter()

# --- Referrer source classification --------------------------------------
_SEARCH_HOSTS = ("google.", "bing.", "duckduckgo.", "yahoo.", "yandex.", "baidu.", "ecosia.")
_SOCIAL_HOSTS = (
    "facebook.", "fb.com", "instagram.", "l.instagram.", "t.co", "twitter.", "x.com",
    "linkedin.", "lnkd.in", "pinterest.", "tiktok.", "youtube.", "reddit.",
)
_OWN_HOSTS = ("simcoemobilewash.com", "scoopit.dog", "preview.emergentagent.com", "localhost")


def _classify_referrer(referrer_host: str, utm_source: str, utm_medium: str) -> str:
    """Turn a referrer host + UTM into a coarse channel label."""
    host = (referrer_host or "").lower()
    if host.startswith("www."):
        host = host[4:]
    src = (utm_source or "").lower()
    med = (utm_medium or "").lower()
    if med in ("cpc", "ppc", "paid", "paidsearch") or src in ("google_ads", "adwords"):
        return "Paid Search"
    if med in ("email",) or src in ("newsletter", "email"):
        return "Email"
    if med in ("social",) or any(s in src for s in ("facebook", "instagram", "twitter", "linkedin", "tiktok")):
        return "Social"
    if not host:
        return "Direct"
    if any(host.startswith(h) or ("." + h) in host for h in _OWN_HOSTS):
        return "Internal"
    if any(host.startswith(h) for h in _SEARCH_HOSTS):
        return "Organic Search"
    if any(host.startswith(h) for h in _SOCIAL_HOSTS):
        return "Social"
    return "Referral"


def _resolve_tenant_slug(tenant: str, host: str) -> str:
    t = (tenant or "").strip().lower()
    if t in ("smw", "scoopit"):
        return t
    h = (host or "").lower()
    if "scoopit.dog" in h:
        return "scoopit"
    return "smw"


# --- Input models --------------------------------------------------------
class PageviewIn(BaseModel):
    tenant: Optional[str] = ""            # "smw" | "scoopit" (client-detected)
    session_id: str                       # localStorage-anchored, no PII
    path: str = "/"
    host: Optional[str] = ""
    referrer: Optional[str] = ""          # full referrer URL
    title: Optional[str] = ""
    utm_source: Optional[str] = ""
    utm_medium: Optional[str] = ""
    utm_campaign: Optional[str] = ""
    utm_content: Optional[str] = ""
    utm_term: Optional[str] = ""
    device: Optional[str] = ""            # "mobile" | "tablet" | "desktop"
    browser: Optional[str] = ""
    screen: Optional[str] = ""            # "1920x1080"
    is_first_visit: bool = False
    landing: bool = False                 # true for the first pageview of the session


class EventIn(BaseModel):
    tenant: Optional[str] = ""
    session_id: str
    name: str                             # e.g. "quote_started", "quote_submitted", "cta_click"
    path: Optional[str] = ""
    meta: Optional[Dict[str, Any]] = None


# --- Public: pageview / event -------------------------------------------
@router.post("/analytics/pageview")
async def track_pageview(payload: PageviewIn, request: Request):
    tenant_slug = _resolve_tenant_slug(payload.tenant, payload.host or request.headers.get("host", ""))
    ref_host = ""
    if payload.referrer:
        try:
            ref_host = urlparse(payload.referrer).hostname or ""
        except Exception:
            ref_host = ""
    source = _classify_referrer(ref_host, payload.utm_source or "", payload.utm_medium or "")
    doc = {
        "id": str(uuid.uuid4()),
        "tenant_id": tenant_slug,
        "session_id": payload.session_id,
        "path": payload.path or "/",
        "host": (payload.host or "").lower(),
        "title": payload.title or "",
        "referrer": payload.referrer or "",
        "referrer_host": ref_host,
        "source": source,
        "utm_source": payload.utm_source or "",
        "utm_medium": payload.utm_medium or "",
        "utm_campaign": payload.utm_campaign or "",
        "utm_content": payload.utm_content or "",
        "utm_term": payload.utm_term or "",
        "device": payload.device or "",
        "browser": payload.browser or "",
        "screen": payload.screen or "",
        "is_first_visit": bool(payload.is_first_visit),
        "landing": bool(payload.landing),
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.pageviews.insert_one(doc)
    return {"ok": True}


@router.post("/analytics/event")
async def track_event(payload: EventIn, request: Request):
    tenant_slug = _resolve_tenant_slug(payload.tenant, request.headers.get("host", ""))
    doc = {
        "id": str(uuid.uuid4()),
        "tenant_id": tenant_slug,
        "session_id": payload.session_id,
        "name": payload.name,
        "path": payload.path or "",
        "meta": payload.meta or {},
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.analytics_events.insert_one(doc)
    return {"ok": True}


# --- Helpers -------------------------------------------------------------
def _tenant_filter(tenant: str) -> str:
    t = (tenant or "smw").strip().lower()
    return t if t in ("smw", "scoopit") else "smw"


def _since_iso(days: int) -> str:
    return (datetime.now(timezone.utc) - timedelta(days=max(1, min(days, 365)))).isoformat()


# --- Admin: overview ----------------------------------------------------
@router.get("/analytics/overview")
async def analytics_overview(tenant: str = "smw", days: int = 30, _user: dict = Depends(get_current_user)):
    t = _tenant_filter(tenant)
    since = _since_iso(days)
    match = {"tenant_id": t, "created_at": {"$gte": since}}

    total_visits = await db.pageviews.count_documents(match)
    sessions = await db.pageviews.distinct("session_id", match)
    unique_sessions = len(sessions)

    # Landings only (first pageview per session) — represents true entrances
    landing_pipeline = [
        {"$match": match},
        {"$sort": {"created_at": 1}},
        {"$group": {"_id": "$session_id", "path": {"$first": "$path"}, "source": {"$first": "$source"},
                    "utm_source": {"$first": "$utm_source"}, "utm_medium": {"$first": "$utm_medium"},
                    "utm_campaign": {"$first": "$utm_campaign"}}},
    ]
    landings = [d async for d in db.pageviews.aggregate(landing_pipeline)]

    # Top pages (by pageviews)
    top_pages_pipe = [
        {"$match": match},
        {"$group": {"_id": "$path", "count": {"$sum": 1}}},
        {"$sort": {"count": -1}},
        {"$limit": 10},
    ]
    top_pages = [{"path": d["_id"], "count": d["count"]} async for d in db.pageviews.aggregate(top_pages_pipe)]

    # Top referrers (by session, using session-first source)
    src_counts: Dict[str, int] = {}
    utm_counts: Dict[str, int] = {}
    for l in landings:
        src_counts[l.get("source") or "Direct"] = src_counts.get(l.get("source") or "Direct", 0) + 1
        us = l.get("utm_source") or ""
        if us:
            utm_counts[us] = utm_counts.get(us, 0) + 1

    top_sources = sorted([{"source": k, "count": v} for k, v in src_counts.items()], key=lambda x: -x["count"])
    top_utm = sorted([{"utm_source": k, "count": v} for k, v in utm_counts.items()], key=lambda x: -x["count"])[:10]

    # Conversions: leads submitted with analytics_session_id in one of these sessions
    session_set = set(sessions)
    conversions = 0
    if session_set:
        conv_docs = await db.demo_requests.find(
            {"tenant_id": t, "analytics_session_id": {"$in": list(session_set)}},
            {"_id": 0, "analytics_session_id": 1},
        ).to_list(5000)
        conversions = len({d.get("analytics_session_id") for d in conv_docs if d.get("analytics_session_id")})

    rate = round((conversions / unique_sessions) * 100, 2) if unique_sessions else 0

    return {
        "tenant": t,
        "days": days,
        "total_visits": total_visits,
        "unique_sessions": unique_sessions,
        "conversions": conversions,
        "conversion_rate_pct": rate,
        "top_pages": top_pages,
        "top_sources": top_sources,
        "top_utm_sources": top_utm,
    }


# --- Admin: timeseries --------------------------------------------------
@router.get("/analytics/timeseries")
async def analytics_timeseries(tenant: str = "smw", days: int = 30, granularity: str = "day",
                               _user: dict = Depends(get_current_user)):
    t = _tenant_filter(tenant)
    since = _since_iso(days)
    match = {"tenant_id": t, "created_at": {"$gte": since}}

    bucket_len = 10 if granularity == "day" else 7  # YYYY-MM-DD or ISO week key
    pipe = [
        {"$match": match},
        {"$project": {
            "session_id": 1,
            "day": {"$substr": ["$created_at", 0, 10]},
        }},
        {"$group": {
            "_id": "$day",
            "visits": {"$sum": 1},
            "sessions": {"$addToSet": "$session_id"},
        }},
        {"$project": {"day": "$_id", "visits": 1, "unique": {"$size": "$sessions"}, "_id": 0}},
        {"$sort": {"day": 1}},
    ]
    daily = [d async for d in db.pageviews.aggregate(pipe)]

    # Weekly bucketing (ISO year-week from date string YYYY-MM-DD)
    if granularity == "week":
        weekly: Dict[str, Dict[str, Any]] = {}
        for d in daily:
            try:
                y, m, dd = [int(x) for x in d["day"].split("-")]
                iso = datetime(y, m, dd).isocalendar()
                key = f"{iso.year}-W{iso.week:02d}"
            except Exception:
                key = d["day"]
            b = weekly.setdefault(key, {"day": key, "visits": 0, "unique_sessions": set()})
            b["visits"] += d["visits"]
            # unique needs raw sessions; refetch briefly per week is expensive — approximate as sum
            b["unique_sessions"].add(d["day"])
        out = [{"day": k, "visits": v["visits"], "unique": v["visits"]} for k, v in sorted(weekly.items())]
        return {"tenant": t, "granularity": "week", "series": out}

    return {"tenant": t, "granularity": "day", "series": daily}


# --- Admin: funnel ------------------------------------------------------
@router.get("/analytics/funnel")
async def analytics_funnel(tenant: str = "smw", days: int = 30, _user: dict = Depends(get_current_user)):
    t = _tenant_filter(tenant)
    since = _since_iso(days)
    match = {"tenant_id": t, "created_at": {"$gte": since}}

    sessions = set(await db.pageviews.distinct("session_id", match))

    # Quote page reached (any /quote page in the session)
    quote_visits = set(await db.pageviews.distinct("session_id", {**match, "path": {"$regex": "^/quote", "$options": "i"}}))

    # Quote started event
    ev_match = {"tenant_id": t, "created_at": {"$gte": since}, "session_id": {"$in": list(sessions)} if sessions else {"$in": []}}
    started = set(await db.analytics_events.distinct("session_id", {**ev_match, "name": "quote_started"}))
    submitted = set(await db.analytics_events.distinct("session_id", {**ev_match, "name": "quote_submitted"}))

    # Approved / booked — join through demo_requests + estimates
    conv_docs = await db.demo_requests.find(
        {"tenant_id": t, "analytics_session_id": {"$in": list(sessions)} if sessions else []},
        {"_id": 0, "id": 1, "analytics_session_id": 1, "status": 1},
    ).to_list(5000)
    approved = {d.get("analytics_session_id") for d in conv_docs if (d.get("status") or "") in ("approved", "booked", "won")}

    return {
        "tenant": t,
        "days": days,
        "steps": [
            {"key": "visited", "label": "Visited site", "count": len(sessions)},
            {"key": "quote_page", "label": "Viewed quote page", "count": len(quote_visits)},
            {"key": "quote_started", "label": "Started a quote", "count": len(started)},
            {"key": "quote_submitted", "label": "Submitted quote", "count": len(submitted)},
            {"key": "approved", "label": "Approved / booked", "count": len(approved)},
        ],
    }


# --- Admin: sources with conversion rate --------------------------------
@router.get("/analytics/sources")
async def analytics_sources(tenant: str = "smw", days: int = 30, _user: dict = Depends(get_current_user)):
    t = _tenant_filter(tenant)
    since = _since_iso(days)
    match = {"tenant_id": t, "created_at": {"$gte": since}}

    # First-touch source per session
    pipe = [
        {"$match": match},
        {"$sort": {"created_at": 1}},
        {"$group": {"_id": "$session_id", "source": {"$first": "$source"}, "referrer_host": {"$first": "$referrer_host"}}},
    ]
    first_touch: Dict[str, str] = {}
    ref_by_source: Dict[str, Dict[str, int]] = {}
    async for r in db.pageviews.aggregate(pipe):
        first_touch[r["_id"]] = r.get("source") or "Direct"
        s = r.get("source") or "Direct"
        h = r.get("referrer_host") or "(direct)"
        ref_by_source.setdefault(s, {})
        ref_by_source[s][h] = ref_by_source[s].get(h, 0) + 1

    conv_docs = await db.demo_requests.find(
        {"tenant_id": t, "analytics_session_id": {"$in": list(first_touch.keys())} if first_touch else []},
        {"_id": 0, "analytics_session_id": 1},
    ).to_list(5000)
    converted_sessions = {d["analytics_session_id"] for d in conv_docs if d.get("analytics_session_id")}

    tally: Dict[str, Dict[str, Any]] = {}
    for sid, src in first_touch.items():
        b = tally.setdefault(src, {"source": src, "sessions": 0, "conversions": 0})
        b["sessions"] += 1
        if sid in converted_sessions:
            b["conversions"] += 1

    out = []
    for src, row in tally.items():
        row["conversion_rate_pct"] = round((row["conversions"] / row["sessions"]) * 100, 2) if row["sessions"] else 0
        # top 3 referrer hosts inside this source
        row["top_hosts"] = sorted(
            [{"host": h, "count": c} for h, c in ref_by_source.get(src, {}).items()],
            key=lambda x: -x["count"],
        )[:5]
        out.append(row)
    out.sort(key=lambda r: -r["sessions"])
    return {"tenant": t, "days": days, "sources": out}


# --- Admin: revenue by promo code ---------------------------------------
@router.get("/analytics/promo-codes")
async def analytics_promo_codes(tenant: str = "smw", days: int = 30, _user: dict = Depends(get_current_user)):
    """Attribute revenue and discount dollars to each promo code from invoices
    within the window. `invoices.amount` already reflects the discounted total,
    so we surface both the revenue delivered and the discount given."""
    t = _tenant_filter(tenant)
    since = _since_iso(days)
    match = {"tenant_id": t, "created_at": {"$gte": since}, "discount_code": {"$exists": True, "$ne": ""}}
    pipe = [
        {"$match": match},
        {"$group": {
            "_id": "$discount_code",
            "invoices": {"$sum": 1},
            "revenue": {"$sum": {"$ifNull": ["$amount", 0]}},
            "discount_given": {"$sum": {"$ifNull": ["$discount_code_amount", 0]}},
            "paid": {"$sum": {"$cond": [{"$eq": ["$status", "paid"]}, 1, 0]}},
            "paid_revenue": {"$sum": {"$cond": [{"$eq": ["$status", "paid"]}, {"$ifNull": ["$amount", 0]}, 0]}},
        }},
        {"$sort": {"revenue": -1}},
        {"$limit": 25},
    ]
    rows = [d async for d in db.invoices.aggregate(pipe)]
    return {
        "tenant": t,
        "days": days,
        "codes": [
            {
                "code": r["_id"],
                "invoices": r["invoices"],
                "paid": r["paid"],
                "revenue": round(float(r["revenue"] or 0), 2),
                "paid_revenue": round(float(r["paid_revenue"] or 0), 2),
                "discount_given": round(float(r["discount_given"] or 0), 2),
            }
            for r in rows
        ],
    }


# --- Admin: single-session journey --------------------------------------
@router.get("/analytics/session/{sid}")
async def analytics_session(sid: str, _user: dict = Depends(get_current_user)):
    pv = await db.pageviews.find({"session_id": sid}, {"_id": 0}).sort("created_at", 1).to_list(200)
    ev = await db.analytics_events.find({"session_id": sid}, {"_id": 0}).sort("created_at", 1).to_list(200)
    lead = await db.demo_requests.find_one({"analytics_session_id": sid}, {"_id": 0})
    if not pv and not ev:
        raise HTTPException(status_code=404, detail="Session not found")
    return {"session_id": sid, "pageviews": pv, "events": ev, "lead": lead}
