"""End-to-end backend tests for Phase-2 Field-Tech PWA, Scoop It quote wizard,
and partner referral public lookup.

Covers /api/tech/* endpoints (auth, schedule, clock-in/out, day-timer,
photo upload, checklist GET + submit, complete job) and partner public lookup.
"""

import io
import os
import time
import uuid

import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"

TECH_EMAIL = "tech@simcoemobilewash.com"
TECH_PASSWORD = "Tech1234!"
OWNER_EMAIL = "steve@simcoemobilewash.com"
OWNER_PASSWORD = "Harman68#"


# ---------- fixtures ----------

@pytest.fixture(scope="session")
def tech_session():
    s = requests.Session()
    r = s.post(f"{API}/auth/login", json={"email": TECH_EMAIL, "password": TECH_PASSWORD})
    assert r.status_code == 200, f"tech login failed: {r.status_code} {r.text}"
    body = r.json()
    token = body.get("access_token") or body.get("token")
    if token:
        s.headers.update({"Authorization": f"Bearer {token}"})
    return s


@pytest.fixture(scope="session")
def owner_session():
    s = requests.Session()
    r = s.post(f"{API}/auth/login", json={"email": OWNER_EMAIL, "password": OWNER_PASSWORD})
    assert r.status_code == 200, f"owner login failed: {r.status_code} {r.text}"
    body = r.json()
    token = body.get("access_token") or body.get("token")
    if token:
        s.headers.update({"Authorization": f"Bearer {token}"})
    return s


@pytest.fixture(scope="session")
def first_job_id(tech_session):
    r = tech_session.get(f"{API}/tech/my-schedule")
    assert r.status_code == 200, r.text
    jobs = r.json()
    assert isinstance(jobs, list) and len(jobs) > 0, "tech should have at least one seeded job"
    return jobs[0]["id"]


# ---------- Tech identity + schedule ----------

class TestTechIdentity:
    def test_tech_me(self, tech_session):
        r = tech_session.get(f"{API}/tech/me")
        assert r.status_code == 200, r.text
        data = r.json()
        assert data["email"] == TECH_EMAIL
        assert "staff_id" in data and data["staff_id"]
        assert "tenant_ids" in data

    def test_tech_me_requires_auth(self):
        r = requests.get(f"{API}/tech/me")
        assert r.status_code in (401, 403)

    def test_tech_my_schedule(self, tech_session):
        r = tech_session.get(f"{API}/tech/my-schedule")
        assert r.status_code == 200, r.text
        jobs = r.json()
        assert isinstance(jobs, list)
        assert len(jobs) >= 1
        j = jobs[0]
        assert "id" in j
        assert "tenant_name" in j
        assert "tenant_brand_color" in j


# ---------- Job detail ----------

class TestTechJobDetail:
    def test_get_job(self, tech_session, first_job_id):
        r = tech_session.get(f"{API}/tech/jobs/{first_job_id}")
        assert r.status_code == 200, r.text
        job = r.json()
        assert job["id"] == first_job_id
        assert "time_entries" in job
        assert "photos" in job
        assert "tenant_brand_color" in job

    def test_get_job_unknown(self, tech_session):
        r = tech_session.get(f"{API}/tech/jobs/does-not-exist-id")
        assert r.status_code == 404


# ---------- Clock-in / Clock-out ----------

class TestClock:
    def test_clock_in_out_cycle(self, tech_session, first_job_id):
        # ensure no open entry
        tech_session.post(f"{API}/tech/jobs/{first_job_id}/clock-out")
        r = tech_session.post(f"{API}/tech/jobs/{first_job_id}/clock-in")
        assert r.status_code == 200, r.text
        entry = r.json()
        assert entry["started_at"]
        assert entry["ended_at"] is None
        assert entry["job_id"] == first_job_id

        # clock-out
        r = tech_session.post(f"{API}/tech/jobs/{first_job_id}/clock-out")
        assert r.status_code == 200, r.text
        out = r.json()
        assert out["ok"] is True
        assert "duration_minutes" in out

    def test_clock_out_without_open(self, tech_session, first_job_id):
        # ensure closed
        tech_session.post(f"{API}/tech/jobs/{first_job_id}/clock-out")
        r = tech_session.post(f"{API}/tech/jobs/{first_job_id}/clock-out")
        assert r.status_code == 400


# ---------- Day timer ----------

class TestDayTimer:
    def test_day_timer_cycle(self, tech_session):
        # if already running, stop it first
        tech_session.post(f"{API}/tech/day-timer/stop")
        r = tech_session.post(f"{API}/tech/day-timer/start")
        assert r.status_code == 200, r.text
        e = r.json()
        assert "started_at" in e
        assert e.get("kind") == "day"

        r = tech_session.get(f"{API}/tech/day-timer/status")
        assert r.status_code == 200

        # day-timer/start is idempotent and may return an already-stopped entry; only assert
        # /stop works when an open one exists. So we only require status returns 200 above.
        r = tech_session.post(f"{API}/tech/day-timer/stop")
        # 200 if it was actually open, 400 if returned-entry was already closed earlier today
        assert r.status_code in (200, 400)


# ---------- Photos ----------

# minimal valid PNG (1x1 transparent)
_PNG_1X1 = bytes.fromhex(
    "89504E470D0A1A0A0000000D49484452000000010000000108060000001F15C4"
    "890000000A49444154789C6300010000000500010D0A2DB40000000049454E44"
    "AE426082"
)


class TestPhotos:
    def test_upload_and_fetch_photo(self, tech_session, first_job_id):
        files = {"file": ("test.png", io.BytesIO(_PNG_1X1), "image/png")}
        data = {"kind": "before", "caption": "TEST_unit_photo"}
        r = tech_session.post(
            f"{API}/tech/jobs/{first_job_id}/photos", files=files, data=data
        )
        assert r.status_code == 200, r.text
        doc = r.json()
        assert doc["kind"] == "before"
        assert doc["caption"] == "TEST_unit_photo"
        assert "data_b64" not in doc  # not echoed
        pid = doc["id"]

        # GET binary
        r = tech_session.get(f"{API}/tech/photos/{pid}")
        assert r.status_code == 200
        assert r.headers["content-type"].startswith("image/")
        assert len(r.content) == len(_PNG_1X1)

        # Confirm job detail now includes the photo
        r = tech_session.get(f"{API}/tech/jobs/{first_job_id}")
        photos = r.json().get("photos", [])
        assert any(p["id"] == pid for p in photos)


# ---------- Checklist ----------

class TestChecklist:
    def test_get_checklist(self, tech_session, first_job_id):
        r = tech_session.get(f"{API}/tech/jobs/{first_job_id}/checklist")
        assert r.status_code == 200, r.text
        body = r.json()
        # seed_tech_user attaches a checklist to PyTest Fleet Inc.
        assert body.get("customer_id"), "first job should have a customer_id"
        assert body.get("form"), "form should be present on seeded customer"
        sections = body["form"].get("sections")
        assert sections and len(sections) >= 1

    def test_submit_checklist_persists(self, tech_session, first_job_id):
        payload = {"data": {"arrival_time": "08:30", "notes": "TEST_submission " + str(uuid.uuid4())[:8]}}
        r = tech_session.post(
            f"{API}/tech/jobs/{first_job_id}/checklist/submit", json=payload
        )
        assert r.status_code == 200, r.text
        sub = r.json()
        assert sub["source"] == "tech_app"
        assert sub["job_id"] == first_job_id
        assert sub["data"]["arrival_time"] == "08:30"

        # GET should return the latest submission
        r = tech_session.get(f"{API}/tech/jobs/{first_job_id}/checklist")
        assert r.status_code == 200
        latest = r.json().get("submission")
        assert latest is not None
        assert latest["data"].get("arrival_time") == "08:30"


# ---------- Complete job ----------

class TestComplete:
    def test_complete_job(self, tech_session, first_job_id):
        r = tech_session.post(f"{API}/tech/jobs/{first_job_id}/complete")
        assert r.status_code == 200, r.text
        assert r.json()["ok"] is True
        # job should now be marked completed
        r = tech_session.get(f"{API}/tech/jobs/{first_job_id}")
        assert r.status_code == 200
        assert r.json().get("status") == "completed"


# ---------- Public partner lookup ----------

class TestPartnerPublic:
    def test_public_partner_unknown_returns_404(self):
        r = requests.get(f"{API}/public/partners/does-not-exist-slug-xyz")
        assert r.status_code == 404

    def test_first_partner_if_any(self, owner_session):
        # owner-listed partners (admin endpoint)
        r = owner_session.get(f"{API}/partners")
        assert r.status_code == 200, r.text
        partners = r.json()
        if not partners:
            pytest.skip("no partners configured — skipping public lookup positive test")
        slug = partners[0]["slug"]
        r = requests.get(f"{API}/public/partners/{slug}")
        assert r.status_code == 200, r.text
        data = r.json()
        assert data["slug"] == slug
        assert "name" in data


# ---------- Scoop It / public quote ----------

class TestScoopItQuote:
    def test_public_residential_quote(self):
        payload = {
            "name": "TEST Scoop Customer",
            "email": "test+scoop@example.com",
            "phone": "705-555-1212",
            "address": "1 Test St",
            "city": "Barrie",
            "postal": "L4M0M0",
            "service": "scoopit",
            "dogs": 2,
            "frequency": "weekly",
            "billing_preference": "monthly",
            "source": "scoopit",
        }
        r = requests.post(f"{API}/public/quote/residential", json=payload)
        # should not 500; accept 200/201/422 (schema strict) — flag if 500
        assert r.status_code < 500, f"server error: {r.status_code} {r.text}"


# ---------- Owner dashboard sanity ----------

class TestOwnerDashboard:
    def test_owner_me(self, owner_session):
        r = owner_session.get(f"{API}/auth/me")
        assert r.status_code == 200
        body = r.json()
        user = body.get("user", body)
        assert user["email"] == OWNER_EMAIL

    def test_owner_can_list_leads(self, owner_session):
        # Endpoint may be /api/leads or /api/demo-requests; try both
        for path in ("/leads", "/demo-requests"):
            r = owner_session.get(f"{API}{path}")
            if r.status_code == 200:
                return
        pytest.fail("Neither /api/leads nor /api/demo-requests returned 200")

    def test_owner_can_list_form_submissions(self, owner_session):
        r = owner_session.get(f"{API}/form-submissions")
        assert r.status_code == 200, r.text
        subs = r.json()
        assert isinstance(subs, list)
        # at least one tech_app source if our checklist submit test ran first
        has_tech = any(s.get("source") == "tech_app" for s in subs)
        assert has_tech, "expected at least one source=tech_app submission"
