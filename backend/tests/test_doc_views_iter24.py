"""Iter24 — Document view tracking (estimates + invoices).

Covers user choices: 1b (timestamp + UA-derived device/browser), 2c (badge+history),
3b (owner email on FIRST view only), 4a (invoices too), 5b (NO IP stored).
"""
import os
import sys
import uuid
from datetime import datetime, timezone

import pytest
import requests
from dotenv import load_dotenv

load_dotenv("/app/backend/.env")
load_dotenv("/app/frontend/.env")

BASE_URL = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
API = f"{BASE_URL}/api"

ADMIN_EMAIL = "steve@simcoemobilewash.com"
ADMIN_PASSWORD = "Harman68#"

UA_DESKTOP = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
)
UA_MOBILE = (
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 "
    "(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"
)


@pytest.fixture(scope="module")
def admin_session():
    s = requests.Session()
    r = s.post(f"{API}/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD}, timeout=15)
    assert r.status_code == 200, f"Login failed: {r.status_code} {r.text}"
    tok = r.json().get("access_token")
    if tok:
        s.headers.update({"Authorization": f"Bearer {tok}"})
    return s


# ---- Direct mongo helpers (sync pymongo just for setup/teardown) ----
@pytest.fixture(scope="module")
def mongo_db():
    sys.path.insert(0, "/app/backend")
    from pymongo import MongoClient

    cli = MongoClient(os.environ["MONGO_URL"])
    return cli[os.environ["DB_NAME"]]


ADMIN_USER_ID = "c6c88692-c144-406c-8dea-92f91af9d1ed"
ADMIN_TENANT_ID = "smw"


@pytest.fixture
def test_estimate(mongo_db):
    """Seed a minimal estimate scoped to the admin (so admin /views endpoints pass _scope)."""
    eid = f"TEST_iter24_{uuid.uuid4().hex[:8]}"
    token = f"TEST_tok_{uuid.uuid4().hex}"
    mongo_db.estimates.insert_one({
        "id": eid,
        "estimate_no": "EST-TEST-24",
        "public_token": token,
        "status": "draft",
        "tenant_id": ADMIN_TENANT_ID,
        "owner_id": ADMIN_USER_ID,
        "customer_name": "TEST_iter24 Customer",
        "grand_total": 123.45,
        "created_at": datetime.now(timezone.utc).isoformat(),
    })
    yield {"id": eid, "token": token, "tenant_id": ADMIN_TENANT_ID}
    mongo_db.estimates.delete_one({"id": eid})
    mongo_db.doc_views.delete_many({"doc_id": eid})


@pytest.fixture
def test_invoice(mongo_db):
    iid = f"TEST_iter24_{uuid.uuid4().hex[:8]}"
    token = f"TEST_tok_{uuid.uuid4().hex}"
    mongo_db.invoices.insert_one({
        "id": iid,
        "invoice_no": "INV-TEST-24",
        "public_token": token,
        "status": "sent",
        "tenant_id": ADMIN_TENANT_ID,
        "owner_id": ADMIN_USER_ID,
        "customer_name": "TEST_iter24 Invoice Customer",
        "amount": 99.0,
        "created_at": datetime.now(timezone.utc).isoformat(),
    })
    yield {"id": iid, "token": token}
    mongo_db.invoices.delete_one({"id": iid})
    mongo_db.doc_views.delete_many({"doc_id": iid})


# ---- Endpoint contract ----
class TestPublicViewsContract:
    def test_invalid_doc_type_returns_400(self, test_estimate):
        r = requests.post(
            f"{API}/public/views",
            json={"doc_type": "garbage", "doc_id": test_estimate["id"], "token": test_estimate["token"]},
            timeout=10,
        )
        assert r.status_code == 400
        assert "Invalid view payload" in r.text

    def test_missing_fields_returns_400(self):
        r = requests.post(f"{API}/public/views", json={"doc_type": "estimate"}, timeout=10)
        assert r.status_code == 400

    def test_bad_token_returns_404(self, test_estimate):
        r = requests.post(
            f"{API}/public/views",
            json={"doc_type": "estimate", "doc_id": test_estimate["id"], "token": "WRONG"},
            timeout=10,
        )
        assert r.status_code == 404
        assert "Document not found" in r.text

    def test_unknown_doc_id_returns_404(self):
        r = requests.post(
            f"{API}/public/views",
            json={"doc_type": "estimate", "doc_id": "does-not-exist", "token": "x"},
            timeout=10,
        )
        assert r.status_code == 404


# ---- First view / repeat / dedup ----
class TestViewSequence:
    def test_first_then_different_ua_then_dedup(self, test_estimate, mongo_db):
        eid, token = test_estimate["id"], test_estimate["token"]

        # 1) First view (Desktop Chrome)
        r1 = requests.post(
            f"{API}/public/views",
            json={"doc_type": "estimate", "doc_id": eid, "token": token},
            headers={"User-Agent": UA_DESKTOP},
            timeout=10,
        )
        assert r1.status_code == 200, r1.text
        d1 = r1.json()
        assert d1["ok"] is True
        assert d1["first_view"] is True
        assert d1["view_count"] == 1

        # 2) Different UA (iPhone Safari) — first_view should be False, count=2
        r2 = requests.post(
            f"{API}/public/views",
            json={"doc_type": "estimate", "doc_id": eid, "token": token},
            headers={"User-Agent": UA_MOBILE},
            timeout=10,
        )
        assert r2.status_code == 200
        d2 = r2.json()
        assert d2["first_view"] is False
        assert d2["view_count"] == 2

        # 3) Same UA again within 10 min — dedup_session row, count stays at 2
        r3 = requests.post(
            f"{API}/public/views",
            json={"doc_type": "estimate", "doc_id": eid, "token": token},
            headers={"User-Agent": UA_MOBILE},
            timeout=10,
        )
        assert r3.status_code == 200
        d3 = r3.json()
        assert d3["first_view"] is False
        assert d3["view_count"] == 2, f"Expected dedup to keep count=2, got {d3}"

        # Inspect db.doc_views — 3 rows; the latest should be dedup_session True
        rows = list(mongo_db.doc_views.find({"doc_id": eid}).sort("viewed_at", 1))
        assert len(rows) == 3
        assert rows[0]["device"] == "Mac"
        assert rows[0]["browser"] == "Chrome"
        assert rows[0]["dedup_session"] is False
        assert rows[1]["device"] == "iPhone"
        assert rows[1]["dedup_session"] is False
        assert rows[2]["device"] == "iPhone"
        assert rows[2]["dedup_session"] is True

        # Parent doc updated correctly: view_count=2, last_viewed_at advanced past first_viewed_at
        est = mongo_db.estimates.find_one({"id": eid}, {"_id": 0})
        assert est["view_count"] == 2
        assert est["first_viewed_at"] is not None
        assert est["last_viewed_at"] is not None
        # last_viewed_at is updated even on dedup row (the 3rd call)
        assert est["last_viewed_at"] >= est["first_viewed_at"]

    def test_invoice_first_view_also_works(self, test_invoice, mongo_db):
        iid, token = test_invoice["id"], test_invoice["token"]
        r = requests.post(
            f"{API}/public/views",
            json={"doc_type": "invoice", "doc_id": iid, "token": token},
            headers={"User-Agent": UA_DESKTOP},
            timeout=10,
        )
        assert r.status_code == 200
        d = r.json()
        assert d["first_view"] is True
        assert d["view_count"] == 1
        inv = mongo_db.invoices.find_one({"id": iid}, {"_id": 0})
        assert inv["view_count"] == 1
        assert inv["first_viewed_at"]
        assert inv["last_viewed_at"]


# ---- Privacy — no IP fields anywhere ----
class TestPrivacyNoIPStored:
    def test_no_ip_fields_in_doc_views(self, test_estimate, mongo_db):
        # Send with an X-Forwarded-For header to be extra sure backend doesn't sneak it in.
        requests.post(
            f"{API}/public/views",
            json={"doc_type": "estimate", "doc_id": test_estimate["id"], "token": test_estimate["token"]},
            headers={"User-Agent": UA_DESKTOP, "X-Forwarded-For": "1.2.3.4"},
            timeout=10,
        )
        rows = list(mongo_db.doc_views.find({"doc_id": test_estimate["id"]}))
        assert rows, "Expected at least one view row"
        forbidden = {"ip", "ipAddress", "ip_address", "remote_addr", "remoteAddr", "x_forwarded_for"}
        for row in rows:
            keys = set(row.keys())
            leak = keys & forbidden
            assert not leak, f"Privacy leak — row has forbidden fields: {leak}"
            # And no value anywhere equals the X-FF we sent
            for v in row.values():
                assert "1.2.3.4" not in str(v), f"Privacy leak: 1.2.3.4 found in row {row}"


# ---- Admin /views endpoints ----
class TestAdminViewListEndpoints:
    def test_estimate_views_listed_desc(self, test_estimate, admin_session):
        # Seed two views
        for ua in (UA_DESKTOP, UA_MOBILE):
            requests.post(
                f"{API}/public/views",
                json={"doc_type": "estimate", "doc_id": test_estimate["id"], "token": test_estimate["token"]},
                headers={"User-Agent": ua},
                timeout=10,
            )
        r = admin_session.get(f"{API}/estimates/{test_estimate['id']}/views", timeout=10)
        assert r.status_code == 200, r.text
        rows = r.json()
        assert isinstance(rows, list)
        assert len(rows) >= 2
        # Sorted desc by viewed_at
        stamps = [row["viewed_at"] for row in rows]
        assert stamps == sorted(stamps, reverse=True)
        # Required keys present, no _id
        for row in rows:
            assert "_id" not in row
            for k in ("viewed_at", "device", "browser", "dedup_session", "ua"):
                assert k in row, f"Missing key {k} in row {row}"

    def test_invoice_views_listed_desc(self, test_invoice, admin_session):
        for ua in (UA_DESKTOP, UA_MOBILE):
            requests.post(
                f"{API}/public/views",
                json={"doc_type": "invoice", "doc_id": test_invoice["id"], "token": test_invoice["token"]},
                headers={"User-Agent": ua},
                timeout=10,
            )
        r = admin_session.get(f"{API}/invoices/{test_invoice['id']}/views", timeout=10)
        assert r.status_code == 200, r.text
        rows = r.json()
        assert len(rows) >= 2
        assert all("_id" not in row for row in rows)

    def test_estimate_views_unknown_id_404(self, admin_session):
        r = admin_session.get(f"{API}/estimates/does-not-exist/views", timeout=10)
        assert r.status_code == 404

    def test_invoice_views_unknown_id_404(self, admin_session):
        r = admin_session.get(f"{API}/invoices/does-not-exist/views", timeout=10)
        assert r.status_code == 404

    def test_views_endpoint_requires_auth(self, test_estimate):
        r = requests.get(f"{API}/estimates/{test_estimate['id']}/views", timeout=10)
        assert r.status_code in (401, 403)


# ---- List endpoints surface view fields ----
class TestEstimateListSurfacesViewFields:
    def test_estimates_list_includes_view_fields_after_view(self, test_estimate, admin_session, mongo_db):
        requests.post(
            f"{API}/public/views",
            json={"doc_type": "estimate", "doc_id": test_estimate["id"], "token": test_estimate["token"]},
            headers={"User-Agent": UA_DESKTOP},
            timeout=10,
        )
        r = admin_session.get(f"{API}/estimates", timeout=15)
        assert r.status_code == 200
        items = r.json()
        match = next((e for e in items if e.get("id") == test_estimate["id"]), None)
        assert match is not None, "Seeded test estimate not found in /api/estimates list"
        assert match.get("view_count") == 1
        assert match.get("first_viewed_at")
        assert match.get("last_viewed_at")


# ---- Owner email fires only on first view ----
class TestOwnerEmailOnceOnFirstView:
    """We can't easily intercept the BackgroundTask without an import-time hook.
    Instead we assert the response-level `first_view` flag — which is the
    condition guarding background.add_task(_send_owner_email,…) — fires exactly
    once across repeated calls (different UAs, same doc)."""

    def test_first_view_true_exactly_once(self, test_estimate):
        flags = []
        for ua in (UA_DESKTOP, UA_MOBILE, UA_DESKTOP, UA_MOBILE):
            r = requests.post(
                f"{API}/public/views",
                json={"doc_type": "estimate", "doc_id": test_estimate["id"], "token": test_estimate["token"]},
                headers={"User-Agent": ua},
                timeout=10,
            )
            assert r.status_code == 200
            flags.append(r.json()["first_view"])
        assert flags.count(True) == 1, f"first_view should fire once, got {flags}"
        assert flags[0] is True
        assert all(f is False for f in flags[1:])
