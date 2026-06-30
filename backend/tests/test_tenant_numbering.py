"""Tests for per-tenant starting numbers (Estimates / Work Orders / Invoices).

Covers:
  - GET  /api/tenants/{id}/number-state       (admin only)
  - PUT  /api/tenants/{id} with starting_numbers
  - POST /api/estimates / /api/jobs / /api/invoices  honor floors
  - Per-tenant isolation (smw vs scoopit)
  - Validation: <= current_max, non-int, negative, zero
  - Recurring jobs share parent WO#
"""
import os
import asyncio
from datetime import datetime, timezone

import pytest
import requests
from motor.motor_asyncio import AsyncIOMotorClient

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "").rstrip("/") or os.environ.get("BACKEND_URL", "").rstrip("/")
if not BASE_URL:
    # fallback: read /app/frontend/.env
    try:
        import re as __re
        __env = open("/app/frontend/.env").read()
        __m = __re.search(r"REACT_APP_BACKEND_URL=(.+)", __env)
        if __m:
            BASE_URL = __m.group(1).strip().rstrip("/")
    except Exception:
        pass
if not BASE_URL:
    raise RuntimeError("REACT_APP_BACKEND_URL not set")

ADMIN_EMAIL = "steve@simcoemobilewash.com"
ADMIN_PASSWORD = "Harman68#"

MONGO_URL = os.environ.get("MONGO_URL") or open("/app/backend/.env").read()
# robust: pull from env
import re as _re
_env = open("/app/backend/.env").read()
_m = _re.search(r"MONGO_URL=(.+)", _env)
_n = _re.search(r"DB_NAME=(.+)", _env)
MONGO_URL = (_m.group(1).strip().strip('"').strip("'") if _m else None) or os.environ.get("MONGO_URL")
DB_NAME = (_n.group(1).strip().strip('"').strip("'") if _n else None) or os.environ.get("DB_NAME")


# ----------------- fixtures -----------------
@pytest.fixture(scope="module")
def admin_session():
    s = requests.Session()
    r = s.post(f"{BASE_URL}/api/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD}, timeout=20)
    assert r.status_code == 200, f"login failed {r.status_code}: {r.text}"
    return s


@pytest.fixture(scope="module")
def initial_state(admin_session):
    """Capture initial number-state for smw + scoopit so cleanup can restore."""
    r1 = admin_session.get(f"{BASE_URL}/api/tenants/smw/number-state", timeout=20)
    r2 = admin_session.get(f"{BASE_URL}/api/tenants/scoopit/number-state", timeout=20)
    assert r1.status_code == 200 and r2.status_code == 200
    return {"smw": r1.json(), "scoopit": r2.json()}


@pytest.fixture(scope="module", autouse=True)
def restore_starting_numbers(admin_session, initial_state):
    yield
    # Always restore to original starting_numbers (empty dict if originally empty)
    for slug, st in initial_state.items():
        admin_session.put(
            f"{BASE_URL}/api/tenants/{slug}",
            json={"starting_numbers": st.get("starting_numbers") or {}},
            timeout=20,
        )


def _switch_tenant(session, tenant_id):
    # Server reads user.active_tenant_id when creating docs.
    r = session.post(f"{BASE_URL}/api/auth/switch-tenant", json={"tenant_id": tenant_id}, timeout=20)
    # Some apps use PUT/POST or different routes. Try a few.
    if r.status_code == 404:
        r = session.put(f"{BASE_URL}/api/auth/me", json={"active_tenant_id": tenant_id}, timeout=20)
    return r


# ----------------- number-state endpoint -----------------
class TestNumberStateEndpoint:
    def test_number_state_smw_admin(self, admin_session):
        r = admin_session.get(f"{BASE_URL}/api/tenants/smw/number-state", timeout=20)
        assert r.status_code == 200, r.text
        data = r.json()
        assert "current_max" in data
        assert "starting_numbers" in data
        cm = data["current_max"]
        assert set(cm.keys()) >= {"estimate", "work_order", "invoice"}
        for k in ("estimate", "work_order", "invoice"):
            assert isinstance(cm[k], int)
            assert cm[k] >= 0

    def test_number_state_scoopit_admin(self, admin_session):
        r = admin_session.get(f"{BASE_URL}/api/tenants/scoopit/number-state", timeout=20)
        assert r.status_code == 200, r.text
        cm = r.json()["current_max"]
        for k in ("estimate", "work_order", "invoice"):
            assert isinstance(cm[k], int)

    def test_number_state_requires_auth(self):
        r = requests.get(f"{BASE_URL}/api/tenants/smw/number-state", timeout=20)
        assert r.status_code in (401, 403)


# ----------------- PUT validation -----------------
class TestStartingNumberValidation:
    def test_put_less_than_current_max_rejected(self, admin_session, initial_state):
        cur = initial_state["smw"]["current_max"]["estimate"]
        if cur <= 0:
            # create a small estimate to bump it up so we have something to compare against
            pytest.skip("smw has no existing estimates to validate against")
        bad = cur  # equal -> should fail (must be strictly greater)
        r = admin_session.put(
            f"{BASE_URL}/api/tenants/smw",
            json={"starting_numbers": {"estimate": bad}},
            timeout=20,
        )
        assert r.status_code == 400, r.text
        body = r.json()
        detail = (body.get("detail") or "").lower()
        assert str(cur) in (body.get("detail") or "") or "highest" in detail

    def test_put_non_integer_rejected(self, admin_session):
        r = admin_session.put(
            f"{BASE_URL}/api/tenants/smw",
            json={"starting_numbers": {"estimate": "abc"}},
            timeout=20,
        )
        assert r.status_code == 400, r.text

    def test_put_negative_rejected(self, admin_session):
        r = admin_session.put(
            f"{BASE_URL}/api/tenants/smw",
            json={"starting_numbers": {"estimate": -5}},
            timeout=20,
        )
        assert r.status_code == 400, r.text

    def test_put_zero_rejected(self, admin_session):
        r = admin_session.put(
            f"{BASE_URL}/api/tenants/smw",
            json={"starting_numbers": {"estimate": 0}},
            timeout=20,
        )
        assert r.status_code == 400, r.text


# ----------------- End-to-end floor → next number -----------------
class TestFloorAppliedToNewDocs:
    """Pick floor values that are guaranteed to be above the current_max of BOTH
    smw and scoopit so we don't clash with seed data. Then create one document
    per kind and confirm the trailing number == floor."""

    @pytest.fixture(scope="class")
    def floors(self, admin_session):
        # Re-fetch to get latest current_max (other tests may have created docs)
        r = admin_session.get(f"{BASE_URL}/api/tenants/smw/number-state", timeout=20)
        cm = r.json()["current_max"]
        # Use floors well above anything previously used to avoid collisions
        e_floor = max(cm["estimate"] + 1000, 9000)
        w_floor = max(cm["work_order"] + 1000, 7000)
        i_floor = max(cm["invoice"] + 1000, 500)
        return {"estimate": e_floor, "work_order": w_floor, "invoice": i_floor}

    def test_set_floors_smw(self, admin_session, floors):
        r = admin_session.put(
            f"{BASE_URL}/api/tenants/smw",
            json={"starting_numbers": floors},
            timeout=20,
        )
        assert r.status_code == 200, r.text
        # Re-fetch and confirm persisted
        r2 = admin_session.get(f"{BASE_URL}/api/tenants/smw/number-state", timeout=20)
        sn = r2.json()["starting_numbers"]
        assert sn.get("estimate") == floors["estimate"]
        assert sn.get("work_order") == floors["work_order"]
        assert sn.get("invoice") == floors["invoice"]

    def test_estimate_uses_floor(self, admin_session, floors):
        # Make sure admin is acting on smw
        _switch_tenant(admin_session, "smw")
        payload = {
            "customer_name": "TEST Tenant Numbering",
            "line_items": [{"name": "Pressure wash", "qty": 1, "unit_price": 100.0}],
            "subtotal": 100.0,
            "tax": 0.0,
            "grand_total": 100.0,
        }
        r = admin_session.post(f"{BASE_URL}/api/estimates", json=payload, timeout=20)
        assert r.status_code in (200, 201), r.text
        est1 = r.json()
        assert est1.get("estimate_no") == f"EST-{floors['estimate']}", f"got {est1.get('estimate_no')}"
        # Second estimate should be floor+1
        r2 = admin_session.post(f"{BASE_URL}/api/estimates", json=payload, timeout=20)
        assert r2.status_code in (200, 201), r2.text
        est2 = r2.json()
        assert est2.get("estimate_no") == f"EST-{floors['estimate']+1}"

    def test_job_uses_work_order_floor(self, admin_session, floors):
        _switch_tenant(admin_session, "smw")
        payload = {
            "title": "TEST WO numbering",
            "customer_name": "TEST WO Customer",
            "address": "1 Test Way",
            "price": 100.0,
            "status": "scheduled",
            "recurrence": "none",
        }
        r = admin_session.post(f"{BASE_URL}/api/jobs?notify=false", json=payload, timeout=20)
        assert r.status_code in (200, 201), r.text
        j1 = r.json()
        assert j1.get("work_order_no") == f"WO-{floors['work_order']}", f"got {j1.get('work_order_no')}"
        r2 = admin_session.post(f"{BASE_URL}/api/jobs?notify=false", json=payload, timeout=20)
        j2 = r2.json()
        assert j2.get("work_order_no") == f"WO-{floors['work_order']+1}"

    def test_invoice_uses_floor(self, admin_session, floors):
        _switch_tenant(admin_session, "smw")
        year = datetime.now(timezone.utc).year
        payload = {
            "customer_name": "TEST Invoice numbering",
            "amount": 50.0,
            "line_items": [{"name": "Wash", "qty": 1, "unit_price": 50.0}],
            "subtotal": 50.0, "tax": 0.0, "grand_total": 50.0,
        }
        r = admin_session.post(f"{BASE_URL}/api/invoices", json=payload, timeout=20)
        assert r.status_code in (200, 201), r.text
        inv1 = r.json()
        expected = f"SMW-{year}-{floors['invoice']:04d}"
        assert inv1.get("invoice_no") == expected, f"got {inv1.get('invoice_no')}"
        r2 = admin_session.post(f"{BASE_URL}/api/invoices", json=payload, timeout=20)
        inv2 = r2.json()
        expected2 = f"SMW-{year}-{floors['invoice']+1:04d}"
        assert inv2.get("invoice_no") == expected2

    def test_recurring_job_children_share_wo(self, admin_session, floors):
        _switch_tenant(admin_session, "smw")
        # New floor must be > current max (which has bumped during previous tests)
        r0 = admin_session.get(f"{BASE_URL}/api/tenants/smw/number-state", timeout=20)
        new_floor = r0.json()["current_max"]["work_order"] + 100
        admin_session.put(f"{BASE_URL}/api/tenants/smw", json={"starting_numbers": {"work_order": new_floor}}, timeout=20)
        payload = {
            "title": "TEST recurring WO",
            "customer_name": "TEST Recurring",
            "address": "1 Rec Way",
            "price": 100.0,
            "status": "scheduled",
            "scheduled_at": "2026-01-15T10:00:00+00:00",
            "recurrence": "weekly",
            "recurrence_until": "2026-03-01T00:00:00+00:00",
        }
        r = admin_session.post(f"{BASE_URL}/api/jobs?notify=false", json=payload, timeout=20)
        assert r.status_code in (200, 201), r.text
        parent = r.json()
        wo = parent.get("work_order_no")
        assert wo == f"WO-{new_floor}", f"got {wo}"
        assert parent.get("children_created", 0) >= 1
        # Fetch all jobs and ensure children share the same WO#
        rj = admin_session.get(f"{BASE_URL}/api/jobs", timeout=20)
        assert rj.status_code == 200
        jobs = rj.json()
        kids = [j for j in jobs if j.get("parent_job_id") == parent["id"]]
        assert len(kids) >= 1, "no children found"
        for k in kids:
            assert k.get("work_order_no") == wo, f"child WO mismatch: {k.get('work_order_no')} vs {wo}"


# ----------------- Per-tenant isolation -----------------
class TestTenantIsolation:
    def test_smw_floors_dont_affect_scoopit(self, admin_session, initial_state):
        # smw still has high floors from previous test class
        r = admin_session.get(f"{BASE_URL}/api/tenants/scoopit/number-state", timeout=20)
        assert r.status_code == 200
        sn = r.json().get("starting_numbers") or {}
        # Confirm scoopit's starting_numbers were not mutated by smw operations
        assert sn == (initial_state["scoopit"].get("starting_numbers") or {})


# ----------------- Clear floors -----------------
class TestClearFloors:
    def test_clear_does_not_roll_back(self, admin_session):
        # current_max(smw, estimate) should be at floors['estimate']+1 from previous tests
        r0 = admin_session.get(f"{BASE_URL}/api/tenants/smw/number-state", timeout=20)
        cur_max = r0.json()["current_max"]["estimate"]
        # Clear
        r = admin_session.put(
            f"{BASE_URL}/api/tenants/smw",
            json={"starting_numbers": {}},
            timeout=20,
        )
        assert r.status_code == 200, r.text
        # Verify it was cleared
        r1 = admin_session.get(f"{BASE_URL}/api/tenants/smw/number-state", timeout=20)
        sn = r1.json().get("starting_numbers") or {}
        assert sn == {} or all(v is None for v in sn.values())
        # Next estimate should still continue from cur_max+1, not roll back
        _switch_tenant(admin_session, "smw")
        payload = {
            "customer_name": "TEST after clear",
            "line_items": [{"name": "Wash", "qty": 1, "unit_price": 10.0}],
            "subtotal": 10.0, "tax": 0.0, "grand_total": 10.0,
        }
        r2 = admin_session.post(f"{BASE_URL}/api/estimates", json=payload, timeout=20)
        assert r2.status_code in (200, 201)
        est = r2.json()
        n = int(est["estimate_no"].split("-")[-1])
        assert n == cur_max + 1, f"expected EST-{cur_max+1}, got {est['estimate_no']}"


# ----------------- Cleanup helper -----------------
@pytest.fixture(scope="module", autouse=True)
def cleanup_test_data():
    yield
    # Remove TEST-prefixed estimates/jobs/invoices created during tests
    if not MONGO_URL or not DB_NAME:
        return
    async def _clean():
        client = AsyncIOMotorClient(MONGO_URL)
        db = client[DB_NAME]
        await db.estimates.delete_many({"customer_name": {"$regex": "^TEST "}})
        await db.jobs.delete_many({"customer_name": {"$regex": "^TEST "}})
        await db.invoices.delete_many({"customer_name": {"$regex": "^TEST "}})
        client.close()
    try:
        asyncio.get_event_loop().run_until_complete(_clean())
    except RuntimeError:
        asyncio.run(_clean())
