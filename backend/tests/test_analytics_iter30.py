"""Iteration 30 — First-party analytics + GA4 wiring tests.

Covers:
  - POST /api/analytics/pageview (public, referrer classification, tenant fallback)
  - POST /api/analytics/event (public)
  - GET  /api/analytics/overview / timeseries / funnel / sources / session (auth)
  - Conversion attribution via /api/public/quote/residential
                              /api/public/quote/commercial
                              /api/public/demo-request
"""
from __future__ import annotations

import os
import uuid
import time
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "").rstrip("/")
if not BASE_URL:
    # Fall back to frontend/.env at test time
    try:
        with open("/app/frontend/.env") as f:
            for line in f:
                if line.startswith("REACT_APP_BACKEND_URL="):
                    BASE_URL = line.split("=", 1)[1].strip().rstrip("/")
                    break
    except Exception:
        pass

assert BASE_URL, "REACT_APP_BACKEND_URL must be set"

ADMIN_EMAIL = "steve@simcoemobilewash.com"
ADMIN_PASS = "Harman68#"

RUN_ID = f"ITER30-{uuid.uuid4().hex[:8]}"


# ---------- fixtures ----------
@pytest.fixture(scope="session")
def api():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


@pytest.fixture(scope="session")
def auth(api):
    r = api.post(f"{BASE_URL}/api/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASS})
    if r.status_code != 200:
        pytest.skip(f"Admin login failed: {r.status_code} {r.text}")
    data = r.json()
    token = data.get("access_token") or data.get("token")
    if not token:
        pytest.skip("Login OK but no token in body")
    return {"Authorization": f"Bearer {token}"}


# ---------- pageview classification ----------
class TestPageviewClassification:
    def _post_pv(self, api, referrer="", utm_source="", utm_medium="", tenant="smw",
                 host="", session_id=None, path="/", landing=True):
        sid = session_id or f"{RUN_ID}-{uuid.uuid4().hex[:6]}"
        body = {
            "tenant": tenant,
            "session_id": sid,
            "path": path,
            "host": host or "service-dispatch-50.preview.emergentagent.com",
            "referrer": referrer,
            "utm_source": utm_source,
            "utm_medium": utm_medium,
            "utm_campaign": "",
            "device": "desktop",
            "browser": "Chrome",
            "landing": landing,
            "is_first_visit": True,
        }
        r = api.post(f"{BASE_URL}/api/analytics/pageview", json=body)
        assert r.status_code == 200, r.text
        assert r.json().get("ok") is True
        return sid

    def test_google_organic(self, api, auth):
        sid = self._post_pv(api, referrer="https://www.google.com/search?q=pressure+washing")
        r = requests.get(f"{BASE_URL}/api/analytics/session/{sid}", headers=auth)
        assert r.status_code == 200
        pv = r.json()["pageviews"][0]
        assert pv["source"] == "Organic Search"

    def test_paid_search_utm(self, api, auth):
        sid = self._post_pv(api, utm_source="google", utm_medium="cpc")
        r = requests.get(f"{BASE_URL}/api/analytics/session/{sid}", headers=auth)
        pv = r.json()["pageviews"][0]
        assert pv["source"] == "Paid Search"

    def test_facebook_social(self, api, auth):
        sid = self._post_pv(api, referrer="https://www.facebook.com/some")
        r = requests.get(f"{BASE_URL}/api/analytics/session/{sid}", headers=auth)
        pv = r.json()["pageviews"][0]
        assert pv["source"] == "Social"

    def test_direct(self, api, auth):
        sid = self._post_pv(api, referrer="")
        r = requests.get(f"{BASE_URL}/api/analytics/session/{sid}", headers=auth)
        pv = r.json()["pageviews"][0]
        assert pv["source"] == "Direct"

    def test_tenant_defaults_to_smw(self, api, auth):
        sid = self._post_pv(api, tenant="", host="example.com")
        r = requests.get(f"{BASE_URL}/api/analytics/session/{sid}", headers=auth)
        pv = r.json()["pageviews"][0]
        assert pv["tenant_id"] == "smw"

    def test_tenant_scoopit_from_host(self, api, auth):
        sid = self._post_pv(api, tenant="", host="www.scoopit.dog")
        r = requests.get(f"{BASE_URL}/api/analytics/session/{sid}", headers=auth)
        pv = r.json()["pageviews"][0]
        assert pv["tenant_id"] == "scoopit"


# ---------- event ----------
class TestEvent:
    def test_event_stored(self, api, auth):
        sid = f"{RUN_ID}-EVT-{uuid.uuid4().hex[:6]}"
        # Insert pageview first so session exists
        api.post(f"{BASE_URL}/api/analytics/pageview", json={
            "tenant": "smw", "session_id": sid, "path": "/quote", "host": "x",
            "landing": True,
        })
        r = api.post(f"{BASE_URL}/api/analytics/event", json={
            "tenant": "smw", "session_id": sid, "name": "quote_started",
            "path": "/quote", "meta": {"foo": "bar"},
        })
        assert r.status_code == 200
        assert r.json().get("ok") is True

        r2 = requests.get(f"{BASE_URL}/api/analytics/session/{sid}", headers=auth)
        assert r2.status_code == 200
        events = r2.json().get("events") or []
        names = [e["name"] for e in events]
        assert "quote_started" in names


# ---------- admin auth gating ----------
class TestAdminAuth:
    def test_overview_requires_auth(self):
        r = requests.get(f"{BASE_URL}/api/analytics/overview?tenant=smw&days=30")
        assert r.status_code in (401, 403), r.status_code

    def test_timeseries_requires_auth(self):
        r = requests.get(f"{BASE_URL}/api/analytics/timeseries?tenant=smw&days=30")
        assert r.status_code in (401, 403)

    def test_funnel_requires_auth(self):
        r = requests.get(f"{BASE_URL}/api/analytics/funnel?tenant=smw&days=30")
        assert r.status_code in (401, 403)

    def test_sources_requires_auth(self):
        r = requests.get(f"{BASE_URL}/api/analytics/sources?tenant=smw&days=30")
        assert r.status_code in (401, 403)


# ---------- overview counts increase ----------
class TestOverview:
    def test_visits_increase(self, api, auth):
        ov1 = requests.get(f"{BASE_URL}/api/analytics/overview?tenant=smw&days=30", headers=auth).json()
        sid = f"{RUN_ID}-OV-{uuid.uuid4().hex[:6]}"
        api.post(f"{BASE_URL}/api/analytics/pageview", json={
            "tenant": "smw", "session_id": sid, "path": "/pricing", "host": "x",
            "landing": True,
        })
        api.post(f"{BASE_URL}/api/analytics/pageview", json={
            "tenant": "smw", "session_id": sid, "path": "/services", "host": "x",
        })
        ov2 = requests.get(f"{BASE_URL}/api/analytics/overview?tenant=smw&days=30", headers=auth).json()
        assert ov2["total_visits"] >= ov1["total_visits"] + 2
        assert ov2["unique_sessions"] >= ov1["unique_sessions"] + 1
        assert isinstance(ov2["top_pages"], list)
        assert isinstance(ov2["top_sources"], list)
        assert "top_utm_sources" in ov2


# ---------- timeseries ----------
class TestTimeseries:
    def test_day_series(self, auth):
        r = requests.get(f"{BASE_URL}/api/analytics/timeseries?tenant=smw&days=30&granularity=day", headers=auth)
        assert r.status_code == 200
        d = r.json()
        assert d.get("granularity") == "day"
        assert isinstance(d.get("series"), list)
        if d["series"]:
            row = d["series"][0]
            assert "day" in row and "visits" in row and "unique" in row

    def test_week_series(self, auth):
        r = requests.get(f"{BASE_URL}/api/analytics/timeseries?tenant=smw&days=30&granularity=week", headers=auth)
        assert r.status_code == 200
        d = r.json()
        assert d.get("granularity") == "week"


# ---------- funnel monotonic ----------
class TestFunnel:
    def test_funnel_steps(self, auth):
        r = requests.get(f"{BASE_URL}/api/analytics/funnel?tenant=smw&days=30", headers=auth)
        assert r.status_code == 200
        steps = r.json().get("steps") or []
        keys = [s["key"] for s in steps]
        assert keys == ["visited", "quote_page", "quote_started", "quote_submitted", "approved"]
        counts = [s["count"] for s in steps]
        for i in range(len(counts) - 1):
            assert counts[i] >= counts[i + 1], f"funnel not monotonic at step {i}: {counts}"


# ---------- sources ----------
class TestSources:
    def test_sources_shape(self, auth):
        r = requests.get(f"{BASE_URL}/api/analytics/sources?tenant=smw&days=30", headers=auth)
        assert r.status_code == 200
        srcs = r.json().get("sources") or []
        # In preview env there are pageviews already; expect non-empty
        for s in srcs:
            assert "source" in s
            assert "sessions" in s and isinstance(s["sessions"], int)
            assert "conversions" in s and isinstance(s["conversions"], int)
            assert "conversion_rate_pct" in s
            assert "top_hosts" in s and isinstance(s["top_hosts"], list)


# ---------- session detail 404 ----------
class TestSessionDetail:
    def test_unknown_session_404(self, auth):
        r = requests.get(f"{BASE_URL}/api/analytics/session/UNKNOWN-{uuid.uuid4().hex}", headers=auth)
        assert r.status_code == 404


# ---------- conversion attribution end-to-end ----------
class TestConversionAttribution:
    def test_residential_quote_links_session(self, api, auth):
        sid = f"{RUN_ID}-RES-{uuid.uuid4().hex[:6]}"
        # 1. pageview from a specific referrer so we can verify source attribution
        api.post(f"{BASE_URL}/api/analytics/pageview", json={
            "tenant": "smw", "session_id": sid, "path": "/quote", "host": "x",
            "referrer": "https://www.google.com/search?q=pressure+washing+barrie",
            "landing": True,
        })

        ov_before = requests.get(f"{BASE_URL}/api/analytics/overview?tenant=smw&days=30", headers=auth).json()
        src_before = requests.get(f"{BASE_URL}/api/analytics/sources?tenant=smw&days=30", headers=auth).json()

        payload = {
            "services": ["driveway"],
            "sqft": 400,
            "first_name": "TEST",
            "last_name": RUN_ID,
            "email": f"test+{RUN_ID}@example.com",
            "phone": "705-555-0100",
            "street_address": "123 Test St",
            "city": "Barrie",
            "postal_code": "L4M 1A1",
            "notes": "iter30 test",
            "analytics_session_id": sid,
        }
        r = api.post(f"{BASE_URL}/api/public/quote/residential", json=payload)
        assert r.status_code in (200, 201), r.text

        # Give backend a moment
        time.sleep(0.5)

        # session detail should now include the lead
        s = requests.get(f"{BASE_URL}/api/analytics/session/{sid}", headers=auth)
        assert s.status_code == 200
        lead = s.json().get("lead")
        assert lead is not None, "lead not linked to analytics_session_id"
        assert lead.get("analytics_session_id") == sid

        # overview conversions increased by 1
        ov_after = requests.get(f"{BASE_URL}/api/analytics/overview?tenant=smw&days=30", headers=auth).json()
        assert ov_after["conversions"] >= ov_before["conversions"] + 1

        # sources: Organic Search conversions >= previous
        def _find(srcs, name):
            for s2 in srcs:
                if s2["source"] == name:
                    return s2
            return None

        src_after = requests.get(f"{BASE_URL}/api/analytics/sources?tenant=smw&days=30", headers=auth).json()
        os_before = (_find(src_before.get("sources", []), "Organic Search") or {}).get("conversions", 0)
        os_after = (_find(src_after.get("sources", []), "Organic Search") or {}).get("conversions", 0)
        assert os_after >= os_before + 1

    def test_commercial_quote_links_session(self, api, auth):
        sid = f"{RUN_ID}-COM-{uuid.uuid4().hex[:6]}"
        api.post(f"{BASE_URL}/api/analytics/pageview", json={
            "tenant": "smw", "session_id": sid, "path": "/quote", "host": "x",
            "landing": True,
        })
        payload = {
            "services": ["fleet_wash"],
            "company_name": f"TEST_{RUN_ID} Co",
            "first_name": "TEST",
            "last_name": f"COM {RUN_ID}",
            "email": f"com+{RUN_ID}@example.com",
            "phone": "705-555-0200",
            "street_address": "1 King St",
            "city": "Barrie",
            "postal_code": "L4M 1A1",
            "notes": "iter30 commercial",
            "analytics_session_id": sid,
        }
        r = api.post(f"{BASE_URL}/api/public/quote/commercial", json=payload)
        assert r.status_code in (200, 201), r.text

        time.sleep(0.5)
        s = requests.get(f"{BASE_URL}/api/analytics/session/{sid}", headers=auth)
        assert s.status_code == 200
        lead = s.json().get("lead")
        assert lead is not None
        assert lead.get("analytics_session_id") == sid

    def test_scoopit_demo_request_links_session(self, api, auth):
        sid = f"{RUN_ID}-SCP-{uuid.uuid4().hex[:6]}"
        api.post(f"{BASE_URL}/api/analytics/pageview", json={
            "tenant": "scoopit", "session_id": sid, "path": "/quote", "host": "www.scoopit.dog",
            "landing": True,
        })
        payload = {
            "name": f"TEST_{RUN_ID} Scoopit",
            "email": f"scoop+{RUN_ID}@example.com",
            "phone": "705-555-0300",
            "address": "9 Bark Ln",
            "city": "Barrie",
            "postal_code": "L4M 2B2",
            "dogs": 2,
            "frequency": "weekly",
            "message": "iter30 scoopit",
            "analytics_session_id": sid,
        }
        r = api.post(f"{BASE_URL}/api/public/demo-request", json=payload)
        assert r.status_code in (200, 201), r.text

        time.sleep(0.5)
        s = requests.get(f"{BASE_URL}/api/analytics/session/{sid}", headers=auth)
        assert s.status_code == 200
        lead = s.json().get("lead")
        assert lead is not None
        assert lead.get("analytics_session_id") == sid
