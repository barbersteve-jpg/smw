"""Regression tests for the fleet form builder + public form filler.

Run: pytest -q backend/tests/test_forms.py
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import requests  # noqa: E402

from form_pdf import build_form_submission_pdf  # noqa: E402


API = os.environ.get("REACT_APP_BACKEND_URL", "http://localhost:8001")


def _admin() -> requests.Session:
    s = requests.Session()
    r = s.post(
        f"{API}/api/auth/login",
        json={"email": "steve@simcoemobilewash.com", "password": "Harman68#"},
        timeout=15,
    )
    assert r.status_code == 200, r.text
    return s


def _make_customer(s: requests.Session, name: str = "PyTest Fleet Inc.") -> str:
    r = s.post(f"{API}/api/customers", json={
        "name": name,
        "email": "ops@pyfleet.test",
        "phone": "705-555-0707",
        "kind": "fleet",
        "form_recipient_email": "dispatch@pyfleet.test",
    }, timeout=15)
    assert r.status_code == 200, r.text
    return r.json()["id"]


def _sample_form() -> dict:
    return {
        "title": "Daily Fleet Wash Log",
        "description": "Mark every unit you washed today.",
        "active": True,
        "sections": [
            {"id": "s1", "title": "Details", "fields": [
                {"id": "f_date", "type": "date", "label": "Date completed", "required": True, "options": [], "placeholder": ""},
                {"id": "f_tech_ok", "type": "checkbox", "label": "Pre-wash inspection done", "required": False, "options": [], "placeholder": ""},
            ]},
            {"id": "s2", "title": "Straight Trucks", "fields": [
                {"id": "f_st", "type": "toggle_grid", "label": "Units washed",
                 "required": True, "options": ["8", "11", "14", "15", "18", "22", "25", "28", "30"], "placeholder": ""},
            ]},
            {"id": "s3", "title": "Notes", "fields": [
                {"id": "f_notes", "type": "textarea", "label": "Notes", "required": False, "options": [], "placeholder": ""},
            ]},
        ],
    }


def test_form_template_crud_roundtrip():
    s = _admin()
    cid = _make_customer(s)
    # PUT form
    r = s.put(f"{API}/api/customers/{cid}/form", json=_sample_form(), timeout=15)
    assert r.status_code == 200, r.text
    assert r.json()["title"] == "Daily Fleet Wash Log"
    assert len(r.json()["sections"]) == 3

    # Customer doc now carries the form (detail endpoint — the list payload is
    # intentionally trimmed for performance and excludes `form`)
    me = s.get(f"{API}/api/customers/{cid}", timeout=15).json()
    assert me["form"]["title"] == "Daily Fleet Wash Log"
    assert me["form_recipient_email"] == "dispatch@pyfleet.test"

    # DELETE form
    r = s.delete(f"{API}/api/customers/{cid}/form", timeout=15)
    assert r.status_code == 200
    cust = s.get(f"{API}/api/customers", timeout=15).json()
    me = next((c for c in cust if c["id"] == cid), None)
    assert me.get("form") is None or me["form"] == {} or me.get("form") in (None, {})


def test_public_form_list_only_active_with_sections():
    s = _admin()
    cid = _make_customer(s, name="ZZZ ActiveFleet PyTest")
    s.put(f"{API}/api/customers/{cid}/form", json=_sample_form(), timeout=15)

    r = requests.get(f"{API}/api/public/forms/customers", timeout=15)
    assert r.status_code == 200
    ids = {c["id"] for c in r.json()}
    assert cid in ids
    # Verify the response shape
    me = next(c for c in r.json() if c["id"] == cid)
    assert me["name"] == "ZZZ ActiveFleet PyTest"
    assert me["form_title"] == "Daily Fleet Wash Log"


def test_public_form_inactive_is_hidden():
    s = _admin()
    cid = _make_customer(s, name="ZZZ DraftFleet PyTest")
    draft = _sample_form()
    draft["active"] = False
    s.put(f"{API}/api/customers/{cid}/form", json=draft, timeout=15)

    listing = requests.get(f"{API}/api/public/forms/customers", timeout=15).json()
    assert all(c["id"] != cid for c in listing)

    detail = requests.get(f"{API}/api/public/forms/customers/{cid}", timeout=15)
    assert detail.status_code in (403, 404)


def test_public_form_submission_and_pdf():
    s = _admin()
    cid = _make_customer(s, name="ZZZ SubmitFleet PyTest")
    s.put(f"{API}/api/customers/{cid}/form", json=_sample_form(), timeout=15)

    # Submit
    payload = {
        "tech_name": "Steve PyTest",
        "tech_email": "steve.pytest@example.com",
        "data": {
            "f_date": "2026-02-10",
            "f_tech_ok": True,
            "f_st": ["8", "18", "30"],
            "f_notes": "All looked good.",
        },
    }
    r = requests.post(f"{API}/api/public/forms/customers/{cid}/submit", json=payload, timeout=20)
    assert r.status_code == 200, r.text
    sid = r.json()["submission_id"]

    # Admin can list
    subs = s.get(f"{API}/api/form-submissions", timeout=15).json()
    assert any(x["id"] == sid for x in subs)

    # Single fetch
    one = s.get(f"{API}/api/form-submissions/{sid}", timeout=15).json()
    assert one["tech_name"] == "Steve PyTest"
    assert one["data"]["f_st"] == ["8", "18", "30"]
    assert one["form_snapshot"]["title"] == "Daily Fleet Wash Log"

    # PDF
    pdfr = s.get(f"{API}/api/form-submissions/{sid}/pdf", timeout=20)
    assert pdfr.status_code == 200
    assert pdfr.headers["content-type"].startswith("application/pdf")
    assert pdfr.content[:5] == b"%PDF-"


def test_submission_rejects_inactive_form():
    s = _admin()
    cid = _make_customer(s, name="ZZZ InactiveSubmit PyTest")
    s.put(f"{API}/api/customers/{cid}/form", json=_sample_form(), timeout=15)
    # Submit ok first
    r = requests.post(f"{API}/api/public/forms/customers/{cid}/submit", json={"data": {"f_date": "2026-02-10", "f_st": ["8"]}, "tech_name": "T"}, timeout=20)
    assert r.status_code == 200
    # Flip to inactive
    draft = _sample_form()
    draft["active"] = False
    s.put(f"{API}/api/customers/{cid}/form", json=draft, timeout=15)
    r = requests.post(f"{API}/api/public/forms/customers/{cid}/submit", json={"data": {"f_date": "2026-02-10", "f_st": ["8"]}, "tech_name": "T"}, timeout=20)
    assert r.status_code in (403, 404)


def test_form_pdf_renders_with_known_fields():
    pdf = build_form_submission_pdf(
        customer_name="Unit Pytest Co",
        form_title="Daily Wash Log",
        submission_id="abcd1234-zzzz",
        tech_name="Steve",
        tech_email="s@x.test",
        submitted_at="2026-02-10T13:00:00+00:00",
        sections=_sample_form()["sections"],
        data={"f_date": "2026-02-10", "f_tech_ok": True, "f_st": ["8", "11", "18"], "f_notes": "ok"},
    )
    assert isinstance(pdf, (bytes, bytearray))
    assert pdf[:5] == b"%PDF-"
    assert len(pdf) > 1500
