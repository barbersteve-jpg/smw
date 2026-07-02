"""Tests for the tech 'Arriving in 5 min — Send live location' endpoint.

POST /api/tech/jobs/{jid}/arriving-now  body: {lat, lng, accuracy?}
Covers:
 - happy path with lat/lng → sent_channels + maps_url + persists arriving_now_last_location
 - happy path without coords → sent OK but maps_url=None + no last_location field
 - bad lat/lng ("abc") silently ignored → maps_url=None, still sends
 - 15-minute rate limit (NOT 60 like on-the-way) → 429
 - independence from on-the-way (can call both sequentially on same job)
 - 404 not assigned, 400 no phone+email
 - brand-aware SMS/email (SMW & Scoop It) via monkeypatch on server.send_sms_safe
   and server._send_customer_email (TestClient in-process, lazy-import friendly)
"""
import os
import sys
import uuid
import asyncio
import pathlib
from datetime import datetime, timezone

import pytest
import requests
from motor.motor_asyncio import AsyncIOMotorClient


# --- env bootstrap (frontend BASE_URL + backend Mongo) ----------------------
def _load_env_file(p: pathlib.Path):
    if not p.exists():
        return
    for line in p.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        v = v.strip().strip('"').strip("'")
        os.environ.setdefault(k, v)


_load_env_file(pathlib.Path("/app/backend/.env"))
_load_env_file(pathlib.Path("/app/frontend/.env"))

BASE_URL = (os.environ.get("REACT_APP_BACKEND_URL") or "").rstrip("/")
API = f"{BASE_URL}/api"

TECH_EMAIL = "tech@simcoemobilewash.com"
TECH_PASSWORD = "Tech1234!"
TECH_STAFF_ID = "ca87885b-6663-40ef-8aef-ab6508220e1f"
TECH_OWNER_ID = "c6c88692-c144-406c-8dea-92f91af9d1ed"

MONGO_URL = os.environ["MONGO_URL"]
DB_NAME = os.environ.get("DB_NAME", "bluecolla_iq_db")


# --------------------------- Helpers ----------------------------------------
def _mongo_db():
    return AsyncIOMotorClient(MONGO_URL)[DB_NAME]


async def _seed_job(
    *, tenant_id: str = "smw", staff_ids=None, phone: str = "+15555550001",
    email: str = "cust@example.com", customer_name: str = "Alice Tester",
    status: str = "scheduled",
) -> str:
    db = _mongo_db()
    jid = f"TESTARN_{uuid.uuid4().hex[:10]}"
    doc = {
        "id": jid,
        "tenant_id": tenant_id,
        "owner_id": TECH_OWNER_ID,
        "staff_ids": staff_ids if staff_ids is not None else [TECH_STAFF_ID],
        "title": "TEST Arriving-now job",
        "customer_name": customer_name,
        "customer_phone": phone,
        "customer_email": email,
        "address": "123 Test St, Barrie, ON",
        "scheduled_at": datetime.now(timezone.utc).isoformat(),
        "status": status,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.jobs.insert_one(doc)
    return jid


async def _get_job(jid: str) -> dict:
    return await _mongo_db().jobs.find_one({"id": jid}, {"_id": 0})


async def _delete_jobs_by_ids(ids):
    if ids:
        await _mongo_db().jobs.delete_many({"id": {"$in": list(ids)}})


async def _clear_arriving(jid: str):
    await _mongo_db().jobs.update_one(
        {"id": jid},
        {"$unset": {
            "arriving_now_sent_at": "",
            "arriving_now_sent_channels": "",
            "arriving_now_last_location": "",
        }},
    )


def _run(coro):
    try:
        loop = asyncio.get_event_loop()
        if loop.is_running():
            raise RuntimeError("nested")
    except RuntimeError:
        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)
    return loop.run_until_complete(coro)


# --------------------------- Fixtures ---------------------------------------
@pytest.fixture(scope="session")
def tech_token():
    r = requests.post(f"{API}/auth/login",
                      json={"email": TECH_EMAIL, "password": TECH_PASSWORD}, timeout=30)
    assert r.status_code == 200, f"tech login failed: {r.status_code} {r.text}"
    tok = r.json()["access_token"]
    assert isinstance(tok, str) and len(tok) > 10
    return tok


@pytest.fixture(scope="session")
def tech_headers(tech_token):
    return {"Authorization": f"Bearer {tech_token}", "Content-Type": "application/json"}


@pytest.fixture
def seeded_jobs():
    created = []
    yield created
    if created:
        _run(_delete_jobs_by_ids(created))


# ---------------- HTTP-based tests (against live preview server) -------------
class TestArrivingNowHappyPath:
    def test_success_with_coords_returns_maps_url_and_persists(self, tech_headers, seeded_jobs):
        jid = _run(_seed_job())
        seeded_jobs.append(jid)
        lat, lng = 44.389, -79.69
        r = requests.post(f"{API}/tech/jobs/{jid}/arriving-now",
                          headers=tech_headers, json={"lat": lat, "lng": lng, "accuracy": 12.5},
                          timeout=30)
        assert r.status_code == 200, r.text
        data = r.json()
        assert data.get("ok") is True
        chans = data.get("sent_channels") or []
        assert "sms" in chans and "email" in chans, chans
        # maps_url must contain 6-decimal coords
        assert data.get("maps_url") == f"https://www.google.com/maps?q={lat:.6f},{lng:.6f}", data.get("maps_url")

        # Persistence
        job = _run(_get_job(jid))
        assert job.get("arriving_now_sent_at"), "arriving_now_sent_at must be stamped"
        assert set(job.get("arriving_now_sent_channels") or []) == set(chans)
        loc = job.get("arriving_now_last_location") or {}
        assert loc.get("lat") == lat and loc.get("lng") == lng
        assert loc.get("at"), "last_location.at must be present"

    def test_success_without_coords_returns_no_maps_url_no_last_location(self, tech_headers, seeded_jobs):
        jid = _run(_seed_job())
        seeded_jobs.append(jid)
        r = requests.post(f"{API}/tech/jobs/{jid}/arriving-now",
                          headers=tech_headers, json={}, timeout=30)
        assert r.status_code == 200, r.text
        data = r.json()
        assert data.get("ok") is True
        assert data.get("maps_url") is None, f"maps_url must be None when no coords, got {data.get('maps_url')}"
        chans = data.get("sent_channels") or []
        assert "sms" in chans and "email" in chans

        job = _run(_get_job(jid))
        assert job.get("arriving_now_sent_at")
        assert "arriving_now_last_location" not in job, \
            f"arriving_now_last_location must NOT be written when no coords, got {job.get('arriving_now_last_location')}"

    def test_bad_lat_lng_strings_silently_ignored(self, tech_headers, seeded_jobs):
        jid = _run(_seed_job())
        seeded_jobs.append(jid)
        r = requests.post(f"{API}/tech/jobs/{jid}/arriving-now",
                          headers=tech_headers, json={"lat": "abc", "lng": "def"},
                          timeout=30)
        assert r.status_code == 200, r.text
        data = r.json()
        assert data.get("maps_url") is None, data
        assert "sms" in (data.get("sent_channels") or [])
        job = _run(_get_job(jid))
        assert "arriving_now_last_location" not in job


class TestArrivingNowRateLimit:
    def test_second_post_within_15_minutes_returns_429(self, tech_headers, seeded_jobs):
        jid = _run(_seed_job())
        seeded_jobs.append(jid)
        r1 = requests.post(f"{API}/tech/jobs/{jid}/arriving-now",
                           headers=tech_headers, json={"lat": 44.0, "lng": -79.0}, timeout=30)
        assert r1.status_code == 200
        r2 = requests.post(f"{API}/tech/jobs/{jid}/arriving-now",
                           headers=tech_headers, json={"lat": 44.0, "lng": -79.0}, timeout=30)
        assert r2.status_code == 429, r2.text
        detail = (r2.json().get("detail") or "").lower()
        assert "already sent" in detail and "min ago" in detail

    def test_clearing_last_sent_allows_fresh_send(self, tech_headers, seeded_jobs):
        jid = _run(_seed_job())
        seeded_jobs.append(jid)
        r1 = requests.post(f"{API}/tech/jobs/{jid}/arriving-now",
                           headers=tech_headers, json={}, timeout=30)
        assert r1.status_code == 200
        _run(_clear_arriving(jid))
        r2 = requests.post(f"{API}/tech/jobs/{jid}/arriving-now",
                           headers=tech_headers, json={}, timeout=30)
        assert r2.status_code == 200, r2.text

    def test_independent_from_on_the_way(self, tech_headers, seeded_jobs):
        """On-the-way (60min) and arriving-now (15min) windows must NOT interfere."""
        jid = _run(_seed_job())
        seeded_jobs.append(jid)
        r1 = requests.post(f"{API}/tech/jobs/{jid}/on-the-way",
                           headers=tech_headers, timeout=30)
        assert r1.status_code == 200, r1.text
        r2 = requests.post(f"{API}/tech/jobs/{jid}/arriving-now",
                           headers=tech_headers, json={"lat": 44.0, "lng": -79.0}, timeout=30)
        assert r2.status_code == 200, r2.text
        # both stamps present
        job = _run(_get_job(jid))
        assert job.get("on_the_way_sent_at")
        assert job.get("arriving_now_sent_at")


class TestArrivingNowAuthorization:
    def test_404_when_not_assigned_to_tech(self, tech_headers, seeded_jobs):
        other_staff = str(uuid.uuid4())
        jid = _run(_seed_job(staff_ids=[other_staff]))
        seeded_jobs.append(jid)
        r = requests.post(f"{API}/tech/jobs/{jid}/arriving-now",
                          headers=tech_headers, json={"lat": 44.0, "lng": -79.0}, timeout=30)
        assert r.status_code == 404, r.text


class TestArrivingNowValidation:
    def test_400_when_no_phone_and_no_email(self, tech_headers, seeded_jobs):
        jid = _run(_seed_job(phone="", email=""))
        seeded_jobs.append(jid)
        r = requests.post(f"{API}/tech/jobs/{jid}/arriving-now",
                          headers=tech_headers, json={"lat": 44.0, "lng": -79.0}, timeout=30)
        assert r.status_code == 400, r.text
        assert "No phone or email on file" in (r.json().get("detail") or "")


# ---------------- Branding tests via TestClient monkeypatch ----------------
@pytest.fixture(scope="module")
def app_client():
    sys.path.insert(0, "/app/backend")
    from fastapi.testclient import TestClient
    import server
    with TestClient(server.app) as c:
        yield c


@pytest.fixture(scope="module")
def tech_cookie(app_client):
    r = app_client.post("/api/auth/login",
                        json={"email": TECH_EMAIL, "password": TECH_PASSWORD})
    assert r.status_code == 200, r.text
    return r.json()["access_token"]


def _auth(t):
    return {"Authorization": f"Bearer {t}"}


class TestArrivingNowBranding:
    def test_smw_branding_with_coords(self, app_client, tech_cookie, monkeypatch):
        import server
        captured = {"sms": [], "email": []}

        def fake_sms(to, message):
            captured["sms"].append((to, message))
            return {"ok": True}

        async def fake_email(to, subject, html, att_b=None, att_n=None):
            captured["email"].append({"to": to, "subject": subject, "html": html})
            return {"ok": True}

        monkeypatch.setattr(server, "send_sms_safe", fake_sms)
        monkeypatch.setattr(server, "_send_customer_email", fake_email)

        lat, lng = 44.389, -79.69
        jid = _run(_seed_job(tenant_id="smw", customer_name="Bob Smith"))
        try:
            r = app_client.post(f"/api/tech/jobs/{jid}/arriving-now",
                                headers=_auth(tech_cookie),
                                json={"lat": lat, "lng": lng})
            assert r.status_code == 200, r.text
            data = r.json()
            assert data["maps_url"] == f"https://www.google.com/maps?q={lat:.6f},{lng:.6f}"

            assert captured["sms"], "SMS was not sent"
            _to, msg = captured["sms"][0]
            assert msg.startswith("Simcoe Mobile Wash: "), msg
            assert "Hi Bob" in msg
            assert "5 minutes away" in msg
            assert f"Live location: https://www.google.com/maps?q={lat:.6f},{lng:.6f}" in msg, msg

            assert captured["email"], "Email was not sent"
            e = captured["email"][0]
            assert e["subject"] == "Simcoe Mobile Wash: We're 5 minutes away", e["subject"]
            # Orange "Track live location on Google Maps" button in email
            assert "Track live location on Google Maps" in e["html"]
            assert "#FF7139" in e["html"]  # orange button color
            assert f"https://www.google.com/maps?q={lat:.6f},{lng:.6f}" in e["html"]
        finally:
            _run(_delete_jobs_by_ids([jid]))

    def test_scoopit_branding_with_coords(self, app_client, tech_cookie, monkeypatch):
        import server
        captured = {"sms": [], "email": []}

        def fake_sms(to, message):
            captured["sms"].append((to, message))
            return {"ok": True}

        async def fake_email(to, subject, html, att_b=None, att_n=None):
            captured["email"].append({"to": to, "subject": subject, "html": html})
            return {"ok": True}

        monkeypatch.setattr(server, "send_sms_safe", fake_sms)
        monkeypatch.setattr(server, "_send_customer_email", fake_email)

        lat, lng = 44.0, -79.5
        jid = _run(_seed_job(tenant_id="scoopit", customer_name="Carol Jones"))
        try:
            r = app_client.post(f"/api/tech/jobs/{jid}/arriving-now",
                                headers=_auth(tech_cookie),
                                json={"lat": lat, "lng": lng})
            assert r.status_code == 200, r.text

            _to, msg = captured["sms"][0]
            assert msg.startswith("Scoop It: "), msg
            assert "Hi Carol" in msg
            assert "5 minutes away" in msg
            assert "Live location:" in msg

            e = captured["email"][0]
            assert e["subject"] == "Scoop It: We're 5 minutes away", e["subject"]
            assert "Track live location on Google Maps" in e["html"]
        finally:
            _run(_delete_jobs_by_ids([jid]))

    def test_no_coords_email_omits_map_button(self, app_client, tech_cookie, monkeypatch):
        import server
        captured = {"sms": [], "email": []}

        def fake_sms(to, message):
            captured["sms"].append((to, message))
            return {"ok": True}

        async def fake_email(to, subject, html, att_b=None, att_n=None):
            captured["email"].append({"to": to, "subject": subject, "html": html})
            return {"ok": True}

        monkeypatch.setattr(server, "send_sms_safe", fake_sms)
        monkeypatch.setattr(server, "_send_customer_email", fake_email)

        jid = _run(_seed_job(tenant_id="smw", customer_name="Dave Doe"))
        try:
            r = app_client.post(f"/api/tech/jobs/{jid}/arriving-now",
                                headers=_auth(tech_cookie), json={})
            assert r.status_code == 200, r.text
            data = r.json()
            assert data["maps_url"] is None

            _to, msg = captured["sms"][0]
            assert "Live location:" not in msg, f"SMS should have no map link when no coords: {msg}"
            assert "5 minutes away" in msg

            e = captured["email"][0]
            assert "Track live location on Google Maps" not in e["html"], \
                "Email should NOT have the map button when no coords"
        finally:
            _run(_delete_jobs_by_ids([jid]))
