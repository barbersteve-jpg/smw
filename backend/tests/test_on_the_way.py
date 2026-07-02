"""Tests for the tech 'On my way — notify customer (30 min)' endpoint.

POST /api/tech/jobs/{jid}/on-the-way
Covers:
 - happy path (sms + email)
 - 60-minute rate-limit (429)
 - 404 when job not assigned to tech
 - 400 when neither phone nor email
 - brand-aware SMS + email subject (Scoop It vs Simcoe Mobile Wash) — via TestClient monkeypatch
 - partial-failure idempotence (one channel raises, other succeeds → 200)
 - both-fail → 502
"""
import os
import sys
import uuid
import asyncio
import pathlib
from datetime import datetime, timezone, timedelta

import pytest
import requests
from motor.motor_asyncio import AsyncIOMotorClient


# --- env bootstrap (frontend BASE_URL + backend Mongo) -----------------------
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


# --------------------------- Helpers -----------------------------------------
def _mongo_db():
    return AsyncIOMotorClient(MONGO_URL)[DB_NAME]


async def _seed_job(
    *, tenant_id: str = "smw", staff_ids=None, phone: str = "+15555550001",
    email: str = "cust@example.com", customer_name: str = "Alice Tester",
    status: str = "scheduled",
) -> str:
    db = _mongo_db()
    jid = f"TESTOTW_{uuid.uuid4().hex[:10]}"
    doc = {
        "id": jid,
        "tenant_id": tenant_id,
        "owner_id": TECH_OWNER_ID,
        "staff_ids": staff_ids if staff_ids is not None else [TECH_STAFF_ID],
        "title": "TEST On-the-way job",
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


async def _clear_sent(jid: str):
    await _mongo_db().jobs.update_one(
        {"id": jid}, {"$unset": {"on_the_way_sent_at": "", "on_the_way_sent_channels": ""}}
    )


# --------------------------- Fixtures ----------------------------------------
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
    """Track seeded job ids and delete them at end of test."""
    created = []
    yield created
    if created:
        asyncio.get_event_loop().run_until_complete(_delete_jobs_by_ids(created))


def _run(coro):
    """Run an async coroutine inside a sync test."""
    try:
        loop = asyncio.get_event_loop()
        if loop.is_running():
            raise RuntimeError("nested")
    except RuntimeError:
        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)
    return loop.run_until_complete(coro)


# ---------------- HTTP-based tests (against live preview server) -------------
class TestOnTheWayHappyPath:
    def test_success_sms_and_email_and_persists_flags(self, tech_headers, seeded_jobs):
        jid = _run(_seed_job())
        seeded_jobs.append(jid)
        r = requests.post(f"{API}/tech/jobs/{jid}/on-the-way",
                          headers=tech_headers, timeout=30)
        assert r.status_code == 200, r.text
        data = r.json()
        assert data.get("ok") is True
        chans = data.get("sent_channels") or []
        assert set(chans) <= {"sms", "email"} and chans, chans
        # Preview env has no Twilio creds → send_sms_safe returns a queued dict
        # (not raising) so 'sms' should still be appended. Email likewise.
        assert "sms" in chans and "email" in chans, chans

        # Persistence
        job = _run(_get_job(jid))
        assert job.get("on_the_way_sent_at"), "on_the_way_sent_at must be stamped"
        assert set(job.get("on_the_way_sent_channels") or []) == set(chans)


class TestOnTheWayRateLimit:
    def test_second_post_within_60_minutes_returns_429(self, tech_headers, seeded_jobs):
        jid = _run(_seed_job())
        seeded_jobs.append(jid)
        r1 = requests.post(f"{API}/tech/jobs/{jid}/on-the-way",
                           headers=tech_headers, timeout=30)
        assert r1.status_code == 200
        r2 = requests.post(f"{API}/tech/jobs/{jid}/on-the-way",
                           headers=tech_headers, timeout=30)
        assert r2.status_code == 429, r2.text
        detail = (r2.json().get("detail") or "").lower()
        assert "already sent" in detail and "min ago" in detail

    def test_clearing_last_sent_allows_fresh_send(self, tech_headers, seeded_jobs):
        jid = _run(_seed_job())
        seeded_jobs.append(jid)
        r1 = requests.post(f"{API}/tech/jobs/{jid}/on-the-way",
                           headers=tech_headers, timeout=30)
        assert r1.status_code == 200
        # Simulate >60 min passed by clearing on_the_way_sent_at
        _run(_clear_sent(jid))
        r2 = requests.post(f"{API}/tech/jobs/{jid}/on-the-way",
                           headers=tech_headers, timeout=30)
        assert r2.status_code == 200, r2.text


class TestOnTheWayAuthorization:
    def test_404_when_not_assigned_to_tech(self, tech_headers, seeded_jobs):
        other_staff = str(uuid.uuid4())
        jid = _run(_seed_job(staff_ids=[other_staff]))
        seeded_jobs.append(jid)
        r = requests.post(f"{API}/tech/jobs/{jid}/on-the-way",
                          headers=tech_headers, timeout=30)
        assert r.status_code == 404, r.text
        assert "not found" in (r.json().get("detail") or "").lower()


class TestOnTheWayValidation:
    def test_400_when_no_phone_and_no_email(self, tech_headers, seeded_jobs):
        jid = _run(_seed_job(phone="", email=""))
        seeded_jobs.append(jid)
        r = requests.post(f"{API}/tech/jobs/{jid}/on-the-way",
                          headers=tech_headers, timeout=30)
        assert r.status_code == 400, r.text
        assert "No phone or email on file" in (r.json().get("detail") or "")


# ---------------- Branding + partial-failure tests via TestClient ------------
# These need to monkey-patch server.send_sms_safe / server._send_customer_email
# so we can inspect args / force exceptions. We use FastAPI's TestClient which
# imports the running app in-process (shares MongoDB with the live preview).
@pytest.fixture(scope="module")
def app_client():
    # Ensure /app/backend is on sys.path so `import server` works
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


class TestOnTheWayBranding:
    def test_smw_branding(self, app_client, tech_cookie, monkeypatch):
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

        jid = _run(_seed_job(tenant_id="smw", customer_name="Bob Smith"))
        try:
            r = app_client.post(f"/api/tech/jobs/{jid}/on-the-way", headers=_auth(tech_cookie))
            assert r.status_code == 200, r.text
            data = r.json()
            assert "sms" in data["sent_channels"] and "email" in data["sent_channels"]

            assert captured["sms"], "SMS was not sent"
            _to, msg = captured["sms"][0]
            assert msg.startswith("Simcoe Mobile Wash: "), msg
            assert "Hi Bob" in msg
            assert "30 minutes" in msg

            assert captured["email"], "Email was not sent"
            e = captured["email"][0]
            assert e["subject"] == "Simcoe Mobile Wash: We're 30 minutes away", e["subject"]
            assert "Simcoe Mobile Wash" in e["html"]
        finally:
            _run(_delete_jobs_by_ids([jid]))

    def test_scoopit_branding(self, app_client, tech_cookie, monkeypatch):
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

        jid = _run(_seed_job(tenant_id="scoopit", customer_name="Carol Jones"))
        try:
            r = app_client.post(f"/api/tech/jobs/{jid}/on-the-way", headers=_auth(tech_cookie))
            assert r.status_code == 200, r.text

            assert captured["sms"], "SMS was not sent"
            _to, msg = captured["sms"][0]
            assert msg.startswith("Scoop It: "), msg
            assert "Hi Carol" in msg

            assert captured["email"], "Email was not sent"
            e = captured["email"][0]
            assert e["subject"] == "Scoop It: We're 30 minutes away", e["subject"]
        finally:
            _run(_delete_jobs_by_ids([jid]))


class TestOnTheWayPartialFailure:
    def test_sms_fails_email_succeeds_still_200(self, app_client, tech_cookie, monkeypatch):
        import server

        def fake_sms(to, message):
            raise RuntimeError("Twilio boom")

        captured = {"email": []}
        async def fake_email(to, subject, html, att_b=None, att_n=None):
            captured["email"].append({"to": to, "subject": subject})
            return {"ok": True}

        monkeypatch.setattr(server, "send_sms_safe", fake_sms)
        monkeypatch.setattr(server, "_send_customer_email", fake_email)

        jid = _run(_seed_job(tenant_id="smw"))
        try:
            r = app_client.post(f"/api/tech/jobs/{jid}/on-the-way", headers=_auth(tech_cookie))
            assert r.status_code == 200, r.text
            data = r.json()
            assert data["sent_channels"] == ["email"], data
            job = _run(_get_job(jid))
            assert job.get("on_the_way_sent_at")
            assert job.get("on_the_way_sent_channels") == ["email"]
        finally:
            _run(_delete_jobs_by_ids([jid]))

    def test_email_fails_sms_succeeds_still_200(self, app_client, tech_cookie, monkeypatch):
        import server

        captured = {"sms": []}
        def fake_sms(to, message):
            captured["sms"].append((to, message))
            return {"ok": True}

        async def fake_email(to, subject, html, att_b=None, att_n=None):
            raise RuntimeError("Graph boom")

        monkeypatch.setattr(server, "send_sms_safe", fake_sms)
        monkeypatch.setattr(server, "_send_customer_email", fake_email)

        jid = _run(_seed_job(tenant_id="smw"))
        try:
            r = app_client.post(f"/api/tech/jobs/{jid}/on-the-way", headers=_auth(tech_cookie))
            assert r.status_code == 200, r.text
            data = r.json()
            assert data["sent_channels"] == ["sms"], data
            job = _run(_get_job(jid))
            assert job.get("on_the_way_sent_at")
            assert job.get("on_the_way_sent_channels") == ["sms"]
        finally:
            _run(_delete_jobs_by_ids([jid]))

    def test_both_fail_returns_502_and_no_stamp(self, app_client, tech_cookie, monkeypatch):
        import server

        def fake_sms(to, message):
            raise RuntimeError("Twilio boom")

        async def fake_email(to, subject, html, att_b=None, att_n=None):
            raise RuntimeError("Graph boom")

        monkeypatch.setattr(server, "send_sms_safe", fake_sms)
        monkeypatch.setattr(server, "_send_customer_email", fake_email)

        jid = _run(_seed_job(tenant_id="smw"))
        try:
            r = app_client.post(f"/api/tech/jobs/{jid}/on-the-way", headers=_auth(tech_cookie))
            assert r.status_code == 502, r.text
            job = _run(_get_job(jid))
            # DB stamp only happens after at least one channel succeeded
            assert not job.get("on_the_way_sent_at"), \
                f"on_the_way_sent_at should not be set on total failure, got {job.get('on_the_way_sent_at')}"
        finally:
            _run(_delete_jobs_by_ids([jid]))
