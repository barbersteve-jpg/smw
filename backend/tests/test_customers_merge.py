"""Backend tests for POST /api/customers/merge (iter26).

Coverage:
- Auth required
- 400 when keeper==loser
- 404 when unknown loser
- Happy path: keeper non-blank preserved, keeper blank filled from loser
- Dependent record reassignment (jobs.customer_id via direct Mongo query)
- Audit note appended ("Merged from ...")
- Loser hard-deleted (GET → 404)
- Cross-tenant guard (via direct DB tenant override; _scope also blocks)
"""
import os
import uuid
import asyncio
import pytest
import requests
from pathlib import Path

# Load .env files for the test process
def _load_env(p):
    if not Path(p).exists():
        return
    for line in Path(p).read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))

_load_env("/app/frontend/.env")
_load_env("/app/backend/.env")

BASE_URL = (os.environ.get("REACT_APP_BACKEND_URL") or "").rstrip("/")
assert BASE_URL, "REACT_APP_BACKEND_URL not set"
LOGIN_EMAIL = "steve@simcoemobilewash.com"
LOGIN_PASSWORD = "Harman68#"

# ---------- Fixtures ----------
@pytest.fixture(scope="module")
def api():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    r = s.post(f"{BASE_URL}/api/auth/login", json={"email": LOGIN_EMAIL, "password": LOGIN_PASSWORD})
    assert r.status_code == 200, f"Login failed: {r.status_code} {r.text}"
    tok = r.json().get("access_token") or r.json().get("token")
    if tok:
        s.headers.update({"Authorization": f"Bearer {tok}"})
    return s


@pytest.fixture()
def created_ids():
    """Track customer IDs created in each test for teardown."""
    ids = []
    yield ids
    # Best-effort teardown (loser may already be deleted by merge)
    s = requests.Session()
    s.post(f"{BASE_URL}/api/auth/login", json={"email": LOGIN_EMAIL, "password": LOGIN_PASSWORD})
    for cid in ids:
        try:
            s.delete(f"{BASE_URL}/api/customers/{cid}")
        except Exception:
            pass


def _mk_customer(api, **overrides):
    body = {
        "name": f"TEST_MERGE_{uuid.uuid4().hex[:6]}",
        "email": "",
        "phone": "",
    }
    body.update(overrides)
    r = api.post(f"{BASE_URL}/api/customers", json=body)
    assert r.status_code in (200, 201), f"create failed: {r.status_code} {r.text}"
    return r.json()


# ---------- Auth ----------
class TestMergeAuth:
    def test_requires_auth(self):
        r = requests.post(f"{BASE_URL}/api/customers/merge", json={"keeper_id": "x", "loser_id": "y"})
        assert r.status_code in (401, 403), f"expected 401/403, got {r.status_code}"


# ---------- Validation ----------
class TestMergeValidation:
    def test_same_customer_rejected(self, api, created_ids):
        c = _mk_customer(api, name="TEST_MERGE_same")
        created_ids.append(c["id"])
        r = api.post(f"{BASE_URL}/api/customers/merge", json={"keeper_id": c["id"], "loser_id": c["id"]})
        assert r.status_code == 400
        assert "same" in (r.json().get("detail") or "").lower()

    def test_missing_ids_400(self, api):
        r = api.post(f"{BASE_URL}/api/customers/merge", json={})
        assert r.status_code == 400

    def test_unknown_loser_404(self, api, created_ids):
        keeper = _mk_customer(api, name="TEST_MERGE_keeper_only")
        created_ids.append(keeper["id"])
        fake = str(uuid.uuid4())
        r = api.post(f"{BASE_URL}/api/customers/merge", json={"keeper_id": keeper["id"], "loser_id": fake})
        assert r.status_code == 404
        assert "not found" in (r.json().get("detail") or "").lower()


# ---------- Happy path ----------
class TestMergeHappyPath:
    def test_merge_fills_blanks_preserves_keeper_and_reassigns_jobs(self, api, created_ids):
        # Keeper has name+email set, blank phone. OMIT billing_address so Pydantic default → None.
        keeper = _mk_customer(
            api,
            name="TEST_MERGE_keeper",
            email="keeper@test.local",
            phone="",
        )
        created_ids.append(keeper["id"])

        # Loser has different name+email+phone AND a populated billing_address
        loser = _mk_customer(
            api,
            name="TEST_MERGE_loser",
            email="loser@test.local",
            phone="416-555-0000",
            billing_address={
                "label": "Home", "street": "123 Loser St", "city": "Barrie",
                "province": "ON", "postal_code": "L4M1A1"
            },
        )
        created_ids.append(loser["id"])

        # Create a job tied to loser
        job_body = {
            "title": "TEST_MERGE_job",
            "customer_id": loser["id"],
            "scheduled_at": "2026-02-01T10:00:00Z",
            "price": 100,
        }
        rj = api.post(f"{BASE_URL}/api/jobs", json=job_body)
        assert rj.status_code in (200, 201), f"job create failed: {rj.status_code} {rj.text}"
        job_id = rj.json().get("id")

        # Merge
        r = api.post(
            f"{BASE_URL}/api/customers/merge",
            json={"keeper_id": keeper["id"], "loser_id": loser["id"]},
        )
        assert r.status_code == 200, f"merge failed: {r.status_code} {r.text}"
        body = r.json()
        assert body.get("ok") is True
        assert body.get("keeper_id") == keeper["id"]
        moved = body.get("moved") or {}
        for k in ("jobs", "estimates", "invoices", "leads", "form_submissions", "doc_views"):
            assert k in moved, f"missing moved.{k}"
        assert moved["jobs"] >= 1

        # Keeper preserved & filled
        rk = api.get(f"{BASE_URL}/api/customers/{keeper['id']}")
        assert rk.status_code == 200
        k2 = rk.json()
        assert k2["name"] == "TEST_MERGE_keeper", "keeper name overwritten!"
        assert k2["email"] == "keeper@test.local", "keeper email overwritten!"
        # Blank fields filled from loser
        assert k2.get("phone") == "416-555-0000", f"keeper phone should be filled from loser, got {k2.get('phone')}"
        assert (k2.get("billing_address") or {}).get("street") == "123 Loser St", "keeper blank billing_address should be filled from loser"
        # Audit note
        assert "Merged from" in (k2.get("notes") or ""), f"notes missing audit line: {k2.get('notes')!r}"

        # Loser hard-deleted
        rl = api.get(f"{BASE_URL}/api/customers/{loser['id']}")
        assert rl.status_code == 404

        # Direct Mongo check that job's customer_id was reassigned
        async def _check_job():
            from motor.motor_asyncio import AsyncIOMotorClient
            client = AsyncIOMotorClient(os.environ["MONGO_URL"])
            db = client[os.environ["DB_NAME"]]
            doc = await db.jobs.find_one({"id": job_id}, {"_id": 0})
            client.close()
            return doc

        job_doc = asyncio.new_event_loop().run_until_complete(_check_job()) if False else asyncio.run(_check_job())
        assert job_doc is not None, "job disappeared"
        assert job_doc.get("customer_id") == keeper["id"], (
            f"job.customer_id should be keeper after merge, got {job_doc.get('customer_id')}"
        )


# ---------- Cross-tenant guard ----------
class TestMergeCrossTenant:
    """Insert two customers directly with different tenant_ids to bypass _scope active-tenant filter.
    Both must be owned by the logged-in user so _scope owner_id matches.
    NOTE: _scope also filters by active_tenant_id, so one of the two will not be found and
    the endpoint returns 404 unless the user's active tenant equals the keeper's tenant.
    We test both: (a) 404 is acceptable when only 1 tenant matches active, and
    (b) if we can find a scenario where both are in active-tenant scope but tenant_id differs,
    it should return 400. Since _scope forces tenant_id equality anyway, we assert 400 OR 404
    (whichever the guard triggers first) and document the behavior."""

    def test_cross_tenant_rejected(self, api):
        # Get logged-in user id
        rme = api.get(f"{BASE_URL}/api/auth/me")
        assert rme.status_code == 200
        me = rme.json()
        me = me.get("user") or me
        user_id = me["id"]
        active_tid = me.get("active_tenant_id") or "smw"

        async def _seed_and_test():
            from motor.motor_asyncio import AsyncIOMotorClient
            from datetime import datetime, timezone
            client = AsyncIOMotorClient(os.environ["MONGO_URL"])
            db = client[os.environ["DB_NAME"]]
            keeper_id = str(uuid.uuid4())
            loser_id = str(uuid.uuid4())
            now = datetime.now(timezone.utc).isoformat()
            await db.customers.insert_one({
                "id": keeper_id, "owner_id": user_id, "tenant_id": active_tid,
                "name": "TEST_MERGE_xt_keeper", "created_at": now,
            })
            other_tid = "scoopit" if active_tid == "smw" else "smw"
            await db.customers.insert_one({
                "id": loser_id, "owner_id": user_id, "tenant_id": other_tid,
                "name": "TEST_MERGE_xt_loser", "created_at": now,
            })
            client.close()
            return keeper_id, loser_id, other_tid

        keeper_id, loser_id, other_tid = asyncio.run(_seed_and_test())
        try:
            r = api.post(
                f"{BASE_URL}/api/customers/merge",
                json={"keeper_id": keeper_id, "loser_id": loser_id},
            )
            # Either 400 (guard message) or 404 (loser not in _scope) is acceptable — both prevent merge
            assert r.status_code in (400, 404), f"expected 400/404, got {r.status_code}: {r.text}"
            detail = (r.json().get("detail") or "").lower()
            if r.status_code == 400:
                assert "workspace" in detail or "different" in detail
            else:
                assert "not found" in detail
            print(f"[cross-tenant] status={r.status_code} detail={detail!r}")
        finally:
            # Cleanup direct
            async def _cleanup():
                from motor.motor_asyncio import AsyncIOMotorClient
                client = AsyncIOMotorClient(os.environ["MONGO_URL"])
                db = client[os.environ["DB_NAME"]]
                await db.customers.delete_many({"id": {"$in": [keeper_id, loser_id]}})
                client.close()
            asyncio.run(_cleanup())
