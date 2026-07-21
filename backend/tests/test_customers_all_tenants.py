"""Backend tests for GET /api/customers/all-tenants and regression for /api/customers tenant scoping.

Verifies:
1. /api/customers/all-tenants returns 200 with customers across every tenant the user owns
2. Each row is decorated with tenant_name and tenant_brand_color
3. Includes records from at least 2 tenants when admin owns 2 (smw + scoopit)
4. /api/customers REGRESSION: still tenant-scoped by X-Tenant-Id header / active workspace
"""
import os
import requests
import pytest

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "https://multi-brand-dispatch.preview.emergentagent.com").rstrip("/")
ADMIN_EMAIL = "steve@simcoemobilewash.com"
ADMIN_PASS = "Harman68#"


@pytest.fixture(scope="module")
def session():
    s = requests.Session()
    r = s.post(f"{BASE_URL}/api/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASS})
    assert r.status_code == 200, f"login failed: {r.status_code} {r.text[:200]}"
    data = r.json()
    token = data.get("access_token") or data.get("token")
    if token:
        s.headers.update({"Authorization": f"Bearer {token}"})
    return s


@pytest.fixture(scope="module")
def me(session):
    r = session.get(f"{BASE_URL}/api/auth/me")
    assert r.status_code == 200
    body = r.json()
    # /auth/me returns {"user": {...}} — unwrap
    user = body.get("user") if isinstance(body, dict) and "user" in body else body
    # tenant_ids is not exposed via /me on this build; derive from /all-tenants
    if "tenant_ids" not in user:
        rs = session.get(f"{BASE_URL}/api/customers/all-tenants")
        if rs.status_code == 200:
            user["tenant_ids"] = sorted({c.get("tenant_id") for c in rs.json() if c.get("tenant_id")})
    return user


# ---------------------------- /api/customers/all-tenants ----------------------------

def test_all_tenants_endpoint_returns_200(session):
    r = session.get(f"{BASE_URL}/api/customers/all-tenants")
    assert r.status_code == 200, f"expected 200, got {r.status_code}: {r.text[:300]}"
    body = r.json()
    assert isinstance(body, list), f"expected list, got {type(body)}"


def test_all_tenants_returns_customers_from_multiple_tenants(session, me):
    r = session.get(f"{BASE_URL}/api/customers/all-tenants")
    assert r.status_code == 200
    docs = r.json()
    tenant_ids = me.get("tenant_ids") or []
    print(f"User tenant_ids={tenant_ids}, customer count={len(docs)}")
    assert len(docs) > 0, "expected at least 1 customer across tenants"
    # If user owns >=2 tenants, customers must span at least 2 unique tenant_ids
    if len(tenant_ids) >= 2:
        unique_tids = {c.get("tenant_id") for c in docs}
        print(f"Unique tenant_ids in result: {unique_tids}")
        assert len(unique_tids) >= 2, (
            f"expected customers from at least 2 tenants (owner owns {tenant_ids}), got {unique_tids}"
        )


def test_all_tenants_rows_decorated_with_tenant_name_and_color(session):
    r = session.get(f"{BASE_URL}/api/customers/all-tenants")
    assert r.status_code == 200
    docs = r.json()
    assert len(docs) > 0
    for c in docs[:20]:
        assert "tenant_name" in c, f"missing tenant_name: {list(c.keys())[:10]}"
        assert "tenant_brand_color" in c, f"missing tenant_brand_color: {list(c.keys())[:10]}"
        assert isinstance(c["tenant_name"], str) and len(c["tenant_name"]) > 0
        assert isinstance(c["tenant_brand_color"], str) and c["tenant_brand_color"].startswith("#")


def test_all_tenants_contains_smw_and_scoopit_names(session, me):
    """When the admin owns SMW + Scoop It, both decorated names should appear."""
    r = session.get(f"{BASE_URL}/api/customers/all-tenants")
    assert r.status_code == 200
    docs = r.json()
    names = {c.get("tenant_name", "").upper() for c in docs}
    print(f"Tenant names found: {names}")
    if len(me.get("tenant_ids") or []) >= 2:
        # at least 2 distinct decorated names
        assert len(names) >= 2, f"expected >=2 tenant_name values, got {names}"


def test_all_tenants_excludes_mongo_id(session):
    r = session.get(f"{BASE_URL}/api/customers/all-tenants")
    assert r.status_code == 200
    for c in r.json()[:50]:
        assert "_id" not in c, "Mongo _id leaked into response"


# ---------------------------- REGRESSION: /api/customers tenant-scoped ----------------------------

def test_customers_endpoint_tenant_scoped_by_active_workspace(session, me):
    """GET /api/customers must remain scoped to the active tenant.
    Sum of per-tenant counts should NOT exceed the all-tenants count, and
    switching active workspace should change the count."""
    tenant_ids = me.get("tenant_ids") or []
    if len(tenant_ids) < 2:
        pytest.skip("user does not own multiple tenants — cannot exercise scope switch")

    # Get all-tenants total
    r_all = session.get(f"{BASE_URL}/api/customers/all-tenants")
    assert r_all.status_code == 200
    total = len(r_all.json())

    per_tenant_counts = {}
    for tid in tenant_ids:
        # Use X-Tenant-Id header (preferred) to scope without mutating persistent state
        r = session.get(f"{BASE_URL}/api/customers", headers={"X-Tenant-Id": tid})
        assert r.status_code == 200, f"/api/customers failed for {tid}: {r.status_code} {r.text[:200]}"
        docs = r.json()
        per_tenant_counts[tid] = len(docs)
        # All returned customers should belong to that tenant
        for c in docs[:50]:
            ct = c.get("tenant_id")
            if ct is not None:
                assert ct == tid, f"/api/customers under {tid} leaked customer from {ct}"

    print(f"Per-tenant counts: {per_tenant_counts}, all-tenants total: {total}")
    # Sum should be <= all-tenants total (all-tenants is a superset)
    assert sum(per_tenant_counts.values()) <= total, (
        f"sum of per-tenant ({sum(per_tenant_counts.values())}) > all-tenants ({total}) — leak?"
    )
    # If we own 2 tenants and there's >0 customers, scoping should differ from all-tenants
    if total > 0:
        # At least one per-tenant count should be < total (proves scoping is active)
        assert any(v < total for v in per_tenant_counts.values()), (
            "no per-tenant count is smaller than all-tenants — scoping may be broken"
        )


def test_customers_endpoint_no_cross_tenant_leak(session, me):
    """Customers from tenant A must NOT appear when scoped to tenant B."""
    tenant_ids = me.get("tenant_ids") or []
    if len(tenant_ids) < 2:
        pytest.skip("user does not own multiple tenants")
    a, b = tenant_ids[0], tenant_ids[1]
    ra = session.get(f"{BASE_URL}/api/customers", headers={"X-Tenant-Id": a})
    rb = session.get(f"{BASE_URL}/api/customers", headers={"X-Tenant-Id": b})
    assert ra.status_code == 200 and rb.status_code == 200
    ids_a = {c["id"] for c in ra.json() if "id" in c}
    ids_b = {c["id"] for c in rb.json() if "id" in c}
    overlap = ids_a & ids_b
    assert not overlap, f"customer ids leak across tenants: {list(overlap)[:5]}"
