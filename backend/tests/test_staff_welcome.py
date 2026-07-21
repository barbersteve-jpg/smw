"""Tests for Staff endpoints — tech welcome SMS/email flow.

Covers:
- POST /api/staff with Tech role + email (+/- phone)
- POST /api/staff with non-tech role
- POST /api/staff with Tech but no email
- POST /api/staff/{id}/reset-password
- PUT /api/staff/{id} role transition (Office -> Tech)
- PUT /api/staff/{id} manual password reset via edit
- PUT /api/staff/{id} name-only edit (should not fire welcome)
- Login with the auto-minted password
- Cleanup via DELETE
"""
import os
import time
import string
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "https://multi-brand-dispatch.preview.emergentagent.com").rstrip("/")

ADMIN_EMAIL = "steve@simcoemobilewash.com"
ADMIN_PASS = "Harman68#"

AMBIGUOUS_CHARS = set("iloO01I")  # matches impl alphabet (uppercase L kept)
ALLOWED_ALPHABET = set("abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789")


@pytest.fixture(scope="module")
def admin_client():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    r = s.post(f"{BASE_URL}/api/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASS})
    assert r.status_code == 200, f"admin login failed: {r.status_code} {r.text}"
    data = r.json()
    tok = data.get("access_token")
    assert tok, "no access_token in login response"
    s.headers.update({"Authorization": f"Bearer {tok}"})
    return s


@pytest.fixture(scope="module")
def created_ids():
    return []


def _suffix():
    return str(int(time.time() * 1000))[-7:]


def _assert_password_quality(pw: str):
    assert isinstance(pw, str), "password should be a string"
    assert len(pw) == 10, f"password should be 10 chars, got {len(pw)}: {pw!r}"
    for ch in pw:
        assert ch in ALLOWED_ALPHABET, f"char {ch!r} outside allowed alphabet in pw {pw!r}"
        assert ch not in AMBIGUOUS_CHARS, f"ambiguous char {ch!r} in pw {pw!r}"


def _delete(admin_client, sid):
    try:
        admin_client.delete(f"{BASE_URL}/api/staff/{sid}")
    except Exception:
        pass


# ---------------- 1) Tech + email + phone -> sms_sent=true, email_sent=true
def test_create_tech_with_email_and_phone(admin_client, created_ids):
    sfx = _suffix()
    payload = {
        "name": f"TEST Tech {sfx}",
        "role": "Tech",
        "email": f"test_tech_{sfx}@example.com",
        "phone": "+15555550100",
    }
    r = admin_client.post(f"{BASE_URL}/api/staff", json=payload)
    assert r.status_code == 200, r.text
    body = r.json()
    sid = body.get("id")
    assert sid, "no staff id returned"
    created_ids.append(sid)

    assert "login" in body, f"expected login block when Tech+email; body={body}"
    login = body["login"]
    assert login.get("email") == payload["email"]
    assert login.get("sms_sent") is True
    assert login.get("email_sent") is True
    assert login.get("url"), "login.url missing"
    _assert_password_quality(login.get("password", ""))


# ---------------- 2) Tech + email, NO phone -> sms_sent=false, email_sent=true
def test_create_tech_with_email_no_phone(admin_client, created_ids):
    sfx = _suffix()
    payload = {
        "name": f"TEST Tech NoPhone {sfx}",
        "role": "Tech",
        "email": f"test_tech_np_{sfx}@example.com",
        "phone": "",
    }
    r = admin_client.post(f"{BASE_URL}/api/staff", json=payload)
    assert r.status_code == 200, r.text
    body = r.json()
    created_ids.append(body["id"])
    assert "login" in body
    assert body["login"]["sms_sent"] is False
    assert body["login"]["email_sent"] is True
    _assert_password_quality(body["login"]["password"])


# ---------------- 3) Tech but NO email -> no login block
def test_create_tech_no_email(admin_client, created_ids):
    sfx = _suffix()
    payload = {"name": f"TEST Tech NoEmail {sfx}", "role": "Tech", "phone": "+15555550101"}
    r = admin_client.post(f"{BASE_URL}/api/staff", json=payload)
    assert r.status_code == 200, r.text
    body = r.json()
    created_ids.append(body["id"])
    assert "login" not in body, f"unexpected login block when no email: {body}"


# ---------------- 4) Office (non-tech) + email -> no login block
def test_create_office_with_email(admin_client, created_ids):
    sfx = _suffix()
    payload = {
        "name": f"TEST Office {sfx}",
        "role": "Office",
        "email": f"test_office_{sfx}@example.com",
        "phone": "+15555550102",
    }
    r = admin_client.post(f"{BASE_URL}/api/staff", json=payload)
    assert r.status_code == 200, r.text
    body = r.json()
    created_ids.append(body["id"])
    assert "login" not in body, f"office role should not get login: {body}"


# ---------------- 5) Reset password -> new pw, login with new pw works, old fails
def test_reset_password_and_login(admin_client, created_ids):
    sfx = _suffix()
    email = f"test_reset_{sfx}@example.com"
    create = admin_client.post(
        f"{BASE_URL}/api/staff",
        json={"name": f"TEST Reset {sfx}", "role": "Tech", "email": email, "phone": "+15555550103"},
    )
    assert create.status_code == 200, create.text
    cb = create.json()
    sid = cb["id"]
    created_ids.append(sid)
    old_pw = cb["login"]["password"]

    # Reset
    r = admin_client.post(f"{BASE_URL}/api/staff/{sid}/reset-password", json={})
    assert r.status_code == 200, r.text
    rb = r.json()
    assert rb.get("ok") is True
    assert "login" in rb
    new_pw = rb["login"]["password"]
    _assert_password_quality(new_pw)
    assert new_pw != old_pw, "new pw matches old — generator collision or not reset"
    assert rb["login"]["sms_sent"] is True
    assert rb["login"]["email_sent"] is True

    # Verify new pw works at /api/auth/login (tech PWA uses same endpoint)
    time.sleep(0.5)
    ok = requests.post(f"{BASE_URL}/api/auth/login", json={"email": email, "password": new_pw})
    assert ok.status_code == 200, f"login with new pw failed: {ok.status_code} {ok.text}"

    # Verify old pw rejected
    bad = requests.post(f"{BASE_URL}/api/auth/login", json={"email": email, "password": old_pw})
    assert bad.status_code in (400, 401, 403), f"old pw should be rejected, got {bad.status_code}"


# ---------------- 6) Role transition Office -> Tech mints login
def test_role_transition_office_to_tech(admin_client, created_ids):
    sfx = _suffix()
    email = f"test_trans_{sfx}@example.com"
    create = admin_client.post(
        f"{BASE_URL}/api/staff",
        json={"name": f"TEST Trans {sfx}", "role": "Office", "email": email, "phone": "+15555550104"},
    )
    assert create.status_code == 200, create.text
    sid = create.json()["id"]
    created_ids.append(sid)
    assert "login" not in create.json()

    # Flip to Tech
    upd = admin_client.put(
        f"{BASE_URL}/api/staff/{sid}",
        json={"name": f"TEST Trans {sfx}", "role": "Tech", "email": email, "phone": "+15555550104"},
    )
    assert upd.status_code == 200, upd.text
    ub = upd.json()
    assert "login" in ub, f"transition O->T should mint login: {ub}"
    _assert_password_quality(ub["login"]["password"])
    assert ub["login"]["sms_sent"] is True
    assert ub["login"]["email_sent"] is True


# ---------------- 7) Manual password set via PUT
def test_put_with_password_field(admin_client, created_ids):
    sfx = _suffix()
    email = f"test_putpw_{sfx}@example.com"
    create = admin_client.post(
        f"{BASE_URL}/api/staff",
        json={"name": f"TEST PutPW {sfx}", "role": "Tech", "email": email, "phone": "+15555550105"},
    )
    sid = create.json()["id"]
    created_ids.append(sid)

    manual_pw = "Manual123!"
    upd = admin_client.put(
        f"{BASE_URL}/api/staff/{sid}",
        json={"name": f"TEST PutPW {sfx}", "role": "Tech", "email": email, "phone": "+15555550105", "password": manual_pw},
    )
    assert upd.status_code == 200, upd.text
    ub = upd.json()
    assert "login" in ub
    assert ub["login"]["password"] == manual_pw
    assert ub["login"]["sms_sent"] is True
    assert ub["login"]["email_sent"] is True

    # Verify can log in with manual_pw
    time.sleep(0.5)
    ok = requests.post(f"{BASE_URL}/api/auth/login", json={"email": email, "password": manual_pw})
    assert ok.status_code == 200, f"login with manual pw failed: {ok.status_code} {ok.text}"


# ---------------- 8) Name-only edit -> no login block (no password change, no transition)
def test_put_name_only_no_welcome(admin_client, created_ids):
    sfx = _suffix()
    email = f"test_nameonly_{sfx}@example.com"
    create = admin_client.post(
        f"{BASE_URL}/api/staff",
        json={"name": f"TEST NameOnly {sfx}", "role": "Tech", "email": email, "phone": "+15555550106"},
    )
    sid = create.json()["id"]
    created_ids.append(sid)

    upd = admin_client.put(
        f"{BASE_URL}/api/staff/{sid}",
        json={"name": f"TEST NameOnly NEW {sfx}", "role": "Tech", "email": email, "phone": "+15555550106"},
    )
    assert upd.status_code == 200, upd.text
    ub = upd.json()
    assert "login" not in ub, f"name-only edit should NOT mint login: {ub}"
    assert ub.get("name") == f"TEST NameOnly NEW {sfx}"


# ---------------- 9) Cleanup
def test_cleanup(admin_client, created_ids):
    failures = []
    for sid in created_ids:
        r = admin_client.delete(f"{BASE_URL}/api/staff/{sid}")
        if r.status_code not in (200, 204, 404):
            failures.append((sid, r.status_code, r.text[:120]))
    assert not failures, f"cleanup failures: {failures}"
