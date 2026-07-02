"""Field tech mobile API.

All routes here are scoped to the calling user (a staff member with role='tech').
Techs only see jobs assigned to them via `staff_ids` and can clock in/out + upload photos.
"""
import uuid
import base64
import os
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form

from core.state import db
from core.security import get_current_user
from tenant import DEFAULT_TENANT_ID


router = APIRouter()


def _today_iso():
    return datetime.now(timezone.utc).strftime("%Y-%m-%d")


async def _resolve_staff_id(user: dict) -> str:
    """A tech logs in as a regular User. We link them to a staff record via email."""
    staff = await db.staff.find_one(
        {"email": user.get("email", "").lower(), "active": True}, {"_id": 0}
    )
    if not staff:
        raise HTTPException(status_code=403, detail="No staff profile found for this user")
    return staff["id"]


@router.get("/tech/me")
async def tech_me(user: dict = Depends(get_current_user)):
    """Lightweight identity check for the mobile shell — returns linked staff profile."""
    staff_id = await _resolve_staff_id(user)
    staff = await db.staff.find_one({"id": staff_id}, {"_id": 0})
    return {
        "user_id": user["id"],
        "email": user.get("email"),
        "name": staff.get("name") or user.get("name"),
        "staff_id": staff_id,
        "tenant_ids": user.get("tenant_ids") or [DEFAULT_TENANT_ID],
        "active_tenant_id": user.get("active_tenant_id") or DEFAULT_TENANT_ID,
        "color": staff.get("color"),
    }


@router.get("/tech/my-schedule")
async def tech_my_schedule(user: dict = Depends(get_current_user)):
    """Today + upcoming 7 days of jobs assigned to this tech, across all tenants they have access to.

    Each job is decorated with tenant_name + brand_color for color-coding on the mobile UI."""
    staff_id = await _resolve_staff_id(user)
    allowed = user.get("tenant_ids") or [DEFAULT_TENANT_ID]
    today = _today_iso()

    cursor = db.jobs.find(
        {"staff_ids": staff_id, "tenant_id": {"$in": allowed}, "scheduled_at": {"$gte": today}},
        {"_id": 0},
    ).sort("scheduled_at", 1)
    jobs = await cursor.to_list(200)

    # Decorate with tenant branding
    tenants = await db.tenants.find({"id": {"$in": allowed}}, {"_id": 0}).to_list(20)
    tmap = {t["id"]: t for t in tenants}
    for j in jobs:
        t = tmap.get(j.get("tenant_id") or DEFAULT_TENANT_ID) or {}
        j["tenant_name"] = t.get("name") or t.get("business_name") or j.get("tenant_id")
        j["tenant_brand_color"] = t.get("brand_color") or "#FF6611"

    return jobs


@router.get("/tech/jobs/{jid}")
async def tech_get_job(jid: str, user: dict = Depends(get_current_user)):
    """Get one job's full detail — only if the tech is assigned to it."""
    staff_id = await _resolve_staff_id(user)
    job = await db.jobs.find_one({"id": jid, "staff_ids": staff_id}, {"_id": 0})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found or not assigned")
    # Hydrate tenant branding + time entries + photo URLs
    t = await db.tenants.find_one({"id": job.get("tenant_id") or DEFAULT_TENANT_ID}, {"_id": 0}) or {}
    job["tenant_name"] = t.get("name") or t.get("business_name")
    job["tenant_brand_color"] = t.get("brand_color") or "#FF6611"
    time_entries = await db.tech_time_entries.find(
        {"job_id": jid, "staff_id": staff_id}, {"_id": 0}
    ).sort("started_at", -1).to_list(50)
    job["time_entries"] = time_entries
    photos = await db.tech_photos.find(
        {"job_id": jid}, {"_id": 0, "data_b64": 0}
    ).sort("uploaded_at", -1).to_list(100)
    job["photos"] = photos
    return job


@router.post("/tech/jobs/{jid}/clock-in")
async def tech_clock_in(jid: str, user: dict = Depends(get_current_user)):
    """Start a time entry. Auto-closes any open entry for the same tech to prevent double-clocking."""
    staff_id = await _resolve_staff_id(user)
    job = await db.jobs.find_one({"id": jid, "staff_ids": staff_id}, {"_id": 0})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found or not assigned")
    now = datetime.now(timezone.utc).isoformat()
    # Auto-close any prior open entry for this tech
    await db.tech_time_entries.update_many(
        {"staff_id": staff_id, "ended_at": None},
        {"$set": {"ended_at": now, "auto_closed": True}},
    )
    entry = {
        "id": str(uuid.uuid4()),
        "job_id": jid,
        "tenant_id": job.get("tenant_id") or DEFAULT_TENANT_ID,
        "staff_id": staff_id,
        "started_at": now,
        "ended_at": None,
        "duration_minutes": 0,
        "kind": "job",  # 'job' (per-job) — a separate day-timer endpoint handles 'day'
    }
    await db.tech_time_entries.insert_one(entry)
    entry.pop("_id", None)
    return entry


@router.post("/tech/jobs/{jid}/clock-out")
async def tech_clock_out(jid: str, user: dict = Depends(get_current_user)):
    staff_id = await _resolve_staff_id(user)
    open_entry = await db.tech_time_entries.find_one(
        {"job_id": jid, "staff_id": staff_id, "ended_at": None}, {"_id": 0}
    )
    if not open_entry:
        raise HTTPException(status_code=400, detail="No open clock-in for this job")
    now = datetime.now(timezone.utc)
    started = datetime.fromisoformat(open_entry["started_at"].replace("Z", "+00:00"))
    duration_min = int((now - started).total_seconds() / 60)
    await db.tech_time_entries.update_one(
        {"id": open_entry["id"]},
        {"$set": {"ended_at": now.isoformat(), "duration_minutes": duration_min}},
    )
    return {"ok": True, "duration_minutes": duration_min}


@router.post("/tech/day-timer/start")
async def tech_day_timer_start(user: dict = Depends(get_current_user)):
    """Start the whole-day timer (independent of per-job timers)."""
    staff_id = await _resolve_staff_id(user)
    today = _today_iso()
    existing = await db.tech_time_entries.find_one(
        {"staff_id": staff_id, "kind": "day", "started_at": {"$gte": today}}, {"_id": 0}
    )
    if existing:
        return existing
    now = datetime.now(timezone.utc).isoformat()
    entry = {
        "id": str(uuid.uuid4()),
        "job_id": None,
        "tenant_id": (user.get("active_tenant_id") or DEFAULT_TENANT_ID),
        "staff_id": staff_id,
        "started_at": now,
        "ended_at": None,
        "duration_minutes": 0,
        "kind": "day",
    }
    await db.tech_time_entries.insert_one(entry)
    entry.pop("_id", None)
    return entry


@router.post("/tech/day-timer/stop")
async def tech_day_timer_stop(user: dict = Depends(get_current_user)):
    staff_id = await _resolve_staff_id(user)
    open_entry = await db.tech_time_entries.find_one(
        {"staff_id": staff_id, "kind": "day", "ended_at": None}, {"_id": 0}
    )
    if not open_entry:
        raise HTTPException(status_code=400, detail="No day timer running")
    now = datetime.now(timezone.utc)
    started = datetime.fromisoformat(open_entry["started_at"].replace("Z", "+00:00"))
    duration_min = int((now - started).total_seconds() / 60)
    await db.tech_time_entries.update_one(
        {"id": open_entry["id"]},
        {"$set": {"ended_at": now.isoformat(), "duration_minutes": duration_min}},
    )
    return {"ok": True, "duration_minutes": duration_min}


@router.get("/tech/day-timer/status")
async def tech_day_timer_status(user: dict = Depends(get_current_user)):
    staff_id = await _resolve_staff_id(user)
    today = _today_iso()
    entry = await db.tech_time_entries.find_one(
        {"staff_id": staff_id, "kind": "day", "started_at": {"$gte": today}}, {"_id": 0}
    )
    return entry or {"running": False}


@router.post("/tech/jobs/{jid}/photos")
async def tech_upload_photo(
    jid: str,
    file: UploadFile = File(...),
    kind: str = Form("during"),  # 'before' | 'during' | 'after'
    caption: str = Form(""),
    user: dict = Depends(get_current_user),
):
    """Upload a photo for a job. Stored as base64 in MongoDB (simplest, no S3 dependency).
    Size limit enforced at ~5MB raw to keep documents reasonable."""
    staff_id = await _resolve_staff_id(user)
    job = await db.jobs.find_one({"id": jid, "staff_ids": staff_id}, {"_id": 0, "tenant_id": 1})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found or not assigned")

    raw = await file.read()
    if len(raw) > 5 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="Photo too large (max 5 MB)")

    photo_id = str(uuid.uuid4())
    doc = {
        "id": photo_id,
        "job_id": jid,
        "tenant_id": job.get("tenant_id") or DEFAULT_TENANT_ID,
        "staff_id": staff_id,
        "kind": kind if kind in ("before", "during", "after") else "during",
        "caption": (caption or "")[:280],
        "filename": file.filename or f"{photo_id}.jpg",
        "content_type": file.content_type or "image/jpeg",
        "size_bytes": len(raw),
        "data_b64": base64.b64encode(raw).decode("ascii"),
        "uploaded_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.tech_photos.insert_one(doc)
    doc.pop("_id", None)
    doc.pop("data_b64", None)  # don't echo back the bytes
    return doc


@router.get("/tech/photos/{pid}")
async def tech_get_photo(pid: str, user: dict = Depends(get_current_user)):
    """Stream a single photo back. Tech can only fetch photos for jobs they're assigned to."""
    staff_id = await _resolve_staff_id(user)
    p = await db.tech_photos.find_one({"id": pid}, {"_id": 0})
    if not p:
        raise HTTPException(status_code=404, detail="Not found")
    # authorize via job assignment
    job = await db.jobs.find_one({"id": p["job_id"], "staff_ids": staff_id}, {"_id": 0, "id": 1})
    if not job:
        raise HTTPException(status_code=403, detail="Not authorized")
    from fastapi.responses import Response
    return Response(
        content=base64.b64decode(p["data_b64"]),
        media_type=p.get("content_type", "image/jpeg"),
        headers={"Cache-Control": "private, max-age=3600"},
    )


@router.get("/tech/jobs/{jid}/checklist")
async def tech_get_checklist(jid: str, user: dict = Depends(get_current_user)):
    """Return the form template attached to this job's customer (if any),
    plus any existing form submission this tech has already saved for THIS job.

    Reuses the same form schema as the customer-attached form builder so admins
    don't have to learn two systems."""
    staff_id = await _resolve_staff_id(user)
    job = await db.jobs.find_one({"id": jid, "staff_ids": staff_id}, {"_id": 0})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found or not assigned")
    customer_id = job.get("customer_id")
    if not customer_id:
        return {"form": None, "submission": None, "customer_id": None}
    customer = await db.customers.find_one({"id": customer_id}, {"_id": 0, "form": 1, "name": 1})
    form = (customer or {}).get("form")
    if not form or not form.get("sections") or form.get("active") is False:
        return {"form": None, "submission": None, "customer_id": customer_id}
    # Existing draft/submission for this exact job (latest one wins)
    sub = await db.form_submissions.find_one(
        {"job_id": jid, "staff_id": staff_id}, {"_id": 0, "form_snapshot": 0}, sort=[("submitted_at", -1)]
    )
    return {
        "form": form,
        "customer_id": customer_id,
        "customer_name": (customer or {}).get("name", ""),
        "submission": sub,
    }


@router.post("/tech/jobs/{jid}/checklist/submit")
async def tech_submit_checklist(jid: str, body: dict, user: dict = Depends(get_current_user)):
    """Persist a form submission for this job. Body shape: {"data": {...}}.

    The submission is stored in the same `form_submissions` collection that the
    public form filler uses — so admins see tech-submitted checklists alongside
    other submissions, and the existing PDF route works unchanged."""
    staff_id = await _resolve_staff_id(user)
    job = await db.jobs.find_one({"id": jid, "staff_ids": staff_id}, {"_id": 0})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found or not assigned")
    customer_id = job.get("customer_id")
    if not customer_id:
        raise HTTPException(status_code=400, detail="Job has no linked customer")
    customer = await db.customers.find_one({"id": customer_id}, {"_id": 0})
    if not customer or not customer.get("form") or not customer["form"].get("sections"):
        raise HTTPException(status_code=404, detail="No checklist on this customer")
    template = customer["form"]
    staff = await db.staff.find_one({"id": staff_id}, {"_id": 0})

    submission = {
        "id": str(uuid.uuid4()),
        "customer_id": customer_id,
        "customer_name": customer.get("name", ""),
        "owner_id": customer.get("owner_id"),
        "tenant_id": job.get("tenant_id") or DEFAULT_TENANT_ID,
        "job_id": jid,
        "staff_id": staff_id,
        "form_snapshot": template,
        "form_title": template.get("title") or "Job Checklist",
        "tech_name": (staff or {}).get("name", "") or user.get("name", ""),
        "tech_email": user.get("email", ""),
        "data": (body or {}).get("data") or {},
        "submitted_at": datetime.now(timezone.utc).isoformat(),
        "source": "tech_app",
    }
    await db.form_submissions.insert_one(submission)
    submission.pop("_id", None)
    submission.pop("form_snapshot", None)
    return submission


@router.post("/tech/jobs/{jid}/complete")
async def tech_complete_job(jid: str, user: dict = Depends(get_current_user)):
    """Mark the job done. Auto-closes any open clock-in for this tech.
    If the tenant has `require_completion_photos=True`, blocks completion until
    at least one 'before' and one 'after' photo exist (Stage 3 — Best Practices)."""
    staff_id = await _resolve_staff_id(user)
    job = await db.jobs.find_one({"id": jid, "staff_ids": staff_id}, {"_id": 0})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found or not assigned")

    # Photo-requirement gate (per-tenant toggle, OFF by default)
    tenant_id = job.get("tenant_id") or DEFAULT_TENANT_ID
    tenant = await db.tenants.find_one({"id": tenant_id}, {"_id": 0, "require_completion_photos": 1}) or {}
    if tenant.get("require_completion_photos"):
        before_n = await db.tech_photos.count_documents({"job_id": jid, "kind": "before"})
        after_n = await db.tech_photos.count_documents({"job_id": jid, "kind": "after"})
        missing = []
        if before_n == 0:
            missing.append("before")
        if after_n == 0:
            missing.append("after")
        if missing:
            raise HTTPException(
                status_code=400,
                detail=f"Upload required {'/'.join(missing)} photo(s) before completing this job.",
            )

    now = datetime.now(timezone.utc).isoformat()
    # Close any open clock-in
    await db.tech_time_entries.update_many(
        {"job_id": jid, "staff_id": staff_id, "ended_at": None},
        {"$set": {"ended_at": now, "auto_closed": True}},
    )
    await db.jobs.update_one({"id": jid}, {"$set": {"status": "completed", "completed_at": now}})

    # Auto-create Draft Invoice from the completed job (Stage 4 — billing
    # carries over from the WO with zero manual entry). Lazy import avoids
    # circular dependency between server.py and routes/tech.py.
    try:
        from server import _create_draft_invoice_from_job  # type: ignore
        fresh_job = await db.jobs.find_one({"id": jid}, {"_id": 0})
        invoice = await _create_draft_invoice_from_job(fresh_job, source="tech_complete")
    except Exception as e:  # noqa: BLE001
        import logging as _l
        _l.warning(f"Auto-draft invoice from tech_complete failed for {jid}: {e}")
        invoice = None
    return {"ok": True, "invoice_id": (invoice or {}).get("id")}


@router.post("/tech/jobs/{jid}/on-the-way")
async def tech_notify_on_the_way(jid: str, user: dict = Depends(get_current_user)):
    """Tech taps 'On my way' → SMS (and email fallback) the customer that we'll
    arrive within ~30 minutes. Idempotent within a rolling 60-minute window so
    repeated taps don't spam the customer. Uses the job's tenant branding so
    Scoop It customers see 'Scoop It:' and SMW customers see 'Simcoe Mobile Wash:'.
    """
    import logging as _l
    staff_id = await _resolve_staff_id(user)
    job = await db.jobs.find_one({"id": jid, "staff_ids": staff_id}, {"_id": 0})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found or not assigned")

    phone = (job.get("customer_phone") or "").strip()
    email = (job.get("customer_email") or "").strip()
    if not phone and not email:
        raise HTTPException(status_code=400, detail="No phone or email on file for this customer")

    now = datetime.now(timezone.utc)
    last_sent = job.get("on_the_way_sent_at")
    if last_sent:
        try:
            last_dt = datetime.fromisoformat(str(last_sent).replace("Z", "+00:00"))
            if (now - last_dt).total_seconds() < 3600:
                mins = int((now - last_dt).total_seconds() // 60)
                raise HTTPException(status_code=429, detail=f"Already sent {mins} min ago — please wait before re-sending.")
        except HTTPException:
            raise
        except Exception:
            pass

    # Lazy import to avoid circular dependency at module load
    try:
        from server import _branding_for, send_sms_safe, _send_customer_email  # type: ignore
    except Exception as e:
        _l.error(f"on-the-way: helper imports failed: {e}")
        raise HTTPException(status_code=500, detail="Notification helpers unavailable")

    branding = await _branding_for(job)
    biz_name = (branding.get("name") or "Simcoe Mobile Wash").strip()
    biz_phone = (branding.get("phone") or "").strip()
    cust_first = ((job.get("customer_name") or "").split(" ")[0]) if job.get("customer_name") else ""
    greeting = f"Hi {cust_first}, " if cust_first else "Hi there, "
    sms_msg = f"{biz_name}: {greeting}your tech is on the way and will arrive in about 30 minutes."
    if biz_phone:
        sms_msg += f" Questions? {biz_phone}."

    sent_channels: list = []
    if phone:
        try:
            # send_sms_safe is sync — run in threadpool to keep the loop free
            import asyncio as _asyncio
            await _asyncio.get_running_loop().run_in_executor(None, send_sms_safe, phone, sms_msg)
            sent_channels.append("sms")
        except Exception as e:
            _l.warning(f"on-the-way SMS failed for {jid}: {e}")

    if email:
        html = (
            "<div style='font-family:Arial,sans-serif;color:#0A192F;max-width:520px;margin:auto'>"
            f"<h2 style='color:#FF7139;margin:0 0 10px'>{greeting.strip()}</h2>"
            f"<p>Your <strong>{biz_name}</strong> tech is on the way and will arrive in about <strong>30 minutes</strong>.</p>"
            + (f"<p style='color:#6B7280;font-size:13px'>Questions? Call <a href='tel:{biz_phone.replace(' ','')}'>{biz_phone}</a>.</p>" if biz_phone else "")
            + f"<p style='color:#9CA3AF;font-size:11px;margin-top:20px'>— {biz_name}</p>"
            "</div>"
        )
        try:
            await _send_customer_email(email, f"{biz_name}: We're 30 minutes away", html)
            sent_channels.append("email")
        except Exception as e:
            _l.warning(f"on-the-way email failed for {jid}: {e}")

    if not sent_channels:
        raise HTTPException(status_code=502, detail="Could not reach customer — SMS/email provider error.")

    await db.jobs.update_one(
        {"id": jid},
        {"$set": {"on_the_way_sent_at": now.isoformat(), "on_the_way_sent_channels": sent_channels}},
    )
    return {"ok": True, "sent_channels": sent_channels}


@router.post("/tech/jobs/{jid}/arriving-now")
async def tech_notify_arriving(jid: str, body: dict, user: dict = Depends(get_current_user)):
    """Tech taps 'Arriving in 5 min' → SMS/email the customer including a
    Google Maps link to the tech's live coordinates (captured client side via
    navigator.geolocation). Body: {lat, lng, accuracy?}. Short 15-minute
    rate limit — this is the final nudge before arrival."""
    import logging as _l
    staff_id = await _resolve_staff_id(user)
    job = await db.jobs.find_one({"id": jid, "staff_ids": staff_id}, {"_id": 0})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found or not assigned")

    phone = (job.get("customer_phone") or "").strip()
    email = (job.get("customer_email") or "").strip()
    if not phone and not email:
        raise HTTPException(status_code=400, detail="No phone or email on file for this customer")

    lat = body.get("lat") if isinstance(body, dict) else None
    lng = body.get("lng") if isinstance(body, dict) else None
    try:
        lat_f = float(lat) if lat is not None else None
        lng_f = float(lng) if lng is not None else None
    except (TypeError, ValueError):
        lat_f, lng_f = None, None

    now = datetime.now(timezone.utc)
    last_sent = job.get("arriving_now_sent_at")
    if last_sent:
        try:
            last_dt = datetime.fromisoformat(str(last_sent).replace("Z", "+00:00"))
            if (now - last_dt).total_seconds() < 15 * 60:
                mins = int((now - last_dt).total_seconds() // 60)
                raise HTTPException(status_code=429, detail=f"Already sent {mins} min ago — please wait before re-sending.")
        except HTTPException:
            raise
        except Exception:
            pass

    try:
        from server import _branding_for, send_sms_safe, _send_customer_email  # type: ignore
    except Exception as e:
        _l.error(f"arriving-now: helper imports failed: {e}")
        raise HTTPException(status_code=500, detail="Notification helpers unavailable")

    branding = await _branding_for(job)
    biz_name = (branding.get("name") or "Simcoe Mobile Wash").strip()
    biz_phone = (branding.get("phone") or "").strip()
    cust_first = ((job.get("customer_name") or "").split(" ")[0]) if job.get("customer_name") else ""
    greeting = f"Hi {cust_first}, " if cust_first else "Hi there, "

    maps_url = f"https://www.google.com/maps?q={lat_f:.6f},{lng_f:.6f}" if (lat_f is not None and lng_f is not None) else ""
    sms_msg = f"{biz_name}: {greeting}your tech is about 5 minutes away."
    if maps_url:
        sms_msg += f" Live location: {maps_url}"
    if biz_phone and not maps_url:
        sms_msg += f" Questions? {biz_phone}."

    sent_channels: list = []
    if phone:
        try:
            import asyncio as _asyncio
            await _asyncio.get_running_loop().run_in_executor(None, send_sms_safe, phone, sms_msg)
            sent_channels.append("sms")
        except Exception as e:
            _l.warning(f"arriving-now SMS failed for {jid}: {e}")

    if email:
        map_block = (
            f"<p style='margin:18px 0'><a href='{maps_url}' style='background:#FF7139;color:#fff;padding:11px 22px;border-radius:8px;text-decoration:none;font-weight:700'>Track live location on Google Maps</a></p>"
            if maps_url else ""
        )
        html = (
            "<div style='font-family:Arial,sans-serif;color:#0A192F;max-width:520px;margin:auto'>"
            f"<h2 style='color:#FF7139;margin:0 0 10px'>{greeting.strip()}</h2>"
            f"<p>Your <strong>{biz_name}</strong> tech is about <strong>5 minutes away</strong>.</p>"
            + map_block
            + (f"<p style='color:#6B7280;font-size:13px'>Questions? Call <a href='tel:{biz_phone.replace(' ','')}'>{biz_phone}</a>.</p>" if biz_phone else "")
            + f"<p style='color:#9CA3AF;font-size:11px;margin-top:20px'>— {biz_name}</p>"
            "</div>"
        )
        try:
            await _send_customer_email(email, f"{biz_name}: We're 5 minutes away", html)
            sent_channels.append("email")
        except Exception as e:
            _l.warning(f"arriving-now email failed for {jid}: {e}")

    if not sent_channels:
        raise HTTPException(status_code=502, detail="Could not reach customer — SMS/email provider error.")

    update: dict = {"arriving_now_sent_at": now.isoformat(), "arriving_now_sent_channels": sent_channels}
    if lat_f is not None and lng_f is not None:
        update["arriving_now_last_location"] = {"lat": lat_f, "lng": lng_f, "at": now.isoformat()}
    await db.jobs.update_one({"id": jid}, {"$set": update})
    return {"ok": True, "sent_channels": sent_channels, "maps_url": maps_url or None}

