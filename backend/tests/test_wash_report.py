"""Smoke test: wash-report should pick up `checkbox`-based forms
(FK Machinery / Barrie Welding one-checkbox-per-unit style) and skip
standalone confirmation checkboxes."""
import pytest


def _walk(submission):
    """Standalone copy of the server.py walking logic — tests the shape
    without the HTTP layer. Kept in sync manually; see
    `wash_report()` in server.py."""
    rows = []
    data = submission.get("data") or {}
    snap = submission.get("form_snapshot") or {}
    for sec in snap.get("sections") or []:
        vehicle_type = (sec.get("title") or "").strip() or "Other"
        fields = sec.get("fields") or []
        checkbox_count = sum(1 for f in fields if f.get("type") == "checkbox")
        treat_checkbox_as_unit = checkbox_count >= 2
        for f in fields:
            ftype = f.get("type")
            fid = f.get("id")
            label = (f.get("label") or "").strip()
            if ftype == "toggle_grid":
                vals = data.get(fid) or []
                for u in vals:
                    rows.append((vehicle_type, str(u)))
            elif ftype == "checkbox" and treat_checkbox_as_unit and data.get(fid):
                rows.append((vehicle_type, label))
    return rows


def test_toggle_grid_only_cleaned():
    sub = {
        "data": {"f1": ["8", "9"]},
        "form_snapshot": {"sections": [{
            "title": "Straight Trucks",
            "fields": [{"id": "f1", "type": "toggle_grid", "options": ["7", "8", "9", "10"]}],
        }]},
    }
    assert _walk(sub) == [("Straight Trucks", "8"), ("Straight Trucks", "9")]


def test_checkbox_grid_fk_machinery_style():
    """A section with 2+ checkbox fields = one-checkbox-per-unit; label is the unit."""
    sub = {
        "data": {"f1": True, "f2": False, "f3": True},
        "form_snapshot": {"sections": [{
            "title": "Trucks",
            "fields": [
                {"id": "f1", "type": "checkbox", "label": "Unit 101"},
                {"id": "f2", "type": "checkbox", "label": "Unit 102"},
                {"id": "f3", "type": "checkbox", "label": "Unit 103"},
            ],
        }]},
    }
    assert _walk(sub) == [("Trucks", "Unit 101"), ("Trucks", "Unit 103")]


def test_standalone_confirmation_checkbox_is_skipped():
    """A section with ONE checkbox is a confirmation (e.g. 'Arrived on time') — skip it."""
    sub = {
        "data": {"c1": True},
        "form_snapshot": {"sections": [{
            "title": "Arrival",
            "fields": [{"id": "c1", "type": "checkbox", "label": "Arrived on time"}],
        }]},
    }
    assert _walk(sub) == []


def test_mixed_form_barrie_welding_style():
    """Barrie Welding: a toggle_grid section + a confirmation checkbox section."""
    sub = {
        "data": {"grid1": ["A1", "A2"], "conf1": True},
        "form_snapshot": {"sections": [
            {"title": "Vehicles", "fields": [{"id": "grid1", "type": "toggle_grid", "options": ["A1", "A2", "A3"]}]},
            {"title": "Details", "fields": [{"id": "conf1", "type": "checkbox", "label": "Signed by client"}]},
        ]},
    }
    assert _walk(sub) == [("Vehicles", "A1"), ("Vehicles", "A2")]


def test_empty_toggle_grid_contributes_nothing():
    """'Do not include those not cleaned' — zero ticks = zero rows."""
    sub = {
        "data": {"f1": []},
        "form_snapshot": {"sections": [{"title": "Trucks", "fields": [{"id": "f1", "type": "toggle_grid"}]}]},
    }
    assert _walk(sub) == []
